// What a body declares about the wall body that hangs over it (ADR 0183, ADR 0193). One declaration per row, never an id
// or a role read in a second place (ADR 0110 E7's own reason): every full-height row declares that a wall body is owed
// over it, and the freestanding fridge alone declares that the body over it is built deep.
//
// Two facts, one field each, so neither is a second meaning of the other: whether generation owes a wall body over
// the row (decision 1), and whether a wall body over the row is built to the deepest declared cabinet depth
// (decision 4, Amendment A). Generation reads the first; the depth rule reads the second, through the column. An adapted
// preset is owed the same body over a tall body (ADR 0193 decision 6) and asks the same rule, `isAWallBodyOwedOverBody`
// in `generation/over-body-policy.ts`, so the declaration still has one reader per fact.

export interface WallBodyOverIt {
  /** The row declares that generation owes a wall body over it (ADR 0183 decision 1, ADR 0193 decision 2), and that an
   *  adapted preset is owed it too (ADR 0193 decision 6). Whether one is owed over a given placed body also depends on
   *  where it stands, which `isAWallBodyOwedOverBody` decides for both. The field keeps its name: it is the fact of the
   *  declaration, read once, by that one rule. */
  readonly isOwedByGeneration: boolean;
  /** A wall body standing over this row, whoever placed it, is built to the deepest declared cabinet depth rather
   *  than the cabinet-depth setting, so it covers the machine under it (ADR 0183 decision 4). Read by the depth
   *  rule through `Column.hasDeepWallBodyUnder`, never by generation. */
  readonly isBuiltToTheDeepestCabinetDepth: boolean;
}

/** The freestanding fridge's declaration: a body is owed over it, and a body over it is built to the deepest depth. */
export const A_WALL_BODY_IS_OWED_AND_BUILT_DEEP_OVER_IT: WallBodyOverIt = {
  isOwedByGeneration: true,
  isBuiltToTheDeepestCabinetDepth: true,
};

/** A full-height column's declaration (tower, pantry, fridge housing): a body is owed over it, built to the kitchen's
 *  own cabinet depth like the column under it (ADR 0193 decisions 2 and 4). */
export const A_WALL_BODY_IS_OWED_OVER_IT: WallBodyOverIt = {
  isOwedByGeneration: true,
  isBuiltToTheDeepestCabinetDepth: false,
};

/** Whether this entry declares that generation owes a wall body over it. The one reader of
 *  `isOwedByGeneration`: an absent declaration reads as *no*, and a row the catalogue does not hold declares
 *  nothing. */
export function isAWallBodyOwedOver(
  definition: { readonly wallBodyOverIt?: WallBodyOverIt } | undefined,
): boolean {
  return definition?.wallBodyOverIt?.isOwedByGeneration === true;
}

/** Whether this entry, a catalogue row or the record copied off it, declares that a wall body over it is built to
 *  the deepest declared cabinet depth. The one reader of `isBuiltToTheDeepestCabinetDepth`, as absent as above. */
export function declaresADeepWallBodyOver(
  declarer: { readonly wallBodyOverIt?: WallBodyOverIt } | undefined,
): boolean {
  return declarer?.wallBodyOverIt?.isBuiltToTheDeepestCabinetDepth === true;
}
