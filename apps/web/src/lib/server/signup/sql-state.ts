/**
 * Whether `code` is a Postgres SQLSTATE, by its shape alone: five characters of digits and capitals with at least one
 * digit. Every SQLSTATE has a digit and no Node error code of five letters does (`EPIPE`). The log and the hold's rule
 * both read a driver's code through it, so what a driver put in a code that is not one is neither written nor believed.
 */
export function isSqlState(code: unknown): code is string {
  return (
    typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) && /[0-9]/.test(code)
  );
}
