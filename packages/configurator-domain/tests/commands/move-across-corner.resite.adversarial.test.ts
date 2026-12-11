// What a written jump owes (ADR 0196 decisions 7 to 11). The same claims are held to two jumps: one written by the
// specification's own arithmetic (`referenceJump`), which shows the claims hold of a correct jump in every room swept,
// and the command's. Both are built from the checks in `corner-jump-resite.ts`, which
// `move-across-corner.checkers.test.ts` shows refuse each wrong jump. Each `Fails if` names the mutation of the command that turns the test red (ADR 0152).
import { describe, expect, it } from "vitest";

import type {
  ColumnsMovedEffect,
  CommandSuccess,
} from "../../src/commands/command-result.js";
import { moveColumn } from "../../src/commands/move-column.js";
import { reconcileSuccessfulCommandResult } from "../../src/commands/reconcile-command-result.js";
import type { DesignRoom, DesignWall } from "../../src/design.js";
import type { MoveSide } from "../../src/commands/rejection.js";
import { setCabinetDepth } from "../../src/commands/set-cabinet-depth.js";
import { buildKitchenLBodyCatalog } from "../../src/fixtures/kitchen-l-design.js";
import { LARGE_U_TOTAL_MM } from "../../src/generation/run-layout.js";
import { findOverflowingPlacementIds } from "../../src/queries/overflowing-placements.js";
import { positionActionsFor } from "../../src/queries/position-actions.js";
import {
  RUN_END_PANEL_EDGE_OFFSET_M,
  runEndPanelSeatM,
} from "../../src/run-end-panel.js";
import { validateDesignForCatalog } from "../../src/validate-design.js";
import { projectFrozenMap, withFrozenMap } from "../../src/void-engine.js";
import {
  assemblyOn,
  columnsOn,
  judgeMoveTowardCorner,
  refusalCodeOf,
  sideTowardCorner,
  type JumpPair,
} from "../support/corner-jump-oracle.js";
import {
  DIRECTIONS,
  directionWorld,
  everyDirectionWorld,
} from "../support/corner-jump-directions.js";
import {
  expectBodiesAndPricesUnchanged,
  expectCornerUntouched,
  expectDerivedFactsFresh,
  expectEffectIsComplete,
  expectEntriesReanchored,
  expectNothingNewInsideAnything,
  expectOnlyWallAndAlongChanged,
  expectOtherEntriesUnchanged,
  expectReloadKeepsTheDocumentAndTheOpenings,
  referenceJump,
  survivesItsOwnReload,
} from "../support/corner-jump-resite.js";
import { fixedSweepWorlds, SIDES } from "../support/corner-jump-sweep.js";
import {
  equalPairBesideACabinetOverTheRightLeg,
  seededLWithAColumnOverTheLeg,
} from "../support/corner-jump-over-the-corner.js";
import {
  columnFrom,
  craftedWorld,
  CRAFTED_L_ROOM,
  LARGE_U_ROOM,
  moveInCrafted,
  type CabinetDepthMm,
} from "../support/corner-jump-worlds.js";
import { createFakeProbeFactory } from "../support/fake-probe.js";
import {
  clearing,
  hoodPlacement,
  memberIdsOf,
} from "../support/move-fixtures.js";
import { Tally } from "../support/move-properties.js";
import {
  byId,
  openingsOverBodies,
  reloadedWorld,
} from "../support/move-room-worlds.js";
import { SAMPLE_KITCHENS } from "../support/move-sequences.js";
import {
  advancedBy,
  generatedWorld,
  MOVE_OCCURRED_AT,
  type MoveWorld,
} from "../support/move-world.js";

type Moved = CommandSuccess<ColumnsMovedEffect>;
type Attempt =
  | { readonly ok: true; readonly result: Moved }
  | { readonly ok: false; readonly code: string };
type Executor = (world: MoveWorld, id: string, towards: MoveSide) => Attempt;

/** The command, asked as the store asks it. */
const commandExecutor: Executor = (world, id, towards) => {
  const result = moveInCrafted(world, id, towards);
  return result.ok
    ? { ok: true, result }
    : { ok: false, code: result.reason.code };
};

/** The specification's own jump, for a pair the oracle judges clear. */
const referenceExecutor: Executor = (world, id, towards) => {
  const record = world.records.find((candidate) => candidate.id === id);
  if (!record) throw new Error(`no record ${id}`);
  const judgement = judgeMoveTowardCorner(world, record, towards);
  if (judgement.kind !== "clear") {
    return {
      ok: false,
      code: refusalCodeOf(judgement) ?? "ORDINARY_SWAP",
    };
  }
  return { ok: true, result: referenceJump(world, judgement.pair) };
};

/** What a clear pair may still be refused for, by the command: the translation guards and the post-write checks. */
const GUARD_REFUSALS = [
  "MOVE_HOOD_OVERLAPS",
  "MOVE_KEY_COLLISION",
  "NON_INTEGER_MILLIMETRES",
  "MOVE_COLUMNS_NOT_ALIGNED",
  "COLUMN_MISMATCH",
];

function pairOf(world: MoveWorld, id: string, towards: MoveSide): JumpPair {
  const record = world.records.find((candidate) => candidate.id === id);
  if (!record) throw new Error(`no record ${id}`);
  const judgement = judgeMoveTowardCorner(world, record, towards);
  if (judgement.kind !== "clear")
    throw new Error(`${id} ${towards} is ${judgement.kind}`);
  return judgement.pair;
}

