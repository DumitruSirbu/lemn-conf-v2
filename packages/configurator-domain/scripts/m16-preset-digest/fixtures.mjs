// The presets the digest adapts: every room of `base-rooms.mjs` saved as a generated kitchen at both cabinet depths, in
// two forms where the generator's rule of ADR 0193 (a cabinet over every tall column) changes the kitchen:
//   live      the kitchen as HEAD generates it, with its tops over the columns;
//   pre-0193  the kitchen as it was saved before that rule, read through the test support's switch. This is the
//             preset W1b exists for: a tall column with nothing over it.
// Plus the witnesses `witnesses.mjs` builds (a fridge housing; a tall body on a large U's wall A).
// `generatedKitchenOrUndefined` is the suite's own helper, so a fixture here is a fixture the tests would build.
import { cabinetDepthMmOf, presetRoomOf } from "../../src/index.ts";
import { DOOR_BASE_BUILD_ID } from "../../src/generation/body-choice.ts";
import { isBackWallBaseOnly } from "../../src/generation/run-layout.ts";
import { generatedKitchenOrUndefined } from "../../tests/support/adapted-preset-kitchens.ts";
import { beforeAdr0193 } from "../../tests/support/before-adr-0193.ts";
import { cabinetsOverTheOwedBodies } from "../../tests/support/over-owed-body.ts";
import { CABINET_DEPTHS_MM } from "./axes.mjs";
import { BASE_ROOMS } from "./base-rooms.mjs";
import { withColumnReplacedBy } from "./witnesses.mjs";

/** @typedef {import("../../src/index.ts").Design} Design */
/** @typedef {import("../../src/index.ts").DesignRoom} DesignRoom */
/** @typedef {{ name: string, source: string, variant: string, baseRoom: DesignRoom, design: Design,
 *   tags: ReturnType<typeof tagsOf> }} PresetFixture */

export const TALL_BUILD_IDS = [
  "tall-pantry",
  "tall-oven-tower",
  "tall-fridge-housing",
  "fridge-free",
];
const COLUMN_BUILD_IDS = TALL_BUILD_IDS.filter(
  (buildId) => buildId !== "fridge-free",
);

/**
 * @returns {{ fixtures: PresetFixture[], unbuilt: { name: string, refusal: string }[] }} the presets in name order,
 *   and the witnesses the editor's commands refused
 */
export function buildPresetFixtures() {
  /** @type {PresetFixture[]} */
  const fixtures = [];
  /** @type {{ name: string, refusal: string }[]} */
  const unbuilt = [];
  for (const base of BASE_ROOMS) {
    for (const depthMm of CABINET_DEPTHS_MM) {
      fixtures.push(...kitchenFixtures(base, depthMm));
    }
  }
  for (const witness of witnessesOf(fixtures)) {
    if ("refusal" in witness) unbuilt.push(witness);
    else fixtures.push(witness);
  }
  assertUniqueNames(fixtures);
  fixtures.sort((left, right) => (left.name < right.name ? -1 : 1));
  return { fixtures, unbuilt };
}

/**
 * @param {import("./base-rooms.mjs").BaseRoom} base
 * @param {number} depthMm
 * @returns {PresetFixture[]}
 */
function kitchenFixtures(base, depthMm) {
  const live = kitchenOrThrow(base.room, depthMm);
  const before = beforeAdr0193(() => kitchenOrThrow(base.room, depthMm));
  const label = nameOf(base.room, depthMm);
  const forms = [
    fixtureOf({ name: `${label}-live`, variant: "live", base, design: live }),
  ];
  if (JSON.stringify(before.placements) === JSON.stringify(live.placements)) {
    return forms;
  }
  assertThePre0193KitchenHasNoTopOverAColumn(before, label);
  forms.push(
    fixtureOf({
      name: `${label}-pre0193`,
      variant: "pre-0193",
      base,
      design: before,
    }),
  );
  return forms;
}

/**
 * @param {DesignRoom} room
 * @param {number} depthMm
 * @returns {Design}
 */
function kitchenOrThrow(room, depthMm) {
  const design = generatedKitchenOrUndefined(room, depthMm);
  if (design === undefined) {
    throw new Error(
      `m16-preset-digest: ${JSON.stringify(room)} at ${String(depthMm)} mm did not compose`,
    );
  }
  return design;
}

/** A switch that did not apply would make the "pre-0193" presets the live ones under another name. */
function assertThePre0193KitchenHasNoTopOverAColumn(design, label) {
  const topped = topsOverColumnsIn(design);
  if (topped !== 0) {
    throw new Error(
      `m16-preset-digest: ${label} read as pre-0193 still has ${String(topped)} top(s) over a column; the vi.mock of wall-body-over-it did not apply`,
    );
  }
}

