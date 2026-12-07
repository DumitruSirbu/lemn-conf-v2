// Test-only. Generation no longer leaves a run end bare (ADR 0167 Amendment C: a remainder under the fill floor is
// absorbed by the neighbouring body, so every generated kitchen reaches the wall or is filled to it). The run-end panel
// still has a job: a customer deleting the last base cabinet is how a run ends short of the wall (ADR 0045, "a shrink,
// delete and insert all move it"). This builds that state through the domain's own delete command, so the records it
// returns are ones the app can actually hold, not a record whose frame a test rewrote.
import {
  derivePlacementRecords,
  removePlacement,
  type BodyCatalog,
  type Design,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";

import { required } from "./required.js";

const MM_PER_M = 1000;
const REMOVED_AT = "2026-12-05T09:00:00.000Z";

export interface RunEndRemoved {
  /** The records of the design after the delete. */
  readonly records: readonly PlacementRecord[];
  /** Where wall A's base run now ends, in whole millimetres, read off the cabinet that is now last, before the delete. */
  readonly runEndMm: number;
}

/** Wall A's base placements, left to right by their right edge. */
function wallABasesLeftToRight(
  records: readonly PlacementRecord[],
): PlacementRecord[] {
  return records
    .filter((record) => record.wall === "A" && record.band === "base")
    .sort((a, b) => rightEdgeMm(a) - rightEdgeMm(b));
}

function rightEdgeMm(record: PlacementRecord): number {
  return Math.round((record.frame.x + record.frame.w / 2) * MM_PER_M);
}

/** The design with wall A's right-most base cabinet deleted, found by geometry rather than by id. */
export function withWallAsLastBaseDeleted(
  design: Design,
  catalog: BodyCatalog,
): RunEndRemoved {
  const bases = wallABasesLeftToRight(derivePlacementRecords(design, catalog));
  const last = required(bases.at(-1), "wall A's last base cabinet");
  const nowLast = required(bases.at(-2), "a base cabinet inboard of the last");

  const result = removePlacement({
    design,
    catalog,
    target: { kind: "placement", id: last.id },
    occurredAt: REMOVED_AT,
  });
  if (!result.ok) {
    throw new Error(`deleting ${last.id} was refused: ${result.reason.code}`);
  }
  return {
    records: derivePlacementRecords(result.design, catalog),
    runEndMm: rightEdgeMm(nowLast),
  };
}
