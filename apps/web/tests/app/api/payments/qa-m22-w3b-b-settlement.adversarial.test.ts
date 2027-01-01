// Adversarial QA of M22 W3b-B (D26, §12.14): whole deliveries through the route over the fake and the Neon store.
import {
  balanceOf,
  isAllowedIntentTransition,
  PAYMENT_STATUSES,
  type IntentStatus,
  type PaymentStatus,
} from "@lemnaria/configurator-domain";
import {
  NeonPaymentIntentStore,
  PaymentIntentStoreError,
  type NeonStatement,
  type OrganizationId,
  type PaymentIntentStore,
  type ScopedExecutor,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CONSUMER,
  CONSUMER_HOST,
  directoryWithConsumer,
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
  useOrganizationDirectory,
} from "../../../support/request-world";
import {
  consoleSpies,
  deliverTo,
  expectBareAnswer,
  printedCalls,
  printedText,
  signedBody,
  type Delivery,
} from "./qa-m22-w3b-b-callback-world";

const doubles = vi.hoisted(() => ({ getPaymentIntentStore: vi.fn() }));

vi.mock("@/lib/server/payments/payment-intent-store-instance", () => ({
  getPaymentIntentStore: doubles.getPaymentIntentStore,
}));

const DRIVER_TEXT = "postgres://owner:hunter2@db.internal/lemn";

type Route = typeof import("@/app/api/payments/callback/[provider]/route");

let route: Route;
let world: BillingWorld;
let secret: string;

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  secret = selectTheMock();
  world = newBillingWorld();
  useWorldStores();
  useOrganizationDirectory(directoryWithConsumer());
  serveRequestsFrom(CONSUMER_HOST);
  route = await import("@/app/api/payments/callback/[provider]/route");
});

afterEach(() => {
  vi.unstubAllEnvs();
  forgetThePaymentProcess();
});

function useWorldStores(): void {
  doubles.getPaymentIntentStore.mockImplementation(
    (organization: OrganizationId) => world.storeOf(organization),
  );
}

const deliver = (delivery: Delivery) => deliverTo(route, delivery);

function heldPayment(): Promise<HeldPayment> {
  return holdPendingIntent(world.storeOf(CONSUMER.id));
}

function ledgerOf(
  { accountId }: HeldPayment,
  organizationId: OrganizationId = CONSUMER.id,
) {
  return world.tables.entriesOf({ organizationId, accountId });
}

async function statusOf({ orderRef }: HeldPayment) {
  const intent = await world.storeOf(CONSUMER.id).findIntent(orderRef);
  return intent?.status;
}

type Severity = "none" | "warning" | "alert";

// §12.14 and D26 for one intent, written from the plan and the domain's transition rule, not from the code.
function expectedSeverity(held: IntentStatus, event: PaymentStatus): Severity {
  if (held === event || isAllowedIntentTransition(held, event)) return "none";
  if (event === "refunded") return "alert";
  if (event === "succeeded") return held === "refunded" ? "warning" : "alert";
  return "warning";
}

function severitiesWritten(): Severity[] {
  return printedCalls().map(
    ([, line]) =>
      (line as { event: string }).event.replace(
        "payment-event-",
        "",
      ) as Severity,
  );
}

function sequencesUpTo(length: number): PaymentStatus[][] {
  if (length === 0) return [[]];
  const shorter = sequencesUpTo(length - 1);
  const longest = shorter.filter((each) => each.length === length - 1);
  return [
    ...shorter,
    ...longest.flatMap((each) =>
      PAYMENT_STATUSES.map((status) => [...each, status]),
    ),
  ];
}