/** Every claim an accepted jump makes, held to `result` and the world it leaves. */
function expectSoundJump(
  before: MoveWorld,
  result: Moved,
  pair: JumpPair,
  label: string,
): {
  readonly after: MoveWorld;
  readonly isMerged: boolean;
  readonly reload: "checked" | "excluded";
} {
  const after = advancedBy(before, result);
  const assemblies = [pair.selected.wall, pair.partner.wall].flatMap((wall) =>
    assemblyOn(columnsOn(before, wall), pair.corner),
  );
  expectOnlyWallAndAlongChanged(before, result, pair);
  expectCornerUntouched(before, after, assemblies);
  const { isMerged } = expectEntriesReanchored(before, after, pair);
  if (!isMerged) expectOtherEntriesUnchanged(before, after, pair);
  expectNothingNewInsideAnything(before, after);
  expectBodiesAndPricesUnchanged(before, after);
  expectDerivedFactsFresh(after);
  expectEffectIsComplete(result, after, pair);
  const reload = expectReloadKeepsTheDocumentAndTheOpenings(
    before,
    after,
    label,
  );
  expectNoOpeningOverABodyAndNoNewIssue(before, after, label);
  return { after, isMerged, reload };
}

function expectNoOpeningOverABodyAndNoNewIssue(
  before: MoveWorld,
  after: MoveWorld,
  label: string,
): void {
  const wasOver = new Set(openingsOverBodies(before));
  expect(
    openingsOverBodies(after).filter((entry) => !wasOver.has(entry)),
    `${label}: an opening now over a body`,
  ).toEqual([]);
  const split = (world: MoveWorld) => {
    const issues = validateDesignForCatalog(world.design, world.catalog);
    return {
      pastWallEnd: issues.filter(
        (issue) => issue.code === "PLACEMENT_PAST_WALL_END",
      ).length,
      others: issues
        .filter((issue) => issue.code !== "PLACEMENT_PAST_WALL_END")
        .map((issue) => JSON.stringify(issue)),
    };
  };
  const was = split(before);
  const now = split(after);
  expect(now.pastWallEnd, `${label}: spans past a wall's end`).toBe(
    was.pastWallEnd,
  );
  expect(
    now.others.filter((issue) => !was.others.includes(issue)),
    `${label}: a validation issue the start lacked`,
  ).toEqual([]);
}

// ---------------------------------------------------------------------------------------------------------------
// A partner whose span ends past its wall's end: the overflow clause. The column that overflows must BE the partner by
// the rules, standing at the far edge of the far wall's assembly with nothing recorded between. A column reached across
// unrecorded space (wall B's 2000..2600, say) is not acceptable: it leans on the known limit of the ranking.

const OVERFLOWING_PARTNER_CASES = [
  {
    label: "wall B ending 1 mm inside the partner",
    room: { ...CRAFTED_L_ROOM, depthMm: 1499 },
    selectedWall: "A",
    partnerWall: "B",
  },
  {
    label: "wall A ending 1 mm inside the partner",
    room: { ...CRAFTED_L_ROOM, widthMm: 1499 },
    selectedWall: "B",
    partnerWall: "A",
  },
] as const;

const SELECTED_MEMBERS = memberIdsOf(columnFrom("S", "A", 900, 600))
  .slice()
  .sort();
const PARTNER_MEMBERS = memberIdsOf(columnFrom("P", "A", 900, 600))
  .slice()
  .sort();

function overflowingPartnerWorld(
  room: DesignRoom,
  selectedWall: DesignWall,
  partnerWall: DesignWall,
): MoveWorld {
  return craftedWorld({
    room,
    columns: [
      columnFrom("S", selectedWall, 900, 600),
      columnFrom("P", partnerWall, 900, 600),
    ],
  });
}

describe("the column that overflows its wall is the partner by the rules", () => {
  it.each(OVERFLOWING_PARTNER_CASES)(
    "stands at the assembly's far edge with no column between, and is the one marked: $label",
    ({ room, selectedWall, partnerWall }) => {
      const world = overflowingPartnerWorld(room, selectedWall, partnerWall);
      const pair = pairOf(
        world,
        "S-base",
        sideTowardCorner(selectedWall, "left"),
      );
      const columns = columnsOn(world, partnerWall);
      const assembly = assemblyOn(columns, "left");
      const farEdgeMm = Math.max(...assembly.map((column) => column.rightMm));
      const wallLengthMm = partnerWall === "A" ? room.widthMm : room.depthMm;

      expect(pair.partner.ids).toEqual(
        memberIdsOf(columnFrom("P", partnerWall, 900, 600)),
      );
      expect(pair.partner.leftMm).toBe(farEdgeMm);
      expect(
        columns.filter(
          (column) =>
            !assembly.includes(column) &&
            column.ids.join() !== pair.partner.ids.join(),
        ),
        "no column is recorded between the assembly and the partner, or past it",
      ).toEqual([]);
      expect(pair.partner.rightMm - wallLengthMm).toBe(1);
      expect(findOverflowingPlacementIds(world.design)).toEqual(
        PARTNER_MEMBERS,
      );
    },
  );
});

/** The largest difference between two values of the same shape, `Infinity` where the shapes differ. */
function largestNumericDifference(held: unknown, reloaded: unknown): number {
  if (typeof held === "number" && typeof reloaded === "number") {
    return Math.abs(held - reloaded);
  }
  if (Array.isArray(held) && Array.isArray(reloaded)) {
    if (held.length !== reloaded.length) return Infinity;
    return Math.max(
      0,
      ...held.map((item, index) =>
        largestNumericDifference(item, reloaded[index]),
      ),
    );
  }
  if (
    typeof held === "object" &&
    typeof reloaded === "object" &&
    held !== null &&
    reloaded !== null
  ) {
    const keys = new Set([...Object.keys(held), ...Object.keys(reloaded)]);
    return Math.max(
      0,
      ...[...keys].map((key) =>
        largestNumericDifference(
          (held as Record<string, unknown>)[key],
          (reloaded as Record<string, unknown>)[key],
        ),
      ),
    );
  }
  return held === reloaded ? 0 : Infinity;
}

