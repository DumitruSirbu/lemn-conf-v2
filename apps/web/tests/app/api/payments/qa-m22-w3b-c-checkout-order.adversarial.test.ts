// QA, M22 W3b-C: the order of the steps after the body, each step failing, what a line or an answer may hold and the
// provider's and the store's real refusals (plan D21, D28, D30, W3b-6, W3b-13).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InvalidPaymentConfigurationError } from "@/lib/server/payments/payment-configuration";
import type { PaymentsOn } from "@/lib/server/payments/payment-gateway-instance";
import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";
import { DIGEST_SECRET_VARIABLE } from "@/lib/server/digest/digest-secret";

import { CONSUMER } from "../../../lib/server/organization/directory-for-tests";
import { forgetThePaymentProcess } from "../../../lib/server/payments/payment-callback-world";
import {
  currentAccountWorld,
  seedSession,
  wireOf,
} from "../../../support/account-world";
import {
  NOON_UTC_MS,
  signedInClient,
} from "../../../support/consumer-mint-world";

import {
  CHECKOUTS_AN_HOUR,
  PLAIN_BODY,
  checkoutLine,
  checkoutRequest,
  doubles,
  startCheckoutWorld,
  stopCheckoutWorld,
  type Asking,
  type CheckoutWorld,
} from "./qa-m22-w3b-c-checkout-world";

const orderRefs = vi.hoisted(() => ({
  /** Set, it is what `generateOrderRef` answers, in turn. */
  planted: [] as string[],
  drawn: [] as string[],
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@lemnaria/persistence")>();
  return {
    ...original,
    generateOrderRef: () => {
      const drawn = orderRefs.planted.shift() ?? original.generateOrderRef();
      orderRefs.drawn.push(drawn);
      return drawn;
    },
  };
});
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
// Inline: the shared world imports the mocked module, so a factory that loaded it would never resolve.
const configured = vi.hoisted(() => ({
  rewire: undefined as ((on: PaymentsOn) => PaymentsOn) | undefined,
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
        const configuration = actual.getPaymentConfiguration();
        return configuration.kind === "on" && configured.rewire
          ? configured.rewire(configuration)
          : configuration;
      },
    };
  },
);

const route = await import("@/app/api/payments/checkout/route");
const { getPaymentConfiguration } = await import(
  "@/lib/server/payments/payment-gateway-instance"
);

let world: CheckoutWorld;

beforeEach(async () => {
  orderRefs.planted.length = 0;
  orderRefs.drawn.length = 0;
  configured.rewire = undefined;
  world = await startCheckoutWorld();
});

afterEach(stopCheckoutWorld);

function checkout(body: unknown = PLAIN_BODY, asking: Asking = {}) {
  return route.POST(
    checkoutRequest(body, { cookie: world.client.cookie, ...asking }),
  );
}

function mockGateway() {
  const configuration = getPaymentConfiguration();
  if (configuration.kind !== "on") throw new Error("payments are off");
  return configuration.mock.gateway;
}

function limiter() {
  return getRateLimitStore(CONSUMER.id);
}

/** The steps past the body, in the order D21 names them, as they are asked. */
function traceSteps(): string[] {
  const trace: string[] = [];
  const gateway = mockGateway();
  const start = gateway.startCheckout.bind(gateway);
  const record = limiter().recordHits.bind(limiter());
  currentAccountWorld().intercept("sessions.findLive", (real) => {
    trace.push("session");
    return real();
  });
  vi.spyOn(limiter(), "recordHits").mockImplementation((buckets) => {
    trace.push("limiter");
    return record(buckets);
  });
  vi.spyOn(gateway, "startCheckout").mockImplementation((request) => {
    trace.push("provider");
    return start(request);
  });
  world.create.mockImplementation((request) => {
    trace.push("create");
    return world.createInStore(request);
  });
  world.attach.mockImplementation((request) => {
    trace.push("attach");
    return world.attachInStore(request);
  });
  return trace;
}

const STEPS = ["session", "limiter", "create", "provider", "attach"] as const;

type StepName = (typeof STEPS)[number];

/** What an error of a driver or a provider could quote. */
function leakyError(): Error {
  const quoted = [
    "ERROR-CANARY",
    world.signingSecret,
    world.client.account.id,
    world.client.account.email,
    world.client.cookie,
    "mock_QUOTED-PAYMENT-ID",
    "amount_minor=500 USD",
  ].join(" ");
  return new Error(quoted, { cause: new Error(`cause ${quoted}`) });
}

