// What a `PaymentIntentStore` promises, asserted once and run against the fake and against the Neon store.
import { spendKeyOf } from "@lemnaria/configurator-domain";
import type { PaymentStatus } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import type { SettlementOutcome } from "../../src/payment-intent-store.js";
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

const FIRST_GRANTS = 10;
const NEAR_HIGHEST_BALANCE = Number.MAX_SAFE_INTEGER - 1;
const OTHER_AMOUNT = { ...MONEY, amountMinor: MONEY.amountMinor + 1 };
const OTHER_CURRENCY = { ...MONEY, currency: "EUR" };
const OTHER_MONEY = [OTHER_AMOUNT, OTHER_CURRENCY];
const UNSENDABLE_TEXTS = [
  ["a NUL", "a\u0000b"],
  ["a lone high surrogate", "a\uD800b"],
  ["a lone low surrogate", "a\uDC00b"],
] as const;

/** Settles the events one after another and names the answers. */
async function settled(
  subject: PaymentIntentContractSubject,
  checkout: Checkout,
  ...statuses: PaymentStatus[]
): Promise<string[]> {
  const store = subject.createStore();
  const answers: string[] = [];
  for (const status of statuses) {
    answers.push(
      nameOf(await store.settleProviderEvent(eventOf(checkout, status))),
    );
  }
  return answers;
}

function namesOf(outcomes: readonly SettlementOutcome[]): string[] {
  return outcomes.map(nameOf).sort();
}

export function describePaymentIntentStoreContract(
  subject: PaymentIntentContractSubject,
): void {
  describeIntents(subject);
  describeAttaching(subject);
  describeMoving(subject);
  describeGranting(subject);
  describeRefundFirstAndOtherReadings(subject);
  describeRefunds(subject);
  describeRefusedSettlements(subject);
  describeUnsendableText(subject);
  describeTwoOrganizations(subject);
}

function describeIntents(subject: PaymentIntentContractSubject): void {
  describe("a pending intent", () => {
    it("is created as asked, pending and with no payment id", async () => {
      const { request } = newCheckout(subject);
      const store = subject.createStore();

      const outcome = await store.createPendingIntent(request);

      expect(outcome).toEqual({ kind: "created" });
      expect(await store.findIntent(request.orderRef)).toEqual({
        ...request,
        status: "pending",
      });
    });

    it("is answered as held for the same request again, whatever its status became", async () => {
      const checkout = await openCheckout(subject);
      await settled(subject, checkout, "succeeded");

      const outcome = await subject
        .createStore()
        .createPendingIntent(checkout.request);

      expect(outcome).toMatchObject({
        kind: "existing",
        intent: { status: "succeeded" },
      });
    });

    it.each([
      ["account", { accountId: "b".repeat(21) }],
      ["provider", { provider: "maib" }],
      ["pack", { packId: "large" }],
      ["credits", { credits: CREDITS + 1 }],
      ["amount", { money: OTHER_AMOUNT }],
      ["currency", { money: OTHER_CURRENCY }],
    ])(
      "refuses the order reference for another %s and keeps the first",
      async (_label, change) => {
        const { request } = await openCheckout(subject);
        const store = subject.createStore();

        const outcome = await store.createPendingIntent({
          ...request,
          ...change,
        });

        expect(outcome).toEqual({ kind: "order-ref-conflict" });
        expect(await store.findIntent(request.orderRef)).toEqual({
          ...request,
          status: "pending",
        });
      },
    );

    it.each([
      ["a short order reference", { orderRef: "order-1" }],
      ["a provider with a colon", { provider: "a:b" }],
      ["a pack with a capital", { packId: "Starter" }],
      ["no credits", { credits: 0 }],
      ["no money", { money: { amountMinor: 0, currency: "MDL" } }],
      ["a malformed account id", { accountId: "someone" }],
    ])("throws for %s and writes nothing", async (_label, change) => {
      const request = { ...newCheckout(subject).request, ...change };
      const store = subject.createStore();

      await expect(store.createPendingIntent(request)).rejects.toThrow(
        /Refusing to create a payment intent/,
      );

      expect(await store.findIntent(request.orderRef)).toBeUndefined();
    });

    it("is not found under an order reference nothing was written for", async () => {
      const store = subject.createStore();

      expect(await store.findIntent(subject.newOrderRef())).toBeUndefined();
    });
  });
}

