// M22 §13.4 W3b-5 and W3b-8 to W3b-10 and §13.9 for the mock's completion: the real route, session lookup, checkout
// and mock provider, over the fake account stores and the fake intent store. The fake is atomic by construction, so
// nothing here proves what the database does under two requests at once.
import { balanceOf } from "@lemnaria/configurator-domain";
import {
  generateOrderRef,
  type FakePaymentIntentStore,
} from "@lemnaria/persistence";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

import { InvalidPaymentConfigurationError } from "@/lib/server/payments/payment-configuration";

import {
  ACME_HOST,
  CONSUMER,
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
} from "../../../lib/server/payments/payment-callback-world";
import {
  accountRequest,
  captureConsole,
  currentAccountWorld,
  freshAccountWorld,
  wireOf,
} from "../../../support/account-world";
import {
  NOON_UTC_MS,
  signedInClient,
  signedInStaff,
  signedInUnconfirmedClient,
} from "../../../support/consumer-mint-world";
import {
  serveRequestsAsConsumerOrganization,
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

const doubles = vi.hoisted(() => ({
  getPaymentIntentStore: vi.fn(),
  configurationReads: 0,
  configurationFailure: undefined as Error | undefined,
}));

vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/payments/payment-intent-store-instance", () => ({
  getPaymentIntentStore: doubles.getPaymentIntentStore,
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

const route = await import("@/app/api/payments/mock/completion/route");
const checkoutRoute = await import("@/app/api/payments/checkout/route");
const unmatched = await import("@/app/api/[...unmatched]/route");
const { getPaymentConfiguration } = await import(
  "@/lib/server/payments/payment-gateway-instance"
);

const OTHER_METHODS = ["DELETE", "GET", "OPTIONS", "PATCH", "PUT"] as const;

let world: BillingWorld;
let store: FakePaymentIntentStore;
/** The store's own read, past the spy. */
let findInStore: FakePaymentIntentStore["findIntent"];
let find: MockInstance<FakePaymentIntentStore["findIntent"]>;
let settle: MockInstance<FakePaymentIntentStore["settleProviderEvent"]>;
let writes: readonly MockInstance[];
let client: Awaited<ReturnType<typeof signedInClient>>;
let lines: ReturnType<typeof captureConsole>;
let signingSecret: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON_UTC_MS);
  freshAccountWorld();
  serveRequestsAsConsumerOrganization();
  forgetThePaymentProcess();
  doubles.configurationReads = 0;
  doubles.configurationFailure = undefined;
  world = newBillingWorld();
  store = world.storeOf(CONSUMER.id);
  doubles.getPaymentIntentStore.mockReset().mockReturnValue(store);
  signingSecret = selectTheMock();
  client = await signedInClient();
  currentAccountWorld().calls.length = 0;
  lines = captureConsole();
  findInStore = store.findIntent.bind(store);
  find = vi.spyOn(store, "findIntent");
  settle = vi.spyOn(store, "settleProviderEvent");
  writes = [
    vi.spyOn(store, "createPendingIntent"),
    vi.spyOn(store, "attachProviderPaymentId"),
    vi.spyOn(store, "transition"),
    settle,
  ];
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

interface Asking {
  /** The session cookie; `null` for none. The client's own unless another is given. */
  readonly cookie?: string | null;
  readonly secFetchSite?: string;
  readonly contentType?: string;
}

function completionRequest(
  body: unknown,
  { cookie = client.cookie, secFetchSite, contentType }: Asking = {},
) {
  return accountRequest("/api/payments/mock/completion", {
    method: "POST",
    json: body,
    ...(cookie === null ? {} : { cookie }),
    ...(secFetchSite === undefined ? {} : { secFetchSite }),
    ...(contentType === undefined ? {} : { contentType }),
  });
}

function complete(
  order: unknown,
  result: unknown = "succeeded",
  asking?: Asking,
) {
  return route.POST(completionRequest({ order, result }, asking));
}

