// The settlement's races and held locks, which only a real database can falsify.
import {
  INTENT_STATUSES,
  PAYMENT_STATUSES,
  isAllowedIntentTransition,
} from "@lemnaria/configurator-domain";
import type { IntentStatus } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  moveIntentStatement,
  settleTransitionStatement,
  settlementStatements,
} from "../../src/payment-intent-statements.js";
import {
  CASE_TIMEOUT_MS,
  RACE_TIMEOUT_MS,
  counting,
  failingAfterTheFirstCommit,
} from "./credit-ledger-race-fixtures.js";
import { executorOf, storeOf } from "./neon-credit-ledger-subject.js";
import type { CreditLedgerDatabase } from "./neon-credit-ledger-subject.js";
import {
  intentStoreOf,
  neonPaymentIntentSubject,
} from "./neon-payment-intent-subject.js";
import {
  CREDITS,
  eventOf,
  grantEntryOf,
  nameOf,
  openCheckout,
  reversalEntryOfCheckout,
  stateOf,
} from "./payment-intent-fixtures.js";
import type { Checkout } from "./payment-intent-fixtures.js";
import {
  grantWrites,
  ownerRowsOf,
  sentBehindTheLock,
  writtenWhileWaiting,
} from "./plant-credit-grant.js";
import type { CommittedBehindTheLock } from "./plant-credit-grant.js";
import {
  plantIntentStatus,
  sentBehindAnOpenSettlement,
} from "./plant-payment-intent.js";

const RACE_ROUNDS = 20;
const SAME_EVENT_CALLS = 10;

