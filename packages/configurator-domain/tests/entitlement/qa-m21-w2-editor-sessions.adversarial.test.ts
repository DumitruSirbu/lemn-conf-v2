// W2-4 against the editor itself. Every one of the sixteen insertable types is injected as premium at once, so a
// rise in the count of ANY type shows up, and random editor sessions (delete, resize, move, insert, swap, depth
// change both ways) are run over the generated sample kitchens and the seeded L. The expected change in each type's
// count is derived from the COMMAND HISTORY (insert X = +1 X, delete = -1 of that body's type, swap = both, anything
// else = 0) and a hand-written table of what each seeded raw id is an instance of: nothing here calls the rule's own
// resolver. The owner-visible promise under test: a design stays editable after its pass ends, so no edit other than
// an insert or a swap may make the save check see an added premium placement.
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { insertBody } from "../../src/commands/insert-body.js";
import { removePlacement } from "../../src/commands/remove-placement.js";
import { setCabinetDepth } from "../../src/commands/set-cabinet-depth.js";
import { setWidth } from "../../src/commands/set-width.js";
import {
  INSERTABLE_BODY_DEFINITIONS,
  KITCHEN_L_DESIGN,
  addedGatedPlacements,
  buildKitchenLBodyCatalog,
  lockedAdditionsOf,
  resolveEntitlements,
  type CabinetTiering,
  type Design,
  type Entitlements,
} from "../../src/index.js";
import {
  createFakeProbe,
  createFakeProbeFactory,
} from "../support/fake-probe.js";
import { moveOf, Tally } from "../support/move-properties.js";
import { SAMPLE_KITCHENS, chosen } from "../support/move-sequences.js";
import {
  advancedBy,
  loadedWorld,
  MOVE_OCCURRED_AT,
  type MoveWorld,
} from "../support/move-world.js";

const SEED = 20_261_226;
const NUM_RUNS = 1500;
const MAX_STEPS = 8;
const WIDTH_CHOICES_MM = [200, 300, 400, 450, 500, 600, 700, 800];
const INSERTABLE_IDS = INSERTABLE_BODY_DEFINITIONS.map(([buildId]) => buildId);

/** Hand-written: what each seeded, non-insertable, non-corner raw id is an instance of (catalog.ts, ADR 0022). */
const SEEDED_TYPE_OF: Readonly<Record<string, string>> = {
  "base-sink-800": "base-sink",
  "base-dishwasher-600": "base-dishwasher",
  "base-drawer2-600": "base-panbank",
  "base-drawer3-600": "base-3drawer",
  "base-hob-2drawer-600": "base-hob-2drawer",
  "tall-oven-tower-600": "tall-oven-tower",
  "tall-pantry-600": "tall-pantry",
  "fridge-free-700": "fridge-free",
  "wall-2door-600": "wall-cabinet",
  "wall-1door-300": "wall-cabinet",
  "wall-2door-800": "wall-cabinet",
  "open-shelf-600": "open-shelf",
  "hood-600": "hood",
  "wall-2door-600-top": "wall-cabinet",
  "wall-1door-300-top": "wall-cabinet",
  "wall-2door-800-top": "wall-cabinet",
  "wall-2door-600-deep-top": "wall-cabinet",
  "wall-2door-700-over-fridge": "wall-cabinet",
};
const CORNER_IDS: readonly string[] = [
  "base-corner-x-900",
  "base-corner-return-320",
  "wall-corner-return-570",
  "wall-corner-return-570-top",
  "wall-corner-x-900",
  "wall-corner-x-900-top",
];

const typeOf = (rawId: string): string => SEEDED_TYPE_OF[rawId] ?? rawId;
const isGated = (typeId: string): boolean => !CORNER_IDS.includes(typeId);

type Census = Map<string, number>;

