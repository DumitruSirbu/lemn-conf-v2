// Every growth answered twice, as the command stood without the frame-overlap guard and as it stands (the switch
// is `support/growth-guard-switch.ts`), and put in one partition by what the guard changed. Beyond the property test in
// `set-width.growth-never-collides.property.test.ts`, which judges accepted growths alone, this file proves that
// the guard changes nothing but colliding growths: not a non-colliding growth, not a refusal, not a shrink. It also
// reaches states a generated room never holds: cleared columns, and designs that already overlap.
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import type { DesignRoom } from "../../src/design.js";
import { removePlacement } from "../../src/commands/remove-placement.js";
import { isHood } from "../../src/commands/resolve-column-members.js";
import { alongWallM } from "../../src/commands/along-wall.js";
import { validateDesignForCatalog } from "../../src/validate-design.js";
import type { Column } from "../../src/void-engine.js";
import { overlappingFramePairs } from "../support/frame-overlap-pairs.js";
import {
  isGuardOn,
  withGuardDisabled,
} from "../support/growth-guard-switch.js";
import {
  answerBoth,
  answersAgree,
  bump,
  classify,
  FORBIDDEN_PARTITIONS,
  pairsAddedByAccepted,
  runSetWidth,
  widthsAround,
  type BothAnswers,
  type Tally,
} from "../support/growth-guard-sweep.js";
import {
  applyEditorStep,
  chosen,
  editorStepArb,
  type EditorStep,
  SAMPLE_KITCHENS,
  type SampleKitchen,
} from "../support/move-sequences.js";
import {
  advancedBy,
  generatedWorld,
  MOVE_OCCURRED_AT,
  type MoveWorld,
} from "../support/move-world.js";

vi.mock("../../src/commands/validate-width-result.js", async (importOriginal) =>
  (await import("../support/growth-guard-switch.js")).switchableGuard(
    await importOriginal(),
  ),
);

const GROWTH_STEPS_MM: readonly number[] = [50, 100, 200, 450];
const SHRINK_STEPS_MM = [-50, -100, -250] as const;
const COLLIDING_U_ROOMS = [
  { shape: "U", widthMm: 2700, depthMm: 1600, wallCMm: 5700, heightMm: 2600 },
  { shape: "U", widthMm: 3600, depthMm: 1600, wallCMm: 4800, heightMm: 2600 },
  { shape: "U", widthMm: 5100, depthMm: 2200, wallCMm: 3000, heightMm: 2600 },
] as const;
const COLLIDING_KITCHENS: readonly SampleKitchen[] = COLLIDING_U_ROOMS.map(
  (room) => ({ label: JSON.stringify(room), world: generatedWorld(room, 600) }),
);
const ALL_KITCHENS = [...SAMPLE_KITCHENS, ...COLLIDING_KITCHENS];

interface Survey {
  attempts: number;
  partitions: Tally;
  forbiddenExamples: string[];
  /** Added pairs whose two members are both outside the resized column: not a body moved into the strip. */
  strangerPairs: string[];
  /** Attempts on tall and hood-holding columns, by target kind. */
  coverage: Tally;
  /** Accepted answers whose stored design (the result with the frozen map its effect carries) holds a validator issue
   *  the start did not. */
  validatorIssuesAdded: Tally;
  /** A guard refusal that is not a scan code with `{label, requestedMm, deltaMm, sides}` in the scan's order. */
  refusalViolations: string[];
  /** A redirected growth not funded from the other side, or that touched the refused side's column. */
  redirectViolations: string[];
  /** A refusal that did not return the exact design object it was handed. */
  identityViolations: string[];
  shrinks: { accepted: number; creatingAPair: number; differing: number };
}

function newSurvey(): Survey {
  return {
    attempts: 0,
    partitions: {},
    forbiddenExamples: [],
    strangerPairs: [],
    coverage: {},
    validatorIssuesAdded: {},
    refusalViolations: [],
    redirectViolations: [],
    identityViolations: [],
    shrinks: { accepted: 0, creatingAPair: 0, differing: 0 },
  };
}

