// Adversarial QA: what the intent contract does not ask of a `PaymentIntentStore`, asked of the fake and of Neon alike.
import { grantKeyOf } from "@lemnaria/configurator-domain";
import type {
  PaymentStatus,
  ProviderEvent,
} from "@lemnaria/configurator-domain";
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  CREDITS,
  MONEY,
  eventOf,
  grantEntryOf,
  nameOf,
  newCheckout,
  openCheckout,
  reversalEntryOfCheckout,
  stateOf,
} from "./payment-intent-fixtures.js";
import type {
  Checkout,
  PaymentIntentContractSubject,
} from "./payment-intent-fixtures.js";
import {
  matrixCells,
  playOnModel,
  playOnStore,
} from "./qa-m22-w2e-settlement-model.js";
import type { Step } from "./qa-m22-w2e-settlement-model.js";

const LOWEST_BALANCE = -Number.MAX_SAFE_INTEGER;
const PARTIAL = { ...MONEY, amountMinor: 1 };
const CELL_BATCH = 12;
const RACE_ROUNDS = 5;
const CASE_TIMEOUT_MS = 600_000;

export interface SequenceRuns {
  readonly numRuns: number;
  readonly seed: number;
  readonly maxSteps: number;
}

export function describeSettlementCounterexamples(
  subject: PaymentIntentContractSubject,
): void {
  describeKeysAndIds(subject);
  describeRaces(subject);
  describeRacesAgainstOtherWriters(subject);
  describeRefundSequences(subject);
  describeBounds(subject);
  describeUnsendableReferences(subject);
}

async function settle(
  subject: PaymentIntentContractSubject,
  checkout: Checkout,
  status: PaymentStatus,
  change: Partial<ProviderEvent> = {},
): Promise<string> {
  const store = subject.createStore();
  return nameOf(
    await store.settleProviderEvent(eventOf(checkout, status, change)),
  );
}

function describeKeysAndIds(subject: PaymentIntentContractSubject): void {
  describe("event keys, order references and payment ids that repeat", () => {
    it("grants two payments reported under one event key", async () => {
      const first = await openCheckout(subject);
      const second = await openCheckout(subject);
      const dedupeKey = `${first.paymentId}:shared`;

      const answers = [
        await settle(subject, first, "succeeded", { dedupeKey }),
        await settle(subject, second, "succeeded", { dedupeKey }),
      ];

      expect(answers).toEqual(["granted", "granted"]);
      expect((await stateOf(subject, second)).balance).toBe(CREDITS);
    });

    it("reverses under the very key the grant was reported under", async () => {
      const checkout = await openCheckout(subject);
      const dedupeKey = `${checkout.paymentId}:once`;

      const answers = [
        await settle(subject, checkout, "succeeded", { dedupeKey }),
        await settle(subject, checkout, "refunded", { dedupeKey }),
      ];

      expect(answers).toEqual(["granted", "reversed"]);
    });

    it("keeps two organizations' intents of one order reference apart", async () => {
      const ownCheckout = await openCheckout(subject);
      const { orderRef, accountId } = ownCheckout.request;
      const rivalCheckout = newCheckout(subject, {
        orderRef,
        accountId,
        credits: 7,
        money: { amountMinor: 1, currency: "EUR" },
      });
      const rival = subject.createRivalStore();
      await rival.createPendingIntent(rivalCheckout.request);

      const crossed = await rival.settleProviderEvent(
        eventOf(ownCheckout, "succeeded"),
      );
      const ownAnswer = await settle(subject, ownCheckout, "succeeded");
      const taken = await rival.settleProviderEvent(
        eventOf(rivalCheckout, "succeeded", {
          providerPaymentId: ownCheckout.paymentId,
        }),
      );
      const rivalAnswer = await rival.settleProviderEvent(
        eventOf(rivalCheckout, "succeeded"),
      );

      expect([
        nameOf(crossed),
        ownAnswer,
        nameOf(taken),
        nameOf(rivalAnswer),
      ]).toEqual(["money-mismatch", "granted", "payment-id-taken", "granted"]);
      const ledger = subject.createLedger("rival");
      expect(await ledger.readBalance(accountId)).toBe(7);
      expect((await stateOf(subject, ownCheckout)).balance).toBe(CREDITS);
    });

    it("takes one payment id under two providers, as two payments", async () => {
      const mock = await openCheckout(subject);
      const other = await openCheckout(subject, { provider: "maib" });
      const samePayment = { ...other, paymentId: mock.paymentId };

      const answers = [
        await settle(subject, mock, "succeeded"),
        await settle(subject, samePayment, "succeeded"),
      ];

      expect(answers).toEqual(["granted", "granted"]);
      expect((await stateOf(subject, samePayment)).entries).toEqual([
        grantEntryOf(samePayment),
      ]);
    });

    it("refuses a redelivered success that names another payment, provider or money", async () => {
      const checkout = await openCheckout(subject);
      await settle(subject, checkout, "succeeded");

      const answers = [
        await settle(subject, checkout, "succeeded", {
          providerPaymentId: subject.newPaymentId(),
        }),
        await settle(subject, checkout, "succeeded", { provider: "maib" }),
        await settle(subject, checkout, "succeeded", { money: PARTIAL }),
      ];

      expect(answers).toEqual([
        "payment-id-mismatch",
        "provider-mismatch",
        "money-mismatch",
      ]);
      expect((await stateOf(subject, checkout)).entries).toHaveLength(1);
    });

    it("creates one intent of two different requests sent at once", async () => {
      const { request } = newCheckout(subject);
      const other = { ...request, credits: CREDITS + 1 };

      const outcomes = await Promise.all(
        [request, other].map((wanted) =>
          subject.createStore().createPendingIntent(wanted),
        ),
      );

      expect(outcomes.map(({ kind }) => kind).sort()).toEqual([
        "created",
        "order-ref-conflict",
      ]);
    });
  });
}