describe("every order of up to four genuine events for one payment", () => {
  it("grants at most once, holds credits only while succeeded, and lines each delivery as listed", async () => {
    const sequences = sequencesUpTo(4);
    for (const sequence of sequences) {
      const payment = await heldPayment();
      let held: IntentStatus = "pending";
      for (const event of sequence) {
        consoleSpies.forEach((spy) => spy.mockClear());

        await expectBareAnswer(
          await deliver(signedEvent(secret, payment, event)),
          200,
        );

        const severity = expectedSeverity(held, event);
        expect({ sequence, event, lines: severitiesWritten() }).toEqual({
          sequence,
          event,
          lines: severity === "none" ? [] : [severity],
        });
        if (isAllowedIntentTransition(held, event)) held = event;
      }
      const ledger = ledgerOf(payment);
      expect(ledger.filter(({ kind }) => kind === "grant").length).toBeLessThan(
        2,
      );
      expect(balanceOf(ledger)).toBe(
        held === "succeeded" ? payment.credits : 0,
      );
      await expect(statusOf(payment)).resolves.toBe(held);
    }

    expect(sequences).toHaveLength(341);
  });

  it.each([
    ["succeeded", "refunded"],
    ["refunded", "succeeded"],
    ["succeeded", "declined"],
  ] as const)(
    "never grants twice when %s and %s arrive together",
    async (first, second) => {
      const payment = await heldPayment();

      const responses = await Promise.all(
        [first, second, first, second].map((event) =>
          deliver(signedEvent(secret, payment, event)),
        ),
      );

      expect(responses.map(({ status }) => status)).toEqual([
        200, 200, 200, 200,
      ]);
      const held = await statusOf(payment);
      expect(balanceOf(ledgerOf(payment))).toBe(
        held === "succeeded" ? payment.credits : 0,
      );
    },
  );
});

// The route reaches one consumer organization only (the directory allows no second), so this is asked one level down.
describe("an event handled for the wrong organization first", () => {
  it("does not stop the right one from granting it", async () => {
    const { configuredProviderOf, handleProviderEvent } = await import(
      "@/lib/server/payments/handle-provider-event"
    );
    const { getPaymentConfiguration } = await import(
      "@/lib/server/payments/payment-gateway-instance"
    );
    const configuration = getPaymentConfiguration();
    if (configuration.kind !== "on") throw new Error("payments are off");
    const provider = configuredProviderOf(configuration);
    const other = 7 as OrganizationId;
    const payment = await heldPayment();
    const raw = signedEvent(secret, payment);

    for (const organization of [other, CONSUMER.id]) {
      await expect(
        handleProviderEvent({ organization, provider, raw }),
      ).resolves.toBe(200);
    }

    expect(ledgerOf(payment, other)).toEqual([]);
    expect(balanceOf(ledgerOf(payment))).toBe(payment.credits);
    expect(printedCalls()).toEqual([
      [
        "[payments]",
        expect.objectContaining({
          organizationId: other,
          outcome: "no-intent",
        }),
      ],
    ]);
  });
});

describe("a genuine signature over fields nothing can store", () => {
  function eventWith(payment: HeldPayment, changes: Record<string, unknown>) {
    const { body } = signedEvent(secret, payment);
    const fields = JSON.parse(body) as Record<string, unknown>;
    return signedBody(secret, JSON.stringify({ ...fields, ...changes }));
  }

  it.each([
    ["a payment id with a space", { providerPaymentId: "pay 7261" }],
    ["a payment id of 151 characters", { providerPaymentId: "p".repeat(151) }],
    [
      "a payment id of 10,000 characters",
      { providerPaymentId: "p".repeat(10_000) },
    ],
    ["a reference with a NUL", { orderRef: "abc\u0000defghijklmnopqr" }],
    ["a reference with half a pair", { orderRef: "abc\uD800defghijklmnopqr" }],
    ["a reference of 4,000 characters", { orderRef: "r".repeat(4_000) }],
  ])("is one bounded line and no grant for %s", async (_name, changes) => {
    const payment = await heldPayment();

    await expectBareAnswer(await deliver(eventWith(payment, changes)), 200);

    expect(ledgerOf(payment)).toEqual([]);
    expect(printedCalls()).toHaveLength(1);
    expect(lastLine()).toMatchObject({ event: "payment-event-alert" });
    expect(Object.hasOwn(lastLine() as object, "orderRef")).toBe(
      !("orderRef" in changes),
    );
    expect(printedText().length).toBeLessThan(400);
    for (const value of Object.values(changes)) {
      expect(printedText()).not.toContain(value);
    }
  });

  it.each([
    ["an amount of zero", { amountMinor: 0 }],
    ["a negative amount", { amountMinor: -500 }],
    ["a fractional amount", { amountMinor: 500.5 }],
    ["an amount as text", { amountMinor: "500" }],
    ["an amount past the safe integers", { amountMinor: 2 ** 53 }],
    ["a lower-case currency", { currency: "usd" }],
    ["a status nobody reports", { status: "unknown" }],
    ["an inherited status name", { status: "__proto__" }],
    ["an empty payment id", { providerPaymentId: "" }],
    ["no reference", { orderRef: null }],
  ])("is an unreadable 401 for %s, with no store asked", async (_name, bad) => {
    const payment = await heldPayment();

    await expectBareAnswer(await deliver(eventWith(payment, bad)), 401);

    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
  });
});

