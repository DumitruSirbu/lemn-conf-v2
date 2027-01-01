// M22 §13.4 W3b-2, W3b-4 and W3b-10 for the callback: the real route over the fake intent store and a real mock
// provider with a random secret.
import { balanceOf } from "@lemnaria/configurator-domain";
import type { OrganizationId } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createMockSigner } from "@/lib/server/payments/mock-signer";
import { InvalidPaymentConfigurationError } from "@/lib/server/payments/payment-configuration";

import {
  ACME_HOST,
  CONSUMER,
  CONSUMER_HOST,
  SUSPENDED_HOST,
  directoryWithConsumer,
  directoryWithFallback,
} from "../../../lib/server/organization/directory-for-tests";
import {
  forgetThePaymentProcess,
  holdPendingIntent,
  newBillingWorld,
  selectTheMock,
  signedEvent,
  type BillingWorld,
  type HeldPayment,
} from "../../../lib/server/payments/payment-callback-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

const doubles = vi.hoisted(() => ({
  getPaymentIntentStore: vi.fn(),
  getRateLimitStore: vi.fn(),
  configurationFailure: undefined as Error | undefined,
  configurationReads: 0,
}));

vi.mock("@/lib/server/payments/payment-intent-store-instance", () => ({
  getPaymentIntentStore: doubles.getPaymentIntentStore,
}));

vi.mock("@/lib/server/rate-limit/rate-limit-store-instance", () => ({
  getRateLimitStore: doubles.getRateLimitStore,
}));

vi.mock(
  "@/lib/server/payments/payment-gateway-instance",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("@/lib/server/payments/payment-gateway-instance")
      >();
    return {
      ...actual,
      getPaymentConfiguration: () => {
        doubles.configurationReads += 1;
        if (doubles.configurationFailure) throw doubles.configurationFailure;
        return actual.getPaymentConfiguration();
      },
    };
  },
);

const MAX_BYTES = 16 * 1024;
const OTHER_METHODS = ["DELETE", "GET", "OPTIONS", "PATCH", "PUT"] as const;

const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

type Route = typeof import("@/app/api/payments/callback/[provider]/route");

let route: Route;
/** Loaded beside the route, so that its handlers are the very ones the route re-exports. */
let unmatched: typeof import("@/app/api/[...unmatched]/route");
let world: BillingWorld;

