import {
  isCreditEntryKind,
  isValidCreditAmount,
  isValidIdempotencyKey,
} from "@lemnaria/configurator-domain";
import type { CreditReversal } from "@lemnaria/configurator-domain";

import { requireAccountIdShape } from "./account-id-shape.js";
import {
  creditBalanceStatement,
  creditEntryStatement,
  creditLedgerStatement,
  reversalStandingStatement,
  reverseGrantStatement,
  spendCreditsStatement,
} from "./credit-ledger-statements.js";
import {
  CreditLedgerStoreError,
  answerForHeldEntry,
  readInt8Text,
  refusalOfMalformedReversal,
  refusalOfMalformedSpend,
  refusedWrite,
  requireSpendRequest,
  reversalEntryOf,
} from "./credit-ledger-store.js";
import type {
  CreditLedgerOperation,
  CreditLedgerStore,
  CreditReversalOutcome,
  CreditReversalRequest,
  CreditSpendOutcome,
  CreditSpendRequest,
  CreditWriteOutcome,
  StoredCreditEntry,
  StoredCreditSpend,
} from "./credit-ledger-store.js";
import type { Row } from "./neon-row-guards.js";
import { failureFactsOf } from "./scoped-failure-facts.js";
import type {
  ExecutionOptions,
  NeonStatement,
  ScopedExecutor,
  StatementBuilder,
} from "./scoped-executor.js";

/** The check a balance past the safe-integer range fails (`0065`). */
const BALANCE_RANGE_CONSTRAINT = "credit_balances_balance_is_safe";

// A stricter level raises on a concurrent conflict, and each read again relies on the newest-version lock of this one.
// Every write keeps the default repeat policy: each is keyed, so a re-sent committed write answers `existing`.
const READ_COMMITTED: ExecutionOptions = { isolation: "ReadCommitted" };

const SPEND_OUTCOMES = [
  "appended",
  "existing",
  "insufficient",
  "raced",
] as const;
const REVERSAL_OUTCOMES = [
  "appended",
  "existing",
  "unknown_grant",
  "already_reversed",
  "exceeds_grant",
  "raced",
] as const;

/** What one write statement answered, with `out_of_range` for the statement the balance's range check rolled back. */
type WriteAnswer<Outcome extends string> =
  | { readonly outcome: "appended"; readonly balanceAfter: number }
  | { readonly outcome: "existing"; readonly held: StoredCreditEntry }
  | {
      readonly outcome:
        | Exclude<Outcome, "appended" | "existing">
        | "out_of_range";
    };

type SpendAnswer = WriteAnswer<(typeof SPEND_OUTCOMES)[number]>;
type ReversalAnswer = WriteAnswer<(typeof REVERSAL_OUTCOMES)[number]>;

interface Write<Outcome extends string> {
  readonly operation: CreditLedgerOperation;
  readonly build: StatementBuilder<NeonStatement>;
  /** The closed set of the statement's outcomes: any other is no answer. */
  readonly outcomes: readonly Outcome[];
}

/** `CreditLedgerStore` on Neon Postgres, for the one organization its executor is bound to. */
export class NeonCreditLedgerStore implements CreditLedgerStore {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  async readBalance(accountId: string): Promise<number> {
    requireAccountIdShape(accountId, "read a credit balance");
    const rows = await this.rowsOf("read a credit balance", (scope) =>
      creditBalanceStatement(scope, accountId),
    );
    return balanceFrom(rows);
  }

  async readLedger(accountId: string): Promise<readonly StoredCreditEntry[]> {
    requireAccountIdShape(accountId, "read a credit ledger");
    return this.entriesOf("read a credit ledger", (scope) =>
      creditLedgerStatement(scope, accountId),
    );
  }

