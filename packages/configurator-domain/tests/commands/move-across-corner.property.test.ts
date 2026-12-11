// Every verdict a move toward a corner owes, swept over every placement and both sides of generated rooms, edited
// rooms and crafted ones, and judged by `corner-jump-oracle.ts` from the stored document alone (never by the
// command's own helpers). The sweep owes a floor per arm: it counts how many corner sides, clear pairs and refusals
// of each kind it reached, and fails if an arm saw none, so a sweep that never reaches the width check cannot pass
// for one that does.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { EXTRACTOR_HOOD_KIND } from "../../src/catalog.js";
import { moveColumn } from "../../src/commands/move-column.js";
import type { MoveSide } from "../../src/commands/rejection.js";
import type { Design, DesignWall } from "../../src/design.js";
import {
  positionActionsFor,
  type MoveVerdict,
} from "../../src/queries/position-actions.js";
import type { PlacementRecord } from "../../src/void-engine.js";
import {
  assemblyOn,
  columnsOn,
  isACornerSide,
  judgeMoveTowardCorner,
  otherWallOf,
  refusalCodeOf,
  sideTowardCorner,
  type JumpJudgement,
  type OracleCorner,
} from "../support/corner-jump-oracle.js";
import {
  fixedSweepWorlds,
  offGridPartnerWorlds,
  SIDES,
  tryGenerated,
} from "../support/corner-jump-sweep.js";
import {
  columnFrom,
  craftedWorld,
  CRAFTED_L_ROOM,
  SLIVER_OVER_THE_BASE_RETURN_AT_700,
  withPlacementsAdded,
} from "../support/corner-jump-worlds.js";
import { spanOfPlacement } from "../support/move-fixtures.js";
import { Tally, moveOf } from "../support/move-properties.js";
import { SAMPLE_KITCHENS } from "../support/move-sequences.js";
import { generatedWorld, type MoveWorld } from "../support/move-world.js";
import {
  uRoomsAtDepth,
  lRoomsAtDepth,
} from "../support/approved-room-arbitraries.js";

const SEED = 20_261_208;

/** What a clear pair may still be refused for after the pair is clear: the translation guards and the
 *  post-write checks (ADR 0196 decision 12, steps 6 and 7), which the oracle does not model. */
const REFUSALS_AFTER_THE_PAIR_IS_CLEAR = [
  "MOVE_HOOD_OVERLAPS",
  "MOVE_KEY_COLLISION",
  "NON_INTEGER_MILLIMETRES",
  "MOVE_COLUMNS_NOT_ALIGNED",
  "COLUMN_MISMATCH",
];

/** What a side that is not a corner side may answer: never a jump's refusal. */
const ORDINARY_SWAP_REFUSALS = [
  "MOVE_NO_NEIGHBOUR",
  "MOVE_COLUMNS_NOT_ALIGNED",
  "MOVE_HOOD_OVERLAPS",
  "MOVE_KEY_COLLISION",
  "NON_INTEGER_MILLIMETRES",
  "COLUMN_MISMATCH",
];

function armOf(judgement: JumpJudgement): string[] {
  if (judgement.kind === "not-a-corner-side") return ["ordinary"];
  if (judgement.kind === "structural") return ["structural"];
  if (judgement.kind === "no-partner") return ["corner-side", "no-partner"];
  if (judgement.kind === "over-the-corner") {
    return ["corner-side", "not-aligned", "not-aligned:over-the-corner"];
  }
  if (judgement.kind === "non-integer") {
    return [
      "corner-side",
      "non-integer",
      `non-integer:${judgement.field}`,
      ...pairArmsOf(judgement),
    ];
  }
  const arms = ["corner-side", judgement.kind, ...pairArmsOf(judgement)];
  if (judgement.kind === "width-differs") {
    arms.push(
      judgement.isPartnerEmpty
        ? "width-differs:empty"
        : "width-differs:occupied",
    );
  }
  if (judgement.kind === "not-aligned")
    arms.push(`not-aligned:${judgement.on}`);
  if (judgement.kind === "clear" && judgement.pair.partner.ids.length === 0) {
    arms.push("clear:partner-is-empty");
  }
  return arms;
}