/** @param {Design} design */
function topsOverColumnsIn(design) {
  return cabinetsOverTheOwedBodies(design).filter(
    ({ body, cabinets }) =>
      COLUMN_BUILD_IDS.includes(body.body.buildId) && cabinets.length > 0,
  ).length;
}

/**
 * @param {PresetFixture[]} fixtures
 * @returns {(PresetFixture | { name: string, refusal: string })[]}
 */
function witnessesOf(fixtures) {
  const kitchens = fixtures.filter(
    ({ variant }) => !variant.startsWith("witness"),
  );
  return [
    ...kitchens.filter(hasAPantryOutsideALargeU).map(housingWitness),
    ...kitchens.filter(({ tags }) => tags.isLargeU).map(wallATallBodyWitness),
  ];
}

function hasAPantryOutsideALargeU({ tags }) {
  return tags.tallBuildIds.includes("tall-pantry") && !tags.isLargeU;
}

/** A preset holding a `tall-fridge-housing` where the kitchen had a pantry, with nothing over it (as W1b meets it). */
function housingWitness(preset) {
  return witnessFrom(preset, "housing", [
    {
      isTarget: (placement) => placement.body.buildId === "tall-pantry",
      buildId: "tall-fridge-housing",
    },
  ]);
}

const WALL_A_REPLACEABLE_BUILD_IDS = [DOOR_BASE_BUILD_ID, "base-3drawer"];
const WALL_A_TALL_BODIES = [
  "tall-pantry",
  "tall-oven-tower",
  "tall-fridge-housing",
];

/** A large U's wall A with a tall body where a base cabinet stood (AC-P8's witness): the first the commands accept. */
function wallATallBodyWitness(preset) {
  return witnessFrom(
    preset,
    "largeU-tall-on-A",
    WALL_A_TALL_BODIES.map((buildId) => ({
      isTarget: (placement) =>
        placement.wall === "A" &&
        placement.y0Mm === 0 &&
        WALL_A_REPLACEABLE_BUILD_IDS.includes(placement.body.buildId),
      buildId,
    })),
  );
}

/** The first of `attempts` the editor's commands accept, or the refusals of all of them. */
function witnessFrom(preset, kind, attempts) {
  const depthMm = cabinetDepthMmOf(preset.design);
  const name = `witness-${kind}-${preset.name}`;
  const refusals = [];
  for (const attempt of attempts) {
    const built = withColumnReplacedBy(preset.design, { ...attempt, depthMm });
    if ("design" in built) {
      return fixtureOf({
        name,
        variant: `witness-${kind}`,
        base: {
          room: preset.baseRoom,
          source: `built by commands from ${preset.name}: ${attempt.buildId} in place of the first matching body`,
        },
        design: built.design,
      });
    }
    refusals.push(built.refusal);
  }
  return { name, refusal: refusals.join("; ") };
}

/**
 * @param {{ name: string, variant: string, base: import("./base-rooms.mjs").BaseRoom, design: Design }} input
 * @returns {PresetFixture}
 */
function fixtureOf({ name, variant, base, design }) {
  return {
    name,
    source: base.source,
    variant,
    baseRoom: base.room,
    design,
    tags: tagsOf(design),
  };
}

/** @param {Design} design */
function tagsOf(design) {
  const owed = cabinetsOverTheOwedBodies(design);
  const present = TALL_BUILD_IDS.filter((buildId) =>
    design.placements.some((placement) => placement.body.buildId === buildId),
  );
  return {
    depthMm: cabinetDepthMmOf(design),
    isLargeU: isBackWallBaseOnly(design.room),
    placementCount: design.placements.length,
    tallBuildIds: present,
    tallOnWallA: TALL_BUILD_IDS.filter((buildId) =>
      design.placements.some(
        (placement) =>
          placement.wall === "A" && placement.body.buildId === buildId,
      ),
    ),
    bodiesOwedAWallBody: owed.length,
    bodiesWithOneOver: owed.filter(({ cabinets }) => cabinets.length > 0)
      .length,
    ...presetRoomOf(design),
  };
}

/** @param {DesignRoom} room @param {number} depthMm */
function nameOf(room, depthMm) {
  const walls = [room.widthMm, room.depthMm, room.wallCMm]
    .filter((wall) => wall !== undefined)
    .join("x");
  const corner = room.cornerDirection === "right" ? "R" : "";
  return `${room.shape}${corner}-${walls}-h${String(room.heightMm)}@${String(depthMm)}`;
}

function assertUniqueNames(fixtures) {
  const names = new Set(fixtures.map(({ name }) => name));
  if (names.size !== fixtures.length)
    throw new Error("m16-preset-digest: two fixtures share a name");
}