beforeEach(async () => {
  // The lines written once per process are the log module's, so each test meets a process of its own.
  vi.resetModules();
  vi.clearAllMocks();
  doubles.configurationFailure = undefined;
  doubles.configurationReads = 0;
  forgetThePaymentProcess();
  world = newBillingWorld();
  doubles.getPaymentIntentStore.mockImplementation(
    (organization: OrganizationId) => world.storeOf(organization),
  );
  doubles.getRateLimitStore.mockImplementation(() => {
    throw new Error("the callback has no limiter");
  });
  serveAs(CONSUMER_HOST);
  route = await import("@/app/api/payments/callback/[provider]/route");
  unmatched = await import("@/app/api/[...unmatched]/route");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function serveAs(host: string): void {
  useOrganizationDirectory(
    host === CONSUMER_HOST ? directoryWithConsumer() : directoryWithFallback(),
  );
  serveRequestsFrom(host);
}

interface Delivery {
  readonly body: BodyInit;
  readonly headers: Readonly<Record<string, string>>;
  readonly provider?: string;
}

function requestOf({ body, headers, provider = "mock" }: Delivery) {
  return new NextRequest(
    `https://${CONSUMER_HOST}/api/payments/callback/${provider}`,
    { method: "POST", headers, body, duplex: "half" } as never,
  );
}

function deliver(delivery: Delivery, request = requestOf(delivery)) {
  const provider = delivery.provider ?? "mock";
  return route.POST(request, { params: Promise.resolve({ provider }) });
}

async function answerOf(response: Response) {
  return {
    status: response.status,
    body: await response.text(),
    headers: [...response.headers],
  };
}

async function heldPayment(): Promise<HeldPayment> {
  return holdPendingIntent(world.storeOf(CONSUMER.id));
}

function ledgerOf({ accountId }: HeldPayment) {
  return world.tables.entriesOf({ organizationId: CONSUMER.id, accountId });
}

function expectNothingGranted(payment: HeldPayment): void {
  expect(ledgerOf(payment)).toEqual([]);
}

function lines(): unknown[] {
  return [...warn.mock.calls, ...error.mock.calls].map(
    ([, line]): unknown => line,
  );
}

describe("a signed success, delivered again and again (W3b-2)", () => {
  it.each([1, 2, 10])(
    "grants once when sent %i times in sequence",
    async (times) => {
      const secret = selectTheMock();
      const payment = await heldPayment();
      const event = signedEvent(secret, payment);

      for (let sent = 0; sent < times; sent += 1) {
        expect((await deliver(event)).status).toBe(200);
      }

      expect(ledgerOf(payment)).toHaveLength(1);
      expect(balanceOf(ledgerOf(payment))).toBe(payment.credits);
      expect(lines()).toEqual([]);
    },
  );

  it("grants once when sent ten times together", async () => {
    const secret = selectTheMock();
    const payment = await heldPayment();
    const event = signedEvent(secret, payment);

    const responses = await Promise.all(
      Array.from({ length: 10 }, () => deliver(event)),
    );

    expect(responses.map(({ status }) => status)).toEqual(Array(10).fill(200));
    expect(balanceOf(ledgerOf(payment))).toBe(payment.credits);
    await expect(
      world.storeOf(CONSUMER.id).findIntent(payment.orderRef),
    ).resolves.toMatchObject({ status: "succeeded" });
  });

  it("is not undone by a declined that follows", async () => {
    const secret = selectTheMock();
    const payment = await heldPayment();

    await deliver(signedEvent(secret, payment));
    const declined = await deliver(signedEvent(secret, payment, "declined"));

    expect(declined.status).toBe(200);
    expect(balanceOf(ledgerOf(payment))).toBe(payment.credits);
    await expect(
      world.storeOf(CONSUMER.id).findIntent(payment.orderRef),
    ).resolves.toMatchObject({ status: "succeeded" });
  });

  it("answers with no body that nothing may store", async () => {
    const secret = selectTheMock();

    const response = await deliver(signedEvent(secret, await heldPayment()));

    expect(await answerOf(response)).toEqual({
      status: 200,
      body: "",
      headers: [["cache-control", "no-store"]],
    });
  });
});

describe("an event that is not the provider's (W3b-4)", () => {
  async function rejections() {
    const secret = selectTheMock();
    const payment = await heldPayment();
    const { body, headers } = signedEvent(secret, payment);
    const unreadable = "{not json";
    return {
      payment,
      cases: {
        "no signature": { body, headers: {} },
        "a wrong signature": {
          body,
          headers: { "x-mock-signature": "0".repeat(64) },
        },
        "a body changed by one byte": {
          body: body.replace("500", "501"),
          headers,
        },
        "a signature under another secret": signedEvent(
          selectTheMock(),
          payment,
        ),
        "an unreadable signed body": {
          body: unreadable,
          headers: { "x-mock-signature": createMockSigner(secret)(unreadable) },
        },
        "a byte-order mark before the body": {
          body: new Uint8Array([0xef, 0xbb, 0xbf, ...Buffer.from(body)]),
          headers,
        },
        "a byte that is no UTF-8": {
          body: new Uint8Array([...Buffer.from(body), 0xff]),
          headers,
        },
      },
      secret,
    };
  }

  it.each([
    "no signature",
    "a wrong signature",
    "a body changed by one byte",
    "a signature under another secret",
    "an unreadable signed body",
    "a byte-order mark before the body",
    "a byte that is no UTF-8",
  ] as const)(
    "answers an empty 401 to %s, with no store asked",
    async (name) => {
      const { cases, payment, secret } = await rejections();
      // The case under another secret selected a new one; the route verifies under the first.
      forgetThePaymentProcess();
      vi.stubEnv("MOCK_PAYMENT_SIGNING_SECRET", secret);

      const response = await deliver(cases[name]);

      expect(await answerOf(response)).toEqual({
        status: 401,
        body: "",
        headers: [["cache-control", "no-store"]],
      });
      expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
      expect(doubles.getRateLimitStore).not.toHaveBeenCalled();
      expectNothingGranted(payment);
      expect(lines()).toEqual([
        {
          organizationId: CONSUMER.id,
          event: "payment-event-rejected",
          provider: "mock",
        },
      ]);
    },
  );

  it("settles a signed body that holds U+FFFD of its own", async () => {
    const secret = selectTheMock();
    const payment = await heldPayment();
    const signed = signedEvent(secret, payment).body;
    const body = `${signed.slice(0, -1)},"note":"\uFFFD"}`;

    const response = await deliver({
      body,
      headers: { "x-mock-signature": createMockSigner(secret)(body) },
    });

    expect(response.status).toBe(200);
    expect(ledgerOf(payment)).toHaveLength(1);
  });

  it("writes one line for a thousand rejections", async () => {
    selectTheMock();

    for (let sent = 0; sent < 1_000; sent += 1) {
      await deliver({ body: `{"n":${String(sent)}}`, headers: {} });
    }

    expect(lines()).toHaveLength(1);
  });
});

describe("the body's bound (W3b-4)", () => {
  /** A correctly signed event padded to exactly `bytes`, so only the bound can refuse it. */
  function paddedEvent(secret: string, payment: HeldPayment, bytes: number) {
    const { body } = signedEvent(secret, payment);
    const open = `${body.slice(0, -1)},"padding":"`;
    const padded = `${open}${"a".repeat(bytes - open.length - 2)}"}`;
    return {
      body: padded,
      headers: { "x-mock-signature": createMockSigner(secret)(padded) },
    };
  }

  it("reads a signed body of 16 KiB", async () => {
    const secret = selectTheMock();
    const payment = await heldPayment();

    const response = await deliver(paddedEvent(secret, payment, MAX_BYTES));

    expect(response.status).toBe(200);
    expect(ledgerOf(payment)).toHaveLength(1);
  });

  it("answers 413 to one byte more and never verifies it", async () => {
    const secret = selectTheMock();
    const payment = await heldPayment();

    const response = await deliver(paddedEvent(secret, payment, MAX_BYTES + 1));

    expect(response.status).toBe(413);
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
    expectNothingGranted(payment);
    expect(lines()).toEqual([]);
  });

  it("answers 400 to a body somebody else holds, and does not throw", async () => {
    selectTheMock();
    const delivery = { body: "{}", headers: {} };
    const request = requestOf(delivery);
    request.body?.getReader();

    const response = await deliver(delivery, request);

    expect(response.status).toBe(400);
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
    expect(lines()).toEqual([]);
  });

  it("answers 400 to a stream that breaks", async () => {
    selectTheMock();
    const broken = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        controller.error(new Error("reset"));
      },
    });

    const response = await deliver({ body: broken, headers: {} });

    expect(response.status).toBe(400);
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
    expect(lines()).toEqual([]);
  });
});