function describeAttaching(subject: PaymentIntentContractSubject): void {
  describe("attaching a provider payment id", () => {
    it("sets it where there is none, and answers the same for the same id again", async () => {
      const { request, paymentId } = await openCheckout(subject);
      const store = subject.createStore();
      const attachment = {
        orderRef: request.orderRef,
        providerPaymentId: paymentId,
      };

      const first = await store.attachProviderPaymentId(attachment);
      const again = await store.attachProviderPaymentId(attachment);

      expect([first, again]).toEqual([
        { kind: "attached" },
        { kind: "attached" },
      ]);
      expect(await store.findIntent(request.orderRef)).toEqual({
        ...request,
        status: "pending",
        providerPaymentId: paymentId,
      });
    });

    it("gives one of two concurrent ids and refuses the other", async () => {
      const { request } = await openCheckout(subject);
      const ids = [subject.newPaymentId(), subject.newPaymentId()];

      const outcomes = await Promise.all(
        ids.map((providerPaymentId) =>
          subject.createStore().attachProviderPaymentId({
            orderRef: request.orderRef,
            providerPaymentId,
          }),
        ),
      );

      expect(outcomes.map(({ kind }) => kind).sort()).toEqual([
        "attached",
        "payment-id-mismatch",
      ]);
      const intent = await subject.createStore().findIntent(request.orderRef);
      const winner = outcomes.findIndex(({ kind }) => kind === "attached");
      expect(intent?.providerPaymentId).toBe(ids[winner]);
    });

    it("refuses a second id on a succeeded intent", async () => {
      const checkout = await openCheckout(subject);
      await settled(subject, checkout, "succeeded");

      const outcome = await subject.createStore().attachProviderPaymentId({
        orderRef: checkout.request.orderRef,
        providerPaymentId: subject.newPaymentId(),
      });

      expect(outcome).toEqual({ kind: "payment-id-mismatch" });
      const { intent } = await stateOf(subject, checkout);
      expect(intent?.providerPaymentId).toBe(checkout.paymentId);
    });

    it("refuses an id another intent holds", async () => {
      const first = await openCheckout(subject);
      const second = await openCheckout(subject);
      const store = subject.createStore();
      const providerPaymentId = first.paymentId;
      await store.attachProviderPaymentId({
        orderRef: first.request.orderRef,
        providerPaymentId,
      });

      const outcome = await store.attachProviderPaymentId({
        orderRef: second.request.orderRef,
        providerPaymentId,
      });

      expect(outcome).toEqual({ kind: "payment-id-taken" });
      expect((await stateOf(subject, second)).intent).not.toHaveProperty(
        "providerPaymentId",
      );
    });

    it.each([
      ["an id of 151 characters", "p".repeat(151)],
      ["an id with a space", "pay 1"],
      ["an empty id", ""],
    ])("refuses %s before it writes", async (_label, providerPaymentId) => {
      const checkout = await openCheckout(subject);

      const outcome = await subject.createStore().attachProviderPaymentId({
        orderRef: checkout.request.orderRef,
        providerPaymentId,
      });

      expect(outcome).toEqual({ kind: "invalid-payment-id" });
      expect((await stateOf(subject, checkout)).intent).not.toHaveProperty(
        "providerPaymentId",
      );
    });

    it("answers no intent for an unknown order reference", async () => {
      const outcome = await subject.createStore().attachProviderPaymentId({
        orderRef: subject.newOrderRef(),
        providerPaymentId: subject.newPaymentId(),
      });

      expect(outcome).toEqual({ kind: "no-intent" });
    });
  });
}

