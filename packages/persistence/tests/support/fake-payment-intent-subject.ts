// The payment intent contract's subject over the fakes: two organizations of one set of in-memory billing tables.
import { FakeBillingTables } from "../../src/fake-billing-tables.js";
import { FakeCreditLedgerStore } from "../../src/fake-credit-ledger-store.js";
import { FakePaymentIntentStore } from "../../src/fake-payment-intent-store.js";
import { generateAccountId } from "../../src/generate-account-id.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./fake-organizations.js";
import type {
  PaymentHolder,
  PaymentIntentContractSubject,
} from "./payment-intent-fixtures.js";

const ORGANIZATION_OF: Record<PaymentHolder, typeof FAKE_ORGANIZATION_A> = {
  own: FAKE_ORGANIZATION_A,
  rival: FAKE_ORGANIZATION_B,
};

export function fakePaymentIntentSubject(): PaymentIntentContractSubject {
  const tables = new FakeBillingTables();
  return {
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
  };
}