  async spend(request: CreditSpendRequest): Promise<CreditSpendOutcome> {
    // One copy of the fields: a caller may change `request` while a retry waits.
    const spend = copyOfSpend(request);
    requireSpendRequest(spend);
    const malformed = refusalOfMalformedSpend(spend);
    if (malformed) return refusedWrite(malformed);

    const answer = await this.sendSpend(spend);
    switch (answer.outcome) {
      case "appended":
        return { kind: "appended", balanceAfter: answer.balanceAfter };
      case "existing":
        return answerFromOwnEntries([answer.held], spendIdentityOf(spend));
      case "out_of_range":
        return refusedWrite("BALANCE_OUT_OF_RANGE");
      case "insufficient":
      case "raced":
        return this.answerFromAFreshRead(spend, answer.outcome);
    }
  }

  async reverse(
    request: CreditReversalRequest,
  ): Promise<CreditReversalOutcome> {
    const reversal = copyOfReversal(request);
    requireAccountIdShape(reversal.accountId, "reverse a grant");
    const malformed = refusalOfMalformedReversal(reversal);
    if (malformed) return refusedWrite(malformed);

    const answer = await this.sendReversal(reversal);
    return answer.outcome === "unknown_grant"
      ? this.answerAnUnknownGrant(reversal)
      : this.answerReversal(reversal, answer);
  }

  /** A spend is refused as short, or taken for lost, only after its key is read again by a new statement. */
  private async answerFromAFreshRead(
    spend: CreditSpendRequest,
    outcome: "insufficient" | "raced",
  ): Promise<CreditSpendOutcome> {
    const held = await this.entriesOf("spend credits", (scope) =>
      creditEntryStatement(scope, spend),
    );
    const answered = answerFromOwnEntries(held, spendIdentityOf(spend));
    if (answered) return answered;
    if (outcome === "insufficient") return refusedWrite("INSUFFICIENT_CREDIT");
    throw new CreditLedgerStoreError("spend credits");
  }

  /** The grant may have been committed behind the lock, after the statement's snapshot: then it is sent once more. */
  private async answerAnUnknownGrant(
    reversal: CreditReversalRequest,
  ): Promise<CreditReversalOutcome> {
    const standing = await this.standingOf(reversal);
    const settled = settledByStanding(standing, reversal);
    if (settled) return settled;
    if (!holdsGrant(standing, reversal.reversesKey)) {
      return refusedWrite("UNKNOWN_GRANT");
    }
    return this.answerReversal(reversal, await this.sendReversal(reversal));
  }

  private async answerReversal(
    reversal: CreditReversalRequest,
    answer: ReversalAnswer,
  ): Promise<CreditReversalOutcome> {
    switch (answer.outcome) {
      case "appended":
        return { kind: "appended", balanceAfter: answer.balanceAfter };
      case "existing":
        return answerFromOwnEntries([answer.held], reversalEntryOf(reversal));
      case "out_of_range":
        return refusedWrite("BALANCE_OUT_OF_RANGE");
      case "already_reversed":
        return refusedWrite("ALREADY_REVERSED");
      case "exceeds_grant":
        return refusedWrite("REVERSAL_EXCEEDS_GRANT");
      case "raced":
        return this.answerARacedReversal(reversal);
      // Only the second send reaches here, and its grant was just read.
      case "unknown_grant":
        throw new CreditLedgerStoreError("reverse a grant");
    }
  }

  private async answerARacedReversal(
    reversal: CreditReversalRequest,
  ): Promise<CreditReversalOutcome> {
    const standing = await this.standingOf(reversal);
    const settled = settledByStanding(standing, reversal);
    if (settled) return settled;
    throw new CreditLedgerStoreError("reverse a grant");
  }

  private sendSpend(spend: CreditSpendRequest): Promise<SpendAnswer> {
    return this.send({
      operation: "spend credits",
      build: (scope) => spendCreditsStatement(scope, spend),
      outcomes: SPEND_OUTCOMES,
    });
  }