function describeRaces(subject: PaymentIntentContractSubject): void {
  describe("two intents racing for one payment id", () => {
    it.each(["within one organization", "across two organizations"] as const)(
      "grants one and records no event for the other, %s",
      async (where) => {
        for (let round = 0; round < RACE_ROUNDS; round += 1) {
          const first = await openCheckout(subject);
          const second = newCheckout(subject);
          const secondStore =
            where === "within one organization"
              ? () => subject.createStore()
              : () => subject.createRivalStore();
          await secondStore().createPendingIntent(second.request);
          const events = [
            eventOf(first, "succeeded"),
            eventOf(second, "succeeded", {
              providerPaymentId: first.paymentId,
              dedupeKey: `${second.paymentId}:raced`,
            }),
          ] as const;

          const outcomes = await Promise.all([
            subject.createStore().settleProviderEvent(events[0]),
            secondStore().settleProviderEvent(events[1]),
          ]);

          expect(outcomes.map(nameOf).sort()).toEqual([
            "granted",
            "payment-id-taken",
          ]);
          const loser = outcomes.findIndex(
            (outcome) => nameOf(outcome) === "payment-id-taken",
          );
          const lost = events[loser === 0 ? 0 : 1];
          expect(await subject.eventHolderOf(lost)).toBeUndefined();
        }
      },
      CASE_TIMEOUT_MS,
    );
  });
}

function describeRacesAgainstOtherWriters(
  subject: PaymentIntentContractSubject,
): void {
  describe("a success racing another writer of its intent", () => {
    it(
      "either grants under its own id or loses to the attach of another, never both",
      async () => {
        for (let round = 0; round < RACE_ROUNDS; round += 1) {
          const checkout = await openCheckout(subject);

          const [settled, attached] = await Promise.all([
            settle(subject, checkout, "succeeded"),
            subject.createStore().attachProviderPaymentId({
              orderRef: checkout.request.orderRef,
              providerPaymentId: subject.newPaymentId(),
            }),
          ]);

          const { balance } = await stateOf(subject, checkout);
          expect([
            ["granted", "payment-id-mismatch", CREDITS],
            ["payment-id-mismatch", "attached", 0],
          ]).toContainEqual([settled, attached.kind, balance]);
        }
      },
      CASE_TIMEOUT_MS,
    );

    it(
      "either grants or is refused by the decline that came first, never both",
      async () => {
        for (let round = 0; round < RACE_ROUNDS; round += 1) {
          const checkout = await openCheckout(subject);

          const [settled, moved] = await Promise.all([
            settle(subject, checkout, "succeeded"),
            subject.createStore().transition({
              orderRef: checkout.request.orderRef,
              to: "declined",
            }),
          ]);

          const { intent, balance } = await stateOf(subject, checkout);
          expect([
            ["granted", "transition-refused", "succeeded", CREDITS],
            ["transition-refused", "moved", "declined", 0],
          ]).toContainEqual([settled, moved.kind, intent?.status, balance]);
        }
      },
      CASE_TIMEOUT_MS,
    );
  });
}

