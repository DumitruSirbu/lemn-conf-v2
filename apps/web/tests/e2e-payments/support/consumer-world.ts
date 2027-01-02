import {
  deleteRateLimitCountersForTests,
  newStaffFixtureMarker,
  plantStaffAccountForTests,
  removeStaffFixturesForTests,
  type OrganizationId,
} from "@lemnaria/persistence";

import {
  DIGEST_KEY_BYTES,
  keyedDigest,
} from "../../../src/lib/server/digest/keyed-digest";
import { ACCOUNT_KIND } from "../../../src/lib/server/rate-limit/bucket-subject";
import { PAYMENT_CHECKOUT_BY_ACCOUNT_POLICY } from "../../../src/lib/server/rate-limit/limit-policy";
import { secretOfThisRun } from "../../e2e/support/e2e-rate-limit-run";
import {
  mintSessionValue,
  sessionTokenHashOf,
} from "../../e2e/support/staff-session";
import { ownerQuery } from "../../e2e-signup/support/owner-database";

// What the payment runs plant on the test database and take away again: the host row that maps the consumer
// organization, one confirmed client of it with a live session, and that account's billing rows. Every statement names
// the planted account, its payments or the planted host, so nothing else can be removed.

/** Organization 1, the consumer platform (migration 0036). */
export const CONSUMER_ORGANIZATION = 1 as unknown as OrganizationId;
export const CONSUMER_HOST = "platform.localhost";

const SETTLED_STATUSES = ["succeeded", "declined", "refunded"] as const;

export interface PlantedHost {
  /** Whether this run added the row, and so may remove it. */
  readonly isOurs: boolean;
}

export interface Buyer {
  readonly marker: string;
  readonly accountId: string;
  readonly sessionValue: string;
}

export async function plantConsumerHost(): Promise<PlantedHost> {
  const added = await ownerQuery(
    `insert into organization_domains (host, organization_id, kind, verified_at)
     values ($1, 1, 'custom', now()) on conflict (host) do nothing returning host`,
    [CONSUMER_HOST],
  );
  const [row] = await ownerQuery(
    "select organization_id from organization_domains where host = $1",
    [CONSUMER_HOST],
  );
  if (Number(row?.organization_id) !== 1) {
    throw new Error(`${CONSUMER_HOST} is mapped to another organization`);
  }
  return { isOurs: added.length > 0 };
}

export async function removeConsumerHost({
  isOurs,
}: PlantedHost): Promise<void> {
  if (!isOurs) return;
  await ownerQuery(
    "delete from organization_domains where host = $1 and organization_id = 1",
    [CONSUMER_HOST],
  );
}

export async function plantBuyer(): Promise<Buyer> {
  const marker = newStaffFixtureMarker();
  const sessionValue = mintSessionValue();
  const { accountId } = await plantStaffAccountForTests(marker, {
    role: "client",
    sessionTokenHash: sessionTokenHashOf(sessionValue),
    organizationId: CONSUMER_ORGANIZATION,
  });
  return { marker, accountId, sessionValue };
}

export interface OrderRows {
  readonly status: string;
  readonly providerPaymentId: string;
  readonly credits: number;
  readonly money: { readonly amountMinor: number; readonly currency: string };
  readonly eventStatuses: readonly string[];
}

/** The one intent of an order reference under the buyer, with the events recorded for its payment. */
export async function orderRowsOf(
  { accountId }: Buyer,
  orderRef: string,
): Promise<OrderRows> {
  const intents = await ownerQuery(
    `select status, provider_payment_id, credits, amount_minor, currency from payment_intents
     where organization_id = 1 and account_id = $1 and order_ref = $2`,
    [accountId, orderRef],
  );
  const [intent] = intents;
  if (intents.length !== 1 || intent === undefined) {
    throw new Error(`expected one intent, read ${String(intents.length)}`);
  }
  const providerPaymentId = String(intent.provider_payment_id);
  const events = await ownerQuery(
    `select event_status from provider_events
     where organization_id = 1 and provider = 'mock' and dedupe_key = any($1::text[])
     order by event_status`,
    [dedupeKeysOf([providerPaymentId])],
  );
  return {
    status: String(intent.status),
    providerPaymentId,
    credits: Number(intent.credits),
    money: {
      amountMinor: Number(intent.amount_minor),
      currency: String(intent.currency),
    },
    eventStatuses: events.map((event) => String(event.event_status)),
  };
}

export interface LedgerRows {
  readonly kinds: readonly string[];
  readonly balance: number;
}

export async function ledgerRowsOf({ accountId }: Buyer): Promise<LedgerRows> {
  const entries = await ownerQuery(
    `select kind from credit_ledger_entries
     where organization_id = 1 and account_id = $1 order by kind`,
    [accountId],
  );
  const [held] = await ownerQuery(
    "select balance from credit_balances where organization_id = 1 and account_id = $1",
    [accountId],
  );
  return {
    kinds: entries.map((entry) => String(entry.kind)),
    balance: Number(held?.balance ?? 0),
  };
}

export async function removeBuyer(buyer: Buyer): Promise<void> {
  await removeBillingRowsOf(buyer.accountId);
  await deleteRateLimitCountersForTests(CONSUMER_ORGANIZATION, [
    checkoutCounterKeyOf(buyer.accountId),
  ]);
  await removeStaffFixturesForTests(buyer.marker);
}

async function removeBillingRowsOf(accountId: string): Promise<void> {
  const intents = await ownerQuery(
    "select provider_payment_id from payment_intents where organization_id = 1 and account_id = $1",
    [accountId],
  );
  const paymentIds = intents.map((row) => String(row.provider_payment_id));
  await ownerQuery(
    `delete from provider_events
     where organization_id = 1 and provider = 'mock' and dedupe_key = any($1::text[])`,
    [dedupeKeysOf(paymentIds)],
  );
  for (const table of [
    "credit_ledger_entries",
    "credit_balances",
    "payment_intents",
  ]) {
    await ownerQuery(
      `delete from ${table} where organization_id = 1 and account_id = $1`,
      [accountId],
    );
  }
}

/** The mock's dedupe key is its payment id and the event's status. */
function dedupeKeysOf(paymentIds: readonly string[]): string[] {
  return paymentIds.flatMap((paymentId) =>
    SETTLED_STATUSES.map((status) => `${paymentId}:${status}`),
  );
}

// `bucketKeyOfBlock` counts under Lemnaria; this counter is the consumer organization's.
function checkoutCounterKeyOf(accountId: string): string {
  const key = Buffer.from(secretOfThisRun(), "hex");
  if (key.length !== DIGEST_KEY_BYTES) {
    throw new Error("the run's secret has the wrong length");
  }
  return keyedDigest(key, {
    purpose: "rate-limit-bucket",
    fields: {
      organizationId: String(CONSUMER_ORGANIZATION),
      policyName: PAYMENT_CHECKOUT_BY_ACCOUNT_POLICY.name,
      subjectKind: ACCOUNT_KIND,
      subject: accountId,
    },
  });
}