describe("the starts the reload check leaves out", () => {
  // Fails if: a start is left out of the reload check for any reason but float noise, so a real loss on reload is
  // hidden by the exclusion, or a second start joins the excluded without anyone saying so.
  it("are the seeded L with its dishwasher column deleted, whose openings differ from their reload by float noise only", () => {
    const excluded = fixedSweepWorlds()
      .filter(({ world }) => !survivesItsOwnReload(world))
      .map(({ label }) => label);
    const held = seededLWithAColumnOverTheLeg();
    const reloaded = reloadedWorld(held);
    const noise = largestNumericDifference(
      byId(held.voids),
      byId(reloaded.voids),
    );

    expect(excluded).toEqual([
      "the seeded L with the dishwasher column deleted",
    ]);
    expect(reloaded.design).toEqual(held.design);
    expect(noise).toBeGreaterThan(0);
    expect(noise).toBeLessThan(1e-12);
  });
});

describe("the large U the jump is held to is large by the total of its walls", () => {
  const upperRowBodiesOnWallA = (room: DesignRoom) =>
    generatedWorld(room, 600)
      .design.placements.filter(
        (placement) => placement.wall === "A" && placement.y0Mm >= 1500,
      )
      .map((placement) => placement.body.buildId);

  // Fails if: the room the large-U claim runs on is not one the generator keeps bare (so the claim would hold of any
  // room), or "large" is read as wall A alone, which no approved room reaches.
  it("keeps only a hood and a top in wall A's upper rows, where the same U below the total fills them", () => {
    const { widthMm, depthMm, wallCMm } = LARGE_U_ROOM;

    expect(widthMm + depthMm + (wallCMm ?? 0)).toBeGreaterThanOrEqual(
      LARGE_U_TOTAL_MM,
    );
    expect(widthMm, "wall A alone is not what is measured").toBeLessThan(
      LARGE_U_TOTAL_MM,
    );
    expect(upperRowBodiesOnWallA(LARGE_U_ROOM).sort()).toEqual([
      "hood",
      "wall-cabinet",
    ]);
    const below = { ...LARGE_U_ROOM, widthMm: 3000 };
    expect(below.widthMm + below.depthMm + (below.wallCMm ?? 0)).toBeLessThan(
      LARGE_U_TOTAL_MM,
    );
    expect(upperRowBodiesOnWallA(below)).toContain("wall-corner-x-900");
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The claims, registered once and run against each jump.

function registerClaims(execute: Executor): void {
  describe("the owner's case", () => {
    it.each([600, 700] as const)(
      "puts the sink column on wall B and the dishwasher column on wall A, each whole, at depth %d",
      (depthMm) => {
        const world = generatedWorld(CRAFTED_L_ROOM, depthMm);
        const pair = pairOf(world, "n1", "lower");
        const attempt = execute(world, "n1", "lower");

        expect(attempt.ok).toBe(true);
        if (!attempt.ok) return;
        const after = advancedBy(world, attempt.result);
        const wallAndAlong = (ids: readonly string[]) =>
          ids.map((id) => {
            const placement = after.design.placements.find(
              (candidate) => candidate.id === id,
            );
            return `${id}:${placement?.wall ?? "?"}:${String(placement?.alongMm)}`;
          });
        const onB = depthMm === 700 ? 1300 : 1200;
        expect(wallAndAlong(["n1", "n7", "n14"])).toEqual([
          `n1:B:${String(onB)}`,
          `n7:B:${String(onB)}`,
          `n14:B:${String(onB)}`,
        ]);
        expect(wallAndAlong(["n6", "n11", "n18"])).toEqual([
          "n6:A:1200",
          "n11:A:1200",
          "n18:A:1200",
        ]);
        expectSoundJump(
          world,
          attempt.result,
          pair,
          `owner ${String(depthMm)}`,
        );
      },
    );

    it("is the same document for the right-hand L", () => {
      const left = generatedWorld(CRAFTED_L_ROOM, 600);
      const right = generatedWorld(
        { ...CRAFTED_L_ROOM, cornerDirection: "right" },
        600,
      );
      const asked = (world: MoveWorld) => execute(world, "n1", "lower");
      const leftResult = asked(left);
      const rightResult = asked(right);

      expect(leftResult.ok && rightResult.ok).toBe(true);
      if (leftResult.ok && rightResult.ok) {
        expect(rightResult.result.design.placements).toEqual(
          leftResult.result.design.placements,
        );
      }
    });
  });

  describe("every corner from every wall, with the partner occupied and empty, at both depths", () => {
    const tally = new Tally();
    const worlds = everyDirectionWorld();

    it("writes a sound jump in each, and the jump back from the new wall restores the document", () => {
      for (const { label, world, selectedId, towards } of worlds) {
        const pair = pairOf(world, selectedId, towards);
        const attempt = execute(world, selectedId, towards);
        expect(attempt.ok, label).toBe(true);
        if (!attempt.ok) continue;
        const { after, isMerged } = expectSoundJump(
          world,
          attempt.result,
          pair,
          label,
        );
        tally.hit(`${pair.selected.wall}->${pair.partner.wall}`);
        tally.hit(
          pair.partner.ids.length === 0 ? "partner-empty" : "partner-occupied",
        );
        expectJumpBackRestores(
          { world, after, pair, label, isMerged, execute },
          tally,
        );
      }
      for (const arm of [
        "A->B",
        "B->A",
        "A->C",
        "C->A",
        "partner-empty",
        "partner-occupied",
        "moved-back",
      ]) {
        expect(
          tally.count(arm),
          `${arm}: ${tally.report()}`,
        ).toBeGreaterThanOrEqual(2);
      }
    });
  });

  describe("an equal pair either side of a wall cabinet that stands over a U's right leg", () => {
    const cabinetOf = (world: MoveWorld) =>
      world.design.placements.filter((placement) => placement.id === "C-wall");

    // Fails if: the cabinet over the leg is moved, re-sited or dropped by a jump that exchanges the columns either
    // side of it, or the pair is not accepted from both walls with the other as its partner, or the jump back leaves
    // anything changed (ADR 0196 ruling 5; the cabinet overlaps neither span, and a jump exchanges spans exactly).
    it.each([
      { separationMm: 1, id: "S-base", towards: "higher", partner: "P-base" },
      { separationMm: 0, id: "S-base", towards: "higher", partner: "P-base" },
      { separationMm: 1, id: "P-base", towards: "lower", partner: "S-base" },
      { separationMm: 0, id: "P-base", towards: "lower", partner: "S-base" },
    ] as const)(
      "is accepted from $id with $separationMm mm between the base and the leg, leaves the cabinet alone, and is undone",
      ({ separationMm, id, towards, partner }) => {
        const world = equalPairBesideACabinetOverTheRightLeg(separationMm);
        const pair = pairOf(world, id, towards);
        const attempt = execute(world, id, towards);

        expect(pair.partner.ids).toContain(partner);
        expect(attempt.ok).toBe(true);
        if (!attempt.ok) return;
        const { after } = expectSoundJump(
          world,
          attempt.result,
          pair,
          `${id} at ${String(separationMm)} mm`,
        );
        expect(cabinetOf(after)).toEqual(cabinetOf(world));
        const back = execute(
          after,
          id,
          sideTowardCorner(pair.partner.wall, pair.corner),
        );
        expect(back.ok).toBe(true);
        if (!back.ok) return;
        expect(advancedBy(after, back.result).design.placements).toEqual(
          world.design.placements,
        );
      },
    );
  });

  describe("a column with uppers jumps onto a large U's back wall", () => {
    // Fails if: the jump refuses uppers on a wall the generator keeps bare (ADR 0193 decision 5 is not a constraint
    // on the editor), or leaves them on the wall they came from.
    it("is accepted, and its wall row and top row arrive on wall A", () => {
      const world = craftedWorld({
        room: LARGE_U_ROOM,
        columns: [
          columnFrom("S", "B", 900, 600, { top: "open-shelf-600" }),
          columnFrom("P", "A", 900, 600, { wall: undefined }),
        ],
      });
      const pair = pairOf(world, "S-base", "lower");
      const attempt = execute(world, "S-base", "lower");

      expect(attempt.ok).toBe(true);
      if (!attempt.ok) return;
      const { after } = expectSoundJump(world, attempt.result, pair, "large U");
      const wallOf = (id: string) =>
        after.records.find((record) => record.id === id)?.wall;
      expect(["S-base", "S-wall", "S-top"].map(wallOf)).toEqual([
        "A",
        "A",
        "A",
      ]);
      expect(wallOf("P-base")).toBe("B");
    });
  });

  describe("a tall oven tower and a freestanding fridge under its deep wall body, as selected and as partner", () => {
    const source = generatedWorld(CRAFTED_L_ROOM, 600);
    const copyOf = (id: string, wall: "A" | "B", alongMm: number) => {
      const placement = source.design.placements.find(
        (candidate) => candidate.id === id,
      );
      if (!placement) throw new Error(`no ${id}`);
      return { ...placement, wall, alongMm };
    };
    const tallCases = [
      {
        label: "the oven tower selected on wall A",
        extra: [copyOf("n5", "A", 1200)],
        columns: [columnFrom("P", "B", 900, 600)],
        selectedId: "n5",
        tallIds: ["n5"],
        deepIds: [],
      },
      {
        label: "the oven tower as the partner on wall B",
        extra: [copyOf("n5", "B", 1200)],
        columns: [columnFrom("S", "A", 900, 600)],
        selectedId: "S-base",
        tallIds: ["n5"],
        deepIds: [],
      },
      {
        label: "the fridge selected on wall B",
        extra: [copyOf("n0", "B", 1250), copyOf("n13", "B", 1250)],
        columns: [columnFrom("S", "A", 900, 700)],
        selectedId: "n0",
        tallIds: ["n0"],
        deepIds: ["n13"],
      },
      {
        label: "the fridge as the partner on wall B",
        extra: [copyOf("n0", "B", 1250), copyOf("n13", "B", 1250)],
        columns: [columnFrom("S", "A", 900, 700)],
        selectedId: "S-base",
        tallIds: ["n0"],
        deepIds: ["n13"],
      },
    ] as const;

    // Fails if: `hasFullHeightUnder` or `hasDeepWallBodyUnder` stays with the wall the body left, or a world-space
    // intersection arrives with the 700 mm deep body.
    it.each(tallCases)(
      "follows the body to the other wall: $label",
      (tallCase) => {
        const world = craftedWorld({
          room: CRAFTED_L_ROOM,
          columns: [...tallCase.columns],
          extra: [...tallCase.extra],
        });
        const towards = "lower" as const;
        const pair = pairOf(world, tallCase.selectedId, towards);
        const attempt = execute(world, tallCase.selectedId, towards);

        expect(attempt.ok).toBe(true);
        if (!attempt.ok) return;
        const { after } = expectSoundJump(
          world,
          attempt.result,
          pair,
          tallCase.label,
        );
        const columnOf = (id: string) => {
          const key =
            after.records.find((record) => record.id === id)?.col ?? "";
          return after.recordedColumns.get(key);
        };
        const tallBefore = world.records.find(
          (record) => record.id === tallCase.tallIds[0],
        )?.wall;
        const tallAfter = after.records.find(
          (record) => record.id === tallCase.tallIds[0],
        )?.wall;
        expect(tallAfter).not.toBe(tallBefore);
        expect(columnOf(tallCase.tallIds[0])).toMatchObject({
          hasFullHeightUnder: true,
        });
        const hasDeepBody = tallCase.deepIds.length > 0;
        expect(columnOf(tallCase.tallIds[0])).toMatchObject({
          hasDeepWallBodyUnder: hasDeepBody,
        });
        const otherId = pair.selected.ids.includes(tallCase.tallIds[0])
          ? pair.partner.ids[0]
          : pair.selected.ids[0];
        expect(columnOf(otherId ?? "")).toMatchObject({
          hasFullHeightUnder: false,
          hasDeepWallBodyUnder: false,
        });
      },
    );
  });

  describe("a jump over the sampled rooms", () => {
    // Fails if: any claim a jump makes is broken for some pair the generator, the edited rooms, the whole-millimetre
    // rooms or the hand-built ones reach; the floors show each arm was reached.
    it("holds every claim for every pair the oracle judges clear, and no clear pair is refused for a reason the oracle names", () => {
      const tally = new Tally();
      for (const { label, world } of fixedSweepWorlds()) {
        for (const record of world.records) {
          for (const towards of SIDES) {
            const judgement = judgeMoveTowardCorner(world, record, towards);
            if (judgement.kind !== "clear") continue;
            const attempt = execute(world, record.id, towards);
            const name = `${label}: ${record.id} ${towards}`;
            if (!attempt.ok) {
              expect(GUARD_REFUSALS, name).toContain(attempt.code);
              tally.hit(`refused:${attempt.code}`);
              continue;
            }
            const { after, isMerged, reload } = expectSoundJump(
              world,
              attempt.result,
              judgement.pair,
              name,
            );
            if (!isMerged) {
              expectJumpBackRestoresTheDocument(
                { world, after, pair: judgement.pair, execute },
                name,
              );
              tally.hit("moved-back-whole-document");
            }
            tally.hit("accepted");
            tally.hit(`reload-${reload}`);
            tally.hit(
              `accepted:${judgement.pair.selected.wall}->${judgement.pair.partner.wall}`,
            );
            tally.hit(
              `depth-${String(world.design.settings?.cabinetDepthMm ?? 600)}`,
            );
            if (isMerged) tally.hit("merged");
          }
        }
      }
      expect(
        tally.count("reload-excluded"),
        `jumps left out of the reload check because their start does not survive its own: ${tally.report()}`,
      ).toBe(0);
      for (const [arm, floor] of Object.entries({
        accepted: 150,
        "accepted:A->B": 30,
        "accepted:B->A": 30,
        "accepted:A->C": 10,
        "accepted:C->A": 10,
        "depth-600": 30,
        "depth-700": 30,
        merged: 1,
        "reload-checked": 100,
        "moved-back-whole-document": 100,
      })) {
        expect(
          tally.count(arm),
          `${arm}: ${tally.report()}`,
        ).toBeGreaterThanOrEqual(floor);
      }
    });
  });

  describe("a depth change after a jump", () => {
    const sampled = SAMPLE_KITCHENS.flatMap(({ label, world }) => {
      const clear = world.records.flatMap((record) =>
        SIDES.flatMap((towards) => {
          const judgement = judgeMoveTowardCorner(world, record, towards);
          return judgement.kind === "clear" ? [{ id: record.id, towards }] : [];
        }),
      );
      return clear.slice(0, 2).map((jump) => ({ label, world, ...jump }));
    });

    // Fails if: an arriving body keeps its old wall's along-wall chain, so the depth change slides it wrongly
    // (a corner piece's `wall-map` chain applied to an ordinary body), or the jump re-sites by a depth-bound number.
    it("commutes: jump then depth, and depth then jump, leave every body on the same wall at the same place", () => {
      const tally = new Tally();
      for (const { label, world, id, towards } of sampled) {
        const otherDepthMm =
          world.design.settings?.cabinetDepthMm === 700 ? 600 : 700;
        const jumpFirst = execute(world, id, towards);
        if (!jumpFirst.ok) continue;
        const jumped = advancedBy(world, jumpFirst.result);
        const depthAfterJump = atDepth(jumped, otherDepthMm);
        const deepened = atDepth(world, otherDepthMm);
        if (!depthAfterJump || !deepened) continue;
        const depthFirst = execute(deepened, id, towards);
        if (!depthFirst.ok) {
          tally.hit("depth-first-refused");
          continue;
        }
        const wallAndAlong = (design: MoveWorld["design"]) =>
          Object.fromEntries(
            design.placements.map((p) => [
              p.id,
              `${p.wall}:${String(p.alongMm)}`,
            ]),
          );

        expect(
          wallAndAlong(advancedBy(deepened, depthFirst.result).design),
          label,
        ).toEqual(wallAndAlong(depthAfterJump.design));
        expectEveryColumnOnOneExtent(depthAfterJump, label);
        tally.hit("commuted");
      }
      expect(tally.count("commuted"), tally.report()).toBeGreaterThanOrEqual(
        20,
      );
    });
  });
}

/** After a jump the pair stands where the other stood, so the jump from the new wall toward the same corner is
 *  the inverse where no merge fired (ADR 0191 *Consequences*): the document and its frozen map are what they were. */
/** The jump undone, over a whole sweep: where no merge fires, the jump back from the new position leaves the document as it
 *  began, apart from `updatedAt`. */
function expectJumpBackRestoresTheDocument(
  input: {
    readonly world: MoveWorld;
    readonly after: MoveWorld;
    readonly pair: JumpPair;
    readonly execute: Executor;
  },
  label: string,
): void {
  const { world, after, pair, execute } = input;
  const idOfSelected = pair.selected.ids[0];
  if (idOfSelected === undefined) return;
  const back = execute(
    after,
    idOfSelected,
    sideTowardCorner(pair.partner.wall, pair.corner),
  );
  expect(back.ok, `${label}: the jump back was refused`).toBe(true);
  if (!back.ok) return;
  const restored = advancedBy(after, back.result).design;
  // A start that never held a stored frozen map gains one with its first command, so the start is compared as the
  // store would hold it once saved.
  const start = withFrozenMap(
    world.design,
    projectFrozenMap(world.recordedColumns, world.records),
  );
  expect({ ...restored, updatedAt: "" }, label).toEqual({
    ...start,
    updatedAt: "",
  });
}

function expectJumpBackRestores(
  input: {
    readonly world: MoveWorld;
    readonly after: MoveWorld;
    readonly pair: JumpPair;
    readonly label: string;
    readonly isMerged: boolean;
    readonly execute: Executor;
  },
  tally: Tally,
): void {
  const { world, after, pair, label, isMerged, execute } = input;
  const idOfSelected = pair.selected.ids[0];
  if (idOfSelected === undefined || isMerged) return;
  const back = execute(
    after,
    idOfSelected,
    sideTowardCorner(pair.partner.wall, pair.corner),
  );
  expect(back.ok, `${label}: the jump back was refused`).toBe(true);
  if (!back.ok) return;
  const restored = advancedBy(after, back.result);
  expect(restored.design.placements, label).toEqual(world.design.placements);
  expect(restored.recordedColumns, label).toEqual(world.recordedColumns);
  tally.hit("moved-back");
}

function atDepth(
  world: MoveWorld,
  cabinetDepthMm: number,
): MoveWorld | undefined {
  const result = setCabinetDepth({
    design: world.design,
    catalogAt: buildKitchenLBodyCatalog,
    cabinetDepthMm,
    probeAt: createFakeProbeFactory(),
    occurredAt: MOVE_OCCURRED_AT,
  });
  if (!result.ok) return undefined;
  const catalog = buildKitchenLBodyCatalog(cabinetDepthMm);
  const reconciled = reconcileSuccessfulCommandResult({
    result,
    catalog,
    previousRecordedColumns: world.recordedColumns,
  });
  return { ...reconciled, catalog };
}

/** Every column's non-hood members share one extent (ADR 0196 decision 10): a body that slid by its own chain
 *  would leave its column's rows on different spans. */
function expectEveryColumnOnOneExtent(world: MoveWorld, label: string): void {
  for (const wall of ["A", "B", "C"] as const) {
    const byKey = new Map<string, string[]>();
    for (const record of world.records.filter(
      (r) => r.wall === wall && r.kind !== "extractor_hood",
    )) {
      const placement = world.design.placements.find(
        ({ id }) => id === record.id,
      );
      if (!placement) continue;
      const extent = `${String(placement.alongMm - placement.body.widthMm / 2)}..${String(placement.alongMm + placement.body.widthMm / 2)}`;
      byKey.set(record.col, [...(byKey.get(record.col) ?? []), extent]);
    }
    for (const [key, extents] of byKey) {
      expect(
        new Set(extents).size,
        `${label}: column ${key} on wall ${wall}: ${extents.join(" | ")}`,
      ).toBe(1);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Against the specification's own jump: what must be true of the document and of the rest of the product whenever
// the jump is written correctly.

describe("a jump written by the specification's own arithmetic", () => {
  registerClaims(referenceExecutor);
});

// ---------------------------------------------------------------------------------------------------------------
// The same claims against the command.

describe("a jump written by the command", () => {
  registerClaims(commandExecutor);

  describe("agrees with the specification's own jump", () => {
    // Fails if: the command writes anything the arithmetic of decision 7 does not: another field, another shift, a
    // frozen entry under another key, or an entry the round trip collapsed.
    it("writes the same placements and the same frozen map for every direction", () => {
      for (const {
        label,
        world,
        selectedId,
        towards,
      } of everyDirectionWorld()) {
        const pair = pairOf(world, selectedId, towards);
        const written = moveInCrafted(world, selectedId, towards);
        expect(written.ok, label).toBe(true);
        if (!written.ok) continue;
        const reference = referenceJump(world, pair);
        expect(written.design.placements, label).toEqual(
          reference.design.placements,
        );
        const afterWritten = advancedBy(world, written);
        const afterReference = advancedBy(world, reference);
        expect([...afterWritten.recordedColumns.keys()].sort(), label).toEqual(
          [...afterReference.recordedColumns.keys()].sort(),
        );
        expect(written.effect.placementId, label).toBe(selectedId);
        expect(written.effect.movedPlacementIds.slice().sort(), label).toEqual(
          reference.effect.movedPlacementIds.slice().sort(),
        );
      }
    });
  });

  describe("offered iff accepted", () => {
    // Fails if: the verdict is decided anywhere but by running the command, or `acrossCorner` is set from the side
    // pressed and not from a placement's wall changing.
    it("says the move is available exactly when the command accepts it, and across a corner exactly when a wall changed", () => {
      const tally = new Tally();
      for (const { label, world } of fixedSweepWorlds()) {
        for (const record of world.records) {
          const actions = positionActionsFor({
            design: world.design,
            catalog: world.catalog,
            columns: world.recordedColumns,
            target: { kind: "placement", id: record.id },
          });
          expect(actions, label).toBeDefined();
          for (const towards of SIDES) {
            const result = moveInCrafted(world, record.id, towards);
            const verdict = actions?.move[towards];
            if (!result.ok) {
              expect(
                verdict,
                `${label}: ${record.id} ${towards}`,
              ).toMatchObject({
                status: "refused",
                reason: result.reason,
              });
              continue;
            }
            const isAcross = result.design.placements.some(
              (placement, index) =>
                placement.wall !== world.design.placements[index]?.wall,
            );
            expect(verdict, `${label}: ${record.id} ${towards}`).toMatchObject({
              status: "available",
              acrossCorner: isAcross,
            });
            tally.hit(isAcross ? "across" : "along");
          }
        }
      }
      expect(tally.count("across"), tally.report()).toBeGreaterThan(5);
      expect(tally.count("along"), tally.report()).toBeGreaterThan(50);
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Examples that need the command's own answer: they hold no meaning against the arithmetic alone.

describe("the cases only the command can answer", () => {
  describe("a hood over a hob beside the corner", () => {
    const withAHood = (hoodWidthMm: number, depthMm: CabinetDepthMm = 600) =>
      craftedWorld({
        room: CRAFTED_L_ROOM,
        depthMm,
        columns: [
          columnFrom("H", "A", 900, 600),
          columnFrom("P", "B", depthMm === 700 ? 1000 : 900, 600),
        ],
        extra: [hoodPlacement("H-hood", 1200, hoodWidthMm)],
      });

    // Fails if: the hood is left on its old wall, or carried without staying centred over its hob.
    it.each([600, 700] as const)(
      "jumps with its hob and stands centred over it on the other wall, at depth %d",
      (depthMm) => {
        const world = withAHood(600, depthMm);
        const result = moveInCrafted(world, "H-base", "lower");

        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const placementOf = (id: string) =>
          result.design.placements.find((p) => p.id === id);
        expect(placementOf("H-base")?.wall).toBe("B");
        expect(placementOf("H-hood")?.wall).toBe("B");
        expect(placementOf("H-hood")?.alongMm).toBe(
          placementOf("H-base")?.alongMm,
        );
      },
    );

    // Fails if: the hood's overhang meeting the receiving wall's wall-row corner piece (wall B's 330..900) is not seen.
    it("refuses an 800 mm hood over a 600 mm hob, which would meet the wall-row corner piece, and changes nothing", () => {
      const world = withAHood(800);
      const result = moveInCrafted(world, "H-base", "lower");

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.reason.code).toBe("MOVE_HOOD_OVERLAPS");
      expect(result.design).toBe(world.design);
    });

    // Fails if: the verdict reads the corner off its refusal code, which this late refusal shares with sides that
    // face no corner, so the confirmation's corner clause is lost on a side that does face one.
    it("says the refused side faces the corner, though the hood overlap is a refusal any side may give", () => {
      const world = withAHood(800);

      const verdict = positionActionsFor({
        design: world.design,
        catalog: world.catalog,
        columns: world.recordedColumns,
        target: { kind: "placement", id: "H-base" },
      })?.move.lower;

      expect(verdict).toMatchObject({
        status: "refused",
        reason: { code: "MOVE_HOOD_OVERLAPS" },
        towardCorner: true,
      });
    });

    it("moves the same column whether the hob or its hood is selected", () => {
      const world = withAHood(600);
      const fromTheHob = moveInCrafted(world, "H-base", "lower");
      const fromTheHood = moveInCrafted(world, "H-hood", "lower");

      expect(fromTheHob.ok && fromTheHood.ok).toBe(true);
      if (fromTheHob.ok && fromTheHood.ok) {
        expect(fromTheHood.design).toEqual(fromTheHob.design);
      }
    });
  });

  describe("a partner space that is merged beside another space", () => {
    // ADR 0191 *Consequences*: the jump back is not an inverse where a merge fires. This pins that, and must not be
    // "fixed": a partner gap arriving beside a gap joins it into one, which no longer fits the column.
    it("is not undone by the jump back", () => {
      const selected = columnFrom("S", "A", 900, 600);
      const beside = columnFrom("G", "A", 1500, 600);
      const partner = columnFrom("P", "B", 900, 600);
      const world = clearing(
        craftedWorld({
          room: CRAFTED_L_ROOM,
          columns: [selected, beside, partner],
        }),
        [...memberIdsOf(beside), ...memberIdsOf(partner)],
      );
      const pair = pairOf(world, "S-base", "lower");

      const jumped = moveInCrafted(world, "S-base", "lower");
      expect(jumped.ok).toBe(true);
      if (!jumped.ok) return;
      const after = advancedBy(world, jumped);
      // Fails if: the command leaves the two spaces beside each other as two entries and relies on the store to join them.
      expect(
        jumped.effect.columns.size,
        "the effect's own map is already merged",
      ).toBeLessThan(world.recordedColumns.size);
      expect(after.recordedColumns.size).toBeLessThan(
        world.recordedColumns.size,
      );
      const back = moveInCrafted(
        after,
        "S-base",
        sideTowardCorner(pair.partner.wall, pair.corner),
      );
      const restored = back.ok ? advancedBy(after, back) : undefined;

      expect(restored?.design.placements).not.toEqual(world.design.placements);
    });
  });

  describe("a partner that stands past its wall's end", () => {
    // Fails if: the mark stays on the body that stood there, or a span is gained or lost by the jump, whichever of
    // the two columns is pressed, and the jump back does not put the mark where it began.
    it.each(
      OVERFLOWING_PARTNER_CASES.flatMap((overflow) =>
        (["S-base", "P-base"] as const).map((id) => ({ ...overflow, id })),
      ),
    )(
      "moves the mark to the column now standing there when $id is pressed, $label",
      ({ room, selectedWall, partnerWall, id }) => {
        const world = overflowingPartnerWorld(room, selectedWall, partnerWall);
        const marked = (target: MoveWorld) =>
          findOverflowingPlacementIds(target.design);
        const toTheCorner = (wall: DesignWall) =>
          sideTowardCorner(wall, "left");
        const wallOfPressed = id === "S-base" ? selectedWall : partnerWall;

        const result = moveInCrafted(world, id, toTheCorner(wallOfPressed));

        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const after = advancedBy(world, result);
        expect(marked(world)).toEqual(PARTNER_MEMBERS);
        expect(marked(after)).toEqual(SELECTED_MEMBERS);
        expectBodiesAndPricesUnchanged(world, after);
        const back = moveInCrafted(
          after,
          id,
          toTheCorner(id === "S-base" ? partnerWall : selectedWall),
        );
        expect(back.ok).toBe(true);
        if (back.ok) {
          expect(marked(advancedBy(after, back))).toEqual(PARTNER_MEMBERS);
        }
      },
    );
  });

  describe("a crafted document", () => {
    // Fails if: a half millimetre is rounded, not refused (plan §2): S is 601 wide from 900.5, P is a column of two
    // 600 mm rows a millimetre apart that together measure 601 from 1000.
    it("is refused `NON_INTEGER_MILLIMETRES` when the shift is not a whole millimetre, never rounded", () => {
      const world = craftedWorld({
        room: CRAFTED_L_ROOM,
        columns: [
          columnFrom("S", "A", 900, 601),
          {
            ...columnFrom("P", "B", 1000, 600),
            overrides: { wall: { alongMm: 1301 } },
          },
        ],
      });
      expect(pairOf(world, "S-base", "lower").deltaMm % 1).not.toBe(0);

      const result = moveInCrafted(world, "S-base", "lower");

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.reason.code).toBe("NON_INTEGER_MILLIMETRES");
      expect(result.design).toBe(world.design);
    });

    // The stray-entry trick: a stray frozen entry filed under the key the move would write, standing far from it, so only a
    // key check can see it. The selected entry stands 50 mm off its members so its new key is not the partner's.
    it("is refused `MOVE_KEY_COLLISION` when a frozen entry already holds the key the jump would write", () => {
      const world = craftedWorld({
        room: CRAFTED_L_ROOM,
        columns: [
          columnFrom("S", "A", 900, 600),
          columnFrom("P", "B", 900, 600),
        ],
      });
      const pair = pairOf(world, "S-base", "lower");
      const selectedKey =
        world.records.find((r) => r.id === "S-base")?.col ?? "";
      const selectedEntry = world.recordedColumns.get(selectedKey);
      const partnerKey =
        world.records.find((r) => r.id === "P-base")?.col ?? "";
      if (!selectedEntry)
        throw new Error("fixture: no frozen entry for the selected column");
      const offset = new Map(world.recordedColumns).set(selectedKey, {
        ...selectedEntry,
        x: selectedEntry.x + 0.05,
      });
      const newKey = `B|${(pair.partner.leftMm / 1000 + 0.3 + 0.05).toFixed(2)}`;
      const stray = {
        ...selectedEntry,
        key: newKey,
        wall: "B" as const,
        z: 2.2,
      };
      const columns = new Map(offset).set(newKey, stray);

      expect(newKey).not.toBe(partnerKey);
      const result = moveColumn({
        design: world.design,
        catalog: world.catalog,
        columns,
        target: { kind: "placement", id: "S-base" },
        towards: "lower",
        occurredAt: MOVE_OCCURRED_AT,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason.code).toBe("MOVE_KEY_COLLISION");
    });
  });

  describe("the facts a position decides", () => {
    // Fails if: `hasDeepWallBodyUnder` or `hasFullHeightUnder` stay with the wall the fridge left.
    it("follows a freestanding fridge and its deep wall body to the other wall", () => {
      const source = generatedWorld(CRAFTED_L_ROOM, 600);
      const take = (id: string) => {
        const placement = source.design.placements.find(
          (candidate) => candidate.id === id,
        );
        if (!placement) throw new Error(`no ${id}`);
        return { ...placement, alongMm: 1250 };
      };
      const world = craftedWorld({
        room: CRAFTED_L_ROOM,
        columns: [columnFrom("S", "A", 900, 700)],
        extra: [take("n0"), take("n13")],
      });
      const result = moveInCrafted(world, "S-base", "lower");

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const after = advancedBy(world, result);
      const fridgeNow = after.recordedColumns.get("A|1.25");
      const selectedNow = after.recordedColumns.get("B|1.25");
      expect(fridgeNow).toMatchObject({
        hasFullHeightUnder: true,
        hasDeepWallBodyUnder: true,
      });
      expect(selectedNow).toMatchObject({
        hasFullHeightUnder: false,
        hasDeepWallBodyUnder: false,
      });
      expectDerivedFactsFresh(after);
    });

    // Fails if: the run-end panel is read from the old layout.
    it("moves the run-end panel with the last base on wall A: an empty partner takes the run back to the corner piece", () => {
      const world = clearing(
        craftedWorld({
          room: CRAFTED_L_ROOM,
          columns: [
            columnFrom("S", "A", 900, 600),
            columnFrom("P", "B", 900, 600),
          ],
        }),
        memberIdsOf(columnFrom("P", "B", 900, 600)),
      );
      const before = runEndPanelSeatM(world.records, world.design.room);
      const result = moveInCrafted(world, "S-base", "lower");

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const after = advancedBy(world, result);
      expect(before).toBeCloseTo(1.5 + RUN_END_PANEL_EDGE_OFFSET_M, 9);
      expect(runEndPanelSeatM(after.records, after.design.room)).toBeCloseTo(
        0.9 + RUN_END_PANEL_EDGE_OFFSET_M,
        9,
      );
    });
  });

  describe("every direction of every corner", () => {
    // Fails if: some corner, wall or depth is not offered the jump while the oracle says its pair is clear.
    it("accepts the equal pair in each of the six directions at both depths", () => {
      for (const direction of DIRECTIONS) {
        for (const depthMm of [600, 700] as const) {
          const { world, selectedId, towards } = directionWorld(direction, {
            depthMm,
          });
          const result = moveInCrafted(world, selectedId, towards);

          expect(result.ok, `${direction.label} at ${String(depthMm)}`).toBe(
            true,
          );
        }
      }
    });
  });
});
