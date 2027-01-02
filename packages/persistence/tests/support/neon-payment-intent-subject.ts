import { neon } from "@neondatabase/serverless";

import { NeonPaymentIntentStore } from "../../src/neon-payment-intent-store.js";
import { newTestAccountId } from "./entitlement-test-rows.js";
import { executorOf, storeOf } from "./neon-credit-ledger-subject.js";
import type {
  CreditLedgerDatabase,
  Send,
} from "./neon-credit-ledger-subject.js";
import type {
  EventKey,
  PaymentHolder,
  PaymentIntentContractSubject,
} from "./payment-intent-fixtures.js";
import { plantCreditBalance } from "./plant-credit-grant.js";
import type { TestOrganizationPair } from "./test-organizations.js";

const ORGANIZATION_OF: Record<PaymentHolder, keyof TestOrganizationPair> = {
  own: "a",
  rival: "b",
};

export function intentStoreOf(
  database: CreditLedgerDatabase,
  organization: keyof TestOrganizationPair = "a",
  around?: (send: Send) => Send,
): NeonPaymentIntentStore {
  return new NeonPaymentIntentStore(executorOf(database, organization, around));
}

/** Which of the file's two organizations holds the event's row, read as the owner. */
async function eventHolderOf(
  { ownerUrl, organizations }: CreditLedgerDatabase,
  { provider, dedupeKey }: EventKey,
): Promise<PaymentHolder | undefined> {
  const rows = (await neon(ownerUrl).query(
    "select organization_id::text as organization_id from provider_events where provider = $1 and dedupe_key = $2",
    [provider, dedupeKey],
  )) as { organization_id: string }[];
  const [row] = rows;
  if (row === undefined) return undefined;
  const holder = (["own", "rival"] as const).find(
    (side) =>
      String(organizations[ORGANIZATION_OF[side]]) === row.organization_id,
  );
  if (holder === undefined) {
    throw new Error("an organization of neither side holds the event");
  }
  return holder;
}

/** The intent contract's subject over Neon. `database` is read in each case, after the file's `beforeAll` made it. */
export function neonPaymentIntentSubject(
  database: () => CreditLedgerDatabase,
): PaymentIntentContractSubject {
  return {
    createStore: () => intentStoreOf(database()),
    createRivalStore: () => intentStoreOf(database(), "b"),
    createLedger: (holder) => storeOf(database(), ORGANIZATION_OF[holder]),
    newAccountId: newTestAccountId,
    newOrderRef: newTestAccountId,
    // A payment id is global and rows of earlier runs may remain, so each is random.
    newPaymentId: () => `pay_${newTestAccountId()}`,
    plantBalance: (accountId, balance) =>
      plantCreditBalance(database().ownerUrl, {
        organizationId: database().organizations.a,
        accountId,
        balance,
      }),
    eventHolderOf: (event) => eventHolderOf(database(), event),
  };
}
