// M22 §13.4 W3b-3 and W3b-5: what each settlement answers and what it writes down.
import {
  PAYMENT_STATUSES,
  type IntentStatus,
  type PaymentStatus,
  type ProviderEventVerifier,
} from "@lemnaria/configurator-domain";
import {
  PaymentIntentStoreError,
  type OrganizationId,
  type PaymentIntentStore,
  type SettlementOutcome,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SettlementOutcomeName } from "@/lib/server/payments/payment-log";

import {
  forgetThePaymentProcess,
  holdPendingIntent,
  newBillingWorld,
  newIntent,
  selectTheMock,
  signedEvent,
  type BillingWorld,
  type HeldPayment,
} from "./payment-callback-world";

const doubles = vi.hoisted(() => ({ getPaymentIntentStore: vi.fn() }));

vi.mock("@/lib/server/payments/payment-intent-store-instance", () => ({
  getPaymentIntentStore: doubles.getPaymentIntentStore,
}));

const ORGANIZATION = 1 as OrganizationId;
const OTHER_ORGANIZATION = 7 as OrganizationId;

const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

type Handling = typeof import("@/lib/server/payments/handle-provider-event") & {
  readonly configuration: typeof import("@/lib/server/payments/payment-gateway-instance");
};

let handling: Handling;
let world: BillingWorld;
let secret: string;

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  secret = selectTheMock();
  world = newBillingWorld();
  doubles.getPaymentIntentStore.mockImplementation(
    (organization: OrganizationId) => world.storeOf(organization),
  );
  handling = {
    ...(await import("@/lib/server/payments/handle-provider-event")),
    configuration: await import(
      "@/lib/server/payments/payment-gateway-instance"
    ),
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
  forgetThePaymentProcess();
});

function mockProvider() {
  const configuration = handling.configuration.getPaymentConfiguration();
  if (configuration.kind !== "on") throw new Error("payments are off");
  return handling.configuredProviderOf(configuration);
}

function handle(
  payment: HeldPayment,
  status: PaymentStatus = "succeeded",
  organization = ORGANIZATION,
) {
  return handling.handleProviderEvent({
    organization,
    provider: mockProvider(),
    raw: signedEvent(secret, payment, status),
  });
}

interface Written {
  readonly severity: "alert" | "warning";
  readonly line: Readonly<Record<string, unknown>>;
}

function written(): Written[] {
  const as = (severity: Written["severity"], calls: unknown[][]): Written[] =>
    calls.map(([, line]) => ({
      severity,
      line: line as Readonly<Record<string, unknown>>,
    }));
  return [...as("alert", error.mock.calls), ...as("warning", warn.mock.calls)];
}

function containing(members: Readonly<Record<string, unknown>>): unknown {
  return expect.objectContaining(members);
}

describe("a reading that is not the intent's grants nothing (W3b-3)", () => {
  const MISREADINGS: readonly (readonly [
    string,
    (payment: HeldPayment) => HeldPayment,
    SettlementOutcomeName,
  ])[] = [
    [
      "different money",
      (p) => ({ ...p, money: { amountMinor: 1, currency: "USD" } }),
      "money-mismatch",
    ],
    [
      "a different payment id",
      (p) => ({ ...p, providerPaymentId: "mock_another" }),
      "payment-id-mismatch",
    ],
    [
      "an unknown reference",
      (p) => ({ ...p, orderRef: newIntent().orderRef }),
      "no-intent",
    ],
  ];

  describe.each(["succeeded", "declined"] as const)("when %s", (status) => {
    const severity = status === "succeeded" ? "alert" : "warning";

    it.each(MISREADINGS)(
      "answers 200 to %s and writes one line",
      async (_name, misread, outcome) => {
        const payment = await holdPendingIntent(world.storeOf(ORGANIZATION));

        await expect(handle(misread(payment), status)).resolves.toBe(200);

        expectNoGrant(payment);
        expect(written()).toEqual([
          {
            severity,
            line: containing({ outcome, eventStatus: status }),
          },
        ]);
      },
    );

    it("answers 200 to another organization's intent and writes one line", async () => {
      const payment = await holdPendingIntent(
        world.storeOf(OTHER_ORGANIZATION),
      );

      await expect(handle(payment, status)).resolves.toBe(200);

      expectNoGrant(payment, OTHER_ORGANIZATION);
      expect(written()).toEqual([
        {
          severity,
          line: containing({
            organizationId: ORGANIZATION,
            outcome: "no-intent",
          }),
        },
      ]);
    });
  });

  function expectNoGrant(
    { accountId }: HeldPayment,
    organizationId = ORGANIZATION,
  ): void {
    expect(world.tables.entriesOf({ organizationId, accountId })).toEqual([]);
  }
});

