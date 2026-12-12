// Our append-only ledger is the only credit balance (roadmap §3, ADR 0199): a provider's own credit feature is at
// most a mirror, or switching providers strands customers' credits.

export const CREDIT_ENTRY_KINDS = Object.freeze([
  "grant",
  "spend",
  "reversal",
] as const);

export type CreditEntryKind = (typeof CREDIT_ENTRY_KINDS)[number];

export interface CreditMovement<
  Kind extends CreditEntryKind = "grant" | "spend",
> {
  readonly kind: Kind;
  readonly idempotencyKey: string;
  readonly credits: number;
}

/** Undoes one grant, in whole or in part: a refund or a dispute. */
export interface CreditReversal extends CreditMovement<"reversal"> {
  readonly reversesKey: string;
}

/** One member per kind, so a check on `kind` narrows the entry. */
export type CreditEntry = {
  [Kind in CreditEntryKind]: Kind extends "reversal"
    ? CreditReversal
    : CreditMovement<Kind>;
}[CreditEntryKind];

export function isCreditEntryKind(value: unknown): value is CreditEntryKind {
  return CREDIT_ENTRY_KINDS.some((kind) => kind === value);
}

/** Grants minus spends minus reversals. Negative is debt, and only a reversal can cause it. */
export function balanceOf(ledger: readonly CreditEntry[]): number {
  return ledger.reduce((balance, entry) => balance + signedCredits(entry), 0);
}

export function isInDebt(ledger: readonly CreditEntry[]): boolean {
  return balanceOf(ledger) < 0;
}

/** Same kind, credits and reversed grant: what makes a repeated key a replay rather than a conflict. */
export function isSameCreditEntry(a: CreditEntry, b: CreditEntry): boolean {
  if (a.kind !== b.kind || a.credits !== b.credits) return false;
  return reversedKeyOf(a) === reversedKeyOf(b);
}

function reversedKeyOf(entry: CreditEntry): string | undefined {
  return entry.kind === "reversal" ? entry.reversesKey : undefined;
}

function signedCredits(entry: CreditEntry): number {
  return entry.kind === "grant" ? entry.credits : -entry.credits;
}