function pairArmsOf(
  judgement: Exclude<
    JumpJudgement,
    {
      kind:
        | "structural"
        | "no-partner"
        | "not-a-corner-side"
        | "over-the-corner";
    }
  >,
) {
  const { pair } = judgement;
  return [
    ...(pair.unrecordedMm > 0 ? ["unrecorded-space"] : []),
    ...(pair.isBesideAGap ? ["beside-a-gap-over-the-corner"] : []),
    ...(pair.partner.ids.length === 0 ? ["partner-is-empty"] : []),
    ...(pair.assemblyIntrudesOnThePartner ? ["assembly-on-the-partner"] : []),
    ...(pair.isRankedPastAColumnOverTheCorner
      ? ["ranked-past-a-column-over-the-corner"]
      : []),
  ];
}

function expectVerdictIsTheDocumentsReason(
  world: MoveWorld,
  record: PlacementRecord,
  towards: MoveSide,
  name: string,
): JumpJudgement {
  const result = moveOf(world, record.id, towards);
  const judgement = judgeMoveTowardCorner(world, record, towards);
  const expectedCode = refusalCodeOf(judgement);

  if (!result.ok) {
    expect(result.design, `${name}: a refusal hands the design back`).toBe(
      world.design,
    );
    expectWidthsAreWholeMillimetres(result.reason, name);
  }
  if (judgement.kind === "not-a-corner-side") {
    expectOrdinary(world, result, name);
  } else if (expectedCode === undefined) {
    if (!result.ok) {
      expect(REFUSALS_AFTER_THE_PAIR_IS_CLEAR, name).toContain(
        result.reason.code,
      );
    }
  } else {
    expect(result.ok, `${name}: expected ${expectedCode}`).toBe(false);
    if (!result.ok) {
      expect(result.reason.code, name).toBe(expectedCode);
      expectParamsOf(judgement, result.reason, name);
    }
  }
  return judgement;
}

/** However a side came to be refused, a width sentence never carries a figure off the millimetre grid. */
function expectWidthsAreWholeMillimetres(
  reason: { readonly code: string; readonly params?: object },
  name: string,
): void {
  if (reason.code !== "MOVE_ACROSS_CORNER_WIDTH_DIFFERS") return;
  const { widthMm, partnerWidthMm } = reason.params as {
    widthMm: number;
    partnerWidthMm: number;
  };
  expect(Number.isInteger(widthMm), `${name}: widthMm ${String(widthMm)}`).toBe(
    true,
  );
  expect(
    Number.isInteger(partnerWidthMm),
    `${name}: partnerWidthMm ${String(partnerWidthMm)}`,
  ).toBe(true);
}

function expectOrdinary(
  world: MoveWorld,
  result: ReturnType<typeof moveOf>,
  name: string,
): void {
  if (!result.ok) {
    expect(ORDINARY_SWAP_REFUSALS, name).toContain(result.reason.code);
    return;
  }
  const wallsBefore = world.design.placements.map(
    ({ id, wall }) => `${id}:${wall}`,
  );
  const wallsAfter = result.design.placements.map(
    ({ id, wall }) => `${id}:${wall}`,
  );
  expect(wallsAfter, `${name}: an ordinary swap stays on its wall`).toEqual(
    wallsBefore,
  );
}

function expectParamsOf(
  judgement: JumpJudgement,
  reason: object,
  name: string,
): void {
  if (judgement.kind === "non-integer") {
    expect(reason, name).toMatchObject({
      params: { field: judgement.field, valueMm: judgement.valueMm },
    });
    return;
  }
  if (judgement.kind !== "width-differs") return;
  expect(reason, name).toMatchObject({
    params: {
      widthMm: judgement.widthMm,
      partnerWidthMm: judgement.partnerWidthMm,
      isPartnerEmpty: judgement.isPartnerEmpty,
    },
  });
}

function sweepEveryMove(world: MoveWorld, label: string, tally: Tally): void {
  for (const record of world.records) {
    for (const towards of SIDES) {
      const name = `${label}: ${record.id} ${towards}`;
      const judgement = expectVerdictIsTheDocumentsReason(
        world,
        record,
        towards,
        name,
      );
      for (const arm of armOf(judgement)) tally.hit(arm);
    }
  }
}

/** Which bucket a refused verdict is tallied in. `MOVE_TOWARD_CORNER` is split by the path that gave it: the jump
 *  path (the document puts a corner beside the column, and no partner stands past it) and the swap path (no corner
 *  beside the column, but the column abutting it holds a corner piece). No sweep world reaches the swap path, so
 *  its bucket has no floor: `queries/position-actions.test.ts`, "says a side faces a corner when the column
 *  abutting it is a corner piece, though no corner is beside it", is its only guard. */
