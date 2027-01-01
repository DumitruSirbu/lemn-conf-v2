// QA, M22 W3b-C: who may start a checkout, what the cross-site and body guard stop, and that nothing of a request but
// the pack and the language chooses anything (plan D20, D21, D23, W3b-7, W3b-10).
import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PLACEHOLDER_CREDIT_PACKS } from "@/lib/server/payments/payment-configuration";
import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";

import {
  CONSUMER,
  CONSUMER_HOST,
  LEMNARIA,
  directoryWithoutFallback,
} from "../../../lib/server/organization/directory-for-tests";
import {
  ORIGIN,
  cookieOfValue,
  currentAccountWorld,
  seedSession,
  wireOf,
} from "../../../support/account-world";
import { NOON_UTC_MS } from "../../../support/consumer-mint-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

import {
  PLAIN_BODY,
  checkoutLine,
  checkoutRequest,
  doubles,
  startCheckoutWorld,
  stopCheckoutWorld,
  type Asking,
  type CheckoutWorld,
} from "./qa-m22-w3b-c-checkout-world";

vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("./qa-m22-w3b-c-checkout-world").then((world) =>
    world.sessionStoreInstanceModule(),
  ),
);
vi.mock("@/lib/server/payments/payment-intent-store-instance", () =>
  import("./qa-m22-w3b-c-checkout-world").then((world) => ({
    getPaymentIntentStore: world.doubles.getPaymentIntentStore,
  })),
);

const route = await import("@/app/api/payments/checkout/route");

const BODY_MAX_BYTES = 8 * 1024;
const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";

let world: CheckoutWorld;

beforeEach(async () => {
  world = await startCheckoutWorld();
});

afterEach(stopCheckoutWorld);

function checkout(body: unknown = PLAIN_BODY, asking: Asking = {}) {
  return route.POST(
    checkoutRequest(body, { cookie: world.client.cookie, ...asking }),
  );
}

function limiterSpy() {
  return vi.spyOn(getRateLimitStore(CONSUMER.id), "recordHits");
}

/** A plain body padded to exactly `bytes` bytes of UTF-8 with `filler`. */
function bodyOfBytes(bytes: number, filler = "x"): string {
  const empty = JSON.stringify({ ...PLAIN_BODY, padding: "" });
  const room = bytes - Buffer.byteLength(empty);
  const width = Buffer.byteLength(filler);
  const padding =
    filler.repeat(Math.floor(room / width)) + "x".repeat(room % width);
  return JSON.stringify({ ...PLAIN_BODY, padding });
}

function requestWithStream(stream: ReadableStream<Uint8Array>) {
  const request = checkoutRequest(PLAIN_BODY, { cookie: world.client.cookie });
  Object.defineProperty(request, "body", { value: stream });
  return request;
}

describe("a caller who may not buy (W3b-7, Q17)", () => {
  function expectRefused(response: Response, status: number) {
    expect(response.status).toBe(status);
    expect(world.create).not.toHaveBeenCalled();
    expect(world.lines()).toEqual([checkoutLine("refused")]);
  }

  it.each<[string, () => Promise<string>, number]>([
    [
      "a cookie no session was made for",
      () => Promise.resolve(cookieOfValue("A".repeat(43))),
      401,
    ],
    [
      "a malformed cookie",
      () => Promise.resolve(cookieOfValue("%00'; --")),
      401,
    ],
    [
      "a revoked session",
      async () => {
        const { cookie, tokenHash } = await seedSession(world.client.account);
        await currentAccountWorld().sessions.revoke(tokenHash);
        return cookie;
      },
      401,
    ],
    [
      "a session past its absolute lifetime",
      () => {
        vi.setSystemTime(NOON_UTC_MS + 31 * 86_400_000);
        return Promise.resolve(world.client.cookie);
      },
      401,
    ],
    [
      "a client made an operator since signing in",
      () => {
        currentAccountWorld().accounts.setRoleOf(
          world.client.account.id,
          "operator",
        );
        return Promise.resolve(world.client.cookie);
      },
      403,
    ],
  ])("refuses %s, uncounted", async (_name, cookieOf, status) => {
    const cookie = await cookieOf();
    const counted = limiterSpy();

    expectRefused(await checkout(PLAIN_BODY, { cookie }), status);

    expect(counted).not.toHaveBeenCalled();
  });

  it("judges the caller before the body: anonymous with no readable body is 401", async () => {
    const response = await route.POST(checkoutRequest("{not json"));

    expectRefused(response, 401);
  });
});