function censusOf(design: Design): Census {
  const counts: Census = new Map();
  for (const { body } of design.placements) {
    const type = typeOf(body.buildId);
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return counts;
}

function adjusted(census: Census, typeId: string, by: number): Census {
  const next = new Map(census);
  next.set(typeId, (next.get(typeId) ?? 0) + by);
  return next;
}

function sameCensus(first: Census, second: Census): boolean {
  const keys = new Set([...first.keys(), ...second.keys()]);
  return [...keys].every(
    (key) => (first.get(key) ?? 0) === (second.get(key) ?? 0),
  );
}

/** What a save adds, read off two censuses: the rise of every non-structural type. */
function risesBetween(stored: Census, candidate: Census): Map<string, number> {
  const rises = new Map<string, number>();
  for (const [typeId, count] of candidate) {
    const rise = count - (stored.get(typeId) ?? 0);
    if (rise > 0 && isGated(typeId)) rises.set(typeId, rise);
  }
  return rises;
}

const everyTypePremium = (world: MoveWorld): CabinetTiering => ({
  catalog: world.catalog,
  tierOf: () => "premium",
});

const NOW_MS = Date.UTC(2026, 11, 25);
const EXPIRED_PASS: Entitlements = resolveEntitlements({
  organizationKind: "consumer",
  nowMs: NOW_MS,
  premiumPassExpiresAtMs: NOW_MS,
  freeNewKitchensPerDay: 1,
});
const LIVE_PASS: Entitlements = resolveEntitlements({
  organizationKind: "consumer",
  nowMs: NOW_MS,
  premiumPassExpiresAtMs: NOW_MS + 1,
  freeNewKitchensPerDay: 1,
});

type StepKind =
  | "delete"
  | "resize"
  | "move"
  | "insert"
  | "swap"
  | "deepen"
  | "shallow";

const STEP_KINDS: readonly StepKind[] = [
  "delete",
  "resize",
  "resize",
  "move",
  "move",
  "insert",
  "insert",
  "insert",
  "delete",
  "swap",
  "deepen",
  "shallow",
];

interface Step {
  readonly kind: StepKind;
  readonly pick: number;
  readonly aux: number;
}

const stepArbitrary: fc.Arbitrary<Step> = fc.record({
  kind: fc.constantFrom(...STEP_KINDS),
  pick: fc.nat(10_000),
  aux: fc.nat(10_000),
});

interface Applied {
  readonly world: MoveWorld;
  /** The change in each type's count the command's own history promises. */
  readonly expected: Census;
  /** Type ids the customer asked for by inserting or swapping; empty for every other edit. */
  readonly requested: readonly string[];
  readonly rewrittenIds: number;
}

function applyStep(
  world: MoveWorld,
  step: Step,
  tally: Tally,
): Applied | undefined {
  const before = censusOf(world.design);
  const applied = apply(world, step, before);
  if (applied !== undefined) tally.hit(step.kind);
  return applied;
}

function apply(
  world: MoveWorld,
  step: Step,
  before: Census,
): Applied | undefined {
  switch (step.kind) {
    case "delete":
      return deleteOne(world, step, before);
    case "resize":
      return resizeOne(world, step, before);
    case "move":
      return moveOne(world, step, before);
    case "insert":
      return insertOne(world, step, before);
    case "swap":
      return swapOne(world, step, before);
    case "deepen":
      return changeDepth(world, 700, before);
    case "shallow":
      return changeDepth(world, 600, before);
  }
}

function rewrittenIdsBetween(from: Design, to: Design): number {
  const raw = new Map(
    from.placements.map(({ id, body }) => [id, body.buildId]),
  );
  return to.placements.filter(
    ({ id, body }) => raw.has(id) && raw.get(id) !== body.buildId,
  ).length;
}

function rewrittenBy(
  world: MoveWorld,
  result: Parameters<typeof advancedBy>[1],
  expected: Census,
  requested: readonly string[] = [],
): Applied {
  return {
    world: advancedBy(world, result),
    expected,
    requested,
    rewrittenIds: rewrittenIdsBetween(world.design, result.design),
  };
}

function deleteOne(
  world: MoveWorld,
  step: Step,
  before: Census,
): Applied | undefined {
  const target = chosen(
    world.records.filter((record) => record.canDelete),
    step.pick,
  );
  if (target === undefined) return undefined;
  const result = removePlacement({
    design: world.design,
    catalog: world.catalog,
    target: { kind: "placement", id: target.id },
    occurredAt: MOVE_OCCURRED_AT,
  });
  if (!result.ok) return undefined;
  return rewrittenBy(
    world,
    result,
    adjusted(before, typeOf(target.buildId), -1),
  );
}

function resizeOne(
  world: MoveWorld,
  step: Step,
  before: Census,
): Applied | undefined {
  const target = chosen(world.records, step.pick);
  const widthMm = chosen(WIDTH_CHOICES_MM, step.aux);
  if (target === undefined || widthMm === undefined) return undefined;
  const result = setWidth({
    design: world.design,
    catalog: world.catalog,
    columns: world.recordedColumns,
    target: { kind: "placement", id: target.id },
    widthMm,
    probe: createFakeProbe({ catalog: world.catalog }),
    occurredAt: MOVE_OCCURRED_AT,
  });
  return result.ok ? rewrittenBy(world, result, before) : undefined;
}

function moveOne(
  world: MoveWorld,
  step: Step,
  before: Census,
): Applied | undefined {
  const target = chosen(world.records, step.pick);
  if (target === undefined) return undefined;
  const result = moveOf(
    world,
    target.id,
    step.aux % 2 === 0 ? "lower" : "higher",
  );
  return result.ok ? rewrittenBy(world, result, before) : undefined;
}

function insertOne(
  world: MoveWorld,
  step: Step,
  before: Census,
): Applied | undefined {
  const opening = chosen(world.voids, step.pick);
  const buildId = chosen(INSERTABLE_IDS, step.aux);
  if (opening === undefined || buildId === undefined) return undefined;
  const result = insertInto(world, { kind: "void", id: opening.id }, buildId);
  return result.ok
    ? rewrittenBy(world, result, adjusted(before, buildId, 1), [buildId])
    : undefined;
}

function swapOne(
  world: MoveWorld,
  step: Step,
  before: Census,
): Applied | undefined {
  const target = chosen(world.records, step.pick);
  const buildId = chosen(INSERTABLE_IDS, step.aux);
  if (target === undefined || buildId === undefined) return undefined;
  const result = insertInto(
    world,
    { kind: "placement", id: target.id },
    buildId,
  );
  if (!result.ok) return undefined;
  const swapped = adjusted(
    adjusted(before, typeOf(target.buildId), -1),
    buildId,
    1,
  );
  return rewrittenBy(world, result, swapped, [buildId]);
}

function insertInto(
  world: MoveWorld,
  target: { readonly kind: "void" | "placement"; readonly id: string },
  buildId: string,
) {
  return insertBody({
    design: world.design,
    catalog: world.catalog,
    columns: world.recordedColumns,
    voids: world.voids,
    target,
    buildId,
    probe: createFakeProbe({ catalog: world.catalog }),
    occurredAt: MOVE_OCCURRED_AT,
  });
}

function changeDepth(
  world: MoveWorld,
  depthMm: number,
  before: Census,
): Applied | undefined {
  const result = setCabinetDepth({
    design: world.design,
    catalogAt: buildKitchenLBodyCatalog,
    cabinetDepthMm: depthMm,
    probeAt: createFakeProbeFactory(),
    occurredAt: MOVE_OCCURRED_AT,
  });
  if (!result.ok) return undefined;
  return {
    world: loadedWorld(result.design, buildKitchenLBodyCatalog(depthMm)),
    expected: before,
    requested: [],
    rewrittenIds: rewrittenIdsBetween(world.design, result.design),
  };
}

const STARTING_WORLDS: readonly (readonly [string, MoveWorld])[] = [
  ...SAMPLE_KITCHENS.map(({ label, world }) => [label, world] as const),
  ["the seeded L fixture", loadedWorld(KITCHEN_L_DESIGN)] as const,
];

/** Everything a session proved, so the floors can be asserted once at the end. */
class SessionTally {
  readonly accepted = new Tally();
  rewrites = 0;
}

function addedBy(stored: Design, candidate: MoveWorld) {
  return addedGatedPlacements(
    { stored, candidate: candidate.design },
    everyTypePremium(candidate),
  );
}

function checkStep(
  before: MoveWorld,
  applied: Applied,
  tally: SessionTally,
): void {
  const actual = censusOf(applied.world.design);
  expect(
    sameCensus(actual, applied.expected),
    `the command changed the census beyond its history`,
  ).toBe(true);
  const additions = addedBy(before.design, applied.world);
  const expectedRises = risesBetween(censusOf(before.design), applied.expected);

  expect(
    Object.fromEntries(
      additions.premium.map(({ typeId, count }) => [typeId, count]),
    ),
  ).toEqual(Object.fromEntries(expectedRises));
  expect(additions.unresolved).toEqual([]);
  for (const typeId of expectedRises.keys())
    expect(applied.requested).toContain(typeId);
  expect(lockedAdditionsOf(additions, LIVE_PASS)).toEqual([]);
  expect(lockedAdditionsOf(additions, EXPIRED_PASS)).toEqual(additions.premium);
  tally.rewrites += applied.rewrittenIds;
}

let sweepOutcome: SessionTally | undefined;

/** Runs the sweep once for the whole file, so each `it` below stands alone whatever order they run in. */
function sessionsSwept(): SessionTally {
  if (sweepOutcome !== undefined) return sweepOutcome;
  const tally = new SessionTally();
  fc.assert(
    fc.property(
      fc.nat(STARTING_WORLDS.length - 1),
      fc.array(stepArbitrary, { maxLength: MAX_STEPS }),
      (index, steps) => {
        const [, original] = STARTING_WORLDS[index] ?? [];
        if (original === undefined) throw new Error("no starting world");
        playSession(original, steps, tally);
      },
    ),
    { seed: SEED, numRuns: NUM_RUNS },
  );
  sweepOutcome = tally;
  return tally;
}

function playSession(
  original: MoveWorld,
  steps: readonly Step[],
  tally: SessionTally,
): void {
  let world = original;
  let requestedAny = false;
  for (const step of steps) {
    const applied = applyStep(world, step, tally.accepted);
    if (applied === undefined) continue;
    checkStep(world, applied, tally);
    requestedAny ||= applied.requested.length > 0;
    world = applied.world;
  }
  if (requestedAny) return;
  const wholeSession = addedBy(original.design, world);
  expect(wholeSession.premium).toEqual([]);
  expect(lockedAdditionsOf(wholeSession, EXPIRED_PASS)).toEqual([]);
}

const FLOOR_PER_KIND = 20;
const FLOOR_REWRITES = 10;

describe("random editor sessions over the generated kitchens and the seeded L, every type premium at once", () => {
  it("add nothing unless the customer inserted or swapped a type in, step by step and over the whole session", () => {
    sessionsSwept();
  });

  it.each(["delete", "resize", "move", "insert", "swap", "deepen", "shallow"])(
    "accepted at least a handful of %s steps, so the sweep above is not vacuous",
    (kind) => {
      const { accepted } = sessionsSwept();

      expect(accepted.count(kind), accepted.report()).toBeGreaterThanOrEqual(
        FLOOR_PER_KIND,
      );
    },
  );

  it("rewrote seeded raw ids to their equivalents, so the keying by resolved type was exercised", () => {
    expect(sessionsSwept().rewrites).toBeGreaterThan(FLOOR_REWRITES);
  });
});