function describeMoving(subject: PaymentIntentContractSubject): void {
  describe("moving an intent to a status with no credits", () => {
    it.each(["declined", "unknown"] as const)(
      "moves a pending intent to %s once",
      async (to) => {
        const checkout = await openCheckout(subject);
        const store = subject.createStore();
        const move = { orderRef: checkout.request.orderRef, to };

        const first = await store.transition(move);
        const again = await store.transition(move);

        expect([first, again]).toEqual([
          { kind: "moved" },
          { kind: "already-settled" },
        ]);
        expect((await stateOf(subject, checkout)).intent?.status).toBe(to);
      },
    );

    it("refuses a move the intent's status does not allow", async () => {
      const checkout = await openCheckout(subject);
      await settled(subject, checkout, "succeeded");

      const outcome = await subject.createStore().transition({
        orderRef: checkout.request.orderRef,
        to: "declined",
      });

      expect(outcome).toEqual({ kind: "transition-refused" });
      expect((await stateOf(subject, checkout)).intent?.status).toBe(
        "succeeded",
      );
    });

    it("answers no intent for an unknown order reference", async () => {
      const outcome = await subject
        .createStore()
        .transition({ orderRef: subject.newOrderRef(), to: "unknown" });

      expect(outcome).toEqual({ kind: "no-intent" });
    });

    it.each(["succeeded", "refunded", "pending"])(
      "throws for a move to %s, which only a settlement makes",
      async (to) => {
        const checkout = await openCheckout(subject);

        await expect(
          subject.createStore().transition({
            orderRef: checkout.request.orderRef,
            to: to as "declined",
          }),
        ).rejects.toThrow(/Refusing to move a payment intent/);

        expect((await stateOf(subject, checkout)).intent?.status).toBe(
          "pending",
        );
      },
    );
  });
}

function describeGranting(subject: PaymentIntentContractSubject): void {
  describe("settling a succeeded event", () => {
    it("grants the intent's credits to the intent's account and keeps the payment id", async () => {
      const checkout = await openCheckout(subject);

      const answers = await settled(subject, checkout, "succeeded");

      expect(answers).toEqual(["granted"]);
      expect(await stateOf(subject, checkout)).toEqual({
        intent: {
          ...checkout.request,
          status: "succeeded",
          providerPaymentId: checkout.paymentId,
        },
        balance: CREDITS,
        entries: [grantEntryOf(checkout)],
      });
      expect(await subject.eventHolderOf(eventOf(checkout, "succeeded"))).toBe(
        "own",
      );
    });

    it.each([2, 10])(
      "grants once for one event settled %i times in turn",
      async (times) => {
        const checkout = await openCheckout(subject);

        const answers = await settled(
          subject,
          checkout,
          ...Array<PaymentStatus>(times).fill("succeeded"),
        );

        expect(answers).toEqual([
          "granted",
          ...Array<string>(times - 1).fill("already-settled"),
        ]);
        expect((await stateOf(subject, checkout)).balance).toBe(CREDITS);
        expect((await stateOf(subject, checkout)).entries).toHaveLength(1);
      },
    );

    it.each([2, 10])(
      "grants once for one event settled %i times at once",
      async (times) => {
        const checkout = await openCheckout(subject);

        const outcomes = await Promise.all(
          Array.from({ length: times }, () =>
            subject
              .createStore()
              .settleProviderEvent(eventOf(checkout, "succeeded")),
          ),
        );

        expect(namesOf(outcomes)).toEqual([
          ...Array<string>(times - 1).fill("already-settled"),
          "granted",
        ]);
        expect((await stateOf(subject, checkout)).balance).toBe(CREDITS);
        expect((await stateOf(subject, checkout)).entries).toHaveLength(1);
      },
    );

    it("grants once for two events of one payment under different keys", async () => {
      const checkout = await openCheckout(subject);

      const outcomes = await Promise.all(
        ["first", "second"].map((dedupeKey) =>
          subject.createStore().settleProviderEvent(
            eventOf(checkout, "succeeded", {
              dedupeKey: `${checkout.paymentId}:${dedupeKey}`,
            }),
          ),
        ),
      );

      expect(namesOf(outcomes)).toEqual(["already-settled", "granted"]);
      expect((await stateOf(subject, checkout)).balance).toBe(CREDITS);
    });

    it("grants over the payment id attached before the event", async () => {
      const checkout = await openCheckout(subject);
      await subject.createStore().attachProviderPaymentId({
        orderRef: checkout.request.orderRef,
        providerPaymentId: checkout.paymentId,
      });

      expect(await settled(subject, checkout, "succeeded")).toEqual([
        "granted",
      ]);
    });

    it(`keeps every one of ${String(FIRST_GRANTS)} first grants made at once to one account (W2-8)`, async () => {
      const accountId = subject.newAccountId();
      const first = await openCheckout(subject, { accountId, credits: 1 });
      const checkouts: Checkout[] = [first];
      for (let credits = 2; credits <= FIRST_GRANTS; credits += 1) {
        checkouts.push(await openCheckout(subject, { accountId, credits }));
      }

      const outcomes = await Promise.all(
        checkouts.map((checkout) =>
          subject
            .createStore()
            .settleProviderEvent(eventOf(checkout, "succeeded")),
        ),
      );

      expect(namesOf(outcomes)).toEqual(
        Array<string>(FIRST_GRANTS).fill("granted"),
      );
      const { balance, entries } = await stateOf(subject, first);
      expect(balance).toBe((FIRST_GRANTS * (FIRST_GRANTS + 1)) / 2);
      expect(entries).toHaveLength(FIRST_GRANTS);
    });
  });
}