type Level = "none" | "alert" | "warning";

interface Expected {
  readonly status: 200 | 503;
  readonly levels: Readonly<Record<PaymentStatus, Level>>;
}

function levels(
  pending: Level,
  succeeded: Level,
  declined: Level,
  refunded: Level,
): Readonly<Record<PaymentStatus, Level>> {
  return { pending, succeeded, declined, refunded };
}

const QUIET = levels("none", "none", "none", "none");
const REPORTED = levels("warning", "alert", "warning", "alert");
const ALWAYS_ALERTED = levels("alert", "alert", "alert", "alert");
const REVERSAL = levels("none", "alert", "none", "none");

// D26's table with §12.14's rule applied, one row per member of the outcome type.
const EXPECTED: Readonly<Record<SettlementOutcomeName, Expected>> = {
  granted: { status: 200, levels: levels("none", "none", "none", "alert") },
  reversed: { status: 200, levels: REVERSAL },
  recorded: { status: 200, levels: REVERSAL },
  "already-settled": { status: 200, levels: QUIET },
  "no-intent": { status: 200, levels: REPORTED },
  "provider-mismatch": { status: 200, levels: REPORTED },
  "payment-id-mismatch": { status: 200, levels: REPORTED },
  "money-mismatch": { status: 200, levels: REPORTED },
  "transition-refused": { status: 200, levels: REPORTED },
  "partial-reversal-held": { status: 200, levels: REPORTED },
  "invalid-event": { status: 200, levels: REPORTED },
  "payment-id-taken": { status: 503, levels: ALWAYS_ALERTED },
  BALANCE_OUT_OF_RANGE: { status: 503, levels: ALWAYS_ALERTED },
};

function outcomeNamed(name: SettlementOutcomeName): SettlementOutcome {
  return name === "BALANCE_OUT_OF_RANGE"
    ? { kind: "refused", code: name }
    : { kind: name };
}

interface StoreAnswers {
  readonly settle: () => Promise<SettlementOutcome>;
  readonly find?: () => Promise<unknown>;
}

function useStoreAnswering({ settle, find }: StoreAnswers) {
  const findIntent = vi.fn(find ?? (() => Promise.resolve(undefined)));
  const store = {
    settleProviderEvent: vi.fn(settle),
    findIntent,
  } as unknown as PaymentIntentStore;
  doubles.getPaymentIntentStore.mockImplementation(() => store);
  return { findIntent };
}

const ROWS = (Object.keys(EXPECTED) as SettlementOutcomeName[]).flatMap(
  (name) => PAYMENT_STATUSES.map((status) => [name, status] as const),
);

describe("every outcome for every event status (W3b-5)", () => {
  it.each(ROWS)("answers %s to a %s event as listed", async (name, status) => {
    const payment = { ...newIntent(), providerPaymentId: "mock_secret_id" };
    useStoreAnswering({
      settle: () => Promise.resolve(outcomeNamed(name)),
    });
    const expected = EXPECTED[name];

    await expect(handle(payment, status)).resolves.toBe(expected.status);

    const level = expected.levels[status];
    expect(written()).toEqual(
      level === "none"
        ? []
        : [
            {
              severity: level,
              line: {
                organizationId: ORGANIZATION,
                event: `payment-event-${level}`,
                provider: "mock",
                eventStatus: status,
                outcome: name,
                orderRef: payment.orderRef,
              },
            },
          ],
    );
  });

  it.each(
    ROWS.filter(([n, s]) => n !== "transition-refused" || s !== "succeeded"),
  )("reads no intent for %s of a %s event", async (name, status) => {
    const { findIntent } = useStoreAnswering({
      settle: () => Promise.resolve(outcomeNamed(name)),
    });

    await handle({ ...newIntent(), providerPaymentId: "mock_1" }, status);

    expect(findIntent).not.toHaveBeenCalled();
  });
});

describe("a success the intent refuses (W3b-5)", () => {
  const refused = () =>
    Promise.resolve<SettlementOutcome>({ kind: "transition-refused" });
  const payment = () => ({ ...newIntent(), providerPaymentId: "mock_1" });

  it.each([
    ["refunded", "warning"],
    ["declined", "alert"],
    ["unknown", "alert"],
    ["pending", "alert"],
  ] satisfies [IntentStatus, Level][])(
    "reads the intent, and %s there is the line's %s",
    async (intentStatus, level) => {
      useStoreAnswering({
        settle: refused,
        find: () => Promise.resolve({ status: intentStatus }),
      });

      await expect(handle(payment())).resolves.toBe(200);

      expect(written()).toEqual([
        {
          severity: level,
          line: containing({ intentStatus }),
        },
      ]);
    },
  );

  it.each([
    ["the read throws", () => Promise.reject(new Error("down"))],
    ["there is no intent", () => Promise.resolve(undefined)],
  ])("stays an alert and 200 when %s", async (_name, find) => {
    useStoreAnswering({ settle: refused, find });

    await expect(handle(payment())).resolves.toBe(200);

    expect(written()).toEqual([
      {
        severity: "alert",
        line: expect.not.objectContaining({
          intentStatus: expect.anything() as unknown,
        }) as unknown,
      },
    ]);
  });
});

