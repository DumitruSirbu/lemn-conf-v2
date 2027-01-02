// M22 §13.4 W3b-6, W3b-7 and W3b-10 and §13.2 D30 for the checkout: the real route, session lookup, limiter and mock
// provider, over the fake account stores and the fake intent store.
import type { PaymentRouting } from "@lemnaria/configurator-domain";
import type {
  AttachOutcome,
  CreateIntentOutcome,
  FakePaymentIntentStore,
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

import type { PaymentsOn } from "@/lib/server/payments/payment-gateway-instance";
import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";

import {
  ACME,
  ACME_HOST,
  CONSUMER,
  directoryWithFallback,
} from "../../../lib/server/organization/directory-for-tests";
import {
  forgetThePaymentProcess,
  newBillingWorld,
  selectTheMock,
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
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  seedSettings,
} from "../../../support/organization-settings-world";
import {
  serveRequestsAsConsumerOrganization,
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

const doubles = vi.hoisted(() => ({
  getPaymentIntentStore: vi.fn(),
  configurationReads: 0,
  rewire: undefined as ((on: PaymentsOn) => PaymentsOn) | undefined,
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
        const configuration = actual.getPaymentConfiguration();
        return configuration.kind === "on" && doubles.rewire
          ? doubles.rewire(configuration)
          : configuration;
      },
    };
  },
);

const route = await import("@/app/api/payments/checkout/route");
const unmatched = await import("@/app/api/[...unmatched]/route");
const { getPaymentConfiguration } = await import(
  "@/lib/server/payments/payment-gateway-instance"
);

const PLAIN_BODY = { packId: "placeholder-10", locale: "ro" };
const CHECKOUTS_AN_HOUR = 10;
const POLICY_NAME = "payment-checkout-by-account-per-60-utc-minutes";
const OTHER_METHODS = ["DELETE", "GET", "OPTIONS", "PATCH", "PUT"] as const;

let store: FakePaymentIntentStore;
/** The store's own create, past the spy. */
let createInStore: FakePaymentIntentStore["createPendingIntent"];
let create: MockInstance<FakePaymentIntentStore["createPendingIntent"]>;
let attach: MockInstance<FakePaymentIntentStore["attachProviderPaymentId"]>;
let client: Awaited<ReturnType<typeof signedInClient>>;
let lines: ReturnType<typeof captureConsole>;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON_UTC_MS);
  freshAccountWorld();
  serveRequestsAsConsumerOrganization();
  forgetThePaymentProcess();
  doubles.configurationReads = 0;
  doubles.rewire = undefined;
  store = newBillingWorld().storeOf(CONSUMER.id);
  doubles.getPaymentIntentStore.mockReset().mockReturnValue(store);
  createInStore = store.createPendingIntent.bind(store);
  create = vi.spyOn(store, "createPendingIntent");
  attach = vi.spyOn(store, "attachProviderPaymentId");
  selectTheMock();
  client = await signedInClient();
  currentAccountWorld().calls.length = 0;
  lines = captureConsole();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

interface Asking {
  /** The session cookie; `null` for none. The client's own unless another is given. */
  readonly cookie?: string | null;
  readonly secFetchSite?: string;
  readonly contentType?: string;
}

function checkoutRequest(
  body: unknown,
  { cookie = client.cookie, secFetchSite, contentType }: Asking = {},
) {
  return accountRequest("/api/payments/checkout", {
    method: "POST",
    json: body,
    ...(cookie === null ? {} : { cookie }),
    ...(secFetchSite === undefined ? {} : { secFetchSite }),
    ...(contentType === undefined ? {} : { contentType }),
  });
}

function checkout(body: unknown = PLAIN_BODY, asking?: Asking) {
  return route.POST(checkoutRequest(body, asking));
}

function mockGateway() {
  const configuration = getPaymentConfiguration();
  if (configuration.kind !== "on") throw new Error("payments are off");
  return configuration.mock.gateway;
}

function createdIntents() {
  return create.mock.calls.map(([made]) => made);
}

function onlyCreatedIntent() {
  const [intent, ...others] = createdIntents();
  if (intent === undefined || others.length > 0) {
    throw new Error("expected exactly one intent");
  }
  return intent;
}

