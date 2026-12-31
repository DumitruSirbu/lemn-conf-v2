import { describe, expect, it } from "vitest";

import { FakeBillingTables } from "../src/fake-billing-tables.js";
import { FakeCreditLedgerStore } from "../src/fake-credit-ledger-store.js";
import { generateAccountId } from "../src/generate-account-id.js";
import { describeCreditLedgerStoreContract } from "./support/credit-ledger-contract.js";
import type { LedgerHolder } from "./support/credit-ledger-contract.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";

const PROPERTY_RUNS = 100;
const ORGANIZATION_OF: Record<LedgerHolder, typeof FAKE_ORGANIZATION_A> = {
  own: FAKE_ORGANIZATION_A,
  rival: FAKE_ORGANIZATION_B,
};

describe("FakeCreditLedgerStore", () => {
  const tables = new FakeBillingTables();
  const ownAccount = (accountId: string) => ({
    organizationId: FAKE_ORGANIZATION_A,
    accountId,
  });

  describeCreditLedgerStoreContract({
    createStore: () => new FakeCreditLedgerStore(FAKE_ORGANIZATION_A, tables),
    createRivalStore: () =>
      new FakeCreditLedgerStore(FAKE_ORGANIZATION_B, tables),
    newAccountId: generateAccountId,
    plantGrant: (holder, { accountId, idempotencyKey, credits }) => {
      tables.append(
        { organizationId: ORGANIZATION_OF[holder], accountId },
        { kind: "grant", idempotencyKey, credits },
      );
      return Promise.resolve();
    },
    plantBalance: (accountId, balance) => {
      tables.plantBalance(ownAccount(accountId), balance);
      return Promise.resolve();
    },
    plantReversal: ({ accountId, ...reversal }) => {
      tables.append(ownAccount(accountId), { kind: "reversal", ...reversal });
      return Promise.resolve();
    },
    hasBalanceRow: (accountId) =>
      Promise.resolve(tables.hasBalanceRow(ownAccount(accountId))),
    propertyRuns: PROPERTY_RUNS,
  });

  describe("its tables", () => {
    it("answer the balance row, not a sum of the entries", async () => {
      const own = new FakeBillingTables();
      const store = new FakeCreditLedgerStore(FAKE_ORGANIZATION_A, own);
      const accountId = generateAccountId();

      own.plantBalance(ownAccount(accountId), 7);

      expect(await store.readBalance(accountId)).toBe(7);
      expect(await store.readLedger(accountId)).toEqual([]);
    });

    it("refuse a grant past the highest storable balance, writing nothing", () => {
      const own = new FakeBillingTables();
      const account = ownAccount(generateAccountId());
      const grant = (credits: number) =>
        own.append(account, {
          kind: "grant",
          idempotencyKey: `grant:mock:${String(credits)}`,
          credits,
        });
      own.plantBalance(account, Number.MAX_SAFE_INTEGER - 1);

      const past = grant(2);
      const onto = grant(1);

      expect(past).toEqual({ kind: "out-of-range" });
      expect(onto).toEqual({
        kind: "appended",
        balanceAfter: Number.MAX_SAFE_INTEGER,
      });
      expect(own.entriesOf(account)).toHaveLength(1);
    });

    it.each([
      [
        "a key the account holds",
        { kind: "grant", idempotencyKey: "grant:mock:1", credits: 1 },
      ],
      [
        "a second reversal of one grant",
        {
          kind: "reversal",
          idempotencyKey: "reversal:mock:other",
          credits: 1,
          reversesKey: "grant:mock:1",
        },
      ],
    ] as const)(
      "throw for %s, leaving the entries and the balance as they were",
      (_label, second) => {
        const own = new FakeBillingTables();
        const account = ownAccount(generateAccountId());
        own.append(account, {
          kind: "grant",
          idempotencyKey: "grant:mock:1",
          credits: 5,
        });
        own.append(account, {
          kind: "reversal",
          idempotencyKey: "reversal:mock:1",
          credits: 2,
          reversesKey: "grant:mock:1",
        });
        const before = own.entriesOf(account);

        expect(() => own.append(account, second)).toThrow(/already holds/);

        expect(own.entriesOf(account)).toEqual(before);
        expect(own.balanceRowOf(account)).toBe(3);
      },
    );

    it("take one key in each account and each organization", () => {
      const own = new FakeBillingTables();
      const accountId = generateAccountId();
      const accounts = [
        ownAccount(accountId),
        ownAccount(generateAccountId()),
        { organizationId: FAKE_ORGANIZATION_B, accountId },
      ];

      const appended = accounts.map((account) =>
        own.append(account, {
          kind: "grant",
          idempotencyKey: "grant:mock:1",
          credits: 1,
        }),
      );

      expect(appended.map(({ kind }) => kind)).toEqual([
        "appended",
        "appended",
        "appended",
      ]);
    });

    it("hold their own entries, which a caller cannot change through what it read or sent", () => {
      const own = new FakeBillingTables();
      const account = ownAccount(generateAccountId());
      const sent = {
        kind: "grant" as const,
        idempotencyKey: "grant:mock:1",
        credits: 5,
      };
      own.append(account, sent);

      sent.credits = 500;
      (own.entriesOf(account) as unknown[]).pop();

      expect(own.entriesOf(account)).toEqual([{ ...sent, credits: 5 }]);
      expect(Object.isFrozen(own.entriesOf(account)[0])).toBe(true);
    });
  });
});