function lastLine(): unknown {
  return printedCalls().at(-1)?.[1];
}

describe("a settlement that cannot be recorded, and its redelivery", () => {
  it.each([
    [
      "the store throws",
      () => new PaymentIntentStoreError("settle a provider event"),
    ],
    ["something else throws", () => new Error(DRIVER_TEXT)],
  ])("is a 503 when %s, then grants once", async (_name, failure) => {
    const payment = await heldPayment();
    const event = signedEvent(secret, payment);
    doubles.getPaymentIntentStore.mockImplementationOnce(() => {
      throw failure();
    });

    await expectBareAnswer(await deliver(event), 503);
    await expectBareAnswer(await deliver(event), 200);
    await expectBareAnswer(await deliver(event), 200);

    expect(balanceOf(ledgerOf(payment))).toBe(payment.credits);
    expect(printedCalls()).toHaveLength(1);
    expect(printedText()).not.toContain("hunter2");
  });

  it("is a 503 when another intent holds the payment id, and writes nothing", async () => {
    const holder = await heldPayment();
    const intent = { ...newIntent(), accountId: holder.accountId };
    await world.storeOf(CONSUMER.id).createPendingIntent(intent);
    const payment = {
      ...intent,
      providerPaymentId: holder.providerPaymentId,
    };

    await expectBareAnswer(await deliver(signedEvent(secret, payment)), 503);

    expect(ledgerOf(payment)).toEqual([]);
    await expect(statusOf(payment)).resolves.toBe("pending");
    expect(lastLine()).toMatchObject({
      event: "payment-event-alert",
      outcome: "payment-id-taken",
    });
  });

  it("is a 503 when the balance would leave its range, and grants once it can", async () => {
    const payment = await heldPayment();
    const account = {
      organizationId: CONSUMER.id,
      accountId: payment.accountId,
    };
    const event = signedEvent(secret, payment);
    world.tables.plantBalance(account, Number.MAX_SAFE_INTEGER);

    await expectBareAnswer(await deliver(event), 503);
    await expect(statusOf(payment)).resolves.toBe("pending");
    world.tables.plantBalance(account, 0);
    await expectBareAnswer(await deliver(event), 200);

    expect(world.tables.balanceRowOf(account)).toBe(payment.credits);
    expect(printedCalls()).toHaveLength(1);
  });

  it.each([
    [{ kind: "an-outcome-added-later" }],
    [{ kind: "refused", code: "A_CODE_ADDED_LATER" }],
    [{ kind: "toString" }],
  ])("is not answered 200 for the unknown outcome %o", async (outcome) => {
    const payment = await heldPayment();
    const store = {
      settleProviderEvent: () => Promise.resolve(outcome),
    } as unknown as PaymentIntentStore;
    doubles.getPaymentIntentStore.mockImplementation(() => store);

    await expectBareAnswer(await deliver(signedEvent(secret, payment)), 503);
  });
});