  private sendReversal(
    reversal: CreditReversalRequest,
  ): Promise<ReversalAnswer> {
    return this.send({
      operation: "reverse a grant",
      build: (scope) => reverseGrantStatement(scope, reversal),
      outcomes: REVERSAL_OUTCOMES,
    });
  }

  private async send<Outcome extends string>({
    operation,
    build,
    outcomes,
  }: Write<Outcome>): Promise<WriteAnswer<Outcome>> {
    let rows: readonly Row[];
    try {
      rows = await this.executor.queryOne(build, READ_COMMITTED);
    } catch (failure) {
      if (failureFactsOf(failure).constraint === BALANCE_RANGE_CONSTRAINT) {
        return { outcome: "out_of_range" };
      }
      throw storeFailureFrom(operation, failure);
    }
    return answerFrom(rows, { operation, outcomes });
  }

  private standingOf(
    reversal: CreditReversalRequest,
  ): Promise<readonly StoredCreditEntry[]> {
    return this.entriesOf("reverse a grant", (scope) =>
      reversalStandingStatement(scope, reversal),
    );
  }

  private async entriesOf(
    operation: CreditLedgerOperation,
    build: StatementBuilder<NeonStatement>,
  ): Promise<readonly StoredCreditEntry[]> {
    const rows = await this.rowsOf(operation, build);
    return rows.map((row) => entryFrom(row, operation));
  }

  /** Every failure leaves as a store error holding a built cause, never the driver's own (ADR 0146). */
  private async rowsOf(
    operation: CreditLedgerOperation,
    build: StatementBuilder<NeonStatement>,
  ): Promise<readonly Row[]> {
    try {
      return await this.executor.queryOne(build, READ_COMMITTED);
    } catch (failure) {
      throw storeFailureFrom(operation, failure);
    }
  }
}

function storeFailureFrom(
  operation: CreditLedgerOperation,
  failure: unknown,
): CreditLedgerStoreError {
  return new CreditLedgerStoreError(operation, {
    cause: failureFactsOf(failure).cause,
  });
}

function answerFrom<Outcome extends string>(
  rows: readonly Row[],
  { operation, outcomes }: Pick<Write<Outcome>, "operation" | "outcomes">,
): WriteAnswer<Outcome> {
  const [row] = rows;
  const outcome = outcomes.find((known) => known === row?.["outcome"]);
  if (row === undefined || rows.length !== 1 || outcome === undefined) {
    throw new CreditLedgerStoreError(operation);
  }
  if (outcome === "appended") {
    const refusal = () => new CreditLedgerStoreError(operation);
    const balanceAfter = readInt8Text(row["balance"], refusal);
    return { outcome: "appended", balanceAfter };
  }
  if (outcome === "existing") {
    return { outcome: "existing", held: entryFrom(row, operation) };
  }
  return { outcome: outcome as Exclude<Outcome, "appended" | "existing"> };
}

/** No row is an account with no balance row. */
function balanceFrom(rows: readonly Row[]): number {
  const refusal = () => new CreditLedgerStoreError("read a credit balance");
  if (rows.length === 0) return 0;
  if (rows.length !== 1) throw refusal();
  return readInt8Text(rows[0]?.["balance"], refusal);
}

/** A row that is not an entry the table's checks would admit is no answer. */
function entryFrom(
  row: Row,
  operation: CreditLedgerOperation,
): StoredCreditEntry {
  const idempotencyKey = row["idempotency_key"];
  const kind = row["kind"];
  const credits = row["credits"];
  if (
    isValidIdempotencyKey(idempotencyKey) &&
    isCreditEntryKind(kind) &&
    isValidCreditAmount(credits)
  ) {
    const entry = entryOfKind({ kind, idempotencyKey, credits }, row);
    if (entry) return entry;
  }
  throw new CreditLedgerStoreError(operation);
}