describe("a checkout that opens", () => {
  it("answers 201 with the address and nothing else, over a pending intent that holds the payment id", async () => {
    const response = await checkout();
    const intent = onlyCreatedIntent();

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      redirectUrl: `/ro/account/test-payment?order=${intent.orderRef}`,
    });
    expect(intent).toEqual({
      accountId: client.account.id,
      orderRef: expect.stringMatching(/^[A-Za-z0-9_-]{21}$/) as string,
      provider: "mock",
      packId: "placeholder-10",
      credits: 10,
      money: { amountMinor: 500, currency: "USD" },
    });
    await expect(store.findIntent(intent.orderRef)).resolves.toMatchObject({
      status: "pending",
      providerPaymentId: expect.stringMatching(/^mock_/) as string,
    });
  });

  it("hands the provider the intent's own reference, money and the return page in the language asked", async () => {
    const started = vi.spyOn(mockGateway(), "startCheckout");

    await checkout({ ...PLAIN_BODY, locale: "ru" });
    const { orderRef, money } = onlyCreatedIntent();

    expect(started).toHaveBeenCalledExactlyOnceWith({
      orderRef,
      money,
      returnUrl: `/ru/account/credits?order=${orderRef}`,
    });
  });

  it("stores the intent, pending, before the provider is asked", async () => {
    const gateway = mockGateway();
    const start = gateway.startCheckout.bind(gateway);
    const found: unknown[] = [];
    vi.spyOn(gateway, "startCheckout").mockImplementation(async (request) => {
      found.push(await store.findIntent(request.orderRef));
      return start(request);
    });

    await checkout();

    expect(found).toEqual([expect.objectContaining({ status: "pending" })]);
  });

  it("writes one line, with no payment id, reference, amount or account", async () => {
    await checkout();
    const intent = onlyCreatedIntent();

    expect(lines.accountLines()).toEqual([
      {
        organizationId: CONSUMER.id,
        event: "payment-checkout",
        outcome: "succeeded",
      },
    ]);
    const written = lines.everything();
    for (const value of [intent.orderRef, "mock_", "USD", client.account.id]) {
      expect(written).not.toContain(value);
    }
  });

  it("goes on when the store re-sent a create whose reply was lost", async () => {
    create.mockImplementation(async (request) => {
      await createInStore(request);
      return createInStore(request);
    });

    const response = await checkout();

    expect(response.status).toBe(201);
    await expect(create.mock.results[0]?.value).resolves.toMatchObject({
      kind: "existing",
    });
  });

  it("makes two intents and two addresses for two clicks", async () => {
    await checkout();
    await checkout();

    const references = createdIntents().map(({ orderRef }) => orderRef);
    expect(new Set(references).size).toBe(2);
  });
});

describe("a checkout that cannot be opened (W3b-6)", () => {
  async function expectNoAddress(response: Response) {
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('{"status":"unavailable"}');
  }

  async function expectPendingIntent() {
    const { orderRef } = onlyCreatedIntent();
    await expect(store.findIntent(orderRef)).resolves.toMatchObject({
      status: "pending",
    });
  }

  it("answers 503 and keeps the pending intent when the provider throws", async () => {
    vi.spyOn(mockGateway(), "startCheckout").mockRejectedValue(
      new Error("PROVIDER-TEXT-CANARY"),
    );

    await expectNoAddress(await checkout());

    await expectPendingIntent();
    expect(attach).not.toHaveBeenCalled();
    expect(lines.everything()).not.toContain("PROVIDER-TEXT-CANARY");
  });

  it.each<AttachOutcome["kind"]>([
    "no-intent",
    "payment-id-mismatch",
    "payment-id-taken",
    "invalid-payment-id",
  ])("answers 503 with no address when the attach answers %s", async (kind) => {
    attach.mockResolvedValue({ kind });

    await expectNoAddress(await checkout());

    await expectPendingIntent();
    expect(lines.accountLines()).toEqual([
      {
        organizationId: CONSUMER.id,
        event: "payment-checkout",
        outcome: "unavailable",
      },
    ]);
  });

  it("answers 503 with no address when the attach throws", async () => {
    attach.mockRejectedValue(new Error("lost"));

    await expectNoAddress(await checkout());

    await expectPendingIntent();
  });

  it.each<[string, CreateIntentOutcome | Error]>([
    ["throws", new Error("lost")],
    ["finds the reference taken", { kind: "order-ref-conflict" }],
  ])("never reaches the provider when the create %s", async (_name, answer) => {
    const started = vi.spyOn(mockGateway(), "startCheckout");
    if (answer instanceof Error) create.mockRejectedValue(answer);
    else create.mockResolvedValue(answer);

    await expectNoAddress(await checkout());

    expect(started).not.toHaveBeenCalled();
  });

  it("answers 503 and stores nothing when no route takes the payment", async () => {
    doubles.rewire = (on) => ({
      ...on,
      routing: { ...on.routing, table: [] },
    });

    await expectNoAddress(await checkout());

    expect(create).not.toHaveBeenCalled();
  });

  it("answers 503 and stores nothing when the session cannot be read", async () => {
    currentAccountWorld().failOn("sessions.findLive");

    await expectNoAddress(await checkout());

    expect(create).not.toHaveBeenCalled();
  });
});