function surveyKitchenPlacements(
  world: MoveWorld,
  label: string,
  survey: Survey,
  placementIds: readonly string[],
): void {
  surveyGrowths(world, label, survey, placementIds, GROWTH_STEPS_MM);
  for (const id of placementIds) {
    const placement = world.design.placements.find((item) => item.id === id);
    if (!placement) continue;
    for (const widthMm of widthsAround(placement, SHRINK_STEPS_MM)) {
      surveyShrink(answerBoth(world, id, widthMm), survey);
    }
  }
}

function surveyGrowths(
  world: MoveWorld,
  label: string,
  survey: Survey,
  placementIds: readonly string[],
  growthStepsMm: readonly number[],
): void {
  for (const id of placementIds) {
    const placement = world.design.placements.find((item) => item.id === id);
    if (!placement) continue;
    for (const widthMm of widthsAround(placement, growthStepsMm)) {
      surveyOne(answerBoth(world, id, widthMm), label, survey);
    }
  }
}

function surveyOne(answers: BothAnswers, label: string, survey: Survey): void {
  const partition = classify(answers);
  survey.attempts += 1;
  bump(survey.partitions, partition);
  if (
    FORBIDDEN_PARTITIONS.includes(partition) &&
    survey.forbiddenExamples.length < 8
  ) {
    survey.forbiddenExamples.push(
      `${partition}: ${label} ${answers.placementId} to ${String(answers.widthMm)}`,
    );
  }
  if (!answers.on.ok && answers.on.design !== answers.world.design) {
    survey.identityViolations.push(
      `${label} ${answers.placementId} to ${String(answers.widthMm)}`,
    );
  }
  if (partition === "colliding, now refused")
    checkRefusalShape(answers, label, survey);
  if (partition === "colliding, now redirected")
    checkRedirect(answers, label, survey);
  if (
    partition === "colliding, now refused" ||
    partition === "colliding, now redirected"
  ) {
    noteStrangerPairs(answers, survey);
  }
  surveyCoverage(answers, survey);
  surveyValidator(answers, survey);
}

function surveyCoverage(answers: BothAnswers, survey: Survey): void {
  const { world, placementId, on } = answers;
  const record = world.records.find((item) => item.id === placementId);
  if (!record) return;
  const hasHood = world.records.some(
    (item) => item.col === record.col && isHood(item),
  );
  const kinds = [
    ...(/tall|fridge/.test(record.buildId) ? ["tall or fridge target"] : []),
    ...(hasHood ? ["target column holds a hood"] : []),
  ];
  for (const kind of kinds) {
    bump(survey.coverage, `${kind}: attempted`);
    if (on.ok) bump(survey.coverage, `${kind}: accepted`);
  }
}

/** The save seam beside the pair oracle: the validator's issues an accepted growth adds. Never asserted from the
 *  census's validator count, whose grid holds no cleared column. */
function surveyValidator(answers: BothAnswers, survey: Survey): void {
  const { world, on } = answers;
  if (!on.ok) return;
  const before = new Set(
    validateDesignForCatalog(world.design, world.catalog).map((issue) =>
      JSON.stringify(issue),
    ),
  );
  const stored = advancedBy(world, on).design;
  const added = validateDesignForCatalog(stored, world.catalog).filter(
    (issue) => !before.has(JSON.stringify(issue)),
  );
  bump(survey.validatorIssuesAdded, "accepted answers checked");
  if (added.length > 0)
    bump(survey.validatorIssuesAdded, "with a new issue", 1);
}

const PARAM_KEYS = ["deltaMm", "label", "requestedMm", "sides"];
const SIDE_KEYS = ["reason", "side"];

/** The web-visible shape of a guard refusal: one of the three scan codes, params `{label, requestedMm, deltaMm,
 *  sides}` with `sides` in the scan's order, and the code ADR 0031's precedence gives those reasons. */
