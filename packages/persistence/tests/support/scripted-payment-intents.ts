// `NeonPaymentIntentStore` over a driver that answers what a case scripts, with the requests and rows the offline
// intent cases share.
import type {
  PaymentStatus,
  ProviderEvent,
} from "@lemnaria/configurator-domain";

import { NeonPaymentIntentStore } from "../../src/neon-payment-intent-store.js";
import type { Row } from "../../src/neon-row-guards.js";
import { parseOrganizationId } from "../../src/organization-directory.js";
import {
  asNeonExecutor,
  newRecordingExecutor,
} from "./recording-scoped-executor.js";

export { driverError } from "./scripted-credit-ledger.js";

export const ORGANIZATION = parseOrganizationId(73_162);
export const ACCOUNT_ID = "A".repeat(21);
export const ORDER_REF = "O".repeat(21);
export const PAYMENT_ID = "pay_1";

export const intentRequest = {
  accountId: ACCOUNT_ID,
  orderRef: ORDER_REF,
  provider: "mock",
  packId: "starter",
  credits: 5,
  money: { amountMinor: 9_900, currency: "MDL" },
};

export const attachment = {
  orderRef: ORDER_REF,
  providerPaymentId: PAYMENT_ID,
};

export function eventReporting(status: PaymentStatus): ProviderEvent {
  return {
    provider: "mock",
    dedupeKey: `${PAYMENT_ID}:${status}`,
    providerPaymentId: PAYMENT_ID,
    orderRef: ORDER_REF,
    status,
    money: intentRequest.money,
  };
}

/** A reading, as a reconciliation would hold it: no dedupe key. */
export function readingReporting(status: PaymentStatus) {
  const { provider, providerPaymentId, orderRef, money } =
    eventReporting(status);
  return { provider, providerPaymentId, orderRef, status, money };
}

/** The intent of `intentRequest` as a statement returns it, unless `change` says otherwise. */
export function intentRow(change: Record<string, unknown> = {}): Row {
  return {
    account_id: ACCOUNT_ID,
    order_ref: ORDER_REF,
    provider: "mock",
    pack_id: "starter",
    credits: 5,
    amount_minor: "9900",
    currency: "MDL",
    status: "pending",
    provider_payment_id: null,
    ...change,
  };
}

/** One transaction's rows, statement by statement, or a value for the driver to throw. */
export type Reply = readonly (readonly Row[])[] | { readonly thrown: unknown };

export const thrown = (failure: unknown): Reply => ({ thrown: failure });

/** A store whose transactions are answered in turn; a send past the script is itself a driver failure. */
export function storeAnswering(...replies: readonly Reply[]) {
  const pending = [...replies];
  const { executor, transactions } = newRecordingExecutor(ORGANIZATION, () => {
    const reply =
      pending.shift() ?? thrown(new Error("a send nobody scripted"));
    if ("thrown" in reply) throw reply.thrown;
    return [[], ...reply];
  });
  const store = new NeonPaymentIntentStore(asNeonExecutor(executor));
  return { store, transactions };
}
