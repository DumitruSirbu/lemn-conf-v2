// The wall body over a tall body of an adapted preset (ADR 0193 decision 6). A preset becomes a design only through
// adaptation, so a tall body its author left bare gets the cabinet generation hangs over one: the same owing rule
// (`isAWallBodyOwedOverBody`) on the body's declared top, inserted through the editor's own `insertBody`, and only where
// one empty opening spans exactly the body and nothing stands over any part of that span.
//
// The recorded space over a column never rises above the ceiling the preset was saved under (ADR 0109 Amendment B), so
// a preset saved low has no opening over its tall bodies in a taller room. The step judges the opening against the
// room's ceiling instead (owner ruling, ADR 0193 decision 6, 2026-12-06): it reopens the one column it hangs over, up to
// the ceiling or the module grid's last line, as generation records a column.
//
// A refusal, a missing opening, a row with no declared height and a ceiling too low for the cabinet each add nothing,
// and none is ever a reason not to offer the preset.

import type { BodyProbe } from "../body-probe.js";
import type { Design, DesignPlacement } from "../design.js";
import { declaresAHeight } from "../generation/declared-height.js";
import {
  floorOfTheWallBodyOverBody,
  isAWallBodyOwedOverBody,
} from "../generation/over-body-policy.js";
import { MODULE_GRID_TOP_MM } from "../generation/shell-design.js";
import { WALL_CABINET_BUILD_ID } from "../generation/upper-policy.js";
import { toMetres, toMillimetres } from "../millimetres.js";
import {
  raiseColumnTop,
  recomputeVoids,
  type BodyCatalog,
  type Column,
  type VoidRecord,
} from "../void-engine.js";

import { afterInserting, type PresetWorld } from "./preset-world.js";

/** What inserting a cabinet needs beyond the world: the probe leased for the adaptation and its timestamp. */
export interface HangingTools {
  readonly probe: BodyProbe;
  readonly occurredAt: string;
}

/** A body that a wall body is owed over, with the floor that wall body stands on: the body's declared top. */
interface OwedBody {
  readonly body: DesignPlacement;
  readonly floorMm: number;
}

/** `world` with a wall body hung over each of its bodies that is owed one, that has nothing over its span, and that
 *  has an empty opening exactly its width. */
export function withTheTopsHung(
  world: PresetWorld,
  tools: HangingTools,
): PresetWorld {
  const { design, catalog } = world;
  // The owed bodies' spans never overlap, so a cabinet hung over one is never over another's span: judging each span
  // against the design as it was handed in is the same as judging it as the cabinets go in.
  return owedBodiesOf(design, catalog)
    .filter((owed) => !hasAnythingOverTheSpan(design, owed))
    .reduce((current, owed) => withTheTopHungOver(current, owed, tools), world);
}

/** The placements of `design` that a wall body is owed over. A row that declares no height has no top to stand on and
 *  adds nothing. */
function owedBodiesOf(
  design: Design,
  catalog: BodyCatalog,
): readonly OwedBody[] {
  const { room } = design;
  return design.placements
    .filter(
      ({ wall, body }) =>
        declaresAHeight(catalog, body.buildId) &&
        isAWallBodyOwedOverBody(
          { wall, buildId: body.buildId },
          { room, catalog },
        ),
    )
    .map((body) => ({
      body,
      floorMm: floorOfTheWallBodyOverBody(
        { y0Mm: body.y0Mm, buildId: body.body.buildId },
        catalog,
      ),
    }));
}

/** One body's top: `world` itself where nothing is added, whatever was tried on the way. */
function withTheTopHungOver(
  world: PresetWorld,
  owed: OwedBody,
  tools: HangingTools,
): PresetWorld {
  const reopened = withTheSpaceOverReopened(world, owed.body);
  const opening = openingExactlyUnder(reopened, owed);
  if (opening === undefined) return world;
  const step = afterInserting(reopened, {
    voidId: opening.id,
    buildId: WALL_CABINET_BUILD_ID,
    probe: tools.probe,
    occurredAt: tools.occurredAt,
  });
  return step.ok ? step.world : world;
}

/** `world` with `body`'s column recorded up to the room's ceiling or the module grid's top, whichever is lower, where
 *  the preset was saved under a lower ceiling; `world` itself where the column already reaches it. Raised, never
 *  lowered, and no other column is touched. */
function withTheSpaceOverReopened(
  world: PresetWorld,
  body: DesignPlacement,
): PresetWorld {
  const key = world.records.find(({ id }) => id === body.id)?.col;
  if (key === undefined) return world;
  const recorded = world.recordedColumns.get(key);
  if (recorded === undefined) return world;
  const reachMm = Math.min(world.design.room.heightMm, MODULE_GRID_TOP_MM);
  if (toMillimetres(recorded.top) >= reachMm) return world;
  const columns = withColumnRaised(world.columns, key, reachMm);
  return {
    ...world,
    recordedColumns: withColumnRaised(world.recordedColumns, key, reachMm),
    columns,
    voids: recomputeVoids(world.records, columns),
  };
}

function withColumnRaised(
  columns: ReadonlyMap<string, Column>,
  key: string,
  topMm: number,
): ReadonlyMap<string, Column> {
  const column = columns.get(key);
  if (column === undefined) return columns;
  return new Map(columns).set(key, raiseColumnTop(column, toMetres(topMm)));
}

/** Whether `design` holds a body over any part of the owed body's span, from its declared top up. */
function hasAnythingOverTheSpan(
  design: Design,
  { body, floorMm }: OwedBody,
): boolean {
  return design.placements.some(
    (other) =>
      other.wall === body.wall &&
      other.y0Mm >= floorMm &&
      startMmOf(other) < endMmOf(body) &&
      endMmOf(other) > startMmOf(body),
  );
}

/** The one opening of the owed body's column that starts at its floor and is as wide as the body. */
function openingExactlyUnder(
  world: PresetWorld,
  { body, floorMm }: OwedBody,
): VoidRecord | undefined {
  const column = world.records.find(({ id }) => id === body.id)?.col;
  const openings = world.voids.filter(
    (candidate) =>
      candidate.col === column &&
      toMillimetres(candidate.y0) === floorMm &&
      toMillimetres(candidate.w) === body.body.widthMm,
  );
  return openings.length === 1 ? openings[0] : undefined;
}

function startMmOf(placement: DesignPlacement): number {
  return placement.alongMm - placement.body.widthMm / 2;
}

function endMmOf(placement: DesignPlacement): number {
  return placement.alongMm + placement.body.widthMm / 2;
}