function describeRefundFirstAndOtherReadings(
  subject: PaymentIntentContractSubject,
): void {
  describe("settling a reading that grants nothing", () => {
    it("records a declined reading and answers its repeat as settled", async () => {
      const checkout = await openCheckout(subject);

      const answers = await settled(
        subject,
        checkout,
        "declined",
        "declined",
        "succeeded",
      );

      expect(answers).toEqual([
        "recorded",
        "already-settled",
        "transition-refused",
      ]);
      expect(await stateOf(subject, checkout)).toMatchObject({
        intent: { status: "declined" },
        balance: 0,
        entries: [],
      });
    });

    // With no stored id there is nothing to compare a repeat's id with, and a declined reading grants nothing.
    it("answers a declined repeat on an intent with no payment id as already settled, and refuses another id once one is stored", async () => {
      const checkout = await openCheckout(subject);
      const { orderRef } = checkout.request;
      await subject.createStore().transition({ orderRef, to: "declined" });

      const withNoId = await settled(subject, checkout, "declined");
      await subject.createStore().attachProviderPaymentId({
        orderRef,
        providerPaymentId: subject.newPaymentId(),
      });
      const withAnotherId = await settled(subject, checkout, "declined");

      expect([...withNoId, ...withAnotherId]).toEqual([
        "already-settled",
        "payment-id-mismatch",
      ]);
      expect((await stateOf(subject, checkout)).entries).toEqual([]);
    });

    it("records a pending reading of a pending intent and moves nothing", async () => {
      const checkout = await openCheckout(subject);

      const answers = await settled(subject, checkout, "pending", "pending");

      expect(answers).toEqual(["recorded", "recorded"]);
      expect((await stateOf(subject, checkout)).intent).toEqual({
        ...checkout.request,
        status: "pending",
      });
    });

    it("refuses a pending reading of a succeeded intent", async () => {
      const checkout = await openCheckout(subject);

      const answers = await settled(subject, checkout, "succeeded", "pending");

      expect(answers).toEqual(["granted", "transition-refused"]);
    });

    it("keeps a refund reported before its success from ever being granted (D12)", async () => {
      const checkout = await openCheckout(subject);

      const answers = await settled(
        subject,
        checkout,
        "refunded",
        "refunded",
        "succeeded",
        "succeeded",
      );

      expect(answers).toEqual([
        "recorded",
        "already-settled",
        "transition-refused",
        "transition-refused",
      ]);
      expect(await stateOf(subject, checkout)).toMatchObject({
        intent: { status: "refunded" },
        balance: 0,
        entries: [],
      });
    });

    it("nets to no credits when the success and the refund arrive at once", async () => {
      const checkout = await openCheckout(subject);

      await Promise.all(
        (["succeeded", "refunded"] as const).map((status) =>
          subject.createStore().settleProviderEvent(eventOf(checkout, status)),
        ),
      );

      const { intent, balance } = await stateOf(subject, checkout);
      expect(intent?.status).toBe("refunded");
      expect(balance).toBe(0);
    });
  });
}