function refusedArmOf(
  verdict: Extract<MoveVerdict, { status: "refused" }>,
  isCornerSide: boolean,
): string {
  if (!verdict.towardCorner) return "verdict:refused-facing-none";
  const prefix = "verdict:refused-facing-a-corner";
  if (verdict.reason.code !== "MOVE_TOWARD_CORNER") {
    return `${prefix}:${verdict.reason.code}`;
  }
  return `${prefix}:MOVE_TOWARD_CORNER:${isCornerSide ? "jump-path" : "swap-path"}`;
}

/** The refused arm says the side faces a corner exactly when the document does, or when the swap path found a
 *  corner piece abutting (`MOVE_TOWARD_CORNER`, which the document's judgement does not model as a corner side);
 *  the available arm says it jumped exactly when the document does. */
function expectEveryVerdictSaysWhetherItFacesACorner(
  world: MoveWorld,
  label: string,
  tally: Tally,
): void {
  for (const record of world.records) {
    const actions = positionActionsFor({
      design: world.design,
      catalog: world.catalog,
      columns: world.recordedColumns,
      target: { kind: "placement", id: record.id },
    });
    for (const towards of SIDES) {
      const name = `${label}: ${record.id} ${towards}`;
      const verdict = actions?.move[towards];
      if (!verdict) throw new Error(`${name}: no verdict`);
      const isCornerSide = isACornerSide(
        judgeMoveTowardCorner(world, record, towards),
      );
      if (verdict.status === "available") {
        expect(verdict.acrossCorner, `${name}: a jump`).toBe(isCornerSide);
        tally.hit(isCornerSide ? "verdict:jump" : "verdict:ordinary-move");
        continue;
      }
      const isTowardCornerRefusal =
        verdict.reason.code === "MOVE_TOWARD_CORNER";
      expect(verdict.towardCorner, `${name}: faces a corner`).toBe(
        isCornerSide || isTowardCornerRefusal,
      );
      tally.hit(refusedArmOf(verdict, isCornerSide));
    }
  }
}

/** The corner a judgement went as far as asking a partner for, and the wall past it. */
function partnerSearchOf(
  record: PlacementRecord,
  judgement: JumpJudgement,
): { readonly corner: OracleCorner; readonly wall: DesignWall } | undefined {
  const corner =
    judgement.kind === "no-partner"
      ? judgement.corner
      : "pair" in judgement
        ? judgement.pair.corner
        : undefined;
  return corner && { corner, wall: otherWallOf(record.wall, corner) };
}

/** Whether a column stands on `wall` over the corner's assembly without being part of it: it starts inside it. */
function hasAColumnOverTheCorner(
  world: MoveWorld,
  search: { readonly corner: OracleCorner; readonly wall: DesignWall },
): boolean {
  const columns = columnsOn(world, search.wall);
  const assembly = assemblyOn(columns, search.corner);
  return columns.some(
    (column) =>
      !assembly.includes(column) &&
      assembly.some(
        (member) =>
          Math.min(column.rightMm, member.rightMm) -
            Math.max(column.leftMm, member.leftMm) >
          1e-6,
      ),
  );
}

/** Where the selected column's lowest non-hood body stands after the command accepted the move. */
function landingLeftMmOf(
  world: MoveWorld,
  selectedIds: readonly string[],
  design: Design,
): number {
  const bodies = world.records.filter(
    (record) =>
      selectedIds.includes(record.id) && record.kind !== EXTRACTOR_HOOD_KIND,
  );
  return Math.min(
    ...bodies.map(({ id }) => spanOfPlacement(design, id).leftMm),
  );
}

/** Where a column stands over the corner on the partner's wall, the command's own answer must be the one the
 *  document gives with that column skipped: the partner it names (in its width sentence, or in where it lands the
 *  selected column) is the column past the whole assembly, never one that starts inside it. */