function secretsOfTheCheckout(): string[] {
  return [
    "ERROR-CANARY",
    "mock_",
    "USD",
    "amount",
    "placeholder-10",
    world.signingSecret,
    world.client.account.id,
    world.client.account.email,
    world.client.cookie,
    ...orderRefs.drawn,
  ];
}

const FAILING: Readonly<Record<StepName, (trace: string[]) => void>> = {
  session: (trace) => {
    currentAccountWorld().intercept("sessions.findLive", () => {
      trace.push("session");
      return Promise.reject(leakyError());
    });
  },
  limiter: (trace) => {
    vi.spyOn(limiter(), "recordHits").mockImplementation(() => {
      trace.push("limiter");
      return Promise.reject(leakyError());
    });
  },
  create: (trace) => {
    world.create.mockImplementation(() => {
      trace.push("create");
      return Promise.reject(leakyError());
    });
  },
  provider: (trace) => {
    vi.spyOn(mockGateway(), "startCheckout").mockImplementation(() => {
      trace.push("provider");
      throw leakyError();
    });
  },
  attach: (trace) => {
    world.attach.mockImplementation(() => {
      trace.push("attach");
      return Promise.reject(leakyError());
    });
  },
};

describe("the order of a checkout (D21)", () => {
  it("is session, limiter, create, provider, attach, and then the address", async () => {
    const trace = traceSteps();

    const response = await checkout();

    expect(response.status).toBe(201);
    expect(trace).toEqual([...STEPS]);
  });

  it.each(STEPS)(
    "stops at the %s step when it fails: 503, no later step, one line that quotes nothing",
    async (failing) => {
      const trace = traceSteps();
      FAILING[failing](trace);

      const response = await checkout();

      expect(response.status).toBe(503);
      expect(await response.clone().text()).toBe('{"status":"unavailable"}');
      expect(trace).toEqual(STEPS.slice(0, STEPS.indexOf(failing) + 1));
      expect(world.lines()).toEqual([checkoutLine("unavailable")]);
      const answered = `${await wireOf(response)}\n${world.printed()}`;
      for (const secret of secretsOfTheCheckout()) {
        expect(answered).not.toContain(secret);
      }
    },
  );

  it("asks the consumer organization's session and intent stores, and no other", async () => {
    await checkout();

    expect(doubles.sessionOrganizations).not.toHaveLength(0);
    expect(new Set(doubles.sessionOrganizations)).toEqual(
      new Set([CONSUMER.id]),
    );
    expect(doubles.getPaymentIntentStore.mock.calls).toEqual([[CONSUMER.id]]);
  });

  it("answers the limit, not the routing failure, to an account past its limit (limiter before routing)", async () => {
    for (let sent = 0; sent < CHECKOUTS_AN_HOUR; sent += 1) await checkout();
    configured.rewire = (on) => ({
      ...on,
      routing: { ...on.routing, table: [] },
    });

    expect((await checkout()).status).toBe(429);
  });
});

describe("the limiter fails closed (D30)", () => {
  function expectNothingMade(response: Response) {
    expect(response.status).toBe(503);
    expect(world.create).not.toHaveBeenCalled();
    expect(world.lines()).toEqual([checkoutLine("unavailable")]);
  }

  it.each<[string, unknown]>([
    ["no count", []],
    ["a count of nought", [0]],
    ["a negative count", [-1]],
    ["a fraction", [1.5]],
    ["not a number", [Number.NaN]],
    ["a count as text", ["1"]],
    ["nothing at all", undefined],
  ])("when the store answers %s", async (_name, counts) => {
    vi.spyOn(limiter(), "recordHits").mockResolvedValue(counts as number[]);

    expectNothingMade(await checkout());
  });

  it("when the digest secret is not usable", async () => {
    vi.stubEnv(DIGEST_SECRET_VARIABLE, undefined);

    expectNothingMade(await checkout());
  });

  it("when the store never answers", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(NOON_UTC_MS);
    const asked = vi
      .spyOn(limiter(), "recordHits")
      .mockReturnValue(new Promise<number[]>(() => undefined));

    const pending = checkout();
    await vi.waitFor(() => {
      expect(asked).toHaveBeenCalled();
    });
    await vi.advanceTimersByTimeAsync(3000);

    expectNothingMade(await pending);
  });
});

