import { failureFactsOf } from "./scoped-failure-facts.js";

/** The check a balance past the safe-integer range fails (`0065`). */
const BALANCE_RANGE_CONSTRAINT = "credit_balances_balance_is_safe";
/** SQLSTATE class 23's check violation. */
const CHECK_VIOLATION = "23514";

/** Whether a write failed because it would take a balance past the safe-integer range. */
export function isBalanceOutOfRange(failure: unknown): boolean {
  const { code, constraint } = failureFactsOf(failure);
  return code === CHECK_VIOLATION && constraint === BALANCE_RANGE_CONSTRAINT;
}