function expectTheCommandSkipsTheColumnsOverTheCorner(
  world: MoveWorld,
  pressed: {
    readonly record: PlacementRecord;
    readonly towards: MoveSide;
    readonly name: string;
  },
  tally: Tally,
): void {
  const { record, towards } = pressed;
  const judgement = judgeMoveTowardCorner(world, record, towards);
  const search = partnerSearchOf(record, judgement);
  if (!search || !hasAColumnOverTheCorner(world, search)) return;
  const name = `${pressed.name}: ${judgement.kind}`;
  const result = moveOf(world, record.id, towards);

  if (judgement.kind === "clear") {
    const { selected, partner } = judgement.pair;
    if (result.ok) {
      expect(
        landingLeftMmOf(world, selected.ids, result.design),
        `${name}: where the selected column lands`,
      ).toBe(partner.leftMm);
    } else {
      expect(
        ["MOVE_ACROSS_CORNER_WIDTH_DIFFERS", "MOVE_TOWARD_CORNER"],
        name,
      ).not.toContain(result.reason.code);
    }
  } else {
    expect(result.ok, name).toBe(false);
    if (!result.ok) {
      expect(result.reason.code, name).toBe(refusalCodeOf(judgement));
      expectParamsOf(judgement, result.reason, name);
    }
  }
  tally.hit(judgement.kind);
}

/** Where a column starts inside the base return that wall B's assembly ends in, rooms the sweep may not hold. */
function worldsWithAColumnOverTheCornerBesideThePartner(): readonly {
  readonly label: string;
  readonly world: MoveWorld;
}[] {
  const generated = generatedWorld(CRAFTED_L_ROOM, 700);
  const startsInsideTheBaseReturn = (partnerWidthMm: number) =>
    craftedWorld({
      room: CRAFTED_L_ROOM,
      depthMm: 700,
      columns: [
        columnFrom("S", "A", 900, 600),
        columnFrom("P", "B", 985, partnerWidthMm),
      ],
    });
  return [
    {
      label: "L at 700 with a column over the base return",
      world: withPlacementsAdded(generated, [
        SLIVER_OVER_THE_BASE_RETURN_AT_700,
      ]),
    },
    {
      label: "L at 700, a 650 column from 985",
      world: startsInsideTheBaseReturn(650),
    },
    {
      label: "L at 700, a 600 column from 985",
      world: startsInsideTheBaseReturn(600),
    },
  ];
}

describe("the oracle reads the corner as the records do", () => {
  it("puts every structural record in a column of the corner the record names", () => {
    let structural = 0;
    for (const { world } of SAMPLE_KITCHENS) {
      for (const record of world.records.filter(
        (candidate) => candidate.corner,
      )) {
        const columns = columnsOn(world, record.wall);
        const column = columns.find((candidate) =>
          candidate.ids.includes(record.id),
        );
        expect(column?.corner, record.id).toBe(record.corner);
        expect(
          assemblyOn(columns, record.corner ?? "left"),
          record.id,
        ).toContain(column);
        structural += 1;
      }
    }
    expect(structural).toBeGreaterThan(100);
  });
});

