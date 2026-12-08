import type { BodyCatalog } from "../void-engine.js";

/** Whether the catalogue holds the build and its row declares a height: the question `declaredHeightMm` answers by
 *  throwing, for a caller that has nothing to reason about without one and adds nothing. */
export function declaresAHeight(
  catalog: BodyCatalog,
  buildId: string,
): boolean {
  return catalog.get(buildId)?.nominalHeightMm !== undefined;
}

/** The height a catalogue row declares for a build: the one reader every generation rule that stands on, or rules
 *  something above, a body's top goes through, so none keeps a copy of the catalogue's number (ADR 0102). A build the
 *  catalogue does not hold, or a row that declares no height, has no top to reason about and is a catalogue defect, so
 *  it throws. */
export function declaredHeightMm(
  catalog: BodyCatalog,
  buildId: string,
): number {
  const heightMm = catalog.get(buildId)?.nominalHeightMm;
  if (heightMm === undefined) {
    throw new Error(`generation: ${buildId} declares no height`);
  }
  return heightMm;
}