describe("a settlement that throws is sent again (W3b-5)", () => {
  const FAILURE_TEXT = "postgres://user:password@host/database";

  it.each([
    [
      "a store error",
      () => new PaymentIntentStoreError("settle a provider event"),
    ],
    ["any other error", () => new TypeError(FAILURE_TEXT)],
  ])("answers 503 to %s with an alert every time", async (_name, failure) => {
    useStoreAnswering({ settle: () => Promise.reject(failure()) });
    const payment = { ...newIntent(), providerPaymentId: "mock_1" };

    await expect(handle(payment)).resolves.toBe(503);
    await expect(handle(payment)).resolves.toBe(503);

    expect(written()).toHaveLength(2);
    expect(written()[0]).toEqual({
      severity: "alert",
      line: {
        organizationId: ORGANIZATION,
        event: "payment-event-alert",
        provider: "mock",
        eventStatus: "succeeded",
        outcome: "settlement-failed",
        orderRef: payment.orderRef,
      },
    });
    expect(JSON.stringify(written())).not.toContain(FAILURE_TEXT);
  });

  it("answers 503 when the store itself cannot be made", async () => {
    doubles.getPaymentIntentStore.mockImplementation(() => {
      throw new Error(FAILURE_TEXT);
    });

    await expect(
      handle({ ...newIntent(), providerPaymentId: "mock_1" }),
    ).resolves.toBe(503);
    expect(written()).toHaveLength(1);
  });
});

describe("a rejection raised by another load of the domain package", () => {
  it("is still a 401, though its class is not this module's", async () => {
    const rejection = new Error("missing or wrong signature");
    rejection.name = "ProviderEventRejectedError";
    const verifier: ProviderEventVerifier = {
      verify: () => {
        throw rejection;
      },
    };

    await expect(
      handling.handleProviderEvent({
        organization: ORGANIZATION,
        provider: { name: "mock", verifier },
        raw: { body: "{}", headers: {} },
      }),
    ).resolves.toBe(401);
  });
});

describe("a signature that cannot be judged", () => {
  it("answers 503 with one alert however often, and asks no store", async () => {
    const verifier: ProviderEventVerifier = {
      verify: () => {
        throw new TypeError("signer failed");
      },
    };
    const callback = {
      organization: ORGANIZATION,
      provider: { name: "mock", verifier },
      raw: { body: "{}", headers: {} },
    };

    await expect(handling.handleProviderEvent(callback)).resolves.toBe(503);
    await expect(handling.handleProviderEvent(callback)).resolves.toBe(503);

    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
    expect(written()).toEqual([
      {
        severity: "alert",
        line: {
          organizationId: ORGANIZATION,
          event: "payment-event-unverifiable",
          provider: "mock",
        },
      },
    ]);
  });
});

describe("what a line never holds", () => {
  it("leaves out the payment id, the money, the account, the body and the signature", async () => {
    const payment = await holdPendingIntent(world.storeOf(ORGANIZATION));
    const misread = {
      ...payment,
      money: { amountMinor: 987_654_321, currency: "MDL" },
    };
    const { headers } = signedEvent(secret, misread);

    await handle(misread);

    const text = JSON.stringify(written());
    for (const secretPart of [
      payment.providerPaymentId,
      payment.accountId,
      "987654321",
      "MDL",
      secret,
      String(headers["x-mock-signature"]),
    ]) {
      expect(text).not.toContain(secretPart);
    }
  });

  it("leaves out an order reference the platform did not draw", async () => {
    const payment = { ...newIntent(), providerPaymentId: "mock_1" };

    await handle({ ...payment, orderRef: "card 4111 1111 1111 1111" });

    expect(written()).toHaveLength(1);
    expect(written()[0]?.line).not.toHaveProperty("orderRef");
  });

  it("does not let a line that cannot be written change the answer", async () => {
    error.mockImplementationOnce(() => {
      throw new Error("no log");
    });
    useStoreAnswering({
      settle: () => Promise.resolve({ kind: "payment-id-taken" }),
    });

    await expect(
      handle({ ...newIntent(), providerPaymentId: "mock_1" }),
    ).resolves.toBe(503);
  });
});