describe("why a checkout was not opened", () => {
  function paymentLines(): unknown[] {
    const written = JSON.parse(lines.everything()) as unknown[][];
    return written
      .filter(([label]) => label === "[payments]")
      .map(([, line]) => line);
  }

  function notOpened(reason: string) {
    return {
      organizationId: CONSUMER.id,
      event: "payment-checkout-not-opened",
      reason,
    };
  }

  it("writes a taken payment id and a routing failure as different lines, with no id", async () => {
    attach.mockResolvedValue({ kind: "payment-id-taken" });
    await checkout();
    const { orderRef } = onlyCreatedIntent();

    doubles.rewire = (on) => ({
      ...on,
      routing: { ...on.routing, table: [] },
    });
    await checkout();

    expect(paymentLines()).toEqual([
      notOpened("payment-id-taken"),
      notOpened("NO_ROUTE"),
    ]);
    const written = lines.everything();
    for (const id of [orderRef, "mock_", client.account.id]) {
      expect(written).not.toContain(id);
    }
  });

  it("writes none for a checkout that opens", async () => {
    await checkout();

    expect(paymentLines()).toEqual([]);
  });
});

describe("what a client cannot choose (W3b-7)", () => {
  it("makes the same intent whatever else the body names", async () => {
    await checkout();
    await checkout({
      ...PLAIN_BODY,
      credits: 9999,
      money: { amountMinor: 1, currency: "MDL" },
      amountMinor: 1,
      accountId: "somebody-else-entirely",
      provider: "stripe",
      orderRef: "A".repeat(21),
      country: "MD",
      returnUrl: "https://elsewhere.example/",
    });

    const [plain, stuffed] = createdIntents();
    expect({ ...stuffed, orderRef: "" }).toEqual({ ...plain, orderRef: "" });
    expect(stuffed?.orderRef).not.toBe("A".repeat(21));
  });

  it("takes the any-country row, though an exact row for MD is there", async () => {
    doubles.rewire = (on): PaymentsOn => {
      const other = { ...on.mock.gateway, provider: "other" };
      const routing: PaymentRouting = {
        table: [
          { line: "consumer-credits", country: "MD", provider: "other" },
          ...on.routing.table,
        ],
        adapters: [other, ...on.routing.adapters],
      };
      return { ...on, routing };
    };

    await checkout({ ...PLAIN_BODY, country: "MD" });

    expect(onlyCreatedIntent().provider).toBe("mock");
  });

  async function expectRefusedWithNothingMade(response: Response) {
    expect(response.status).toBe(400);
    expect(await response.text()).toBe('{"status":"invalid-request"}');
    expect(create).not.toHaveBeenCalled();
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
  }

  it.each<[string, unknown]>([
    ["an unknown pack", { ...PLAIN_BODY, packId: "placeholder-11" }],
    ["a pack id in other case", { ...PLAIN_BODY, packId: "Placeholder-10" }],
    ["a pack id that is not text", { ...PLAIN_BODY, packId: 10 }],
    ["no pack", { locale: "ro" }],
    ["no language", { packId: "placeholder-10" }],
    ["a language the platform does not serve", { ...PLAIN_BODY, locale: "en" }],
    ["a language that is not text", { ...PLAIN_BODY, locale: ["ro"] }],
    ["text that is not JSON", "{not json"],
    ["a list", [PLAIN_BODY]],
  ])("answers 400 to %s", async (_name, body) => {
    await expectRefusedWithNothingMade(await checkout(body));
  });

  it("enforces no offer while the settings cannot be read, and still only the platform's languages", async () => {
    const settings = probeSettingsStore(CONSUMER.id, () =>
      Promise.reject(new Error("settings are down")),
    );

    const unoffered = await checkout({ ...PLAIN_BODY, locale: "ru" });
    const unserved = await checkout({ ...PLAIN_BODY, locale: "en" });

    expect(settings.reads()).toBeGreaterThan(0);
    expect(unoffered.status).toBe(201);
    expect(unserved.status).toBe(400);
  });

  it("answers 400 to a language the organization does not offer", async () => {
    seedSettings(CONSUMER.id, { ...LEMNARIA_SETTINGS, locales: ["ro"] });

    await expectRefusedWithNothingMade(
      await checkout({ ...PLAIN_BODY, locale: "ru" }),
    );
  });
});