describe("an organization that cannot be served", () => {
  function expectNothingRead(counted: ReturnType<typeof limiterSpy>) {
    expect(counted).not.toHaveBeenCalled();
    expect(currentAccountWorld().calls).toEqual([]);
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
  }

  it("is an empty 503 for a suspended consumer organization, with nothing of the caller read", async () => {
    useOrganizationDirectory(
      new FakeOrganizationDirectory({
        organizations: [LEMNARIA, { ...CONSUMER, status: "suspended" }],
        domains: [{ host: CONSUMER_HOST, organizationId: CONSUMER.id }],
      }),
    );
    const counted = limiterSpy();
    const request = checkoutRequest(PLAIN_BODY, {
      cookie: world.client.cookie,
    });

    const response = await route.POST(request);

    expect(await wireOf(response)).toBe(
      JSON.stringify([503, [["cache-control", "no-store"]], ""]),
    );
    expect(request.bodyUsed).toBe(false);
    expectNothingRead(counted);
  });

  it("is the framework's 404 for a host nobody mapped", async () => {
    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom("nobody.example");
    const counted = limiterSpy();

    await expect(checkout()).rejects.toMatchObject({
      digest: NOT_FOUND_DIGEST,
    });

    expectNothingRead(counted);
  });
});

describe("the cross-site and media-type guard", () => {
  function expectStopped(response: Response, status: number) {
    expect(response.status).toBe(status);
    expect(currentAccountWorld().calls).toEqual([]);
    expect(world.create).not.toHaveBeenCalled();
    expect(world.lines()).toEqual([]);
  }

  it.each(["cross-site", "same-site", "none", "", "Same-Origin"])(
    "stops Sec-Fetch-Site %j",
    async (secFetchSite) => {
      expectStopped(await checkout(PLAIN_BODY, { secFetchSite }), 403);
    },
  );

  it.each([
    "https://evil.example",
    "null",
    "http://lemnaria.test",
    `${ORIGIN}.evil.example`,
    `${ORIGIN}:8443`,
  ])("stops Origin %s where there is no Sec-Fetch-Site", async (origin) => {
    expectStopped(
      await checkout(PLAIN_BODY, { secFetchSite: null, headers: { origin } }),
      403,
    );
  });

  it("lets its own Origin through where there is no Sec-Fetch-Site", async () => {
    const response = await checkout(PLAIN_BODY, {
      secFetchSite: null,
      headers: { origin: ORIGIN },
    });

    expect(response.status).toBe(201);
  });

  it.each<string | null>([
    null,
    "application/x-www-form-urlencoded",
    "multipart/form-data; boundary=x",
    "text/plain;application/json",
    "application/jsonx",
    "text/json",
  ])("stops the media type %j", async (contentType) => {
    expectStopped(await checkout(PLAIN_BODY, { contentType }), 415);
  });

  it("takes JSON in any case and with parameters", async () => {
    const response = await checkout(PLAIN_BODY, {
      contentType: "Application/JSON ; charset=utf-8",
    });

    expect(response.status).toBe(201);
  });
});

describe("the body's bound", () => {
  it.each(["x", "é", "\u{1F600}"])(
    "takes 8192 bytes of %s and stops 8193",
    async (filler) => {
      const atBound = bodyOfBytes(BODY_MAX_BYTES, filler);
      const past = bodyOfBytes(BODY_MAX_BYTES + 1, filler);

      expect(Buffer.byteLength(past)).toBe(BODY_MAX_BYTES + 1);
      expect((await checkout(atBound)).status).toBe(201);
      expect((await checkout(past)).status).toBe(413);
    },
  );

  it("stops a chunked body past the bound that declares no length", async () => {
    const chunk = new Uint8Array(1024).fill(0x20);
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        sent += 1;
        controller.enqueue(chunk);
      },
    });

    const response = await route.POST(requestWithStream(endless));

    expect(response.status).toBe(413);
    expect(sent).toBeLessThan(20);
    expect(currentAccountWorld().calls).toEqual([]);
  });

  it.each<[string, () => ReadableStream<Uint8Array>]>([
    [
      "breaks",
      () =>
        new ReadableStream<Uint8Array>({
          pull: (controller) => {
            controller.error(new Error("reset"));
          },
        }),
    ],
    [
      "is already locked",
      () => {
        const stream = new ReadableStream<Uint8Array>();
        stream.getReader();
        return stream;
      },
    ],
  ])("answers 400 to a stream that %s", async (_name, streamOf) => {
    const response = await route.POST(requestWithStream(streamOf()));

    expect(response.status).toBe(400);
    expect(currentAccountWorld().calls).toEqual([]);
  });

  it.each(["", "null", "0", '"placeholder-10"', "true"])(
    "answers 400 to the body %j",
    async (body) => {
      expect((await checkout(body)).status).toBe(400);
      expect(world.create).not.toHaveBeenCalled();
    },
  );
});