describe("over every placement and both sides of generated, edited and crafted rooms", () => {
  const tally = new Tally();
  const swept: string[] = [];

  function sweepAll(label: string, world: MoveWorld): void {
    swept.push(label);
    sweepEveryMove(world, label, tally);
  }

  it("answers each side as the document says it should", () => {
    for (const { label, world } of fixedSweepWorlds()) sweepAll(label, world);
    for (const { label, world } of Object.values(offGridPartnerWorlds())) {
      sweepAll(label, world);
    }
    expect(swept.length).toBeGreaterThan(80);
  });

  it("over whole-millimetre U and L rooms of every approved size, at either depth", () => {
    fc.assert(
      fc.property(
        fc.oneof(uRoomsAtDepth, lRoomsAtDepth),
        ({ room, cabinetDepthMm }) => {
          const world = tryGenerated(room, cabinetDepthMm === 700 ? 700 : 600);
          if (!world) return;
          sweepEveryMove(world, JSON.stringify(room), tally);
        },
      ),
      { seed: SEED, numRuns: 120 },
    );
  });

  it("reaches every arm it claims to sweep, with a floor per arm", () => {
    const floors: Readonly<Record<string, number>> = {
      ordinary: 2000,
      structural: 1000,
      "corner-side": 600,
      clear: 300,
      "clear:partner-is-empty": 20,
      "width-differs": 200,
      "width-differs:occupied": 200,
      "width-differs:empty": 50,
      "not-aligned": 6,
      "not-aligned:selected-wall": 2,
      "not-aligned:partner-wall": 3,
      "no-partner": 15,
      "not-aligned:over-the-corner": 4,
      "non-integer:widthMm": 2,
      "non-integer:centreMm": 1,
      "ranked-past-a-column-over-the-corner": 8,
      "partner-is-empty": 100,
      "unrecorded-space": 15,
      "beside-a-gap-over-the-corner": 8,
    };
    for (const [arm, floor] of Object.entries(floors)) {
      expect(
        tally.count(arm),
        `${arm}: ${tally.report()}`,
      ).toBeGreaterThanOrEqual(floor);
    }
  });

  // Fails if: the verdict decides anything of its own, so a side is offered that the command would refuse, or the
  // other way, or a refusal reaches the panel with another reason than the command's.
  it("offers each side exactly when the command accepts it, with the command's own reason otherwise", () => {
    let offered = 0;
    let refused = 0;
    for (const { label, world } of fixedSweepWorlds().slice(0, 80)) {
      for (const record of world.records) {
        const actions = positionActionsFor({
          design: world.design,
          catalog: world.catalog,
          columns: world.recordedColumns,
          target: { kind: "placement", id: record.id },
        });
        for (const towards of SIDES) {
          const result = moveColumn({
            design: world.design,
            catalog: world.catalog,
            columns: world.recordedColumns,
            target: { kind: "placement", id: record.id },
            towards,
            occurredAt: "2026-12-08T10:00:00.000Z",
          });
          const name = `${label}: ${record.id} ${towards}`;
          if (result.ok) {
            expect(actions?.move[towards], name).toMatchObject({
              status: "available",
            });
            offered += 1;
          } else {
            expect(actions?.move[towards], name).toMatchObject({
              status: "refused",
              reason: result.reason,
            });
            refused += 1;
          }
        }
      }
    }
    expect(offered, "sides offered").toBeGreaterThan(300);
    expect(refused, "sides refused").toBeGreaterThan(300);
  });

  // Fails if: `towardCorner` is read off a refusal code, a side the command treats as a corner side is reported as
  // none (or the other way), or an accepted move's `acrossCorner` disagrees with the document's corner.
  it("says on every refused side whether it faces a corner, and on every offered side whether it jumps", () => {
    const verdictTally = new Tally();
    for (const { label, world } of fixedSweepWorlds()) {
      expectEveryVerdictSaysWhetherItFacesACorner(world, label, verdictTally);
    }
    for (const { label, world } of Object.values(offGridPartnerWorlds())) {
      expectEveryVerdictSaysWhetherItFacesACorner(world, label, verdictTally);
    }
    fc.assert(
      fc.property(
        fc.oneof(uRoomsAtDepth, lRoomsAtDepth),
        ({ room, cabinetDepthMm }) => {
          const world = tryGenerated(room, cabinetDepthMm === 700 ? 700 : 600);
          if (!world) return;
          expectEveryVerdictSaysWhetherItFacesACorner(
            world,
            JSON.stringify(room),
            verdictTally,
          );
        },
      ),
      { seed: SEED, numRuns: 120 },
    );
    const floors: Readonly<Record<string, number>> = {
      "verdict:jump": 300,
      "verdict:ordinary-move": 3000,
      "verdict:refused-facing-none": 1500,
      "verdict:refused-facing-a-corner:MOVE_TOWARD_CORNER:jump-path": 20,
      "verdict:refused-facing-a-corner:MOVE_ACROSS_CORNER_WIDTH_DIFFERS": 200,
      "verdict:refused-facing-a-corner:MOVE_COLUMNS_NOT_ALIGNED": 6,
      "verdict:refused-facing-a-corner:NON_INTEGER_MILLIMETRES": 2,
    };
    for (const [arm, floor] of Object.entries(floors)) {
      expect(
        verdictTally.count(arm),
        `${arm}: ${verdictTally.report()}`,
      ).toBeGreaterThanOrEqual(floor);
    }
  });

  // Fails if: the partner search takes a column that starts inside the assembly, or the far edge is read off one
  // member of the assembly instead of the whole of it, so an assembly member overlaps the partner's span. The
  // command is asked on every side whose partner wall holds a column over the corner, and its own answer is held
  // to the partner past the whole assembly; the population is counted here, so the test needs no other to run first.
  it("never finds a partner span that a member of the corner's assembly overlaps", () => {
    const asked = new Tally();
    const worlds = [
      ...fixedSweepWorlds(),
      ...Object.values(offGridPartnerWorlds()),
      ...worldsWithAColumnOverTheCornerBesideThePartner(),
    ];
    for (const { label, world } of worlds) {
      for (const record of world.records) {
        for (const towards of SIDES) {
          expectTheCommandSkipsTheColumnsOverTheCorner(
            world,
            { record, towards, name: `${label}: ${record.id} ${towards}` },
            asked,
          );
        }
      }
    }

    const floors: Readonly<Record<string, number>> = {
      clear: 5,
      "width-differs": 6,
      "no-partner": 3,
      "not-aligned": 1,
    };
    for (const [verdict, floor] of Object.entries(floors)) {
      expect(
        asked.count(verdict),
        `${verdict}: ${asked.report()}`,
      ).toBeGreaterThanOrEqual(floor);
    }
  });
});