function checkRefusalShape(
  answers: BothAnswers,
  label: string,
  survey: Survey,
): void {
  const { on } = answers;
  if (on.ok) return;
  const where = `${label} ${answers.placementId} to ${String(answers.widthMm)}`;
  const reason = on.reason;
  if (
    reason.code !== "NO_EMPTY_SPACE" &&
    reason.code !== "RESIZE_OPENS_GAP" &&
    reason.code !== "COLUMN_KEY_COLLISION"
  ) {
    survey.refusalViolations.push(`${where}: unexpected code ${reason.code}`);
    return;
  }
  const params = reason.params;
  const sides = params.sides;
  const reasons = sides.map((side) => side.reason);
  const expectedCode = reasons.includes("key_taken")
    ? "COLUMN_KEY_COLLISION"
    : reasons.includes("opens_a_gap")
      ? "RESIZE_OPENS_GAP"
      : "NO_EMPTY_SPACE";
  const shapeIsRight =
    JSON.stringify(Object.keys(params).sort()) === JSON.stringify(PARAM_KEYS) &&
    sides.every(
      (side) =>
        JSON.stringify(Object.keys(side).sort()) === JSON.stringify(SIDE_KEYS),
    ) &&
    JSON.stringify(sides.map((side) => side.side)) ===
      JSON.stringify(["right", "left"]) &&
    params.requestedMm === answers.widthMm &&
    params.deltaMm > 0;
  if (reason.code !== expectedCode)
    survey.refusalViolations.push(
      `${where}: ${reason.code} for [${reasons.join(",")}]`,
    );
  if (!shapeIsRight)
    survey.refusalViolations.push(`${where}: params ${JSON.stringify(params)}`);
}

/** A redirected growth is funded from the side the guard did not refuse, and the refused side's column is left in the
 *  map exactly as it was. */
function checkRedirect(
  answers: BothAnswers,
  label: string,
  survey: Survey,
): void {
  const { world, placementId, off, on } = answers;
  if (
    !off.ok ||
    !on.ok ||
    off.effect.type !== "body_resized" ||
    on.effect.type !== "body_resized"
  )
    return;
  const where = `${label} ${placementId} to ${String(answers.widthMm)}`;
  const refusedKey = off.effect.emptyColumnKey;
  const fundedKey = on.effect.emptyColumnKey;
  const refusedSide = (["right", "left"] as const).find((side) =>
    abuttingCandidates(world, placementId, side).some(
      (column) => column.key === refusedKey,
    ),
  );
  const otherSide = refusedSide === "right" ? "left" : "right";
  const fundedFromOtherSide =
    refusedSide !== undefined &&
    abuttingCandidates(world, placementId, otherSide).some(
      (column) => column.key === fundedKey,
    );
  if (!fundedFromOtherSide)
    survey.redirectViolations.push(`${where}: not funded from the other side`);
  const before = world.recordedColumns.get(refusedKey);
  const after = on.effect.columns.get(refusedKey);
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    survey.redirectViolations.push(
      `${where}: refused side's column ${refusedKey} was altered`,
    );
  }
}

function noteStrangerPairs(answers: BothAnswers, survey: Survey): void {
  const { world, off } = answers;
  if (!off.ok || off.effect.type !== "body_resized") return;
  const moved = new Set(off.effect.columnPlacementIds);
  for (const pair of pairsAddedByAccepted(world, off)) {
    if (!pair.split(" & ").some((id) => moved.has(id))) {
      survey.strangerPairs.push(
        `${answers.placementId} to ${String(answers.widthMm)}: ${pair}`,
      );
    }
  }
}

function surveyShrink(answers: BothAnswers, survey: Survey): void {
  const { world, on } = answers;
  const placement = world.design.placements.find(
    (item) => item.id === answers.placementId,
  );
  if (!placement || answers.widthMm >= placement.body.widthMm) return;
  if (!answersAgree(answers)) survey.shrinks.differing += 1;
  if (!on.ok) return;
  survey.shrinks.accepted += 1;
  if (pairsAddedByAccepted(world, on).length > 0) {
    survey.shrinks.creatingAPair += 1;
  }
}

type SideName = "left" | "right";

