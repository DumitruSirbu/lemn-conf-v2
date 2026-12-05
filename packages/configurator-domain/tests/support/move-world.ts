// A kitchen advanced the way the store advances one: every accepted command is carried through
// `reconcileSuccessfulCommandResult`, so the frozen map a later command reads is the one the app would hold, not
// one the test re-derived. Shared by the move tests and their property sweeps.
import {
  cabinetDepthMmOf,
  type Design,
  type DesignRoom,
} from "../../src/design.js";
import { generateKitchen } from "../../src/generation/generate-kitchen.js";
import {
  reconcileSuccessfulCommandResult,
  type ReconciledCommandResult,
} from "../../src/commands/reconcile-command-result.js";
import type { CommandSuccess } from "../../src/commands/command-result.js";
import { toMetres } from "../../src/millimetres.js";
import { buildKitchenLBodyCatalog } from "../../src/fixtures/kitchen-l-design.js";
import {
  deriveColumns,
  deriveRecordedColumns,
  derivePlacementRecords,
  projectFrozenMap,
  recomputeVoids,
  withFrozenMap,
  type BodyCatalog,
} from "../../src/void-engine.js";
import { createFakeProbeFactory } from "./fake-probe.js";

export const MOVE_OCCURRED_AT = "2026-12-04T10:00:00.000Z";

export interface MoveWorld extends ReconciledCommandResult {
  readonly catalog: BodyCatalog;
}

/** A design as the store loads it: records, the recorded face and the published face of its frozen map. */
export function loadedWorld(
  design: Design,
  catalog: BodyCatalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
): MoveWorld {
  const records = derivePlacementRecords(design, catalog);
  const columns = deriveColumns(records, design, design.room);
  return {
    catalog,
    design,
    records,
    recordedColumns: deriveRecordedColumns(
      records,
      design,
      toMetres(design.room.widthMm),
    ),
    columns,
    voids: recomputeVoids(records, columns),
  };
}

/** A design carrying the frozen map it would carry once saved, so a move out and back can be compared with it. */
export function settledWorld(design: Design): MoveWorld {
  const loaded = loadedWorld(design);
  return loadedWorld(
    withFrozenMap(
      design,
      projectFrozenMap(loaded.recordedColumns, loaded.records),
    ),
  );
}

export function generatedWorld(
  room: DesignRoom,
  cabinetDepthMm?: number,
): MoveWorld {
  const result = generateKitchen({
    room,
    occurredAt: MOVE_OCCURRED_AT,
    probeAt: createFakeProbeFactory(),
    ...(cabinetDepthMm === undefined
      ? {}
      : { newKitchenSettings: { cabinetDepthMm } }),
  });
  if (!result.ok) throw new Error(`${JSON.stringify(room)} did not compose`);
  return loadedWorld(result.design);
}

/** The world after one accepted command, reconciled as the store reconciles it. */
export function advancedBy(
  world: MoveWorld,
  result: CommandSuccess,
): MoveWorld {
  const reconciled = reconcileSuccessfulCommandResult({
    result,
    catalog: world.catalog,
    previousRecordedColumns: world.recordedColumns,
  });
  return { ...reconciled, catalog: world.catalog };
}