/** A reversal alone names a grant, and a spend alone names what it bought. */
function entryOfKind(
  {
    kind,
    idempotencyKey,
    credits,
  }: Pick<StoredCreditEntry, "kind" | "idempotencyKey" | "credits">,
  row: Row,
): StoredCreditEntry | undefined {
  const reversesKey = row["reverses_key"];
  const effectRef = row["effect_ref"];
  if (kind === "reversal") {
    return isValidIdempotencyKey(reversesKey) && effectRef === null
      ? { kind, idempotencyKey, credits, reversesKey }
      : undefined;
  }
  if (reversesKey !== null) return undefined;
  if (effectRef === null) return { kind, idempotencyKey, credits };
  return kind === "spend" && isValidIdempotencyKey(effectRef)
    ? { kind, idempotencyKey, credits, effectRef }
    : undefined;
}

/**
 * The one way a held entry answers a write: `entries` are those a reply holds for the write's own key. More than one,
 * or one under another key, is no answer. With none there is nothing to answer from.
 */
function answerFromOwnEntries<Entry extends StoredCreditSpend | CreditReversal>(
  entries: readonly [StoredCreditEntry],
  candidate: Entry,
): CreditWriteOutcome<Entry>;
function answerFromOwnEntries<Entry extends StoredCreditSpend | CreditReversal>(
  entries: readonly StoredCreditEntry[],
  candidate: Entry,
): CreditWriteOutcome<Entry> | undefined;
function answerFromOwnEntries<Entry extends StoredCreditSpend | CreditReversal>(
  entries: readonly StoredCreditEntry[],
  candidate: Entry,
): CreditWriteOutcome<Entry> | undefined {
  requireAtMostOwnEntry(entries, candidate);
  const [held] = entries;
  return held && answerForHeldEntry(held, candidate);
}

/** An entry's identity leaves the key out, so the key is checked here. */
function requireAtMostOwnEntry(
  entries: readonly StoredCreditEntry[],
  { kind, idempotencyKey }: StoredCreditSpend | CreditReversal,
): void {
  const isOwnAlone =
    entries.length <= 1 &&
    entries.every((entry) => entry.idempotencyKey === idempotencyKey);
  if (!isOwnAlone) {
    throw new CreditLedgerStoreError(
      kind === "spend" ? "spend credits" : "reverse a grant",
    );
  }
}

/** What the re-read rows decide: the reversal's own key first, then another reversal of the same grant. */
function settledByStanding(
  standing: readonly StoredCreditEntry[],
  reversal: CreditReversalRequest,
): CreditReversalOutcome | undefined {
  const own = standing.filter(
    (entry) => entry.idempotencyKey === reversal.idempotencyKey,
  );
  const answered = answerFromOwnEntries(own, reversalEntryOf(reversal));
  if (answered) return answered;
  const isGrantReversed = standing.some(
    (entry) =>
      entry.kind === "reversal" && entry.reversesKey === reversal.reversesKey,
  );
  return isGrantReversed ? refusedWrite("ALREADY_REVERSED") : undefined;
}

function holdsGrant(
  standing: readonly StoredCreditEntry[],
  grantKey: string,
): boolean {
  return standing.some(
    (entry) => entry.kind === "grant" && entry.idempotencyKey === grantKey,
  );
}

function copyOfSpend({
  accountId,
  idempotencyKey,
  credits,
  effectRef,
}: CreditSpendRequest): CreditSpendRequest {
  const spend = { accountId, idempotencyKey, credits };
  return effectRef === undefined ? spend : { ...spend, effectRef };
}

function copyOfReversal({
  accountId,
  idempotencyKey,
  credits,
  reversesKey,
}: CreditReversalRequest): CreditReversalRequest {
  return { accountId, idempotencyKey, credits, reversesKey };
}

/** What the spend would write, to compare with a held entry: `effectRef` is not part of an entry's identity. */
function spendIdentityOf({ idempotencyKey, credits }: CreditSpendRequest) {
  return { kind: "spend", idempotencyKey, credits } as const;
}