/** The empty columns abutting the run on `side`, widest first: `findAdjacentEmptyColumn`'s filter restated. */
function abuttingCandidates(
  world: MoveWorld,
  placementId: string,
  side: SideName,
): Column[] {
  const record = world.records.find((item) => item.id === placementId);
  if (!record) return [];
  const members = world.records.filter(
    (item) => item.col === record.col && !isHood(item),
  );
  if (members.length === 0) return [];
  const spans = members.map((member) => {
    const centreM = alongWallM(member.wall, member.frame);
    return {
      startM: centreM - member.frame.w / 2,
      endM: centreM + member.frame.w / 2,
    };
  });
  const left = Math.min(...spans.map((span) => span.startM));
  const right = Math.max(...spans.map((span) => span.endM));
  const sharedEdgeM = side === "right" ? right : left;
  const occupied = new Set(world.records.map((item) => item.col));
  return [...world.recordedColumns.values()]
    .filter((column) => {
      const centreM = alongWallM(column.wall, column);
      const facing =
        side === "right" ? centreM - column.w / 2 : centreM + column.w / 2;
      return (
        column.key !== record.col &&
        column.wall === record.wall &&
        !occupied.has(column.key) &&
        Math.abs(facing - sharedEdgeM) < 1e-6
      );
    })
    .sort((a, b) => b.w - a.w || a.key.localeCompare(b.key));
}

function sweepRooms(): Survey {
  const survey = newSurvey();
  for (const { label, world } of ALL_KITCHENS) {
    surveyKitchenPlacements(
      world,
      label,
      survey,
      world.records.map((record) => record.id),
    );
  }
  return survey;
}

function expectCleanSurvey(survey: Survey): void {
  expect(survey.forbiddenExamples).toEqual([]);
  expect(survey.refusalViolations).toEqual([]);
  expect(survey.redirectViolations).toEqual([]);
  expect(survey.identityViolations).toEqual([]);
  expect(survey.validatorIssuesAdded["with a new issue"] ?? 0).toBe(0);
}

describe("the toggle reaches the command (sanity: nothing below means anything otherwise)", () => {
  const witness = generatedWorld(COLLIDING_U_ROOMS[0], 600);

  it("with the guard off the sink-over-corner witness is accepted and n1 spans 850 to 1500", () => {
    const result = withGuardDisabled(() => runSetWidth(witness, "n1", 650));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const n1 = result.design.placements.find(({ id }) => id === "n1");
    expect(n1).toMatchObject({ alongMm: 1175, body: { widthMm: 650 } });
    expect(pairsAddedByAccepted(witness, result)).toEqual(["n1 & p25"]);
  });

  it("with the guard on the same command is refused, and the guard switch is restored", () => {
    const result = runSetWidth(witness, "n1", 650);

    expect(result.ok).toBe(false);
    expect(isGuardOn()).toBe(true);
  });
});

describe("generated rooms: every growth answered with the guard off and on", () => {
  const survey = sweepRooms();

  it("leaves every forbidden partition empty, and the guard is exercised (non-vacuous)", () => {
    expectCleanSurvey(survey);
    expect(survey.partitions["colliding, now refused"] ?? 0).toBeGreaterThan(
      20,
    );
  });

  it("refuses only pairs that involve a body of the resized column", () => {
    expect(survey.strangerPairs).toEqual([]);
  });

  it("leaves shrinks exactly as they were, whatever pair they create (ADR 0192 d3)", () => {
    expect(survey.shrinks.differing).toBe(0);
    expect(survey.shrinks.accepted).toBeGreaterThan(100);
  });
});

const SESSION_RUNS = 70;
const SESSION_LENGTH = 12;
const STATES_PICKED = 3;

type EditorStepApplier = (world: MoveWorld, step: EditorStep) => MoveWorld;

/** The editor as shipped. */
const editWithGuard: EditorStepApplier = applyEditorStep;

/** The editor before the guard existed: its sessions can reach designs that already overlap. */
const editWithoutGuard: EditorStepApplier = (world, step) =>
  withGuardDisabled(() => applyEditorStep(world, step));