function describeRefundSequences(subject: PaymentIntentContractSubject): void {
  describe("partial refunds, full refunds and refunds out of order", () => {
    it("takes nothing for a refund of part of the money, and the whole grant for the full one", async () => {
      const checkout = await openCheckout(subject);

      const answers = [
        await settle(subject, checkout, "succeeded"),
        await settle(subject, checkout, "refunded", {
          money: PARTIAL,
          dedupeKey: `${checkout.paymentId}:partial`,
        }),
        await settle(subject, checkout, "refunded"),
        await settle(subject, checkout, "refunded", {
          money: PARTIAL,
          dedupeKey: `${checkout.paymentId}:partial`,
        }),
      ];

      expect(answers).toEqual([
        "granted",
        "money-mismatch",
        "reversed",
        "money-mismatch",
      ]);
      expect((await stateOf(subject, checkout)).entries).toEqual([
        grantEntryOf(checkout),
        reversalEntryOfCheckout(checkout),
      ]);
    });

    it("still grants after a partial-money refund that came before the success", async () => {
      const checkout = await openCheckout(subject);

      const answers = [
        await settle(subject, checkout, "refunded", { money: PARTIAL }),
        await settle(subject, checkout, "succeeded"),
      ];

      expect(answers).toEqual(["money-mismatch", "granted"]);
    });

    it("does not grant again over a grant the ledger already took back", async () => {
      const checkout = await openCheckout(subject);
      await settle(subject, checkout, "succeeded");
      const full = reversalEntryOfCheckout(checkout);
      await subject.createLedger("own").reverse({
        accountId: checkout.request.accountId,
        idempotencyKey: full.idempotencyKey,
        reversesKey: full.reversesKey,
        credits: full.credits,
      });

      const answer = await settle(subject, checkout, "succeeded", {
        dedupeKey: `${checkout.paymentId}:again`,
      });

      expect(answer).toBe("already-settled");
      expect((await stateOf(subject, checkout)).balance).toBe(0);
    });

    it("pays a debt first with the next grant", async () => {
      const spent = await openCheckout(subject);
      const { accountId } = spent.request;
      await settle(subject, spent, "succeeded");
      await subject.plantBalance(accountId, 0);
      await settle(subject, spent, "refunded");
      const next = await openCheckout(subject, { accountId, credits: 8 });

      await settle(subject, next, "succeeded");

      expect((await stateOf(subject, next)).balance).toBe(8 - CREDITS);
    });

    it("rolls all of a refund back when the balance would leave the safe range", async () => {
      const checkout = await openCheckout(subject);
      const { accountId } = checkout.request;
      await settle(subject, checkout, "succeeded");
      await subject.plantBalance(accountId, LOWEST_BALANCE + CREDITS - 1);
      const event = eventOf(checkout, "refunded");

      const outcome = await subject.createStore().settleProviderEvent(event);

      expect(nameOf(outcome)).toBe("BALANCE_OUT_OF_RANGE");
      expect(await stateOf(subject, checkout)).toEqual({
        intent: {
          ...checkout.request,
          status: "succeeded",
          providerPaymentId: checkout.paymentId,
        },
        balance: LOWEST_BALANCE + CREDITS - 1,
        entries: [grantEntryOf(checkout)],
      });
      expect(await subject.eventHolderOf(event)).toBeUndefined();

      await subject.plantBalance(accountId, LOWEST_BALANCE + CREDITS);

      expect(await settle(subject, checkout, "refunded")).toBe("reversed");
      expect((await stateOf(subject, checkout)).balance).toBe(LOWEST_BALANCE);
    });
  });
}

const UNSTORABLE_MONEY: readonly (readonly [string, unknown])[] = [
  ["a zero amount", { ...MONEY, amountMinor: 0 }],
  ["a negative amount", { ...MONEY, amountMinor: -1 }],
  ["a fraction", { ...MONEY, amountMinor: 1.5 }],
  ["NaN", { ...MONEY, amountMinor: Number.NaN }],
  ["an unsafe integer", { ...MONEY, amountMinor: 2 ** 53 }],
  ["an amount as text", { ...MONEY, amountMinor: "9900" }],
  ["a lower-case currency", { ...MONEY, currency: "mdl" }],
  ["a currency and a newline", { ...MONEY, currency: "MDL\n" }],
  ["no currency", { amountMinor: 9_900 }],
];

