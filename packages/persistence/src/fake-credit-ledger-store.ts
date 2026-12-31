import { judgeCreditEntry } from "@lemnaria/configurator-domain";
import type { CreditReversal } from "@lemnaria/configurator-domain";

import { requireAccountIdShape } from "./account-id-shape.js";
import {
  refusalOfMalformedReversal,
  refusalOfMalformedSpend,
  requireSpendRequest,
} from "./credit-ledger-store.js";
import type {
  CreditLedgerRefusalCode,
  CreditLedgerStore,
  CreditReversalOutcome,
  CreditReversalRequest,
  CreditSpendOutcome,
  CreditSpendRequest,
  CreditWriteOutcome,
  StoredCreditEntry,
  StoredCreditSpend,
} from "./credit-ledger-store.js";
import { FakeBillingTables } from "./fake-billing-tables.js";
import type { FakeBillingAccount } from "./fake-billing-tables.js";
import type { OrganizationId } from "./organization-directory.js";

/**
 * In-memory `CreditLedgerStore` for one organization, judging with `judgeCreditEntry` over the account's full ledger.
 * It is atomic only because no write awaits between its read and its append, so it proves nothing about concurrency.
 */
export class FakeCreditLedgerStore implements CreditLedgerStore {
  readonly organizationId: OrganizationId;
  private readonly tables: FakeBillingTables;

  /** Pass another store's `tables` to be a second organization of the same database. */
  constructor(
    organizationId: OrganizationId,
    tables: FakeBillingTables = new FakeBillingTables(),
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- a rejected promise for a refusal, as the Neon store gives.
  async readBalance(accountId: string): Promise<number> {
    requireAccountIdShape(accountId, "read a credit balance");
    return this.tables.balanceRowOf(this.accountOf(accountId));
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see readBalance.
  async readLedger(accountId: string): Promise<readonly StoredCreditEntry[]> {
    requireAccountIdShape(accountId, "read a credit ledger");
    return this.tables.entriesOf(this.accountOf(accountId));
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see readBalance.
  async spend(request: CreditSpendRequest): Promise<CreditSpendOutcome> {
    requireSpendRequest(request);
    const malformed = refusalOfMalformedSpend(request);
    if (malformed) return refused(malformed);
    return this.write(request.accountId, spendEntryOf(request));
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see readBalance.
  async reverse(
    request: CreditReversalRequest,
  ): Promise<CreditReversalOutcome> {
    requireAccountIdShape(request.accountId, "reverse a grant");
    const malformed = refusalOfMalformedReversal(request);
    if (malformed) return refused(malformed);
    return this.write(request.accountId, reversalEntryOf(request));
  }

  private write<Entry extends StoredCreditSpend | CreditReversal>(
    accountId: string,
    candidate: Entry,
  ): CreditWriteOutcome<Entry> {
    const account = this.accountOf(accountId);
    const entries = this.tables.entriesOf(account);
    const judgement = judgeCreditEntry(entries, candidate);
    if (!judgement.ok) return refused(judgement.code);
    if (judgement.outcome === "replay") {
      // A replay is the same kind of entry, or it would have been a conflict.
      const stored = entries.find(
        (entry) => entry.idempotencyKey === candidate.idempotencyKey,
      ) as Entry;
      return { kind: "replayed", entry: stored };
    }
    const appended = this.tables.append(account, candidate);
    if (appended.kind === "out-of-range") {
      return refused("BALANCE_OUT_OF_RANGE");
    }
    return { kind: "appended", balanceAfter: appended.balanceAfter };
  }

  private accountOf(accountId: string): FakeBillingAccount {
    return { organizationId: this.organizationId, accountId };
  }
}

function refused(code: CreditLedgerRefusalCode): {
  readonly kind: "refused";
  readonly code: CreditLedgerRefusalCode;
} {
  return { kind: "refused", code };
}

function spendEntryOf({
  idempotencyKey,
  credits,
  effectRef,
}: CreditSpendRequest): StoredCreditSpend {
  const entry = { kind: "spend", idempotencyKey, credits } as const;
  return effectRef === undefined ? entry : { ...entry, effectRef };
}

function reversalEntryOf({
  idempotencyKey,
  credits,
  reversesKey,
}: CreditReversalRequest): CreditReversal {
  return { kind: "reversal", idempotencyKey, credits, reversesKey };
}