function mock() {
  const configuration = getPaymentConfiguration();
  if (configuration.kind !== "on") throw new Error("payments are off");
  return configuration.mock;
}

/** The client's own order, made by the checkout route itself. */
async function checkOut(): Promise<string> {
  const response = await checkoutRoute.POST(
    accountRequest("/api/payments/checkout", {
      method: "POST",
      json: { packId: "placeholder-10", locale: "ro" },
      cookie: client.cookie,
    }),
  );
  const { redirectUrl } = (await response.json()) as { redirectUrl: string };
  const order = new URL(redirectUrl, "https://base.test").searchParams.get(
    "order",
  );
  if (order === null) throw new Error("the checkout gave no order");
  find.mockClear();
  settle.mockClear();
  for (const write of writes) write.mockClear();
  currentAccountWorld().calls.length = 0;
  return order;
}

/** An intent of the client's own that the checkout would not leave behind. */
async function holdOwnIntent(
  changes: { provider?: string; hasPaymentId?: boolean } = {},
): Promise<string> {
  const { provider = "mock", hasPaymentId = true } = changes;
  const intent = {
    ...newIntent(),
    accountId: client.account.id,
    provider,
  };
  await store.createPendingIntent(intent);
  if (hasPaymentId) {
    await store.attachProviderPaymentId({
      orderRef: intent.orderRef,
      providerPaymentId: `mock_${intent.orderRef}`,
    });
  }
  for (const write of writes) write.mockClear();
  return intent.orderRef;
}

function ledger() {
  const account = { organizationId: CONSUMER.id, accountId: client.account.id };
  const entries = world.tables.entriesOf(account);
  return { entries, balance: balanceOf(entries) };
}

async function statusOfIntent(order: string) {
  return (await store.findIntent(order))?.status;
}

function completionLine(outcome: string) {
  return {
    organizationId: CONSUMER.id,
    event: "payment-completion",
    outcome,
  };
}

