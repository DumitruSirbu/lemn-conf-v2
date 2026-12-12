// What a credit amount and an idempotency key may be (ADR 0199). Both take `unknown`: the values arrive from
// request bodies, and a malformed one must be refused before it reaches ledger arithmetic or a unique index.

/** Keeps every running balance far inside the safe-integer range. */
export const MAX_CREDITS_PER_ENTRY = 1_000_000;

/** The `idempotency_key` column's length check repeats it. */
export const IDEMPOTENCY_KEY_MAX_LENGTH = 200;

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9:_-]+$/;

/** A positive safe integer no greater than `MAX_CREDITS_PER_ENTRY`. A `false` does not mean "not a number". */
export function isValidCreditAmount(credits: unknown): credits is number {
  return (
    typeof credits === "number" &&
    Number.isSafeInteger(credits) &&
    credits >= 1 &&
    credits <= MAX_CREDITS_PER_ENTRY
  );
}

/** 1 to 200 characters of ASCII letters, digits, `:`, `_` and `-`. A `false` does not mean "not a string". */
export function isValidIdempotencyKey(key: unknown): key is string {
  return (
    typeof key === "string" &&
    key.length <= IDEMPOTENCY_KEY_MAX_LENGTH &&
    IDEMPOTENCY_KEY_PATTERN.test(key)
  );
}