function surveySessions(
  seed: number,
  startsFrom: readonly SampleKitchen[],
  edit: EditorStepApplier,
): Survey {
  const survey = newSurvey();
  fc.assert(
    fc.property(
      fc.constantFrom(...startsFrom),
      fc.array(editorStepArb, { maxLength: SESSION_LENGTH }),
      fc.array(fc.nat(10_000), { minLength: 1, maxLength: STATES_PICKED }),
      (kitchen, steps, picks) => {
        let world = kitchen.world;
        for (const step of steps) {
          const next = world;
          world = edit(next, step);
          const ids = picks.flatMap(
            (pick) => chosen(world.records, pick)?.id ?? [],
          );
          bump(survey.coverage, "session states visited");
          if (overlappingFramePairs(world.records).size > 0) {
            bump(survey.coverage, "session states already holding an overlap");
          }
          surveyKitchenPlacements(world, kitchen.label, survey, ids);
        }
      },
    ),
    { seed, numRuns: SESSION_RUNS },
  );
  return survey;
}

describe("editor sessions (delete, clear a column, insert, resize, move)", () => {
  const STARTS = [
    ...SAMPLE_KITCHENS,
    ...COLLIDING_KITCHENS,
    ...COLLIDING_KITCHENS,
  ];

  it("sessions run with the guard on (the app as shipped): forbidden partitions stay empty", () => {
    const survey = surveySessions(20_261_206, STARTS, editWithGuard);

    expectCleanSurvey(survey);
    expect(survey.strangerPairs).toEqual([]);
    expect(survey.shrinks.differing).toBe(0);
    expect(survey.attempts).toBeGreaterThan(1000);
  });

  it("sessions run with the guard off (designs saved before the fix, some already overlapping): forbidden partitions stay empty", () => {
    const survey = surveySessions(20_261_207, STARTS, editWithoutGuard);

    expectCleanSurvey(survey);
    expect(survey.strangerPairs).toEqual([]);
    expect(survey.shrinks.differing).toBe(0);
    expect(survey.attempts).toBeGreaterThan(1000);
  });
});

describe("a session state reached through the editor reaches the guard (non-vacuity of the session property)", () => {
  it("finds a colliding growth guard-off in a session state, and the guard refuses or redirects it", () => {
    const survey = surveySessions(
      20_261_208,
      COLLIDING_KITCHENS,
      editWithGuard,
    );

    const colliding =
      (survey.partitions["colliding, now refused"] ?? 0) +
      (survey.partitions["colliding, now redirected"] ?? 0);
    expect(colliding).toBeGreaterThan(0);
    expectCleanSurvey(survey);
  });
});

function removeBody(world: MoveWorld, id: string): MoveWorld {
  const result = removePlacement({
    design: world.design,
    catalog: world.catalog,
    target: { kind: "placement", id },
    occurredAt: MOVE_OCCURRED_AT,
  });
  return result.ok ? advancedBy(world, result) : world;
}

function clearColumnOf(world: MoveWorld, col: string): MoveWorld {
  return world.records
    .filter((record) => record.col === col && record.canDelete)
    .reduce((current, record) => removeBody(current, record.id), world);
}

/** A strided slice of the census grid: left and right L, linear, and U at two wall C lengths. */
function gridRooms(): DesignRoom[] {
  const rooms: DesignRoom[] = [];
  for (let widthMm = 1500; widthMm <= 5400; widthMm += 600) {
    for (let depthMm = 1500; depthMm <= 4200; depthMm += 600) {
      rooms.push({ shape: "L", widthMm, depthMm, heightMm: 2600 });
      if (widthMm % 1200 === 0) {
        rooms.push({
          shape: "L",
          widthMm,
          depthMm,
          heightMm: 2600,
          cornerDirection: "right",
        });
      }
    }
  }
  for (let widthMm = 2700; widthMm <= 6000; widthMm += 600) {
    for (let depthMm = 1600; depthMm <= 4000; depthMm += 1200) {
      for (const wallCMm of [3000, 4800]) {
        rooms.push({ shape: "U", widthMm, depthMm, wallCMm, heightMm: 2600 });
      }
    }
  }
  for (let widthMm = 2000; widthMm <= 5500; widthMm += 600) {
    rooms.push({ shape: "linear", widthMm, depthMm: 3400, heightMm: 2600 });
  }
  return rooms;
}

function buildableWorld(room: DesignRoom): MoveWorld | undefined {
  try {
    return generatedWorld(room, 600);
  } catch {
    return undefined;
  }
}