describe("the limit (D30): ten an hour for an account, whatever else differs", () => {
  async function exhaust() {
    for (let sent = 0; sent < CHECKOUTS_AN_HOUR; sent += 1) {
      expect((await checkout()).status).toBe(201);
    }
  }

  it("lets exactly ten of 25 simultaneous checkouts through", async () => {
    const answers = await Promise.all(
      Array.from({ length: 25 }, () => checkout()),
    );
    const statuses = answers.map(({ status }) => status);

    expect(statuses.filter((status) => status === 201)).toHaveLength(10);
    expect(statuses.filter((status) => status === 429)).toHaveLength(15);
    expect(world.create).toHaveBeenCalledTimes(CHECKOUTS_AN_HOUR);
  });

  it("is shared by a second session, another network, another pack and another language", async () => {
    await exhaust();
    const second = await seedSession(world.client.account);

    const answer = await checkout(
      { packId: "placeholder-75", locale: "ru" },
      {
        cookie: second.cookie,
        headers: {
          "x-forwarded-for": "203.0.113.9",
          "x-vercel-forwarded-for": "203.0.113.9",
        },
      },
    );

    expect(answer.status).toBe(429);
    expect(world.create).toHaveBeenCalledTimes(CHECKOUTS_AN_HOUR);
  });

  it("is not spent by another account's or a refused caller's requests", async () => {
    const other = await signedInClient("other@example.test");
    for (let sent = 0; sent < CHECKOUTS_AN_HOUR; sent += 1) {
      await checkout(PLAIN_BODY, { cookie: other.cookie });
      await route.POST(checkoutRequest(PLAIN_BODY));
    }

    await exhaust();
  });

  it("tells the seconds left of the clock hour, and opens at its turn", async () => {
    await exhaust();
    for (const elapsed of [0, 1, 1_799, 3_598, 3_599]) {
      vi.setSystemTime(NOON_UTC_MS + elapsed * 1000);

      const refused = await checkout();

      expect(refused.status).toBe(429);
      expect(refused.headers.get("retry-after")).toBe(String(3600 - elapsed));
      expect(refused.headers.get("cache-control")).toBe("private, no-store");
      expect(await refused.text()).toBe('{"status":"rate-limited"}');
    }
    vi.setSystemTime(NOON_UTC_MS + 3_600_000);

    expect((await checkout()).status).toBe(201);
  });
});

describe("the provider's and the store's own refusals", () => {
  async function expectNoAddress(response: Response) {
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('{"status":"unavailable"}');
  }

  it.each(["", "bad id!", "x".repeat(151)])(
    "gives no address for the provider's payment id %j",
    async (providerPaymentId) => {
      vi.spyOn(mockGateway(), "startCheckout").mockResolvedValue({
        providerPaymentId,
        redirectUrl: "/ro/account/test-payment?order=x",
      });

      await expectNoAddress(await checkout());
    },
  );

  it("gives no address for a payment id another intent holds", async () => {
    vi.spyOn(mockGateway(), "startCheckout").mockResolvedValue({
      providerPaymentId: "mock_the-same",
      redirectUrl: "/ro/account/test-payment?order=x",
    });
    expect((await checkout()).status).toBe(201);

    await expectNoAddress(await checkout());
  });

  it("goes on when the store re-sent an attach whose reply was lost", async () => {
    world.attach.mockImplementation(async (attachment) => {
      await world.attachInStore(attachment);
      return world.attachInStore(attachment);
    });

    expect((await checkout()).status).toBe(201);
  });

  it("stores the intent under the reference generateOrderRef drew", async () => {
    await checkout();

    expect(orderRefs.drawn).toHaveLength(1);
    expect(world.create.mock.calls[0]?.[0].orderRef).toBe(orderRefs.drawn[0]);
  });

  // Not reachable with a random reference: what stands behind the create's `existing` answer if it ever were.
  it("gives one account no second address under a reference drawn twice", async () => {
    const reference = "R".repeat(21);
    orderRefs.planted.push(reference, reference);
    expect((await checkout()).status).toBe(201);
    const held = await world.store.findIntent(reference);

    await expectNoAddress(await checkout());

    await expect(world.store.findIntent(reference)).resolves.toEqual(held);
  });

  it("never asks the provider when another account holds the reference", async () => {
    const reference = "R".repeat(21);
    orderRefs.planted.push(reference, reference);
    await checkout();
    const other = await signedInClient("other@example.test");
    const started = vi.spyOn(mockGateway(), "startCheckout");

    await expectNoAddress(await checkout(PLAIN_BODY, { cookie: other.cookie }));

    expect(started).not.toHaveBeenCalled();
  });
});

