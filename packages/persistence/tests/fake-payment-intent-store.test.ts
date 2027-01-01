import { describe, expect, it } from "vitest";

import { FakeBillingTables } from "../src/fake-billing-tables.js";
import { FakeCreditLedgerStore } from "../src/fake-credit-ledger-store.js";
import { FakePaymentIntentStore } from "../src/fake-payment-intent-store.js";
import { generateAccountId } from "../src/generate-account-id.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import { describePaymentIntentStoreContract } from "./support/payment-intent-contract.js";
import type { PaymentHolder } from "./support/payment-intent-fixtures.js";

const ORGANIZATION_OF: Record<PaymentHolder, typeof FAKE_ORGANIZATION_A> = {
  own: FAKE_ORGANIZATION_A,
  rival: FAKE_ORGANIZATION_B,
};

describe("FakePaymentIntentStore", () => {
  const tables = new FakeBillingTables();

  describePaymentIntentStoreContract({
    createStore: () => new FakePaymentIntentStore(FAKE_ORGANIZATION_A, tables),
    createRivalStore: () =>
      new FakePaymentIntentStore(FAKE_ORGANIZATION_B, tables),
    createLedger: (holder) =>
      new FakeCreditLedgerStore(ORGANIZATION_OF[holder], tables),
    newAccountId: generateAccountId,
    newOrderRef: generateAccountId,
    newPaymentId: () => `pay_${generateAccountId()}`,
    plantBalance: (accountId, balance) => {
      tables.plantBalance(
        { organizationId: FAKE_ORGANIZATION_A, accountId },
        balance,
      );
      return Promise.resolve();
    },
    eventHolderOf: (event) => {
      const organizationId = tables.eventHolderOf(event);
      const holder = (["own", "rival"] as const).find(
        (side) => ORGANIZATION_OF[side] === organizationId,
      );
      return Promise.resolve(holder);
    },
  });

  it("does not let a caller change an intent through what it sent or read", async () => {
    const store = new FakePaymentIntentStore(FAKE_ORGANIZATION_A);
    const money = { amountMinor: 100, currency: "MDL" };
    const request = {
      accountId: generateAccountId(),
      orderRef: generateAccountId(),
      provider: "mock",
      packId: "starter",
      credits: 1,
      money,
    };
    await store.createPendingIntent(request);

    money.amountMinor = 999;
    const read = await store.findIntent(request.orderRef);

    expect(read?.money.amountMinor).toBe(100);
    expect(Object.isFrozen(read)).toBe(true);
    expect(Object.isFrozen(read?.money)).toBe(true);
  });
});
