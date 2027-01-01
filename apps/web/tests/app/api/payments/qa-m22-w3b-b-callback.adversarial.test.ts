// Adversarial QA of M22 W3b-B (D20, D25): forged, altered, oversized, misaddressed and anonymous callbacks.
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ACME_HOST,
  CONSUMER,
  CONSUMER_HOST,
  directoryWithConsumer,
  directoryWithFallback,
} from "../../../lib/server/organization/directory-for-tests";
import {
  forgetThePaymentProcess,
  holdPendingIntent,
  newBillingWorld,
  newIntent,
  selectTheMock,
  signedEvent,
  type BillingWorld,
  type HeldPayment,
} from "../../../lib/server/payments/payment-callback-world";
import {
  serveRequestsFrom,
  setRequestHeaders,
  useOrganizationDirectory,
} from "../../../support/request-world";
import {
  deliverTo,
  expectBareAnswer,
  printedCalls,
  printedText,
  requestOf,
  signedBody,
  type Delivery,
} from "./qa-m22-w3b-b-callback-world";

const doubles = vi.hoisted(() => ({
  getPaymentIntentStore: vi.fn(),
  getRateLimitStore: vi.fn(),
}));

vi.mock("@/lib/server/payments/payment-intent-store-instance", () => ({
  getPaymentIntentStore: doubles.getPaymentIntentStore,
}));

vi.mock("@/lib/server/rate-limit/rate-limit-store-instance", () => ({
  getRateLimitStore: doubles.getRateLimitStore,
}));

const MAX_BYTES = 16 * 1024;
const BYTE_ORDER_MARK = [0xef, 0xbb, 0xbf];

type Route = typeof import("@/app/api/payments/callback/[provider]/route");

let route: Route;
let unmatched: typeof import("@/app/api/[...unmatched]/route");
let world: BillingWorld;
let secret: string;

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  secret = selectTheMock();
  world = newBillingWorld();
  doubles.getPaymentIntentStore.mockImplementation(
    (organization: typeof CONSUMER.id) => world.storeOf(organization),
  );
  useOrganizationDirectory(directoryWithConsumer());
  serveRequestsFrom(CONSUMER_HOST);
  route = await import("@/app/api/payments/callback/[provider]/route");
  unmatched = await import("@/app/api/[...unmatched]/route");
});

afterEach(() => {
  vi.unstubAllEnvs();
  forgetThePaymentProcess();
});

const deliver = (delivery: Delivery, request = requestOf(delivery)) =>
  deliverTo(route, delivery, request);

function heldPayment(): Promise<HeldPayment> {
  return holdPendingIntent(world.storeOf(CONSUMER.id));
}

function ledgerOf({ accountId }: HeldPayment) {
  return world.tables.entriesOf({ organizationId: CONSUMER.id, accountId });
}

function expectNoStoreAsked(): void {
  expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
  expect(doubles.getRateLimitStore).not.toHaveBeenCalled();
}

async function expectUnmatched(response: Response): Promise<void> {
  const expected = unmatched.POST();
  expect({
    status: response.status,
    body: await response.text(),
    headers: [...response.headers],
  }).toEqual({
    status: expected.status,
    body: await expected.text(),
    headers: [...expected.headers],
  });
}

// W3b-4 ("a body changed by one byte" is `401`) and the port's contract, `RawProviderEvent`: "the signature covers
// the body bytes". Bytes that were never signed must not verify.
describe("bytes that were never signed", () => {
  it("refuses a signed body with a byte-order mark put before it", async () => {
    const payment = await heldPayment();
    const { body, headers } = signedEvent(secret, payment);

    const response = await deliver({
      body: new Uint8Array([...BYTE_ORDER_MARK, ...Buffer.from(body, "utf8")]),
      headers,
    });

    expect(response.status).toBe(401);
    expect(ledgerOf(payment)).toEqual([]);
  });

  it("refuses a signed body with one byte of a character removed", async () => {
    const payment = await heldPayment();
    const original = signedEvent(secret, payment).body;
    const { body, headers } = signedBody(
      secret,
      `${original.slice(0, -1)},"note":"\uFFFD"}`,
    );
    const bytes = [...Buffer.from(body, "utf8")];
    const lastByteOfCharacter = bytes.lastIndexOf(0xbd);
    bytes.splice(lastByteOfCharacter, 1);

    const response = await deliver({ body: new Uint8Array(bytes), headers });

    expect(response.status).toBe(401);
    expect(ledgerOf(payment)).toEqual([]);
  });

  it("refuses every single-byte flip, removal and repeat of a signed body", async () => {
    const payment = await heldPayment();
    const { body, headers } = signedEvent(secret, payment);
    const bytes = [...Buffer.from(body, "utf8")];
    const altered = bytes.flatMap((byte, at) => {
      const [before, after] = [bytes.slice(0, at), bytes.slice(at + 1)];
      return [
        ...[0x01, 0x20, 0x80].map((bit) => [...before, byte ^ bit, ...after]),
        [...before, ...after],
        [...before, byte, byte, ...after],
      ];
    });

    const statuses = new Set<number>();
    for (const variant of altered) {
      const response = await deliver({
        body: new Uint8Array(variant),
        headers,
      });
      statuses.add(response.status);
    }

    expect(altered.length).toBeGreaterThan(500);
    expect([...statuses]).toEqual([401]);
    expectNoStoreAsked();
    expect(printedCalls()).toHaveLength(1);
  });

  // D25: "never re-serialised". A body no serialiser would write back byte for byte still verifies.
  it("verifies a signed body with spacing and escapes of the provider's own", async () => {
    const payment = await heldPayment();
    const fields = JSON.parse(signedEvent(secret, payment).body) as object;
    const spaced = JSON.stringify({ ...fields, note: "a/b" }, null, 2);

    const response = await deliver(
      signedBody(secret, `${spaced.replace("a/b", "a\\/b")}\n`),
    );

    await expectBareAnswer(response, 200);
    expect(ledgerOf(payment)).toHaveLength(1);
  });

  it("verifies a signed character that arrives split between two chunks", async () => {
    const payment = await heldPayment();
    const original = signedEvent(secret, payment).body;
    const { body, headers } = signedBody(
      secret,
      `${original.slice(0, -1)},"note":"é€"}`,
    );
    const bytes = Buffer.from(body, "utf8");

    const response = await deliver({ body: oneByteChunks(bytes), headers });

    await expectBareAnswer(response, 200);
    expect(ledgerOf(payment)).toHaveLength(1);
  });
});