describe("what does not stop a signed event (W3b-4)", () => {
  it.each([
    ["a cross-site request", { "sec-fetch-site": "cross-site" }],
    ["another origin", { origin: "https://provider.example" }],
    ["a text/plain body", { "content-type": "text/plain" }],
    ["a session cookie of nobody", { cookie: "__Host-session=nobody" }],
    ["no header at all beside the signature", {}],
  ])("settles for %s", async (_name, extra) => {
    const secret = selectTheMock();
    const payment = await heldPayment();
    const { body, headers } = signedEvent(secret, payment);

    const response = await deliver({
      body,
      headers: { ...headers, ...extra },
    });

    expect(response.status).toBe(200);
    expect(ledgerOf(payment)).toHaveLength(1);
  });
});

/** The answers of the address that does not exist, which an address that is off must give. */
async function unmatchedAnswer() {
  return answerOf(unmatched.POST());
}

const CALLERS: readonly (readonly [string, Record<string, string>])[] = [
  ["an anonymous caller", {}],
  ["a caller with a session cookie", { cookie: "__Host-session=somebody" }],
  ["a cross-site request", { "sec-fetch-site": "cross-site" }],
];

describe("the route while it is absent (W3b-10)", () => {
  async function expectAbsent(provider?: string) {
    for (const [, headers] of CALLERS) {
      const delivery = {
        body: "{}",
        headers,
        ...(provider === undefined ? {} : { provider }),
      };
      const request = requestOf(delivery);

      const response = await deliver(delivery, request);

      expect(await answerOf(response)).toEqual(await unmatchedAnswer());
      expect(request.bodyUsed).toBe(false);
    }
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
    expect(doubles.getRateLimitStore).not.toHaveBeenCalled();
    expect(lines()).toEqual([]);
  }

  it("is the unmatched 404 with payments off", async () => {
    vi.stubEnv("PAYMENT_PROVIDER", undefined);

    await expectAbsent();
  });

  it.each([
    ["selected", "test"],
    ["refused", "production"],
  ])(
    "is the unmatched 404 in a manufacturer with the mock %s, unread",
    async (_name, deployment) => {
      selectTheMock();
      if (deployment === "production") vi.stubEnv("VERCEL_ENV", deployment);
      serveAs(ACME_HOST);

      await expectAbsent();
      expect(doubles.configurationReads).toBe(0);
    },
  );

  it.each(["stripe", "MOCK", "mock ", ""])(
    "is the unmatched 404 for the provider %j",
    async (provider) => {
      selectTheMock();

      await expectAbsent(provider);
    },
  );

  it.each(OTHER_METHODS)(
    "answers %s with the unmatched handler itself",
    (method) => {
      expect(route[method]).toBe(unmatched[method]);
    },
  );
});