/** The first member of `column` that a press can select: a hood is carried by its run and never the target. */
function selectableMemberOf(
  world: MoveWorld,
  ids: readonly string[],
): PlacementRecord | undefined {
  return world.records.find(
    (record) => ids.includes(record.id) && record.kind !== "extractor_hood",
  );
}

type JudgedPair = Exclude<
  JumpJudgement,
  {
    kind: "structural" | "no-partner" | "not-a-corner-side" | "over-the-corner";
  }
>;

function expectTheOtherWallAgrees(
  world: MoveWorld,
  pressed: { record: PlacementRecord; towards: MoveSide },
  judgement: JudgedPair,
  name: string,
): void {
  const { pair } = judgement;
  const back = selectableMemberOf(world, pair.partner.ids);
  if (back === undefined) return;
  const towardsTheCorner = sideTowardCorner(pair.partner.wall, pair.corner);
  const reverse = judgeMoveTowardCorner(world, back, towardsTheCorner);

  expect(reverse.kind, `${name}: the jump back reads the same verdict`).toBe(
    judgement.kind,
  );
  if (reverse.kind === "structural" || reverse.kind === "over-the-corner")
    return;
  if (reverse.kind === "no-partner" || reverse.kind === "not-a-corner-side")
    return;
  expect(
    reverse.pair.partner.ids,
    `${name}: the partner back is the start`,
  ).toEqual(pair.selected.ids);
  expect(reverse.pair.corner, `${name}: the same corner`).toBe(pair.corner);
  if (reverse.kind === "width-differs" && judgement.kind === "width-differs") {
    expect([reverse.widthMm, reverse.partnerWidthMm], name).toEqual([
      judgement.partnerWidthMm,
      judgement.widthMm,
    ]);
  }
  expectTheCommandsAgreeBothWays(
    world,
    pressed,
    { back, towardsTheCorner },
    name,
  );
}

function expectTheCommandsAgreeBothWays(
  world: MoveWorld,
  pressed: { record: PlacementRecord; towards: MoveSide },
  back: { back: PlacementRecord; towardsTheCorner: MoveSide },
  name: string,
): void {
  const there = moveOf(world, pressed.record.id, pressed.towards);
  const returning = moveOf(world, back.back.id, back.towardsTheCorner);
  expect(
    returning.ok,
    `${name}: the jump back is accepted as the jump is`,
  ).toBe(there.ok);
  if (there.ok || returning.ok) return;
  expect(returning.reason.code, `${name}: the same refusal both ways`).toBe(
    there.reason.code,
  );
  if (there.reason.code !== "MOVE_ACROSS_CORNER_WIDTH_DIFFERS") return;
  const params = (reason: object) =>
    (reason as { params: { widthMm: number; partnerWidthMm: number } }).params;
  expect(
    [params(returning.reason).widthMm, params(returning.reason).partnerWidthMm],
    `${name}: the widths read the other way round`,
  ).toEqual([
    params(there.reason).partnerWidthMm,
    params(there.reason).widthMm,
  ]);
}

/** A pair no other column crosses. Where one does, the jump back may legitimately find another partner: the column
 *  across the selected span stands nearer the corner's far edge than the selection does, so the verdict is not
 *  mutual. Said so here, so the property claims only what the rule gives. */
function isAnAlignedPair(
  world: MoveWorld,
  judgement: JumpJudgement,
): judgement is JudgedPair {
  if (judgement.kind !== "clear" && judgement.kind !== "width-differs") {
    return false;
  }
  const { selected, partner } = judgement.pair;
  return [selected, partner].every(
    (span) =>
      !columnsOn(world, span.wall).some(
        (other) =>
          other.ids.join() !== span.ids.join() &&
          Math.min(other.rightMm, span.rightMm) -
            Math.max(other.leftMm, span.leftMm) >
            1e-6,
      ),
  );
}

