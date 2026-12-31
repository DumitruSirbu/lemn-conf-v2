import {
  isSameCreditEntry,
  judgeCreditEntry,
} from "@lemnaria/configurator-domain";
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
 * In-memory `CreditLedgerStore` for one organization. It judges a held key first, then a spend on the balance row, as
 * the statement does, and a reversal with `judgeCreditEntry` over the account's full ledger. It is atomic only because
 * no write awaits between its read and its append, so it proves nothing about concurrency.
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
    const held = entries.find(
      (entry) => entry.idempotencyKey === candidate.idempotencyKey,
    );
    if (held) return answerHeld(held, candidate);
    const refusal = this.refusalOfNew(account, entries, candidate);
    if (refusal) return refused(refusal);
    const appended = this.tables.append(account, candidate);
    if (appended.kind === "out-of-range") {
      return refused("BALANCE_OUT_OF_RANGE");
    }
    return { kind: "appended", balanceAfter: appended.balanceAfter };
  }

  private refusalOfNew(
    account: FakeBillingAccount,
    entries: readonly StoredCreditEntry[],
    candidate: StoredCreditSpend | CreditReversal,
  ): CreditLedgerRefusalCode | undefined {
    if (candidate.kind === "spend") {
      return candidate.credits > this.tables.balanceRowOf(account)
        ? "INSUFFICIENT_CREDIT"
        : undefined;
    }
    const judgement = judgeCreditEntry(entries, candidate);
    return judgement.ok ? undefined : judgement.code;
  }

  private accountOf(accountId: string): FakeBillingAccount {
    return { organizationId: this.organizationId, accountId };
  }
}

/** What a write under a key the ledger already holds answers: nothing is appended. */
function answerHeld<Entry extends StoredCreditSpend | CreditReversal>(
  held: StoredCreditEntry,
  candidate: Entry,
): CreditWriteOutcome<Entry> {
  if (!isSameCreditEntry(held, candidate)) {
    return refused("IDEMPOTENCY_CONFLICT");
  }
  // The same entry is of the same kind, so the stored one has the candidate's type.
  return { kind: "replayed", entry: held as Entry };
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