function oneByteChunks(bytes: Uint8Array): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream({
    pull: (controller) => {
      if (at === bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(at, at + 1));
      at += 1;
    },
  });
}

describe("a signature that is nearly right", () => {
  const FORGERIES: readonly (readonly [string, (right: string) => string])[] = [
    ["in upper case", (right) => right.toUpperCase()],
    ["cut short", (right) => right.slice(0, -1)],
    ["lengthened", (right) => `${right}0`],
    ["twice, as a repeated header arrives", (right) => `${right}, ${right}`],
    ["empty", () => ""],
    ["prefixed", (right) => `sha256=${right}`],
  ];

  it.each(FORGERIES)("refuses the signature %s", async (_name, forge) => {
    const payment = await heldPayment();
    const { body, headers } = signedEvent(secret, payment);
    const right = String(headers["x-mock-signature"]);

    const response = await deliver({
      body,
      headers: { "x-mock-signature": forge(right) },
    });

    await expectBareAnswer(response, 401);
    expectNoStoreAsked();
    expect(ledgerOf(payment)).toEqual([]);
  });

  it("refuses another event's genuine signature, and the body moved into the header", async () => {
    const payment = await heldPayment();
    const success = signedEvent(secret, payment);
    const decline = signedEvent(secret, payment, "declined");

    for (const headers of [decline.headers, { "x-mock-signature": "{}" }]) {
      await expectBareAnswer(
        await deliver({ body: success.body, headers }),
        401,
      );
    }
    expectNoStoreAsked();
  });

  it("takes the header's name in any case, as HTTP does", async () => {
    const payment = await heldPayment();
    const { body, headers } = signedEvent(secret, payment);

    const response = await deliver({
      body,
      headers: { "X-Mock-SIGNATURE": String(headers["x-mock-signature"]) },
    });

    await expectBareAnswer(response, 200);
  });
});

describe("an oversized body", () => {
  it("stops reading a stream that never ends and cancels it", async () => {
    let chunks = 0;
    let isCancelled = false;
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        chunks += 1;
        controller.enqueue(new Uint8Array(1024));
      },
      cancel: () => {
        isCancelled = true;
      },
    });

    const response = await deliver({ body: endless });

    await expectBareAnswer(response, 413);
    expect(isCancelled).toBe(true);
    expect(chunks).toBeLessThan(40);
    expectNoStoreAsked();
    expect(printedCalls()).toEqual([]);
  });

  it("is not let in by a Content-Length that says it is small", async () => {
    const response = await deliver({
      body: "a".repeat(MAX_BYTES + 1),
      headers: { "content-length": "10" },
    });

    await expectBareAnswer(response, 413);
    expectNoStoreAsked();
  });

  it("is measured in bytes, not in characters", async () => {
    const payment = await heldPayment();
    const original = signedEvent(secret, payment).body;
    const wide = signedBody(
      secret,
      `${original.slice(0, -1)},"note":"${"€".repeat(6000)}"}`,
    );
    expect(wide.body.length).toBeLessThan(MAX_BYTES);

    await expectBareAnswer(await deliver(wide), 413);
    expect(ledgerOf(payment)).toEqual([]);
  });

  it("answers 401, not 413, to a request with no body at all", async () => {
    const request = requestOf({ body: "" });

    await expectBareAnswer(await deliver({ body: "" }, request), 401);
  });
});