export function describeSettlementFalsifiers(
  database: () => CreditLedgerDatabase,
): void {
  const subject = neonPaymentIntentSubject(database);

  const accountOf = ({ request }: Checkout) => ({
    organizationId: database().organizations.a,
    accountId: request.accountId,
  });

  const rowsOf = (checkout: Checkout) =>
    ownerRowsOf(database().ownerUrl, accountOf(checkout));

  const settle = (
    checkout: Checkout,
    status: "succeeded" | "refunded",
    around?: Parameters<typeof intentStoreOf>[2],
  ) =>
    intentStoreOf(database(), "a", around).settleProviderEvent(
      eventOf(checkout, status),
    );

  /** A checkout whose success was settled, so its credits are granted. */
  async function grantedCheckout(): Promise<Checkout> {
    const checkout = await openCheckout(subject);
    await settle(checkout, "succeeded");
    return checkout;
  }

  function reverse(checkout: Checkout, credits: number) {
    const { idempotencyKey, reversesKey } = reversalEntryOfCheckout(checkout);
    return storeOf(database()).reverse({
      accountId: checkout.request.accountId,
      idempotencyKey,
      reversesKey,
      credits,
    });
  }

  function reversalCommitted(
    checkout: Checkout,
    credits: number,
  ): CommittedBehindTheLock {
    const { idempotencyKey, reversesKey } = reversalEntryOfCheckout(checkout);
    const entry = {
      ...accountOf(checkout),
      idempotencyKey,
      reversesKey,
      credits,
    };
    return { kind: "reversal", entry };
  }

  describe("one event settled at once, round after round (W2-16)", () => {
    it(
      "grants once every time",
      async () => {
        for (let round = 0; round < RACE_ROUNDS; round += 1) {
          const checkout = await openCheckout(subject);

          const outcomes = await Promise.all(
            Array.from({ length: SAME_EVENT_CALLS }, () =>
              settle(checkout, "succeeded"),
            ),
          );

          expect(outcomes.map(nameOf).sort()).toEqual([
            ...Array<string>(SAME_EVENT_CALLS - 1).fill("already-settled"),
            "granted",
          ]);
          expect(await rowsOf(checkout)).toMatchObject({ balance: CREDITS });
          expect((await rowsOf(checkout)).entries).toHaveLength(1);
        }
      },
      RACE_TIMEOUT_MS,
    );

    it(
      "nets a success and a refund arriving together to nothing, in either order",
      async () => {
        for (let round = 0; round < RACE_ROUNDS; round += 1) {
          const checkout = await openCheckout(subject);

          await Promise.all(
            (["succeeded", "refunded"] as const).map((status) =>
              settle(checkout, status),
            ),
          );

          const { intent, balance } = await stateOf(subject, checkout);
          expect([intent?.status, balance]).toEqual(["refunded", 0]);
        }
      },
      RACE_TIMEOUT_MS,
    );
  });

  // Events under one key queue on the dedupe row, so the guards behind it are only reached under different keys.
  describe("one payment settled at once with no shared event row", () => {
    const grantedOnce = { balance: CREDITS, entries: 1 };
    const heldBy = async (checkout: Checkout) => {
      const { balance, entries } = await rowsOf(checkout);
      return { balance, entries: entries.length };
    };

    it(
      "grants once for ten events under ten keys, round after round",
      async () => {
        for (let round = 0; round < RACE_ROUNDS; round += 1) {
          const checkout = await openCheckout(subject);

          const outcomes = await Promise.all(
            Array.from({ length: SAME_EVENT_CALLS }, (_, call) =>
              intentStoreOf(database()).settleProviderEvent(
                eventOf(checkout, "succeeded", {
                  dedupeKey: `${checkout.paymentId}:${String(call)}`,
                }),
              ),
            ),
          );

          expect(outcomes.map(nameOf).sort()).toEqual([
            ...Array<string>(SAME_EVENT_CALLS - 1).fill("already-settled"),
            "granted",
          ]);
          expect(await heldBy(checkout)).toEqual(grantedOnce);
        }
      },
      RACE_TIMEOUT_MS,
    );

    it(
      "grants once when a reading with no event row races the event",
      async () => {
        for (let round = 0; round < RACE_ROUNDS; round += 1) {
          const checkout = await openCheckout(subject);
          const reading = eventOf(checkout, "succeeded");

          const [, outcome] = await Promise.all([
            executorOf(database(), "a").queryAll(
              (scope) => settlementStatements(scope, reading),
              { isolation: "ReadCommitted" },
            ),
            settle(checkout, "succeeded"),
          ]);

          expect(["granted", "already-settled"]).toContain(nameOf(outcome));
          expect(await heldBy(checkout)).toEqual(grantedOnce);
        }
      },
      RACE_TIMEOUT_MS,
    );
  });

  describe("a settlement that waits for another's open transaction", () => {
    const openSettlement = (
      checkout: Checkout,
      status: "succeeded" | "refunded",
    ) => ({
      organizationId: database().organizations.a,
      orderRef: checkout.request.orderRef,
      status,
      providerPaymentId: checkout.paymentId,
      ledgerWrites:
        status === "succeeded"
          ? grantWrites({
              ...accountOf(checkout),
              idempotencyKey: grantEntryOf(checkout).idempotencyKey,
              credits: CREDITS,
            })
          : [],
    });

    it.each([
      ["a refund", "succeeded", "refunded", "reversed", 2],
      ["a success", "refunded", "succeeded", "transition-refused", 0],
      ["a second success", "succeeded", "succeeded", "already-settled", 1],
    ] as const)(
      "judges %s against what the open one commits",
      async (_label, open, waiting, expected, entries) => {
        const checkout = await openCheckout(subject);
        const counter = { sends: 0 };

        const outcome = await sentBehindAnOpenSettlement(
          database().ownerUrl,
          openSettlement(checkout, open),
          () => settle(checkout, waiting, counting(counter)),
        );

        expect(nameOf(outcome)).toBe(expected);
        expect(counter.sends).toBe(1);
        const rows = await rowsOf(checkout);
        expect(rows.entries).toHaveLength(entries);
        expect(rows.balance ?? 0).toBe(waiting === open ? CREDITS : 0);
      },
      CASE_TIMEOUT_MS,
    );
  });

  describe("a refund settled against reverse()", () => {
    it.each([
      ["the whole grant", CREDITS, 0, ["reversed", "already-settled"]],
      [
        "part of the grant",
        CREDITS - 2,
        2,
        ["reversed", "partial-reversal-held"],
      ],
    ])(
      "racing for %s leaves one reversal and no deadlock",
      async (_label, credits, left, allowed) => {
        for (let round = 0; round < RACE_ROUNDS; round += 1) {
          const checkout = await grantedCheckout();

          const [settled, reversed] = await Promise.all([
            settle(checkout, "refunded"),
            reverse(checkout, credits),
          ]);

          const { entries, balance } = await rowsOf(checkout);
          expect(entries).toHaveLength(2);
          expect(allowed).toContain(nameOf(settled));
          // Whichever wrote the reversal, the balance is what that entry left.
          const isSettlementFirst = nameOf(settled) === "reversed";
          expect(balance).toBe(isSettlementFirst ? 0 : left);
          expect(reversed.kind).toBe(
            !isSettlementFirst
              ? "appended"
              : credits === CREDITS
                ? "replayed"
                : "refused",
          );
        }
      },
      RACE_TIMEOUT_MS,
    );

    it.each([
      ["a full reversal", CREDITS, "already-settled", 0],
      ["a partial reversal", CREDITS - 2, "partial-reversal-held", 2],
    ])(
      "answers %s committed after its snapshot, and takes nothing more",
      async (_label, credits, expected, balance) => {
        const checkout = await grantedCheckout();
        const counter = { sends: 0 };

        const outcome = await sentBehindTheLock(
          database().ownerUrl,
          reversalCommitted(checkout, credits),
          () => settle(checkout, "refunded", counting(counter)),
        );

        expect(nameOf(outcome)).toBe(expected);
        expect(counter.sends).toBe(1);
        expect((await rowsOf(checkout)).balance).toBe(balance);
        expect((await stateOf(subject, checkout)).intent?.status).toBe(
          "refunded",
        );
      },
      CASE_TIMEOUT_MS,
    );

    // A settlement that inserted before it locked would hold the reversal's key here while it waits for the row, and
    // the other writer's insert of that key would close the cycle.
    it(
      "waits for the balance row before it inserts, so a writer holding the row can still insert the same key",
      async () => {
        const checkout = await grantedCheckout();

        const outcome = await writtenWhileWaiting(
          database().ownerUrl,
          reversalCommitted(checkout, CREDITS),
          () => settle(checkout, "refunded"),
        );

        expect(nameOf(outcome)).toBe("already-settled");
        expect(await rowsOf(checkout)).toMatchObject({ balance: 0 });
      },
      CASE_TIMEOUT_MS,
    );
  });

  describe("a grant that waits for the balance row", () => {
    it(
      "adds to what the other writer left",
      async () => {
        const first = await grantedCheckout();
        const second = await openCheckout(subject, {
          accountId: first.request.accountId,
        });
        const entry = {
          ...accountOf(first),
          idempotencyKey: "spend:mint:behind-the-lock",
          credits: 2,
        };

        const outcome = await sentBehindTheLock(
          database().ownerUrl,
          { kind: "spend", entry },
          () => settle(second, "succeeded"),
        );

        expect(nameOf(outcome)).toBe("granted");
        expect((await rowsOf(first)).balance).toBe(2 * CREDITS - 2);
      },
      CASE_TIMEOUT_MS,
    );
  });

  describe("a committed settlement whose reply was lost (W2-19)", () => {
    // The executor repeats this failure, as it does a reply lost in the shape ADR 0197 measured.
    const lost = () => new SyntaxError("Unexpected end of JSON input");

    it.each(["succeeded", "refunded"] as const)(
      "moves the balance once for a %s event",
      async (status) => {
        const checkout =
          status === "succeeded"
            ? await openCheckout(subject)
            : await grantedCheckout();
        const counter = { sends: 0 };

        const outcome = await settle(
          checkout,
          status,
          failingAfterTheFirstCommit(counter, lost()),
        );

        expect(nameOf(outcome)).toBe("already-settled");
        expect(counter.sends).toBe(2);
        const rows = await rowsOf(checkout);
        expect(rows.balance).toBe(status === "succeeded" ? CREDITS : 0);
        expect(rows.entries).toHaveLength(status === "succeeded" ? 1 : 2);
        expect(
          rows.entries.map(({ idempotencyKey }) => idempotencyKey),
        ).toContain(grantEntryOf(checkout).idempotencyKey);
      },
      CASE_TIMEOUT_MS,
    );
  });

  describe("the transition changes a row for exactly the allowed pairs (W2-15)", () => {
    const pairsTo = (targets: readonly IntentStatus[]) =>
      INTENT_STATUSES.flatMap((from) => targets.map((to) => ({ from, to })));

    async function intentIn(from: IntentStatus): Promise<Checkout> {
      const checkout = await openCheckout(subject);
      await plantIntentStatus(database().ownerUrl, {
        organizationId: database().organizations.a,
        orderRef: checkout.request.orderRef,
        status: from,
      });
      return checkout;
    }

    it(
      "by status alone, over all twenty-five",
      async () => {
        const changed: string[] = [];
        for (const { from, to } of pairsTo(INTENT_STATUSES)) {
          const { request } = await intentIn(from);
          const move = { orderRef: request.orderRef, to };
          const rows = await executorOf(database(), "a").queryOne((scope) =>
            moveIntentStatement(scope, move),
          );
          if (rows.length === 1) changed.push(`${from} to ${to}`);
        }

        expect(changed).toEqual(
          pairsTo(INTENT_STATUSES)
            .filter(({ from, to }) => isAllowedIntentTransition(from, to))
            .map(({ from, to }) => `${from} to ${to}`),
        );
      },
      RACE_TIMEOUT_MS,
    );

    it(
      "by a settlement's reading, over every status a provider reports",
      async () => {
        const changed: string[] = [];
        for (const { from, to } of pairsTo(PAYMENT_STATUSES)) {
          const checkout = await intentIn(from);
          const reading = eventOf(checkout, to as "succeeded");
          const rows = await executorOf(database(), "a").queryOne((scope) =>
            settleTransitionStatement(scope, reading),
          );
          if (rows.length === 1) changed.push(`${from} to ${to}`);
        }

        expect(changed).toEqual(
          pairsTo(PAYMENT_STATUSES)
            .filter(({ from, to }) => isAllowedIntentTransition(from, to))
            .map(({ from, to }) => `${from} to ${to}`),
        );
      },
      RACE_TIMEOUT_MS,
    );
  });
}