function sweepBothWallsAgree(world: MoveWorld, label: string, tally: Tally) {
  for (const record of world.records) {
    for (const towards of SIDES) {
      const judgement = judgeMoveTowardCorner(world, record, towards);
      if (!isAnAlignedPair(world, judgement)) continue;
      if (judgement.pair.partner.ids.length === 0) {
        tally.hit("agree:partner-is-a-gap");
        continue;
      }
      const name = `${label}: ${record.id} ${towards}`;
      expectTheOtherWallAgrees(world, { record, towards }, judgement, name);
      tally.hit(`agree:${judgement.kind}`);
      if (judgement.pair.isRankedPastAColumnOverTheCorner) {
        const parity = world.design.room.widthMm % 2 === 0 ? "even" : "odd";
        tally.hit(`agree:over-the-corner:wall-a-${parity}`);
      }
    }
  }
}

describe("a jump and the jump back read the same verdict, whichever wall presses", () => {
  const tally = new Tally();

  // Fails if: the ranking skips a column over the corner from one wall and not the other, so a pair is found from
  // wall C and not from wall A at an odd wall A (or the other way), or the jump back reads another verdict or another
  // partner than the jump out, for any pair no other column crosses.
  it("holds over every placement of generated, edited and crafted rooms, a column over the corner included", () => {
    for (const { label, world } of fixedSweepWorlds()) {
      sweepBothWallsAgree(world, label, tally);
    }
  });

  it("holds over whole-millimetre U and L rooms of every approved size, at either depth", () => {
    fc.assert(
      fc.property(
        fc.oneof(uRoomsAtDepth, lRoomsAtDepth),
        ({ room, cabinetDepthMm }) => {
          const world = tryGenerated(room, cabinetDepthMm === 700 ? 700 : 600);
          if (world) sweepBothWallsAgree(world, JSON.stringify(room), tally);
        },
      ),
      { seed: SEED, numRuns: 120 },
    );
  });

  it("reaches pairs of every verdict, and a column over the corner at an odd and at an even wall A", () => {
    const floors: Readonly<Record<string, number>> = {
      "agree:clear": 100,
      "agree:width-differs": 100,
      "agree:over-the-corner:wall-a-odd": 2,
      "agree:over-the-corner:wall-a-even": 2,
    };
    for (const [arm, floor] of Object.entries(floors)) {
      expect(
        tally.count(arm),
        `${arm}: ${tally.report()}`,
      ).toBeGreaterThanOrEqual(floor);
    }
  });
});

describe("a jump meets no other column in either span", () => {
  /** Whether the command let the pair past its own refusals: it accepted the jump. */
  const isLetThrough = (result: ReturnType<typeof moveOf>): boolean =>
    result.ok;

  // Fails if: the third-column check is dropped on either wall, or exempts a column for belonging to the assembly, so a
  // pair is let through with a column across the span it would move into or out of. The pairs are every one the
  // oracle finds, whatever it judged them (a pair the oracle refuses for width or alignment is one the command must
  // not let through either), and the command's own answer says which it let through; the overlap is then read off the
  // stored columns, apart from the judgement.
  it("lets no pair through that another column overlaps in the selected span or the partner's", () => {
    let letThrough = 0;
    for (const { label, world } of fixedSweepWorlds()) {
      for (const record of world.records) {
        for (const towards of SIDES) {
          const judgement = judgeMoveTowardCorner(world, record, towards);
          if (!("pair" in judgement)) continue;
          if (!isLetThrough(moveOf(world, record.id, towards))) continue;
          letThrough += 1;
          const { selected, partner } = judgement.pair;
          for (const span of [selected, partner]) {
            const across = columnsOn(world, span.wall).filter(
              (other) =>
                other.ids.join() !== span.ids.join() &&
                Math.min(other.rightMm, span.rightMm) -
                  Math.max(other.leftMm, span.leftMm) >
                  1e-6,
            );
            expect(
              across.map(
                (other) => `${String(other.leftMm)}..${String(other.rightMm)}`,
              ),
              `${label}: ${record.id} ${towards} on wall ${span.wall}`,
            ).toEqual([]);
          }
        }
      }
    }
    expect(letThrough, "pairs let through").toBeGreaterThan(100);
  });
});
