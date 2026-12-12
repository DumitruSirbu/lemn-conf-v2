import { isValidCreditAmount, isValidIdempotencyKey } from "./credit-rules.js";
import {
  balanceOf,
  isCreditEntryKind,
  isSameCreditEntry,
  type CreditEntry,
  type CreditReversal,
} from "./credit-ledger.js";

// The readable rule behind the persistence statement. The Neon HTTP driver holds no interactive transaction,
// so the database's unique key and guarded insert have the last word (ADR 0197 W0 note, ADR 0199).

export type CreditEntryRefusalCode =
  | "INVALID_KIND"
  | "INVALID_CREDITS"
  | "INVALID_IDEMPOTENCY_KEY"
  | "IDEMPOTENCY_CONFLICT"
  | "INSUFFICIENT_CREDIT"
  | "UNKNOWN_GRANT"
  | "ALREADY_REVERSED"
  | "REVERSAL_EXCEEDS_GRANT";

export type CreditEntryJudgement =
  | {
      readonly ok: true;
      readonly outcome: "append" | "replay";
      readonly balanceAfter: number;
    }
  | { readonly ok: false; readonly code: CreditEntryRefusalCode };

/**
 * `ledger` must be the account's full ledger: a replay's `balanceAfter` and every refusal are only as good as
 * the ledger passed in. A replay (same key, identical entry) appends nothing; the same key with a different
 * entry is a conflict, never a success. A spend never leaves the balance below zero, so any spend while in
 * debt is refused; a grant always appends and pays debt off by arithmetic.
 */
export function judgeCreditEntry(
  ledger: readonly CreditEntry[],
  candidate: CreditEntry,
): CreditEntryJudgement {
  const malformed = refuseMalformed(candidate);
  if (malformed) return malformed;

  const balance = balanceOf(ledger);
  const sameKey = ledger.find(
    (entry) => entry.idempotencyKey === candidate.idempotencyKey,
  );
  if (sameKey) return judgeSameKey(sameKey, candidate, balance);

  const code = refusalByKind(ledger, candidate, balance);
  if (code) return refuse(code);
  const balanceAfter = balanceOf([...ledger, candidate]);
  return { ok: true, outcome: "append", balanceAfter };
}

function judgeSameKey(
  existing: CreditEntry,
  candidate: CreditEntry,
  balance: number,
): CreditEntryJudgement {
  if (!isSameCreditEntry(existing, candidate))
    return refuse("IDEMPOTENCY_CONFLICT");
  return { ok: true, outcome: "replay", balanceAfter: balance };
}

function refuseMalformed(
  candidate: CreditEntry,
): CreditEntryJudgement | undefined {
  if (!isValidIdempotencyKey(candidate.idempotencyKey))
    return refuse("INVALID_IDEMPOTENCY_KEY");
  if (!isValidCreditAmount(candidate.credits)) return refuse("INVALID_CREDITS");
  if (!isCreditEntryKind(candidate.kind)) return refuse("INVALID_KIND");
  return undefined;
}

function refuse(code: CreditEntryRefusalCode): CreditEntryJudgement {
  return { ok: false, code };
}

function refusalByKind(
  ledger: readonly CreditEntry[],
  candidate: CreditEntry,
  balance: number,
): CreditEntryRefusalCode | undefined {
  switch (candidate.kind) {
    case "grant":
      return undefined;
    case "spend":
      return candidate.credits > balance ? "INSUFFICIENT_CREDIT" : undefined;
    case "reversal":
      return refusalOfReversal(ledger, candidate);
  }
}

function refusalOfReversal(
  ledger: readonly CreditEntry[],
  reversal: CreditReversal,
): CreditEntryRefusalCode | undefined {
  const grant = ledger.find(
    (entry) =>
      entry.kind === "grant" && entry.idempotencyKey === reversal.reversesKey,
  );
  if (!grant) return "UNKNOWN_GRANT";
  const isGrantReversed = ledger.some(
    (entry) =>
      entry.kind === "reversal" && entry.reversesKey === reversal.reversesKey,
  );
  if (isGrantReversed) return "ALREADY_REVERSED";
  return reversal.credits > grant.credits
    ? "REVERSAL_EXCEEDS_GRANT"
    : undefined;
}
