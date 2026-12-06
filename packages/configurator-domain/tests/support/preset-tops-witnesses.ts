// Presets the generator never saves, built from a generated kitchen by the editor's own commands (the loop an
// adaptation itself runs), so no document is written by hand: a body stood in a floor opening, a column cleared, one
// body replaced by another, and the cabinet over a body cut narrower or moved off its centre.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  type Design,
  type DesignPlacement,
  type DesignWall,
} from "../../src/index.js";
import {
  afterInserting,
  afterRemoving,
  inTheEditorsCanonicalForm,
  loadPresetWorld,
} from "../../src/preset/preset-world.js";
import { deriveColumnKeyAt } from "../../src/void-engine.js";
import { ADAPTED_AT } from "./adapted-preset-kitchens.js";
import { createFakeProbeFactory } from "./fake-probe.js";
import { COLUMN_TOP_HEIGHT_MM } from "./preset-tops-oracles.js";
import {
  cabinetsExactlyOver,
  MODULE_GRID_TOP_MM,
  required,
} from "./preset-tops.js";

const PANTRY_BUILD_ID = "tall-pantry";
/** Where the cabinet over a column stands: the grid's top less the cabinet's 400 mm. */
export const COLUMN_TOP_MM = MODULE_GRID_TOP_MM - COLUMN_TOP_HEIGHT_MM;

export interface Spot {
  readonly wall: DesignWall;
  readonly alongMm: number;
}

/** `design` with `buildId` inserted in the floor opening of the column at `spot`. */
export function withABodyInTheFloorOpening(
  design: Design,
  spot: Spot,
  buildId: string,
): Design {
  const depthMm = cabinetDepthMmOf(design);
  const world = loadPresetWorld({
    design,
    catalog: buildKitchenLBodyCatalog(depthMm),
  });
  const floor = world.voids.find(
    (candidate) =>
      candidate.wall === spot.wall &&
      candidate.y0 === 0 &&
      candidate.col === deriveColumnKeyAt(spot.wall, spot.alongMm / 1000),
  );
  if (floor === undefined) throw new Error("no floor opening");
  const inserted = createFakeProbeFactory()(depthMm).use((probe) =>
    afterInserting(world, {
      voidId: floor.id,
      buildId,
      probe,
      occurredAt: ADAPTED_AT,
    }),
  );
  if (!inserted.ok) throw new Error(`insert refused: ${inserted.refusalCode}`);
  return inTheEditorsCanonicalForm(inserted.world);
}

/** `design` with every body of `target`'s column removed, the highest first so none is removed from under another. */
export function withTheColumnCleared(
  design: Design,
  target: DesignPlacement,
): Design {
  let world = loadPresetWorld({
    design,
    catalog: buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
  });
  const column = design.placements
    .filter(
      (member) =>
        member.wall === target.wall && member.alongMm === target.alongMm,
    )
    .sort((upper, lower) => lower.y0Mm - upper.y0Mm);
  for (const member of column) {
    const step = afterRemoving(world, {
      placementId: member.id,
      occurredAt: ADAPTED_AT,
    });
    if (!step.ok) throw new Error(`cannot remove: ${step.refusalCode}`);
    world = step.world;
  }
  return inTheEditorsCanonicalForm(world);
}

/** `design` with `buildId` standing where `target`'s column stood. */
export function withTheColumnOfReplacedBy(
  design: Design,
  target: DesignPlacement,
  buildId: string,
): Design {
  return withABodyInTheFloorOpening(
    withTheColumnCleared(design, target),
    target,
    buildId,
  );
}

/** `design` with the placement `isTarget` names replaced by `replacement`: a document an author could have saved. */
export function withPlacementReplaced(
  design: Design,
  isTarget: (placement: DesignPlacement) => boolean,
  replacement: (placement: DesignPlacement) => DesignPlacement,
): Design {
  return {
    ...design,
    placements: design.placements.map((placement) =>
      isTarget(placement) ? replacement(placement) : placement,
    ),
  };
}

export function pantryOf(design: Design): DesignPlacement {
  return required(
    design.placements.find(({ body }) => body.buildId === PANTRY_BUILD_ID),
    "a pantry",
  );
}

/** The cabinet standing exactly over `body` at the top of a column. */
export function theTopOver(
  design: Design,
  body: DesignPlacement,
): DesignPlacement {
  return required(
    cabinetsExactlyOver(design, body, COLUMN_TOP_MM)[0],
    "the cabinet over the body",
  );
}

/** `design` as an author saved it with the pantry's cabinet cut to `widthMm` and its left edge, centre or right edge on
 *  the pantry's, so it is still filed under the column's own key: the edge cases of "anything over any part of the
 *  span". */
export function withThePantryTopNarrowed(
  design: Design,
  narrow: {
    readonly widthMm: number;
    readonly sitsAt: "left" | "centre" | "right";
  },
): Design {
  const pantry = pantryOf(design);
  const top = theTopOver(design, pantry);
  const slackMm = (pantry.body.widthMm - narrow.widthMm) / 2;
  const shiftMm = { left: -slackMm, centre: 0, right: slackMm }[narrow.sitsAt];
  return withPlacementReplaced(
    design,
    ({ id }) => id === top.id,
    (placement) => ({
      ...placement,
      alongMm: placement.alongMm + shiftMm,
      body: { ...placement.body, widthMm: narrow.widthMm },
    }),
  );
}
