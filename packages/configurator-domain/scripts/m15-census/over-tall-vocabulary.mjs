// The names the `over-tall` mode's record, its accumulator and its aggregator share. Plain node with no `.ts` import,
// so `aggregate-over-tall.mjs` can read it.

/** The rules a void can be explained by, in the order they are tried: the first that holds names it. */
export const LARGE_U_WALL_A_RULE = "large-U wall A";
export const CEILING_UNDER_2600_RULE = "ceiling under 2600";
export const OVER_FULL_HEIGHT_RULE = "over a full-height body";
export const OTHER_RULE = "other";
export const VOID_RULES = [
  LARGE_U_WALL_A_RULE,
  CEILING_UNDER_2600_RULE,
  OVER_FULL_HEIGHT_RULE,
  OTHER_RULE,
];

/** The band `derivePlacementRecords` gives a full-height body (`isFullHeightUnder` in `void-engine.ts` reads it). */
export const FULL_HEIGHT_BAND = "column";

/** What a void's `under` says when no placement stands under it. */
export const NOTHING_UNDER = "nothing";

/** How many examples a class keeps. */
export const EXAMPLE_LIMIT = 8;
