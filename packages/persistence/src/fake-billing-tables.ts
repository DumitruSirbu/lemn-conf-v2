import { balanceOf } from "@lemnaria/configurator-domain";

import type { StoredCreditEntry } from "./credit-ledger-store.js";
import type { OrganizationId } from "./organization-directory.js";

export interface FakeBillingAccount {
  readonly organizationId: OrganizationId;
  readonly accountId: string;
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
   *  judges nothing else: the caller has judged the entry. */
  append(
    account: FakeBillingAccount,
    entry: StoredCreditEntry,
  ): FakeLedgerAppend {
    const balanceAfter = this.balanceRowOf(account) + balanceOf([entry]);
    if (!Number.isSafeInteger(balanceAfter)) return { kind: "out-of-range" };
    this.entriesByAccount.set(keyOf(account), [
      ...this.entriesOf(account),
      Object.freeze({ ...entry }),
    ]);
    this.balanceRowsByAccount.set(keyOf(account), balanceAfter);
    return { kind: "appended", balanceAfter };
  }

  /** For tests: sets a balance no sequence of appends could reach. */
  plantBalance(account: FakeBillingAccount, balance: number): void {
    this.balanceRowsByAccount.set(keyOf(account), balance);
  }
}

function keyOf({ organizationId, accountId }: FakeBillingAccount): string {
  return JSON.stringify([organizationId, accountId]);
}
