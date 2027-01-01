import {
  isReversalKeyFor,
  isSameCreditEntry,
  isSpendKey,
  isValidCreditAmount,
  isValidIdempotencyKey,
} from "@lemnaria/configurator-domain";
import type {
  CreditEntryRefusalCode,
  CreditMovement,
  CreditReversal,
} from "@lemnaria/configurator-domain";

import { requireAccountIdShape } from "./account-id-shape.js";

export type CreditLedgerOperation =
  | "read a credit balance"
  | "read a credit ledger"
  | "spend credits"
  | "reverse a grant";

/** `effectRef` names what the spend bought. It is not part of the entry's identity, so a replay keeps the first. */
export type StoredCreditSpend = CreditMovement<"spend"> & {
  readonly effectRef?: string;
};

export type StoredCreditEntry =
  | CreditMovement<"grant">
  | StoredCreditSpend
  | CreditReversal;

export interface CreditSpendRequest {
  readonly accountId: string;
  readonly idempotencyKey: string;
  readonly credits: number;
  readonly effectRef?: string;
}

export interface CreditReversalRequest {
  readonly accountId: string;
  readonly idempotencyKey: string;
  readonly credits: number;
  readonly reversesKey: string;
}

export type CreditLedgerRefusalCode =
  | CreditEntryRefusalCode
  | "BALANCE_OUT_OF_RANGE";

/** A refusal wrote nothing. A replay carries the stored entry and no balance: `readBalance` answers that. */
export type CreditWriteOutcome<Entry extends StoredCreditEntry> =
  | { readonly kind: "appended"; readonly balanceAfter: number }
  | { readonly kind: "replayed"; readonly entry: Entry }
  | { readonly kind: "refused"; readonly code: CreditLedgerRefusalCode };

export type CreditSpendOutcome = CreditWriteOutcome<StoredCreditSpend>;

export type CreditReversalOutcome = CreditWriteOutcome<CreditReversal>;

/** One organization's ledger. It writes no grant: a grant comes only from a settled payment intent. */
export interface CreditLedgerStore {
  /** 0 for an account with no balance row; below 0 is debt. */
  readBalance(accountId: string): Promise<number>;
  /** Every entry of the account's, in no promised order. */
  readLedger(accountId: string): Promise<readonly StoredCreditEntry[]>;
  /** Appends only while the balance covers it, judged and written in one atomic step. */
  spend(request: CreditSpendRequest): Promise<CreditSpendOutcome>;
  /** Undoes one grant once, under the grant's own key with the reversal prefix; the only write that may take a
   *  balance below 0. */
  reverse(request: CreditReversalRequest): Promise<CreditReversalOutcome>;
}

/** The database gave no trustworthy answer: it refused the statement, did not answer, or answered with something that
 *  is not a ledger's. Its `cause`, when present, is a `ReducedCause`, never the driver's own error. */
export class CreditLedgerStoreError extends Error {
  readonly operation: CreditLedgerOperation;

  constructor(operation: CreditLedgerOperation, options?: ErrorOptions) {
    super(
      `The credit-ledger store could not ${operation}: the database gave no trustworthy answer.`,
      options,
    );
    this.name = "CreditLedgerStoreError";
    this.operation = operation;
  }
}

/** Throws for what no caller may send. The values are left out of the message. */
export function requireSpendRequest(request: CreditSpendRequest): void {
  requireAccountIdShape(request.accountId, "spend credits");
  if (request.effectRef === undefined) return;
  if (isValidIdempotencyKey(request.effectRef)) return;
  throw new Error(
    "Refusing to spend credits: an effect reference must be 1 to 200 characters of the idempotency-key alphabet.",
  );
}

/** The refusal a spend gets before the database is asked: its key is judged first, then its credits. Only a spend's
 *  own form of key passes, so a spend can never absorb a later grant or reversal. */
export function refusalOfMalformedSpend({
  idempotencyKey,
  credits,
}: CreditSpendRequest): CreditLedgerRefusalCode | undefined {
  if (!isValidIdempotencyKey(idempotencyKey) || !isSpendKey(idempotencyKey)) {
    return "INVALID_IDEMPOTENCY_KEY";
  }
  return isValidCreditAmount(credits) ? undefined : "INVALID_CREDITS";
}

/** As a spend's. A reversal's key is derived from the grant it reverses, so it can occupy no other key. */
export function refusalOfMalformedReversal({
  idempotencyKey,
  credits,
  reversesKey,
}: CreditReversalRequest): CreditLedgerRefusalCode | undefined {
  if (
    !isValidIdempotencyKey(idempotencyKey) ||
    !isValidIdempotencyKey(reversesKey) ||
    !isReversalKeyFor(reversesKey, idempotencyKey)
  ) {
    return "INVALID_IDEMPOTENCY_KEY";
  }
  return isValidCreditAmount(credits) ? undefined : "INVALID_CREDITS";
}

export function refusedWrite(code: CreditLedgerRefusalCode): {
  readonly kind: "refused";
  readonly code: CreditLedgerRefusalCode;
} {
  return { kind: "refused", code };
}

/** The entry a reversal request writes. */
export function reversalEntryOf({
  idempotencyKey,
  credits,
  reversesKey,
}: CreditReversalRequest): CreditReversal {
  return { kind: "reversal", idempotencyKey, credits, reversesKey };
}

/** What a write under a key the ledger already holds answers: nothing is appended. */
export function answerForHeldEntry<
  Entry extends StoredCreditSpend | CreditReversal,
>(held: StoredCreditEntry, candidate: Entry): CreditWriteOutcome<Entry> {
  if (!isSameCreditEntry(held, candidate)) {
    return refusedWrite("IDEMPOTENCY_CONFLICT");
  }
  // The same entry is of the same kind, so the stored one has the candidate's type.
  return { kind: "replayed", entry: held as Entry };
}

// No `-0`, no sign or zero padding, no exponent: the one text an `int8` is printed as.
const INT8_TEXT = /^(0|-?[1-9][0-9]*)$/;

/** An `int8` selected as `::text`. Anything but the decimal text of a safe integer throws what `refusal` builds. */
export function readInt8Text(value: unknown, refusal: () => Error): number {
  if (typeof value === "string" && INT8_TEXT.test(value)) {
    const read = Number(value);
    if (Number.isSafeInteger(read)) return read;
  }
  throw refusal();
}