function surveyAfterClears(
  rooms: readonly DesignRoom[],
  survey: Survey,
  clearsPerState: 1 | 2,
): void {
  for (const room of rooms) {
    const world = buildableWorld(room);
    if (!world) continue;
    const columns = [...new Set(world.records.map((record) => record.col))];
    const clearedStates =
      clearsPerState === 1
        ? columns.map((col) => ({
            label: `${JSON.stringify(room)} clear ${col}`,
            state: clearColumnOf(world, col),
          }))
        : columns.flatMap((first, index) =>
            columns.slice(index + 1).map((second) => ({
              label: `${JSON.stringify(room)} clear ${first}+${second}`,
              state: clearColumnOf(clearColumnOf(world, first), second),
            })),
          );
    for (const { label, state } of clearedStates) {
      if (state === world) continue;
      surveyGrowths(
        state,
        label,
        survey,
        state.records.map((record) => record.id),
        [50, 200],
      );
    }
  }
}

describe("cleared columns (what a generated room never holds, and ADR 0122 lives in)", () => {
  it(
    "one column cleared, every body then asked to grow, over a strided room grid",
    { timeout: 120_000 },
    () => {
      const survey = newSurvey();

      surveyAfterClears(gridRooms(), survey, 1);

      expectCleanSurvey(survey);
      expect(survey.strangerPairs).toEqual([]);
      expect(survey.shrinks.differing).toBe(0);
      expect(survey.partitions["colliding, now refused"] ?? 0).toBeGreaterThan(
        0,
      );
      expect(
        survey.partitions["colliding, now redirected"] ?? 0,
      ).toBeGreaterThan(0);
      expect(
        survey.coverage["tall or fridge target: accepted"] ?? 0,
      ).toBeGreaterThan(0);
      expect(
        survey.coverage["target column holds a hood: attempted"] ?? 0,
      ).toBeGreaterThan(0);
      expect(
        survey.validatorIssuesAdded["accepted answers checked"] ?? 0,
      ).toBeGreaterThan(0);
    },
  );

  it(
    "two columns cleared, over the U rooms with a wall-row-only strip over a corner base, which reaches a redirect and a refusal on both sides",
    { timeout: 120_000 },
    () => {
      const survey = newSurvey();

      surveyAfterClears(
        [
          ...COLLIDING_U_ROOMS,
          {
            shape: "U",
            widthMm: 4200,
            depthMm: 3000,
            wallCMm: 3000,
            heightMm: 2600,
          },
        ],
        survey,
        2,
      );

      expectCleanSurvey(survey);
      expect(survey.strangerPairs).toEqual([]);
      expect(survey.partitions["colliding, now refused"] ?? 0).toBeGreaterThan(
        0,
      );
      expect(
        survey.partitions["colliding, now redirected"] ?? 0,
      ).toBeGreaterThan(0);
    },
  );
});

describe("a design saved before the fix, already holding the corner overlap, is judged by the difference (ADR 0192 d5)", () => {
  /** The witness after two colliding growths the command accepted without the guard: n1 stands 50, then 100 mm into p25. */
  function overlappedWitnesses(): MoveWorld[] {
    const witness = COLLIDING_KITCHENS[0]?.world;
    if (!witness) throw new Error("the witness room is missing");
    const first = withGuardDisabled(() => runSetWidth(witness, "n1", 650));
    if (!first.ok) throw new Error("the base command refused the witness");
    const deeper = advancedBy(witness, first);
    const second = withGuardDisabled(() => runSetWidth(deeper, "n1", 700));
    if (!second.ok) throw new Error("the base command refused 700");
    return [deeper, advancedBy(deeper, second)];
  }

  it("keeps every forbidden partition empty from states that already overlap, and refuses nothing a clean growth needs", () => {
    const survey = newSurvey();
    const worlds = overlappedWitnesses();
    for (const world of worlds) {
      expect(overlappingFramePairs(world.records).size).toBeGreaterThan(0);
      surveyGrowths(
        world,
        "witness after a colliding growth",
        survey,
        world.records.map((record) => record.id),
        [50, 100, 200, 450],
      );
    }

    expectCleanSurvey(survey);
    expect(survey.attempts).toBeGreaterThan(100);
    expect(survey.partitions["colliding, now refused"] ?? 0).toBeGreaterThan(0);
  });
});