describe("who may start a checkout (W3b-7)", () => {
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
  ])("refuses %s with no intent", async (_name, cookieOf, status) => {
    const started = vi.spyOn(mockGateway(), "startCheckout");

    const response = await checkout(PLAIN_BODY, { cookie: await cookieOf() });

    expect(response.status).toBe(status);
    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
    expect(started).not.toHaveBeenCalled();
  });

  it.each<[string, Asking, number]>([
    ["a cross-site request", { secFetchSite: "cross-site" }, 403],
    ["a text body", { contentType: "text/plain" }, 415],
  ])("refuses %s before the session is read", async (_name, asking, status) => {
    const response = await checkout(PLAIN_BODY, asking);

    expect(response.status).toBe(status);
    expect(currentAccountWorld().calls).toEqual([]);
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses a body past the bound", async () => {
    const response = await checkout({
      ...PLAIN_BODY,
      padding: "x".repeat(8 * 1024),
    });

    expect(response.status).toBe(413);
    expect(currentAccountWorld().calls).toEqual([]);
  });
});

describe("the checkout limit (D30)", () => {
  async function checkOutTimes(times: number) {
    const statuses: number[] = [];
    for (let sent = 0; sent < times; sent += 1) {
      statuses.push((await checkout()).status);
    }
    return statuses;
  }

  it("answers 429 to the eleventh checkout of an account in an hour, and not to another account", async () => {
    expect(await checkOutTimes(CHECKOUTS_AN_HOUR)).toEqual(
      Array(CHECKOUTS_AN_HOUR).fill(201),
    );
    const started = vi.spyOn(mockGateway(), "startCheckout");

    const eleventh = await checkout();

    expect(eleventh.status).toBe(429);
    expect(Number(eleventh.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(createdIntents()).toHaveLength(CHECKOUTS_AN_HOUR);
    expect(started).not.toHaveBeenCalled();
    expect(lines.accountLines()).toContainEqual({
      organizationId: CONSUMER.id,
      event: "payment-checkout",
      outcome: "limited",
      policy: POLICY_NAME,
    });
    const other = await signedInClient("second@example.test");
    const elsewhere = await checkout(PLAIN_BODY, { cookie: other.cookie });
    expect(elsewhere.status).toBe(201);
  });

  it("counts no request that names no pack", async () => {
    for (let sent = 0; sent <= CHECKOUTS_AN_HOUR; sent += 1) {
      expect((await checkout({ locale: "ro" })).status).toBe(400);
    }

    expect(await checkOutTimes(1)).toEqual([201]);
  });

  it("answers 503 with no intent when the limiter cannot judge", async () => {
    vi.spyOn(getRateLimitStore(CONSUMER.id), "recordHits").mockRejectedValue(
      new Error("down"),
    );
    const started = vi.spyOn(mockGateway(), "startCheckout");

    const response = await checkout();

    expect(response.status).toBe(503);
    expect(create).not.toHaveBeenCalled();
    expect(started).not.toHaveBeenCalled();
  });
});

describe("the route while it is off, absent or refused (W3b-10)", () => {
  const CALLERS: readonly (readonly [string, Record<string, string>])[] = [
    ["an anonymous caller", {}],
    ["a client", { cookie: "client" }],
    ["a cross-site request", { "sec-fetch-site": "cross-site" }],
  ];

  async function answersOfEveryCaller() {
    const limiters = [CONSUMER, ACME].map(({ id }) =>
      vi.spyOn(getRateLimitStore(id), "recordHits"),
    );
    const answers: string[] = [];
    for (const [, headers] of CALLERS) {
      const request = checkoutRequest(PLAIN_BODY, { cookie: null });
      for (const [name, value] of Object.entries(headers)) {
        request.headers.set(name, value === "client" ? client.cookie : value);
      }
      answers.push(await wireOf(await route.POST(request)));
      expect(request.bodyUsed).toBe(false);
    }
    for (const recordHits of limiters) {
      expect(recordHits).not.toHaveBeenCalled();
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
      doubles.configurationReads = 0;

      await expectAbsent();
      expect(doubles.configurationReads).toBe(0);
    },
  );

  it("is an empty 503 in a consumer organization that refuses the mock", async () => {
    vi.stubEnv("VERCEL_ENV", "production");

    const unavailable = JSON.stringify([
      503,
      [["cache-control", "no-store"]],
      "",
    ]);
    expect(await answersOfEveryCaller()).toEqual(
      CALLERS.map(() => unavailable),
    );
  });

  it.each(OTHER_METHODS)(
    "answers %s with the unmatched handler itself",
    (method) => {
      expect(route[method]).toBe(unmatched[method]);
    },
  );
});
