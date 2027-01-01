import { balanceOf } from "@lemnaria/configurator-domain";

import type { StoredCreditEntry } from "./credit-ledger-store.js";
import type { OrganizationId } from "./organization-directory.js";
import type { StoredPaymentIntent } from "./payment-intent-store.js";

export interface FakeBillingAccount {
  readonly organizationId: OrganizationId;
  readonly accountId: string;
}

export interface FakeIntentKey {
  readonly organizationId: OrganizationId;
  readonly orderRef: string;
}

/** A provider event's global key. */
export interface FakeEventKey {
  readonly provider: string;
  readonly dedupeKey: string;
}

export type FakeLedgerAppend =
  | { readonly kind: "appended"; readonly balanceAfter: number }
  | { readonly kind: "out-of-range" };

/**
 * The billing tables in memory, for every organization: stores over one instance share one database. A balance row is
 * kept beside the entries and moved by each append, as the database keeps it, never derived from them.
 */
export class FakeBillingTables {
  private readonly entriesByAccount = new Map<string, StoredCreditEntry[]>();
  private readonly balanceRowsByAccount = new Map<string, number>();
  private readonly intentsByKey = new Map<string, StoredPaymentIntent>();
  private readonly organizationsByEvent = new Map<string, OrganizationId>();

  entriesOf(account: FakeBillingAccount): readonly StoredCreditEntry[] {
    return [...(this.entriesByAccount.get(keyOf(account)) ?? [])];
  }

  balanceRowOf(account: FakeBillingAccount): number {
    return this.balanceRowsByAccount.get(keyOf(account)) ?? 0;
  }

  hasBalanceRow(account: FakeBillingAccount): boolean {
    return this.balanceRowsByAccount.has(keyOf(account));
  }

  /** Writes the entry and moves the balance together, or neither when the balance would leave the safe range. It
   *  throws for what the table's unique keys refuse, a held key or a grant's second reversal: the caller judges. */
  append(
    account: FakeBillingAccount,
    entry: StoredCreditEntry,
  ): FakeLedgerAppend {
    this.requireUnheld(account, entry);
    const balanceAfter = this.balanceRowOf(account) + balanceOf([entry]);
    if (!Number.isSafeInteger(balanceAfter)) return { kind: "out-of-range" };
    this.entriesByAccount.set(keyOf(account), [
      ...this.entriesOf(account),
      Object.freeze({ ...entry }),
    ]);
    this.balanceRowsByAccount.set(keyOf(account), balanceAfter);
    return { kind: "appended", balanceAfter };
  }

  private requireUnheld(
    account: FakeBillingAccount,
    entry: StoredCreditEntry,
  ): void {
    const entries = this.entriesOf(account);
    if (entries.some((held) => held.idempotencyKey === entry.idempotencyKey)) {
      throw new Error("The account already holds an entry under this key");
    }
    if (entry.kind === "reversal" && isReversed(entries, entry.reversesKey)) {
      throw new Error("The account already holds a reversal of this grant");
    }
  }

  intentOf(key: FakeIntentKey): StoredPaymentIntent | undefined {
    return this.intentsByKey.get(intentKeyOf(key));
  }

  saveIntent(key: FakeIntentKey, intent: StoredPaymentIntent): void {
    const money = Object.freeze({ ...intent.money });
    this.intentsByKey.set(
      intentKeyOf(key),
      Object.freeze({ ...intent, money }),
    );
  }

  /** Whether another intent, of any organization, holds the provider's payment id: the table's global key. */
  isPaymentIdHeldElsewhere(
    key: FakeIntentKey,
    { provider, providerPaymentId }: StoredPaymentIntent,
  ): boolean {
    return [...this.intentsByKey].some(
      ([held, intent]) =>
        held !== intentKeyOf(key) &&
        intent.provider === provider &&
        intent.providerPaymentId === providerPaymentId,
    );
  }

  /** The first organization to record an event's key keeps it; a repeat records nothing. */
  recordEvent(organizationId: OrganizationId, event: FakeEventKey): void {
    if (this.eventHolderOf(event) !== undefined) return;
    this.organizationsByEvent.set(eventKeyOf(event), organizationId);
  }

  eventHolderOf(event: FakeEventKey): OrganizationId | undefined {
    return this.organizationsByEvent.get(eventKeyOf(event));
  }

  /** For tests: sets a balance no sequence of appends could reach. */
  plantBalance(account: FakeBillingAccount, balance: number): void {
    this.balanceRowsByAccount.set(keyOf(account), balance);
  }
}

function isReversed(
  entries: readonly StoredCreditEntry[],
  grantKey: string,
): boolean {
  return entries.some(
    (held) => held.kind === "reversal" && held.reversesKey === grantKey,
  );
}

function keyOf({ organizationId, accountId }: FakeBillingAccount): string {
  return JSON.stringify([organizationId, accountId]);
}

function intentKeyOf({ organizationId, orderRef }: FakeIntentKey): string {
  return JSON.stringify([organizationId, orderRef]);
}

function eventKeyOf({ provider, dedupeKey }: FakeEventKey): string {
  return JSON.stringify([provider, dedupeKey]);
}
