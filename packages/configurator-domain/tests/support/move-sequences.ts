// The rooms the move properties are swept over, and the random editor sessions run from them: delete, insert,
// setWidth and move in any order. A step is applied only if its command accepts it, as an editor applies one, so a
// sequence is always a state the app could be in.
import fc from "fast-check";

import { INSERTABLE_BODY_DEFINITIONS } from "../../src/catalog.js";
import { insertBody } from "../../src/commands/insert-body.js";
import { removePlacement } from "../../src/commands/remove-placement.js";
import { setWidth } from "../../src/commands/set-width.js";
import type { DesignRoom } from "../../src/design.js";
import { createFakeProbe } from "./fake-probe.js";
import { moveOf } from "./move-properties.js";
import {
  advancedBy,
  generatedWorld,
  MOVE_OCCURRED_AT,
  type MoveWorld,
} from "./move-world.js";

/** A small fixed sample of the census grid: L (both hands), straight and U, short to long, at both depths. The last
 *  four stand a fridge at a run's end that no body can take a remainder from, so a 100 mm bare end stays beside it
 *  (ADR 0167 Amendment C): the generator now spends the bare ends of the other rooms, and the move properties need
 *  a generated gap to sweep. */
const SAMPLE_ROOMS: readonly DesignRoom[] = [
  { shape: "L", widthMm: 2600, depthMm: 2400, heightMm: 2600 },
  { shape: "L", widthMm: 3400, depthMm: 3000, heightMm: 2600 },
  { shape: "L", widthMm: 4100, depthMm: 2700, heightMm: 2600 },
  { shape: "L", widthMm: 5200, depthMm: 3800, heightMm: 2600 },
  {
    shape: "L",
    widthMm: 3400,
    depthMm: 3000,
    heightMm: 2600,
    cornerDirection: "right",
  },
  {
    shape: "L",
    widthMm: 4700,
    depthMm: 3500,
    heightMm: 2600,
    cornerDirection: "right",
  },
  { shape: "linear", widthMm: 3200, depthMm: 3400, heightMm: 2600 },
  { shape: "linear", widthMm: 4300, depthMm: 3400, heightMm: 2600 },
  { shape: "U", widthMm: 3600, depthMm: 2600, wallCMm: 2800, heightMm: 2600 },
  { shape: "U", widthMm: 4200, depthMm: 3000, wallCMm: 3000, heightMm: 2600 },
  { shape: "U", widthMm: 5200, depthMm: 3800, wallCMm: 4200, heightMm: 2600 },
  { shape: "U", widthMm: 6000, depthMm: 4000, wallCMm: 5000, heightMm: 2600 },
  { shape: "L", widthMm: 3200, depthMm: 2400, heightMm: 2600 },
  {
    shape: "L",
    widthMm: 2900,
    depthMm: 2400,
    heightMm: 2600,
    cornerDirection: "right",
  },
  { shape: "U", widthMm: 3300, depthMm: 1700, wallCMm: 1800, heightMm: 2600 },
  { shape: "U", widthMm: 3300, depthMm: 3200, wallCMm: 3200, heightMm: 2600 },
];

const SAMPLE_DEPTHS_MM = [600, 700] as const;

export interface SampleKitchen {
  readonly label: string;
  readonly world: MoveWorld;
}

export const SAMPLE_KITCHENS: readonly SampleKitchen[] = SAMPLE_ROOMS.flatMap(
  (room) =>
    SAMPLE_DEPTHS_MM.map((depthMm) => ({
      label: `${JSON.stringify(room)} at ${String(depthMm)}`,
      world: generatedWorld(room, depthMm),
    })),
);

type StepKind = "delete" | "clearColumn" | "insert" | "setWidth" | "move";

export interface EditorStep {
  readonly kind: StepKind;
  readonly pick: number;
  readonly aux: number;
}

const STEP_KINDS: readonly StepKind[] = [
  "delete",
  "clearColumn",
  "clearColumn",
  "insert",
  "setWidth",
  "move",
  "move",
  "move",
];

export const editorStepArb: fc.Arbitrary<EditorStep> = fc.record({
  kind: fc.constantFrom(...STEP_KINDS),
  pick: fc.nat(10_000),
  aux: fc.nat(10_000),
});

/** One editor action on `world`; the world is returned unchanged where the command refuses or has nothing to act
 *  on. */
export function applyEditorStep(world: MoveWorld, step: EditorStep): MoveWorld {
  switch (step.kind) {
    case "delete":
      return deleteOne(world, step);
    case "clearColumn":
      return clearOneColumn(world, step);
    case "insert":
      return insertOne(world, step);
    case "setWidth":
      return resizeOne(world, step);
    case "move":
      return moveOne(world, step);
  }
}

function deleteOne(world: MoveWorld, step: EditorStep): MoveWorld {
  const target = chosen(
    world.records.filter((record) => record.canDelete),
    step.pick,
  );
  return target ? deleteBody(world, target.id) : world;
}

function deleteBody(world: MoveWorld, placementId: string): MoveWorld {
  const result = removePlacement({
    design: world.design,
    catalog: world.catalog,
    target: { kind: "placement", id: placementId },
    occurredAt: MOVE_OCCURRED_AT,
  });
  return result.ok ? advancedBy(world, result) : world;
}

/** Every body the customer may delete in one column, one delete at a time, which is how a column becomes a gap. */
function clearOneColumn(world: MoveWorld, step: EditorStep): MoveWorld {
  const target = chosen(world.records, step.pick);
  if (!target) return world;
  const members = world.records.filter(
    (record) => record.col === target.col && record.canDelete,
  );
  return members.reduce(
    (current, member) => deleteBody(current, member.id),
    world,
  );
}

const INSERTABLE_IDS = INSERTABLE_BODY_DEFINITIONS.map(([buildId]) => buildId);

function insertOne(world: MoveWorld, step: EditorStep): MoveWorld {
  const opening = chosen(world.voids, step.pick);
  const buildId = chosen(INSERTABLE_IDS, step.aux);
  if (!opening || buildId === undefined) return world;
  const result = insertBody({
    design: world.design,
    catalog: world.catalog,
    columns: world.recordedColumns,
    voids: world.voids,
    target: { kind: "void", id: opening.id },
    buildId,
    probe: createFakeProbe({ catalog: world.catalog }),
    occurredAt: MOVE_OCCURRED_AT,
  });
  return result.ok ? advancedBy(world, result) : world;
}

const WIDTH_CHOICES_MM = [200, 300, 400, 450, 500, 600, 700, 800];

function resizeOne(world: MoveWorld, step: EditorStep): MoveWorld {
  const target = chosen(world.records, step.pick);
  const widthMm = chosen(WIDTH_CHOICES_MM, step.aux);
  if (!target || widthMm === undefined) return world;
  const result = setWidth({
    design: world.design,
    catalog: world.catalog,
    columns: world.recordedColumns,
    target: { kind: "placement", id: target.id },
    widthMm,
    probe: createFakeProbe({ catalog: world.catalog }),
    occurredAt: MOVE_OCCURRED_AT,
  });
  return result.ok ? advancedBy(world, result) : world;
}

function moveOne(world: MoveWorld, step: EditorStep): MoveWorld {
  const target = chosen(world.records, step.pick);
  if (!target) return world;
  const result = moveOf(
    world,
    target.id,
    step.aux % 2 === 0 ? "lower" : "higher",
  );
  return result.ok ? advancedBy(world, result) : world;
}

/** The `index`-th item, wrapped, or `undefined` of an empty list. */
export function chosen<T>(items: readonly T[], index: number): T | undefined {
  return items[index % Math.max(items.length, 1)];
}