describe("no amount, currency or id reaches an answer or a line (D28, W3b-13)", () => {
  const AMOUNT = 987_654_321;
  const CANARY_PACK = {
    id: "canary-pack",
    credits: 7,
    money: { amountMinor: AMOUNT, currency: "XTS" },
  };
  const CANARY_BODY = { packId: "canary-pack", locale: "ro" };

  function forbidden(): string[] {
    return [
      "987654321",
      "9876543",
      "XTS",
      "amountMinor",
      "currency",
      "canary-pack",
      "mock_",
      world.signingSecret,
      world.client.account.id,
      world.client.account.email,
      world.client.cookie,
      ...orderRefs.drawn,
    ];
  }

  beforeEach(() => {
    configured.rewire = (on) => ({ ...on, packs: [CANARY_PACK] });
  });

  it("holds the reference in the address alone when the checkout opens", async () => {
    const response = await checkout(CANARY_BODY);
    const [intent] = world.create.mock.calls[0] ?? [];
    const answer = (await response.clone().json()) as { redirectUrl: string };

    expect(intent).toMatchObject({ credits: 7, money: CANARY_PACK.money });
    expect(answer).toEqual({
      redirectUrl: `/ro/account/test-payment?order=${String(intent?.orderRef)}`,
    });
    expect(world.lines()).toEqual([checkoutLine("succeeded")]);
    const elsewhere = [...response.headers].join() + world.printed();
    for (const value of forbidden()) expect(elsewhere).not.toContain(value);
  });

  it("holds none of them in a 400, a 429 or a 503", async () => {
    const answers = [
      await checkout({ ...CANARY_BODY, locale: "en" }),
      ...(await Promise.all(
        Array.from({ length: CHECKOUTS_AN_HOUR + 1 }, () =>
          checkout(CANARY_BODY),
        ),
      )),
    ].filter(({ status }) => status !== 201);
    world.attach.mockResolvedValue({ kind: "payment-id-taken" });
    const other = await signedInClient("other@example.test");
    answers.push(await checkout(CANARY_BODY, { cookie: other.cookie }));

    expect(answers.map(({ status }) => status)).toEqual([400, 429, 503]);
    const wires = await Promise.all(answers.map(wireOf));
    const answered = wires.join() + world.printed();
    for (const value of forbidden()) expect(answered).not.toContain(value);
  });
});

// W3b-10 on this route: each error name writes its line once for the life of the process, so each is asked for by one
// test of this file alone.
describe("a configuration that cannot be used (W3b-10)", () => {
  function unavailableLine(error: string): unknown[] {
    const line = { organizationId: CONSUMER.id, error };
    return ["[payments]", { ...line, event: "payments-unavailable" }];
  }

  async function expectUnavailableWithNothingRead(times: number) {
    const counted = vi.spyOn(limiter(), "recordHits");
    for (let sent = 0; sent < times; sent += 1) {
      const request = checkoutRequest(PLAIN_BODY, {
        cookie: world.client.cookie,
      });

      const response = await route.POST(request);

      expect(await wireOf(response)).toBe(
        JSON.stringify([503, [["cache-control", "no-store"]], ""]),
      );
      expect(request.bodyUsed).toBe(false);
    }
    expect(counted).not.toHaveBeenCalled();
    expect(currentAccountWorld().calls).toEqual([]);
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
  }

  it("is an empty 503 for a missing or unusable signing secret, one line that holds no value", async () => {
    const canary = "SECRET-CANARY-not-hexadecimal";

    for (const secret of [undefined, canary]) {
      forgetThePaymentProcess();
      vi.stubEnv("MOCK_PAYMENT_SIGNING_SECRET", secret);
      await expectUnavailableWithNothingRead(3);
    }

    expect(world.lines()).toEqual([
      unavailableLine("MockSigningSecretUnavailableError"),
    ]);
    expect(world.printed()).not.toContain(canary);
  });

  it("is an empty 503 for an invalid offer, one line", async () => {
    configured.rewire = () => {
      throw new InvalidPaymentConfigurationError([{ code: "INVALID_TABLE" }]);
    };

    await expectUnavailableWithNothingRead(3);

    expect(world.lines()).toEqual([
      unavailableLine("InvalidPaymentConfigurationError"),
    ]);
  });
});