function describeRefunds(subject: PaymentIntentContractSubject): void {
  describe("settling a refund of a granted payment", () => {
    it("reverses the whole grant once", async () => {
      const checkout = await openCheckout(subject);

      const answers = await settled(
        subject,
        checkout,
        "succeeded",
        "refunded",
        "refunded",
        "succeeded",
      );

      expect(answers).toEqual([
        "granted",
        "reversed",
        "already-settled",
        "transition-refused",
      ]);
      expect(await stateOf(subject, checkout)).toMatchObject({
        intent: { status: "refunded" },
        balance: 0,
        entries: [grantEntryOf(checkout), reversalEntryOfCheckout(checkout)],
      });
    });

    it("reverses once for one refund settled several times at once", async () => {
      const checkout = await openCheckout(subject);
      await settled(subject, checkout, "succeeded");

      const outcomes = await Promise.all(
        Array.from({ length: 5 }, () =>
          subject
            .createStore()
            .settleProviderEvent(eventOf(checkout, "refunded")),
        ),
      );

      expect(namesOf(outcomes)).toEqual([
        ...Array<string>(4).fill("already-settled"),
        "reversed",
      ]);
      expect((await stateOf(subject, checkout)).balance).toBe(0);
    });

    it("takes the balance below zero for credits already spent", async () => {
      const checkout = await openCheckout(subject);
      await settled(subject, checkout, "succeeded");
      await subject.createLedger("own").spend({
        accountId: checkout.request.accountId,
        idempotencyKey: spendKeyOf("mint", "attempt-1"),
        credits: CREDITS,
      });

      const answers = await settled(subject, checkout, "refunded");

      expect(answers).toEqual(["reversed"]);
      expect((await stateOf(subject, checkout)).balance).toBe(-CREDITS);
    });

    it("names a partial reversal the ledger already holds, on every delivery, and takes nothing more", async () => {
      const checkout = await openCheckout(subject);
      await settled(subject, checkout, "succeeded");
      const partial = reversalEntryOfCheckout(checkout, CREDITS - 2);
      await subject.createLedger("own").reverse({
        accountId: checkout.request.accountId,
        idempotencyKey: partial.idempotencyKey,
        credits: partial.credits,
        reversesKey: partial.reversesKey,
      });

      const answers = await settled(subject, checkout, "refunded", "refunded");

      expect(answers).toEqual([
        "partial-reversal-held",
        "partial-reversal-held",
      ]);
      expect(await stateOf(subject, checkout)).toMatchObject({
        intent: { status: "refunded" },
        balance: 2,
        entries: [grantEntryOf(checkout), partial],
      });
    });

    it("answers as settled a refund the ledger already reversed in full", async () => {
      const checkout = await openCheckout(subject);
      await settled(subject, checkout, "succeeded");
      const full = reversalEntryOfCheckout(checkout);
      await subject.createLedger("own").reverse({
        accountId: checkout.request.accountId,
        idempotencyKey: full.idempotencyKey,
        credits: full.credits,
        reversesKey: full.reversesKey,
      });

      const answers = await settled(subject, checkout, "refunded");

      expect(answers).toEqual(["already-settled"]);
      expect(await stateOf(subject, checkout)).toMatchObject({
        intent: { status: "refunded" },
        balance: 0,
        entries: [grantEntryOf(checkout), full],
      });
    });
  });
}