function describeBounds(subject: PaymentIntentContractSubject): void {
  describe("values at and past the bounds", () => {
    it.each(UNSTORABLE_MONEY)(
      "answers invalid event for %s and records nothing",
      async (_label, money) => {
        const checkout = await openCheckout(subject);
        const event = eventOf(checkout, "succeeded", {
          money: money as ProviderEvent["money"],
        });

        const outcome = await subject.createStore().settleProviderEvent(event);

        expect(outcome).toEqual({ kind: "invalid-event" });
        expect(await subject.eventHolderOf(event)).toBeUndefined();
      },
    );

    it.each([
      ["a status of the intent's own", { status: "unknown" }],
      ["a status nobody reports", { status: "paid" }],
      ["a dedupe key of 256 characters", { dedupeKey: "k".repeat(256) }],
      ["a provider of 41 characters", { provider: "p".repeat(41) }],
      ["a numeric order reference", { orderRef: 21 }],
    ])(
      "answers invalid event for %s and moves nothing",
      async (_label, change) => {
        const checkout = await openCheckout(subject);
        const event = eventOf(
          checkout,
          "succeeded",
          change as Partial<ProviderEvent>,
        );

        const outcome = await subject.createStore().settleProviderEvent(event);

        expect(outcome).toEqual({ kind: "invalid-event" });
        expect((await stateOf(subject, checkout)).intent?.status).toBe(
          "pending",
        );
      },
    );

    // Outside the type. Today the store throws a `TypeError`; an `invalid-event` answer would hold the case too.
    it.each([null, undefined])(
      "never settles an event whose money is %s, and records nothing",
      async (money) => {
        const checkout = await openCheckout(subject);
        const event = {
          ...eventOf(checkout, "succeeded"),
          money: money as unknown as ProviderEvent["money"],
        };

        const answer = await subject
          .createStore()
          .settleProviderEvent(event)
          .then(nameOf, () => "thrown");

        expect(["thrown", "invalid-event"]).toContain(answer);
        expect(await subject.eventHolderOf(event)).toBeUndefined();
      },
    );

    it("keeps the largest amount and credits exactly, and refuses one minor unit less", async () => {
      const money = {
        amountMinor: Number.MAX_SAFE_INTEGER,
        currency: "MDL",
      };
      const checkout = await openCheckout(subject, {
        money,
        credits: 1_000_000,
      });

      const answers = [
        await settle(subject, checkout, "succeeded", {
          money: { ...money, amountMinor: money.amountMinor - 1 },
          dedupeKey: `${checkout.paymentId}:less`,
        }),
        await settle(subject, checkout, "succeeded"),
      ];

      expect(answers).toEqual(["money-mismatch", "granted"]);
      const { intent, balance } = await stateOf(subject, checkout);
      expect(intent?.money).toEqual(money);
      expect(balance).toBe(1_000_000);
    });

    it("composes a ledger key for the longest provider and payment id", async () => {
      const provider = "p".repeat(40);
      const checkout = await openCheckout(subject, { provider });
      const paymentId = subject.newPaymentId().padEnd(150, ":");
      const longest = { ...checkout, paymentId };

      const answers = [
        await settle(subject, longest, "succeeded", {
          dedupeKey: paymentId,
        }),
        await settle(subject, longest, "refunded"),
      ];

      expect(answers).toEqual(["granted", "reversed"]);
      const { entries } = await stateOf(subject, longest);
      expect(entries[0]?.idempotencyKey).toBe(grantKeyOf(provider, paymentId));
    });
  });
}

// An order reference reaches `findIntent` from a return page's address, so text no column can hold must be answered
// as the unknown reference it is. The fake answers so; the port says nothing of a store error for a caller's text.
const UNSENDABLE_REFERENCES: readonly (readonly [string, string])[] = [
  ["a NUL", "a\u0000b"],
  ["a lone high surrogate", "a\uD800b"],
];