describe("the route while it cannot be served (W3b-10)", () => {
  function refuseTheMock(): string {
    const secret = selectTheMock();
    vi.stubEnv("VERCEL_ENV", "production");
    return secret;
  }

  function loseTheSecret(): string {
    const secret = selectTheMock();
    vi.stubEnv("MOCK_PAYMENT_SIGNING_SECRET", "not-a-secret");
    return secret;
  }

  function breakTheOffer(): string {
    const secret = selectTheMock();
    doubles.configurationFailure = new InvalidPaymentConfigurationError([
      { code: "INVALID_TABLE" },
    ]);
    return secret;
  }

  it.each([
    ["a refused mock", refuseTheMock, "MockPaymentProviderRefusedError"],
    ["a missing secret", loseTheSecret, "MockSigningSecretUnavailableError"],
    ["an invalid offer", breakTheOffer, "InvalidPaymentConfigurationError"],
  ])(
    "answers 503 to %s, with one line holding no value",
    async (_name, arrange, errorName) => {
      const secret = arrange();

      for (let sent = 0; sent < 3; sent += 1) {
        const request = requestOf({ body: "{}", headers: {} });
        const response = await deliver({ body: "{}", headers: {} }, request);
        expect(await answerOf(response)).toMatchObject({
          status: 503,
          body: "",
        });
        expect(request.bodyUsed).toBe(false);
      }

      expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
      expect(lines()).toEqual([
        {
          organizationId: CONSUMER.id,
          event: "payments-unavailable",
          error: errorName,
        },
      ]);
      expect(JSON.stringify(lines())).not.toMatch(
        new RegExp(`${secret}|not-a-secret|production`),
      );
    },
  );

  it("answers 503 for a suspended organization, and writes nothing", async () => {
    selectTheMock();
    serveAs(SUSPENDED_HOST);

    const response = await deliver({ body: "{}", headers: {} });

    expect(response.status).toBe(503);
    expect(doubles.configurationReads).toBe(0);
    expect(lines()).toEqual([]);
  });

  it("answers 503 for an organization that cannot be told, with one line however often", async () => {
    selectTheMock();
    vi.stubEnv("TRUSTED_HOST_SOURCE", "no-such-source");

    for (let sent = 0; sent < 3; sent += 1) {
      expect((await deliver({ body: "{}", headers: {} })).status).toBe(503);
    }

    expect(lines()).toEqual([
      {
        organizationId: "unresolved",
        event: "payments-organization-unresolved",
        error: "HostSourceMisconfiguredError",
      },
    ]);
  });
});