function describeRefusedSettlements(
  subject: PaymentIntentContractSubject,
): void {
  describe("a settlement that is refused", () => {
    it.each(OTHER_MONEY)(
      "answers money mismatch for $amountMinor $currency, each time, and moves nothing",
      async (money) => {
        const checkout = await openCheckout(subject);
        const store = subject.createStore();
        const event = eventOf(checkout, "succeeded", { money });

        const first = await store.settleProviderEvent(event);
        const again = await store.settleProviderEvent(event);

        expect([nameOf(first), nameOf(again)]).toEqual([
          "money-mismatch",
          "money-mismatch",
        ]);
        expect(await stateOf(subject, checkout)).toMatchObject({
          intent: { status: "pending" },
          balance: 0,
          entries: [],
        });
        expect(await settled(subject, checkout, "succeeded")).toEqual([
          "granted",
        ]);
      },
    );

    it("does not reverse for a refund of other money", async () => {
      const checkout = await openCheckout(subject);
      await settled(subject, checkout, "succeeded");

      const outcome = await subject
        .createStore()
        .settleProviderEvent(
          eventOf(checkout, "refunded", { money: OTHER_AMOUNT }),
        );

      expect(nameOf(outcome)).toBe("money-mismatch");
      expect(await stateOf(subject, checkout)).toMatchObject({
        intent: { status: "succeeded" },
        balance: CREDITS,
      });
    });

    it.each(["succeeded", "refunded"] as const)(
      "answers provider mismatch for a %s event of another provider, and moves nothing",
      async (status) => {
        const checkout = await openCheckout(subject);

        const outcome = await subject
          .createStore()
          .settleProviderEvent(eventOf(checkout, status, { provider: "maib" }));

        expect(nameOf(outcome)).toBe("provider-mismatch");
        expect(await stateOf(subject, checkout)).toMatchObject({
          intent: { status: "pending" },
          entries: [],
        });
      },
    );

    it("answers payment id mismatch against the id attached before, and moves nothing", async () => {
      const checkout = await openCheckout(subject);
      const attached = subject.newPaymentId();
      await subject.createStore().attachProviderPaymentId({
        orderRef: checkout.request.orderRef,
        providerPaymentId: attached,
      });

      const answers = await settled(subject, checkout, "succeeded");

      expect(answers).toEqual(["payment-id-mismatch"]);
      expect(await stateOf(subject, checkout)).toMatchObject({
        intent: { status: "pending", providerPaymentId: attached },
        entries: [],
      });
    });

    it("answers payment id taken for an id another intent holds, and writes nothing at all", async () => {
      const first = await openCheckout(subject);
      const second = await openCheckout(subject);
      await settled(subject, first, "succeeded");
      const event = eventOf(second, "succeeded", {
        providerPaymentId: first.paymentId,
        dedupeKey: `${second.paymentId}:succeeded`,
      });

      const outcome = await subject.createStore().settleProviderEvent(event);

      expect(nameOf(outcome)).toBe("payment-id-taken");
      expect(await stateOf(subject, second)).toMatchObject({
        intent: { status: "pending" },
        entries: [],
      });
      expect(await subject.eventHolderOf(event)).toBeUndefined();
    });

    it("records only the event for an order reference nothing holds, and judges a redelivery again", async () => {
      const checkout = newCheckout(subject);

      const unknown = await settled(subject, checkout, "succeeded");

      expect(unknown).toEqual(["no-intent"]);
      expect(await subject.eventHolderOf(eventOf(checkout, "succeeded"))).toBe(
        "own",
      );
      expect((await stateOf(subject, checkout)).entries).toEqual([]);

      await subject.createStore().createPendingIntent(checkout.request);

      expect(await settled(subject, checkout, "succeeded")).toEqual([
        "granted",
      ]);
    });

    it.each([
      [
        "a payment id of 151 characters",
        { providerPaymentId: "p".repeat(151) },
      ],
      ["a payment id with a space", { providerPaymentId: "pay 1" }],
      ["a dedupe key with a space", { dedupeKey: "pay 1:succeeded" }],
      ["an empty dedupe key", { dedupeKey: "" }],
      ["a provider with a colon", { provider: "a:b" }],
    ])(
      "answers invalid event for %s and writes nothing",
      async (_label, change) => {
        const checkout = await openCheckout(subject);
        const event = eventOf(checkout, "succeeded", change);

        const outcome = await subject.createStore().settleProviderEvent(event);

        expect(outcome).toEqual({ kind: "invalid-event" });
        expect(await stateOf(subject, checkout)).toMatchObject({
          intent: { status: "pending" },
          entries: [],
        });
      },
    );

    it("takes a payment id and a dedupe key at their longest", async () => {
      const checkout = await openCheckout(subject);
      const providerPaymentId = subject.newPaymentId().padEnd(150, "x");
      const dedupeKey = subject.newPaymentId().padEnd(255, "!");

      const outcome = await subject
        .createStore()
        .settleProviderEvent(
          eventOf(checkout, "succeeded", { providerPaymentId, dedupeKey }),
        );

      expect(nameOf(outcome)).toBe("granted");
    });

    it("rolls all of a grant back when the balance would leave the safe range (W2-10)", async () => {
      const checkout = await openCheckout(subject, { credits: 2 });
      const { accountId } = checkout.request;
      await subject.plantBalance(accountId, NEAR_HIGHEST_BALANCE);
      const event = eventOf(checkout, "succeeded");

      const outcome = await subject.createStore().settleProviderEvent(event);

      expect(outcome).toEqual({
        kind: "refused",
        code: "BALANCE_OUT_OF_RANGE",
      });
      expect(await stateOf(subject, checkout)).toEqual({
        intent: { ...checkout.request, status: "pending" },
        balance: NEAR_HIGHEST_BALANCE,
        entries: [],
      });
      expect(await subject.eventHolderOf(event)).toBeUndefined();

      await subject.plantBalance(accountId, 0);

      expect(await settled(subject, checkout, "succeeded")).toEqual([
        "granted",
      ]);
    });
  });
}

