import { requireAccountIdShape } from "./account-id-shape.js";

export type DailyAllowanceOperation =
  | "spend an allowance"
  | "read the day's use"
  | "prune ended days";

/** One account's day: `day` is `YYYY-MM-DD`, the UTC day the domain's `allowanceDayOf` answers. */
export interface AllowanceDay {
  readonly accountId: string;
  readonly day: string;
}

/** `figure` is the most new kitchens the account may start on `day`. */
export interface AllowanceSpendRequest extends AllowanceDay {
  readonly figure: number;
}

export type AllowanceSpend =
  | { readonly kind: "spent"; readonly usedToday: number }
  | { readonly kind: "refused" };

export interface DailyAllowanceStore {
  /**
   * Judges and counts one new kitchen in one atomic step, so it both changes state and answers: it spends only while
   * the day's count is below `figure`, and a figure of 0 refuses the day's first spend too. A refusal writes nothing.
   * A repeated statement can count a spend the caller never saw answered: the count errs high, never low.
   */
  spendOne(request: AllowanceSpendRequest): Promise<AllowanceSpend>;
  /** How many spends the day holds, 0 for a day with none. For display only: a decision is `spendOne`'s alone. */
  usedOn(request: AllowanceDay): Promise<number>;
  /** Deletes this organization's rows of days before `firstKeptDay` and returns how many went; after a repeated
   *  statement that number is a lower bound. Safe to run again. `firstKeptDay` must lie before the current UTC day: a
   *  later one deletes today's counts and so refunds today's spends. */
  pruneDaysBefore(firstKeptDay: string): Promise<number>;
}

/** The database did not give a count: it refused the statement, did not answer, or answered with something that is not
 *  a count. Its `cause`, when present, is a `ReducedCause`, never the driver's own error. */
export class DailyAllowanceStoreError extends Error {
  readonly operation: DailyAllowanceOperation;

  constructor(operation: DailyAllowanceOperation, options?: ErrorOptions) {
    super(
      `The daily-allowance store could not ${operation}: the database gave no trustworthy answer, so no count was produced.`,
      options,
    );
    this.name = "DailyAllowanceStoreError";
    this.operation = operation;
  }
}

/** The largest value of the `integer` column `used`, which a figure is compared with. */
const LARGEST_FIGURE = 2_147_483_647;

const ALLOWANCE_DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;
const NO_YEAR_ZERO = "0000-";
const DAY_LENGTH = "YYYY-MM-DD".length;

/** Refuses a day that is not a real calendar date written `YYYY-MM-DD` with a year from 0001. The value is left out of
 *  the message. */
export function requireAllowanceDay(
  day: unknown,
  operation: DailyAllowanceOperation,
): void {
  if (typeof day === "string" && isRealCalendarDay(day)) return;
  throw new Error(
    `Refusing to ${operation}: a day must be a real calendar date written YYYY-MM-DD.`,
  );
}

/** Refuses a figure that is not a whole number from 0 to the largest the `used` column holds, so the fake and the
 *  database refuse the same figures. The value is left out of the message. */
export function requireAllowanceFigure(
  figure: unknown,
  operation: DailyAllowanceOperation,
): void {
  if (
    typeof figure === "number" &&
    Number.isSafeInteger(figure) &&
    figure >= 0 &&
    figure <= LARGEST_FIGURE
  ) {
    return;
  }
  throw new Error(
    `Refusing to ${operation}: a figure must be a whole number of at least nought that fits the count column.`,
  );
}

/** The one place a spend is checked, by the Neon store and the fake alike. */
export function requireSpendRequest(request: AllowanceSpendRequest): void {
  const operation = "spend an allowance";
  requireAccountIdShape(request.accountId, operation);
  requireAllowanceDay(request.day, operation);
  requireAllowanceFigure(request.figure, operation);
}

/** The one place a read of a day is checked, by the Neon store and the fake alike. */
export function requireDayRequest(request: AllowanceDay): void {
  const operation = "read the day's use";
  requireAccountIdShape(request.accountId, operation);
  requireAllowanceDay(request.day, operation);
}

function isRealCalendarDay(day: string): boolean {
  if (!ALLOWANCE_DAY_SHAPE.test(day) || day.startsWith(NO_YEAR_ZERO)) {
    return false;
  }
  const instant = new Date(`${day}T00:00:00.000Z`);
  return (
    !Number.isNaN(instant.getTime()) &&
    instant.toISOString().slice(0, DAY_LENGTH) === day
  );
}
