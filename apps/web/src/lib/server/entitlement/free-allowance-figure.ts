export const FREE_NEW_KITCHENS_VARIABLE = "CONSUMER_FREE_NEW_KITCHENS_PER_DAY";

/** What a consumer account may start in a day when the variable is not set. */
export const DEFAULT_FREE_NEW_KITCHENS_PER_DAY = 1;

/** The largest whole number the allowance store's count column holds, which the store refuses a figure beyond. */
export const LARGEST_FREE_NEW_KITCHENS_PER_DAY = 2_147_483_647;

const FIGURE_SHAPE = /^(0|[1-9][0-9]*)$/;

export type FigureEnvironment = Readonly<Record<string, string | undefined>>;

export type FreeAllowanceFigure =
  | { readonly kind: "figure"; readonly newKitchensPerDay: number }
  | {
      readonly kind: "misconfigured";
      readonly variable: typeof FREE_NEW_KITCHENS_VARIABLE;
    };

/**
 * Pure. Absent is the default. Present as an own member, it is exactly a decimal whole number the store's count column
 * holds, with no sign, space, leading zero or exponent; anything else, the empty string included, is misconfigured.
 * The answer names the variable and never its value.
 */
export function freeNewKitchensPerDayOf(
  environment: FigureEnvironment,
): FreeAllowanceFigure {
  if (!Object.hasOwn(environment, FREE_NEW_KITCHENS_VARIABLE)) {
    return figureOf(DEFAULT_FREE_NEW_KITCHENS_PER_DAY);
  }
  const value = environment[FREE_NEW_KITCHENS_VARIABLE];
  if (isFigureText(value)) return figureOf(Number(value));
  return { kind: "misconfigured", variable: FREE_NEW_KITCHENS_VARIABLE };
}

function figureOf(newKitchensPerDay: number): FreeAllowanceFigure {
  return { kind: "figure", newKitchensPerDay };
}

function isFigureText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    FIGURE_SHAPE.test(value) &&
    Number(value) <= LARGEST_FREE_NEW_KITCHENS_PER_DAY
  );
}