function describeUnsendableText(subject: PaymentIntentContractSubject): void {
  describe.each(UNSENDABLE_TEXTS)("text holding %s", (_label, text) => {
    it("is answered as an unknown order reference, and records no event", async () => {
      const store = subject.createStore();
      const checkout = newCheckout(subject, { orderRef: text });
      const event = eventOf(checkout, "succeeded");

      expect(await store.findIntent(text)).toBeUndefined();
      expect([
        await store.attachProviderPaymentId({
          orderRef: text,
          providerPaymentId: checkout.paymentId,
        }),
        await store.transition({ orderRef: text, to: "declined" }),
        await store.settleProviderEvent(event),
      ]).toEqual(Array(3).fill({ kind: "no-intent" }));
      expect(await subject.eventHolderOf(event)).toBeUndefined();
    });

    it("is refused by name in every other string a caller supplies", async () => {
      const store = subject.createStore();
      const checkout = await openCheckout(subject);
      const { request } = checkout;

      const attached = await store.attachProviderPaymentId({
        orderRef: request.orderRef,
        providerPaymentId: text,
      });
      const outcomes = await Promise.all(
        [{ dedupeKey: text }, { providerPaymentId: text }, { provider: text }]
          .map((change) => eventOf(checkout, "succeeded", change))
          .map((event) => store.settleProviderEvent(event)),
      );

      expect(attached).toEqual({ kind: "invalid-payment-id" });
      expect(outcomes).toEqual(Array(3).fill({ kind: "invalid-event" }));
      await expect(
        store.createPendingIntent({ ...request, orderRef: text }),
      ).rejects.toThrow("Refusing to create a payment intent");
      expect((await stateOf(subject, checkout)).intent).toEqual({
        ...request,
        status: "pending",
      });
    });
  });
}

function describeTwoOrganizations(subject: PaymentIntentContractSubject): void {
  describe("two organizations (W2-7)", () => {
    it("shows an intent to its own organization alone", async () => {
      const { request, paymentId } = await openCheckout(subject);
      const rival = subject.createRivalStore();
      const { orderRef } = request;

      expect(await rival.findIntent(orderRef)).toBeUndefined();
      expect(
        await rival.attachProviderPaymentId({
          orderRef,
          providerPaymentId: paymentId,
        }),
      ).toEqual({ kind: "no-intent" });
      expect(await rival.transition({ orderRef, to: "declined" })).toEqual({
        kind: "no-intent",
      });
      expect(await subject.createStore().findIntent(orderRef)).toEqual({
        ...request,
        status: "pending",
      });
    });

    it("keeps one organization's ledger out of the other's", async () => {
      const checkout = await openCheckout(subject);
      await settled(subject, checkout, "succeeded");

      const ledger = subject.createLedger("rival");

      expect(await ledger.readBalance(checkout.request.accountId)).toBe(0);
      expect(await ledger.readLedger(checkout.request.accountId)).toEqual([]);
    });

    it("records an event under the rival as no intent, and still grants its own organization (D11)", async () => {
      const checkout = await openCheckout(subject);
      const event = eventOf(checkout, "succeeded");

      const rival = await subject.createRivalStore().settleProviderEvent(event);

      expect(nameOf(rival)).toBe("no-intent");
      expect(await subject.eventHolderOf(event)).toBe("rival");
      expect(await settled(subject, checkout, "succeeded")).toEqual([
        "granted",
      ]);
      expect((await stateOf(subject, checkout)).balance).toBe(CREDITS);
    });

    it("records nothing for an event key the other organization holds", async () => {
      const checkout = await openCheckout(subject);
      await settled(subject, checkout, "succeeded");
      const event = eventOf(checkout, "succeeded");

      const rival = await subject.createRivalStore().settleProviderEvent(event);

      expect(nameOf(rival)).toBe("no-intent");
      expect(await subject.eventHolderOf(event)).toBe("own");
    });

    it("answers payment id taken for an id the other organization's intent holds", async () => {
      const own = await openCheckout(subject);
      await settled(subject, own, "succeeded");
      const other = newCheckout(subject);
      const rival = subject.createRivalStore();
      await rival.createPendingIntent(other.request);

      const attached = await rival.attachProviderPaymentId({
        orderRef: other.request.orderRef,
        providerPaymentId: own.paymentId,
      });
      const event = eventOf(other, "succeeded", {
        providerPaymentId: own.paymentId,
      });
      const settledByRival = await rival.settleProviderEvent(event);

      expect(attached).toEqual({ kind: "payment-id-taken" });
      expect(nameOf(settledByRival)).toBe("payment-id-taken");
      expect(
        await subject.createLedger("rival").readLedger(other.request.accountId),
      ).toEqual([]);
    });
  });
}