function describeUnsendableReferences(
  subject: PaymentIntentContractSubject,
): void {
  describe.each(UNSENDABLE_REFERENCES)(
    "an order reference holding %s",
    (_label, orderRef) => {
      it("is not found", async () => {
        await expect(
          subject.createStore().findIntent(orderRef),
        ).resolves.toBeUndefined();
      });

      it("takes no payment id", async () => {
        await expect(
          subject.createStore().attachProviderPaymentId({
            orderRef,
            providerPaymentId: subject.newPaymentId(),
          }),
        ).resolves.toEqual({ kind: "no-intent" });
      });

      it("is not moved", async () => {
        await expect(
          subject.createStore().transition({ orderRef, to: "declined" }),
        ).resolves.toEqual({ kind: "no-intent" });
      });
    },
  );

  describe("an event's order reference holding a lone surrogate", () => {
    // `invalid-event` is how a NUL is answered, so a store that treats both alike holds the case too.
    it("is answered by name, never as a store error", async () => {
      const checkout = newCheckout(subject, { orderRef: "a\uD800b" });

      const answer = await settle(subject, checkout, "succeeded");

      expect(["no-intent", "invalid-event"]).toContain(answer);
    });
  });
}

// ---------------------------------------------------------------- against the model

export function describeMatrix(subject: PaymentIntentContractSubject): void {
  describe("every reachable state against every reading, each delivered twice", () => {
    it(
      "answers and holds what the model of D11, D12 and §12.13 does",
      async () => {
        const cells = matrixCells();
        const differences: string[] = [];

        for (let start = 0; start < cells.length; start += CELL_BATCH) {
          await Promise.all(
            cells.slice(start, start + CELL_BATCH).map(async (cell) => {
              const played = await playOnStore(subject, cell.steps);
              const expected = playOnModel(cell.steps);
              if (JSON.stringify(played) !== JSON.stringify(expected)) {
                differences.push(
                  `${cell.name}: ${JSON.stringify(played)} but the model says ${JSON.stringify(expected)}`,
                );
              }
            }),
          );
        }

        expect(differences).toEqual([]);
      },
      CASE_TIMEOUT_MS,
    );
  });
}

const organization = fc.oneof(
  { weight: 5, arbitrary: fc.constant("own" as const) },
  { weight: 1, arbitrary: fc.constant("rival" as const) },
);
const reference = fc.oneof(
  { weight: 6, arbitrary: fc.constant("first" as const) },
  { weight: 2, arbitrary: fc.constant("second" as const) },
  { weight: 1, arbitrary: fc.constant("unheld" as const) },
);
const paymentId = fc.constantFrom("p0" as const, "p1" as const);
const target = { org: organization, ref: reference };

export const STEP: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 8,
    arbitrary: fc.record({
      do: fc.constant("settle" as const),
      ...target,
      status: fc.constantFrom(
        "pending" as const,
        "succeeded" as const,
        "declined" as const,
        "refunded" as const,
      ),
      provider: fc.oneof(
        { weight: 9, arbitrary: fc.constant("mock" as const) },
        { weight: 1, arbitrary: fc.constant("maib" as const) },
      ),
      money: fc.oneof(
        { weight: 8, arbitrary: fc.constant("asked" as const) },
        { weight: 1, arbitrary: fc.constant("other-amount" as const) },
        { weight: 1, arbitrary: fc.constant("other-currency" as const) },
      ),
      paymentId,
      key: fc.constantFrom("k0" as const, "k1" as const, "k2" as const),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      do: fc.constant("attach" as const),
      ...target,
      paymentId,
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      do: fc.constant("move" as const),
      ...target,
      to: fc.constantFrom("declined" as const, "unknown" as const),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      do: fc.constant("take-back" as const),
      ...target,
      part: fc.constantFrom("all" as const, "part" as const),
    }),
  },
);

export function describeSequences(
  subject: PaymentIntentContractSubject,
  { numRuns, seed, maxSteps }: SequenceRuns,
): void {
  describe("any sequence of settlements, attaches, moves and take-backs", () => {
    it(
      "answers and holds what the model does",
      async () => {
        await fc.assert(
          fc.asyncProperty(
            fc.array(STEP, { minLength: 1, maxLength: maxSteps }),
            async (steps) => {
              expect(await playOnStore(subject, steps)).toEqual(
                playOnModel(steps),
              );
            },
          ),
          { numRuns, seed },
        );
      },
      CASE_TIMEOUT_MS,
    );
  });
}