describe("the two members a client chooses", () => {
  it.each(PLACEHOLDER_CREDIT_PACKS)(
    "buys $id at the configured credits and money",
    async ({ id, credits, money }) => {
      await checkout({ packId: id, locale: "ro" });

      expect(world.create.mock.calls[0]?.[0]).toMatchObject({
        packId: id,
        credits,
        money,
      });
    },
  );

  it.each([
    '{"packId":"__proto__","locale":"ro"}',
    '{"packId":"constructor","locale":"ro"}',
    '{"packId":"placeholder-10","locale":"constructor"}',
    '{"packId":"placeholder-10","locale":"RO"}',
    '{"packId":"placeholder-10","locale":" ro"}',
    '{"packId":"placeholder-10","locale":"ro/../../x"}',
    '{"packId":"placeholder-10 ","locale":"ro"}',
    '{"__proto__":{"packId":"placeholder-10","locale":"ro"}}',
    '{"locale":"ro","__proto__":{"packId":"placeholder-10"}}',
  ])("answers 400 to %s", async (body) => {
    expect((await checkout(body)).status).toBe(400);
    expect(world.create).not.toHaveBeenCalled();
  });

  it("refuses every pack id and language that is not one of its own", async () => {
    const ids = PLACEHOLDER_CREDIT_PACKS.map(({ id }) => id);

    await fc.assert(
      fc.asyncProperty(
        fc.string({ maxLength: 40 }),
        fc.string({ maxLength: 12 }),
        async (packId, locale) => {
          fc.pre(!ids.includes(packId) && locale !== "ro" && locale !== "ru");
          const statuses = [
            (await checkout({ packId, locale: "ro" })).status,
            (await checkout({ ...PLAIN_BODY, locale })).status,
          ];
          expect(statuses).toEqual([400, 400]);
        },
      ),
    );
    expect(world.create).not.toHaveBeenCalled();
  });

  const NAMES = fc.oneof(
    fc.constantFrom(
      "credits",
      "money",
      "amountMinor",
      "currency",
      "accountId",
      "provider",
      "orderRef",
      "reference",
      "country",
      "returnUrl",
      "redirectUrl",
      "providerPaymentId",
      "organizationId",
      "status",
      "pack",
      "PackId",
      "__proto__",
    ),
    fc.string({ maxLength: 12 }),
  );

  it("makes the plain intent and return address whatever else the request holds", async () => {
    limiterSpy().mockResolvedValue([1]);

    await fc.assert(
      fc.asyncProperty(
        fc.dictionary(NAMES, fc.jsonValue({ maxDepth: 1 }), { maxKeys: 8 }),
        fc.stringMatching(/^[a-z0-9.-]{1,20}$/),
        async (extra, elsewhere) => {
          const body = JSON.stringify({ ...extra, ...PLAIN_BODY });
          fc.pre(Buffer.byteLength(body) <= BODY_MAX_BYTES);
          world.create.mockClear();

          const response = await checkout(body, {
            search: `?packId=placeholder-75&orderRef=${elsewhere}`,
            headers: {
              "x-forwarded-host": elsewhere,
              "x-vercel-ip-country": "MD",
              referer: `https://${elsewhere}/`,
              "x-account-id": elsewhere,
            },
          });

          const intent = world.create.mock.calls[0]?.[0];
          expect(intent).toEqual({
            accountId: world.client.account.id,
            orderRef: expect.stringMatching(/^[A-Za-z0-9_-]{21}$/) as string,
            provider: "mock",
            packId: "placeholder-10",
            credits: 10,
            money: { amountMinor: 500, currency: "USD" },
          });
          expect(intent?.orderRef).not.toBe(elsewhere);
          expect(await response.json()).toEqual({
            redirectUrl: `/ro/account/test-payment?order=${String(intent?.orderRef)}`,
          });
        },
      ),
    );
  });
});