describe("a database that fails under the Neon store", () => {
  function useExecutorAnswering(queryAll: () => Promise<unknown>): void {
    const executor = { queryAll } as unknown as ScopedExecutor<NeonStatement>;
    const store = new NeonPaymentIntentStore(executor);
    doubles.getPaymentIntentStore.mockImplementation(() => store);
  }

  const driverError = (code: string, constraint: string) =>
    Object.assign(new Error(DRIVER_TEXT), {
      code,
      constraint,
      detail: DRIVER_TEXT,
    });

  // A driver or a transport may reject with anything at all, so these reject with what is not an `Error`.
  /* eslint-disable @typescript-eslint/prefer-promise-reject-errors */
  it.each([
    ["a lost connection", () => Promise.reject(new TypeError(DRIVER_TEXT))],
    [
      "a missing grant",
      () => Promise.reject(driverError("42501", "payment_intents")),
    ],
    [
      "a missing table",
      () => Promise.reject(driverError("42P01", "provider_events")),
    ],
    [
      "another unique key",
      () => Promise.reject(driverError("23505", "some_other_key")),
    ],
    ["a thrown string", () => Promise.reject(DRIVER_TEXT)],
    ["a thrown nothing", () => Promise.reject(undefined)],
    ["no replies", () => Promise.resolve([])],
    ["one reply", () => Promise.resolve([[]])],
    ["two rows for one write", () => Promise.resolve([[], [{}, {}], [], []])],
    ["a row of nonsense", () => Promise.resolve([[], [], [], [{ x: 1 }]])],
  ])("is a 503 with one bare alert for %s", async (_name, queryAll) => {
    const payment = await heldPayment();
    useExecutorAnswering(queryAll);

    await expectBareAnswer(await deliver(signedEvent(secret, payment)), 503);

    expect(printedCalls()).toHaveLength(1);
    expect(lastLine()).toMatchObject({ outcome: "settlement-failed" });
    expect(printedText()).not.toContain("hunter2");
  });
  /* eslint-enable @typescript-eslint/prefer-promise-reject-errors */
});

// D26, "never": the payment id, money, account, body, signature or an error's message, in a line or an answer.
describe("what no line and no answer holds, on every path that writes one", () => {
  const PRIVATE_MONEY = { amountMinor: 918_273_645, currency: "XTS" };

  async function privatePayment(): Promise<HeldPayment> {
    const intent = { ...newIntent(), money: PRIVATE_MONEY };
    const providerPaymentId = "mock_private_payment_id";
    const store = world.storeOf(CONSUMER.id);
    await store.createPendingIntent(intent);
    await store.attachProviderPaymentId({
      orderRef: intent.orderRef,
      providerPaymentId,
    });
    return { ...intent, providerPaymentId };
  }

  function deliverToAFailingStore(delivery: Delivery): Promise<Response> {
    doubles.getPaymentIntentStore.mockImplementationOnce(() => {
      throw new Error(DRIVER_TEXT);
    });
    return deliver(delivery);
  }

  async function eventForAPaymentIdAlreadyHeld(holder: HeldPayment) {
    const intent = {
      ...newIntent(),
      accountId: holder.accountId,
      money: PRIVATE_MONEY,
    };
    await world.storeOf(CONSUMER.id).createPendingIntent(intent);
    return signedEvent(secret, {
      ...intent,
      providerPaymentId: holder.providerPaymentId,
    });
  }

  it("is silent about all of them", async () => {
    const payment = await privatePayment();
    const success = signedEvent(secret, payment);
    const other = { ...payment, providerPaymentId: "mock_other_private_id" };
    const deliveries: readonly Delivery[] = [
      { body: success.body },
      { body: success.body, headers: { "x-mock-signature": "f".repeat(64) } },
      signedEvent(secret, payment, "declined"),
      success,
      signedEvent(secret, other),
      signedEvent(secret, { ...payment, money: newIntent().money }),
    ];

    for (const delivery of deliveries) {
      const response = await deliver(delivery);
      expect(await response.text()).toBe("");
      expect([...response.headers]).toEqual([["cache-control", "no-store"]]);
    }
    await expectBareAnswer(await deliverToAFailingStore(success), 503);
    await expectBareAnswer(
      await deliver(await eventForAPaymentIdAlreadyHeld(payment)),
      503,
    );

    expect(printedCalls().map(([, line]) => line)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ outcome: "settlement-failed" }),
        expect.objectContaining({ outcome: "payment-id-taken" }),
      ]),
    );
    for (const held of [
      secret,
      payment.providerPaymentId,
      other.providerPaymentId,
      payment.accountId,
      String(success.headers["x-mock-signature"]),
      "918273645",
      "XTS",
      "amountMinor",
      "hunter2",
      payment.packId,
    ]) {
      expect(printedText()).not.toContain(held);
    }
  });
});