describe("another provider's address", () => {
  it.each(["stripe", "Mock", "mock%20", "mock/../mock", "__proto__", "*"])(
    "is the unmatched 404 to a genuine event posted as %j",
    async (provider) => {
      const payment = await heldPayment();
      const delivery = { ...signedEvent(secret, payment), provider };
      const request = requestOf(delivery);

      await expectUnmatched(await deliver(delivery, request));

      expect(request.bodyUsed).toBe(false);
      expectNoStoreAsked();
      expect(printedCalls()).toEqual([]);
    },
  );

  it("grants nothing for an intent that was routed to another provider", async () => {
    const intent = { ...newIntent(), provider: "maib" };
    await world.storeOf(CONSUMER.id).createPendingIntent(intent);
    const payment = { ...intent, providerPaymentId: "mock_1" };

    await expectBareAnswer(await deliver(signedEvent(secret, payment)), 200);

    expect(ledgerOf(payment)).toEqual([]);
    expect(printedCalls()).toEqual([
      [
        "[payments]",
        expect.objectContaining({
          event: "payment-event-alert",
          outcome: "provider-mismatch",
        }),
      ],
    ]);
  });
});

describe("any anonymous caller at all", () => {
  const anyProvider = fc.oneof(
    fc.constant("mock"),
    fc.string({ maxLength: 20 }),
  );
  const anyBody = fc.oneof(
    fc.uint8Array({ maxLength: 300 }),
    fc.json().map((text) => new Uint8Array(Buffer.from(text, "utf8"))),
    fc
      .integer({ min: MAX_BYTES - 2, max: MAX_BYTES + 2 })
      .map((size) => new Uint8Array(size).fill(0x61)),
  );
  const anyHeaders = fc.record(
    {
      "x-mock-signature": fc.stringMatching(/^[0-9a-f]{0,80}$/),
      cookie: fc.stringMatching(/^[a-zA-Z0-9=_-]{0,40}$/),
      "sec-fetch-site": fc.constantFrom("cross-site", "same-origin", "none"),
      "content-type": fc.constantFrom("application/json", "text/plain", ""),
    },
    { requiredKeys: [] },
  );

  it("gets a bare refusal, no store, and one line however long it tries", async () => {
    await fc.assert(
      fc.asyncProperty(
        anyProvider,
        anyBody,
        anyHeaders,
        async (provider, body, headers) => {
          const response = await deliver({
            provider,
            body,
            headers: headers as Record<string, string>,
          });

          const isTooLarge = body.byteLength > MAX_BYTES;
          const expected =
            provider !== "mock" ? 404 : isTooLarge ? 413 : (401 as const);
          await expectBareAnswer(response, expected);
        },
      ),
      { numRuns: 500 },
    );

    expectNoStoreAsked();
    expect(printedCalls().length).toBeLessThanOrEqual(1);
    expect(printedText()).not.toContain(secret);
  });
});

describe("a caller who claims another host", () => {
  it("stays a manufacturer's 404 whatever the forwarding headers say", async () => {
    useOrganizationDirectory(directoryWithFallback());
    serveRequestsFrom(ACME_HOST);
    setRequestHeaders({
      host: ACME_HOST,
      "x-forwarded-host": CONSUMER_HOST,
      forwarded: `host=${CONSUMER_HOST}`,
      "x-organization-id": String(CONSUMER.id),
    });
    const payment = await heldPayment();

    await expectUnmatched(await deliver(signedEvent(secret, payment)));

    expectNoStoreAsked();
    expect(ledgerOf(payment)).toEqual([]);
    expect(printedCalls()).toEqual([]);
  });
});

describe("payments changed after the mock was first built", () => {
  it("is the unmatched 404 once the selector is removed", async () => {
    const payment = await heldPayment();
    await deliver({ body: "{}" });
    vi.stubEnv("PAYMENT_PROVIDER", undefined);

    await expectUnmatched(await deliver(signedEvent(secret, payment)));

    expect(ledgerOf(payment)).toEqual([]);
  });

  it("is a 503 that grants nothing once the environment turns into production", async () => {
    const payment = await heldPayment();
    await deliver({ body: "{}" });
    vi.stubEnv("VERCEL_ENV", "production");

    await expectBareAnswer(await deliver(signedEvent(secret, payment)), 503);

    expect(ledgerOf(payment)).toEqual([]);
    expectNoStoreAsked();
  });

  it("is a bounded 404 for an unrecognised selector, without its value", async () => {
    vi.stubEnv("PAYMENT_PROVIDER", "sk_live_pasted_in_the_wrong_box");

    for (let sent = 0; sent < 50; sent += 1) {
      await expectUnmatched(await deliver({ body: "{}" }));
    }

    expect(printedCalls()).toHaveLength(1);
    expect(printedText()).not.toContain("sk_live");
    expectNoStoreAsked();
  });
});

describe("the methods the route exports", () => {
  it("exports the unmatched handlers and POST, so HEAD follows GET as it does there", () => {
    expect(Object.keys(route).sort()).toEqual(
      [
        "DELETE",
        "GET",
        "OPTIONS",
        "PATCH",
        "POST",
        "PUT",
        "dynamic",
        "runtime",
      ].sort(),
    );
    expect(Object.keys(unmatched)).not.toContain("HEAD");
  });
});