describe("a completion of the caller's own pending order", () => {
  it("grants the pack once and answers an empty 200 that nothing may store", async () => {
    const order = await checkOut();

    const response = await complete(order);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("");
    expect(await statusOfIntent(order)).toBe("succeeded");
    expect(ledger().entries).toHaveLength(1);
    expect(ledger().balance).toBe(10);
  });

  it("grants nothing when the buyer declines", async () => {
    const order = await checkOut();

    const response = await complete(order, "declined");

    expect(response.status).toBe(200);
    expect(await statusOfIntent(order)).toBe("declined");
    expect(ledger().entries).toEqual([]);
  });

  it("signs the stored payment, reference and money, whatever else the body names", async () => {
    const order = await checkOut();
    const held = await store.findIntent(order);
    const signed = vi.spyOn(mock(), "signCompletion");

    await route.POST(
      completionRequest({
        order,
        result: "succeeded",
        providerPaymentId: "mock_chosen",
        money: { amountMinor: 1, currency: "MDL" },
        orderRef: "A".repeat(21),
        accountId: "somebody-else-entirely",
        credits: 9999,
        provider: "stripe",
      }),
    );

    expect(signed).toHaveBeenCalledExactlyOnceWith(
      {
        providerPaymentId: held?.providerPaymentId,
        orderRef: order,
        money: held?.money,
      },
      "succeeded",
    );
    expect(ledger().balance).toBe(10);
  });

  it("handles the event in this process, asking nothing of its own host", async () => {
    const order = await checkOut();
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);

    await complete(order);

    expect(settle).toHaveBeenCalledTimes(1);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("works when the process that started the checkout is gone", async () => {
    const order = await checkOut();
    const started = mock();
    forgetThePaymentProcess();

    const response = await complete(order);

    expect(mock()).not.toBe(started);
    expect(response.status).toBe(200);
    expect(ledger().balance).toBe(10);
  });

  it("writes one line, with no reference, payment id, amount or account", async () => {
    const order = await checkOut();
    const held = await store.findIntent(order);
    const earlier = lines.accountLines().length;

    await complete(order);

    expect(lines.accountLines().slice(earlier)).toEqual([
      completionLine("succeeded"),
    ]);
    const written = lines.everything();
    for (const value of [
      order,
      held?.providerPaymentId ?? "mock_",
      "USD",
      client.account.id,
    ]) {
      expect(written).not.toContain(value);
    }
  });
});

describe("an order that is no longer pending", () => {
  async function expectNothingSent(order: string, result: string) {
    const signed = vi.spyOn(mock(), "signCompletion");
    const before = ledger().balance;
    settle.mockClear();

    const response = await complete(order, result);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
    expect(signed).not.toHaveBeenCalled();
    expect(settle).not.toHaveBeenCalled();
    expect(ledger().balance).toBe(before);
  }

  it.each([
    ["succeeded", "succeeded"],
    ["succeeded", "declined"],
    ["declined", "succeeded"],
    ["declined", "declined"],
  ])("answers 200 and sends nothing: %s, then %s", async (first, second) => {
    const order = await checkOut();
    await complete(order, first);

    await expectNothingSent(order, second);
  });

  it("answers 200 and sends nothing for an order nobody saw the end of", async () => {
    const order = await checkOut();
    await store.transition({ orderRef: order, to: "unknown" });

    await expectNothingSent(order, "succeeded");
  });

  it("answers 200 and sends nothing for a refunded order", async () => {
    const order = await checkOut();
    const held = await store.findIntent(order);
    if (held?.providerPaymentId === undefined) throw new Error("no payment");
    const { providerPaymentId } = held;
    const { verifier } = mock();
    await store.settleProviderEvent(
      verifier.verify(
        signedEvent(signingSecret, { ...held, providerPaymentId }, "refunded"),
      ),
    );

    await expectNothingSent(order, "succeeded");
  });
});

describe("a complete and a decline at once", () => {
  /** Holds the first two reads until both are made, so that both requests see the order pending. */
  function holdBothReads() {
    const seen: unknown[] = [];
    let release: () => void = () => undefined;
    const bothRead = new Promise<void>((resolve) => {
      release = resolve;
    });
    find.mockImplementation(async (orderRef) => {
      const intent = await findInStore(orderRef);
      if (seen.length >= 2) return intent;
      seen.push(intent?.status);
      if (seen.length === 2) release();
      await bothRead;
      return intent;
    });
    return seen;
  }

  it.each([
    ["succeeded", "declined", "succeeded", 10],
    ["declined", "succeeded", "declined", 0],
  ])(
    "answers both 200 and grants at most once: %s sent before %s",
    async (first, second, ending, balance) => {
      const order = await checkOut();
      const seen = holdBothReads();

      const responses = await Promise.all([
        complete(order, first),
        complete(order, second),
      ]);

      expect(seen).toEqual(["pending", "pending"]);
      expect(settle).toHaveBeenCalledTimes(2);
      expect(responses.map(({ status }) => status)).toEqual([200, 200]);
      expect(ledger().entries.length).toBeLessThanOrEqual(1);
      expect(ledger().balance).toBe(balance);
      expect(await statusOfIntent(order)).toBe(ending);
    },
  );
});

describe("a completion the event's handling does not accept (W3b-5)", () => {
  it("passes on the 503 of a store that throws, and grants nothing", async () => {
    const order = await checkOut();
    settle.mockRejectedValue(new Error("STORE-TEXT-CANARY"));
    const earlier = lines.accountLines().length;

    const response = await complete(order);

    expect(response.status).toBe(503);
    expect(await statusOfIntent(order)).toBe("pending");
    expect(lines.accountLines().slice(earlier)).toEqual([
      completionLine("unavailable"),
    ]);
    expect(lines.everything()).not.toContain("STORE-TEXT-CANARY");
  });

  it("passes on the 503 of a settlement that was rolled back", async () => {
    const order = await checkOut();
    settle.mockResolvedValue({ kind: "payment-id-taken" });

    expect((await complete(order)).status).toBe(503);
  });

  it("answers 503 when the order cannot be read, and sends nothing", async () => {
    const order = await checkOut();
    find.mockRejectedValue(new Error("STORE-TEXT-CANARY"));
    const signed = vi.spyOn(mock(), "signCompletion");

    const response = await complete(order);

    expect(response.status).toBe(503);
    expect(await response.text()).toBe('{"status":"unavailable"}');
    expect(signed).not.toHaveBeenCalled();
    expect(lines.everything()).not.toContain("STORE-TEXT-CANARY");
  });

  it("answers 503 when the session cannot be read, with no order read", async () => {
    const order = await checkOut();
    currentAccountWorld().failOn("sessions.findLive");

    expect((await complete(order)).status).toBe(503);
    expect(find).not.toHaveBeenCalled();
  });
});

describe("a result no hosted page can end in (§13.9)", () => {
  it.each<[string, Record<string, unknown>]>([
    ["refunded", { result: "refunded" }],
    ["pending", { result: "pending" }],
    ["unknown", { result: "unknown" }],
    ["another case", { result: "Succeeded" }],
    ["capitals", { result: "DECLINED" }],
    ["a trailing space", { result: "succeeded " }],
    ["a boolean", { result: true }],
    ["a list", { result: ["succeeded"] }],
    ["null", { result: null }],
    ["nothing", {}],
  ])("is a 400 with nothing read or signed: %s", async (_name, members) => {
    const order = await checkOut();
    const signed = vi.spyOn(mock(), "signCompletion");
    doubles.getPaymentIntentStore.mockClear();

    const response = await route.POST(completionRequest({ order, ...members }));

    expect(response.status).toBe(400);
    expect(await response.text()).toBe('{"status":"invalid-request"}');
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
    expect(currentAccountWorld().calls).toEqual([]);
    expect(signed).not.toHaveBeenCalled();
    expect(settle).not.toHaveBeenCalled();
  });

  it.each<[string, unknown]>([
    ["text that is not JSON", "{not json"],
    ["a list", [{ result: "succeeded" }]],
    ["null", "null"],
  ])("is a 400 for a body that is %s", async (_name, body) => {
    const response = await route.POST(completionRequest(body));

    expect(response.status).toBe(400);
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
  });
});

describe("an order that is not the caller's to complete (W3b-8)", () => {
  async function anothersOrder() {
    return (await holdPendingIntent(store)).orderRef;
  }

  async function anothersSettledOrder() {
    const order = await anothersOrder();
    await store.transition({ orderRef: order, to: "declined" });
    return order;
  }

  async function repeatedOrder() {
    const order = await holdOwnIntent();
    return [order, order];
  }

  it.each<[string, () => Promise<unknown>]>([
    ["another account's", anothersOrder],
    ["another account's, already settled", anothersSettledOrder],
    ["unknown", () => Promise.resolve(generateOrderRef())],
    ["malformed", () => Promise.resolve("../x")],
    ["holding a NUL", () => Promise.resolve("\u0000".repeat(21))],
    ["very long", () => Promise.resolve("a".repeat(4000))],
    ["a number", () => Promise.resolve(1)],
    ["repeated", repeatedOrder],
    ["missing", () => Promise.resolve(undefined)],
    ["another provider's", () => holdOwnIntent({ provider: "other" })],
    ["without a payment id", () => holdOwnIntent({ hasPaymentId: false })],
  ])("is one 404 for an order that is %s", async (_name, orderOf) => {
    const order = await orderOf();
    for (const write of writes) write.mockClear();
    const signed = vi.spyOn(mock(), "signCompletion");

    const response = await complete(order);

    expect(await wireOf(response)).toBe(await wireOf(unmatched.POST()));
    expect(lines.accountLines()).toEqual([completionLine("refused")]);
    expect(signed).not.toHaveBeenCalled();
    for (const write of writes) expect(write).not.toHaveBeenCalled();
    expect(ledger().entries).toEqual([]);
  });
});

describe("who may complete", () => {
  it.each<[string, () => Promise<string | null>, number]>([
    ["an anonymous caller", () => Promise.resolve(null), 401],
    ["an operator", async () => (await signedInStaff("operator")).cookie, 403],
    [
      "an administrator",
      async () => (await signedInStaff("administrator")).cookie,
      403,
    ],
    [
      "a client whose e-mail is not confirmed",
      async () => (await signedInUnconfirmedClient()).cookie,
      403,
    ],
  ])("refuses %s before any order is read", async (_name, cookieOf, status) => {
    const order = await checkOut();
    doubles.getPaymentIntentStore.mockClear();

    const response = await complete(order, "succeeded", {
      cookie: await cookieOf(),
    });

    expect(response.status).toBe(status);
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
    expect(ledger().entries).toEqual([]);
  });

  it.each<[string, Asking, number]>([
    ["a cross-site request", { secFetchSite: "cross-site" }, 403],
    ["a text body", { contentType: "text/plain" }, 415],
  ])("refuses %s before the session is read", async (_name, asking, status) => {
    const response = await complete(generateOrderRef(), "succeeded", asking);

    expect(response.status).toBe(status);
    expect(currentAccountWorld().calls).toEqual([]);
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
  });
});

describe("the route while it is off, absent or refused (W3b-10)", () => {
  const CALLERS: readonly (readonly [string, Record<string, string>])[] = [
    ["an anonymous caller", {}],
    ["a client", { cookie: "client" }],
    ["a cross-site request", { "sec-fetch-site": "cross-site" }],
  ];

  async function answersOfEveryCaller() {
    const answers: string[] = [];
    for (const [, headers] of CALLERS) {
      const request = completionRequest(
        { order: generateOrderRef(), result: "succeeded" },
        { cookie: null },
      );
      for (const [name, value] of Object.entries(headers)) {
        request.headers.set(name, value === "client" ? client.cookie : value);
      }
      answers.push(await wireOf(await route.POST(request)));
      expect(request.bodyUsed).toBe(false);
    }
    expect(currentAccountWorld().calls).toEqual([]);
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
    return answers;
  }

  async function expectAbsent() {
    const absent = await wireOf(unmatched.POST());
    expect(await answersOfEveryCaller()).toEqual(CALLERS.map(() => absent));
  }

  it("is the unmatched 404 with payments off", async () => {
    vi.stubEnv("PAYMENT_PROVIDER", undefined);

    await expectAbsent();
  });

  it.each(["test", "production"])(
    "is the unmatched 404 in a manufacturer with VERCEL_ENV %s, unread",
    async (deployment) => {
      if (deployment === "production") vi.stubEnv("VERCEL_ENV", deployment);
      useOrganizationDirectory(directoryWithFallback());
      serveRequestsFrom(ACME_HOST);

      await expectAbsent();
      expect(doubles.configurationReads).toBe(0);
    },
  );

  it.each<[string, () => void]>([
    ["refuses the mock", () => vi.stubEnv("VERCEL_ENV", "production")],
    [
      "has no signing secret",
      () => vi.stubEnv("MOCK_PAYMENT_SIGNING_SECRET", undefined),
    ],
    [
      "holds an invalid offer",
      () => {
        doubles.configurationFailure = new InvalidPaymentConfigurationError([]);
      },
    ],
  ])(
    "is an empty 503 in a consumer organization that %s",
    async (_name, arrange) => {
      arrange();

      const unavailable = JSON.stringify([
        503,
        [["cache-control", "no-store"]],
        "",
      ]);
      expect(await answersOfEveryCaller()).toEqual(
        CALLERS.map(() => unavailable),
      );
    },
  );

  it.each(OTHER_METHODS)(
    "answers %s with the unmatched handler itself",
    (method) => {
      expect(route[method]).toBe(unmatched[method]);
    },
  );
});
