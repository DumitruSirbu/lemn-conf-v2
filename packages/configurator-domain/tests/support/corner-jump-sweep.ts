// The rooms the corner-jump sweeps visit, shared by the sweep of verdicts and the sweep of written jumps: the
// generator's own rooms at both depths, the same rooms with the column past the corner emptied (a gap partner no
// generated room has), whole-millimetre rooms of every approved size, the witness rooms, and hand-built rooms for the
// refusals a generated room never reaches.
import type { DesignRoom } from "../../src/design.js";
import { judgeMoveTowardCorner } from "./corner-jump-oracle.js";
import {
  seededLWithAColumnOverTheLeg,
  uWithACabinetOverTheRightLeg,
} from "./corner-jump-over-the-corner.js";
import {
  columnEndingAt,
  columnFrom,
  craftedWorld,
  CRAFTED_L_ROOM,
  CRAFTED_U_ROOM,
  ODD_U_ROOM,
  STRADDLING_U_ROOM,
  type CabinetDepthMm,
} from "./corner-jump-worlds.js";
import { clearing, memberIdsOf } from "./move-fixtures.js";
import { SAMPLE_KITCHENS } from "./move-sequences.js";
import { generatedWorld, loadedWorld, type MoveWorld } from "./move-world.js";
import type { MoveSide } from "../../src/commands/rejection.js";

export const SIDES: readonly MoveSide[] = ["lower", "higher"];

/** Each distinct partner a clear pair has in `world`, emptied: the same room with a gap past the corner. */
export function worldsWithAnEmptyPartner(
  world: MoveWorld,
): readonly MoveWorld[] {
  const partners = new Map<string, readonly string[]>();
  for (const record of world.records) {
    for (const towards of SIDES) {
      const judgement = judgeMoveTowardCorner(world, record, towards);
      if (judgement.kind !== "clear" || judgement.pair.partner.ids.length === 0)
        continue;
      partners.set(
        judgement.pair.partner.ids.join("|"),
        judgement.pair.partner.ids,
      );
    }
  }
  return [...partners.values()].map((ids) => clearing(world, ids));
}

export function tryGenerated(
  room: DesignRoom,
  depthMm: CabinetDepthMm,
): MoveWorld | undefined {
  try {
    return generatedWorld(room, depthMm);
  } catch {
    return undefined;
  }
}

/** Walls so short that the other wall's run ends at the assembly: nothing stands past the corner. */
export const TIGHT_L_ROOMS: readonly DesignRoom[] = [
  900, 1500, 2100, 3000,
].flatMap((widthMm) =>
  [1000, 1100, 1200, 1300, 1400].map(
    (depthMm): DesignRoom => ({ shape: "L", widthMm, depthMm, heightMm: 2600 }),
  ),
);

export function craftedCases(): readonly { label: string; world: MoveWorld }[] {
  const wallOnly = { base: undefined } as const;
  const cases = (
    label: string,
    columns: Parameters<typeof craftedWorld>[0]["columns"],
  ) => ({
    label,
    world: craftedWorld({ room: CRAFTED_L_ROOM, columns }),
  });
  return [
    cases("a third column across the selected column", [
      columnFrom("S", "A", 900, 600, { wall: undefined }),
      columnFrom("T", "A", 1300, 700, wallOnly),
      columnFrom("P", "B", 900, 600),
    ]),
    cases("a third column across the partner", [
      columnFrom("S", "A", 900, 600),
      columnFrom("P", "B", 900, 600),
      columnFrom("T", "B", 600, 600, wallOnly),
    ]),
    cases("nothing past the corner", [columnFrom("S", "A", 900, 600)]),
    cases("an 800 base under two 400 uppers", [
      columnFrom("S", "A", 900, 800),
      columnFrom("P", "B", 900, 800, { wall: undefined }),
      columnFrom("U1", "B", 900, 400, wallOnly),
      columnFrom("U2", "B", 1300, 400, wallOnly),
    ]),
    {
      label: "a 1 mm separation beside a U's right X-leg",
      world: craftedWorld({
        room: ODD_U_ROOM,
        columns: [
          columnEndingAt("S", "A", 2750, 650),
          columnFrom("P", "C", 900, 650),
        ],
      }),
    },
    {
      label: "a narrow gap first past the corner",
      world: clearing(
        craftedWorld({
          room: CRAFTED_U_ROOM,
          columns: [
            columnFrom("S", "A", 900, 600),
            columnFrom("G", "B", 900, 100),
            columnFrom("Q", "B", 1000, 600),
          ],
        }),
        memberIdsOf(columnFrom("G", "B", 900, 100)),
      ),
    },
  ];
}

/** Wall A lengths of the U whose right leg takes a customer's cabinet: one odd, one even, since an odd length
 *  leaves 1 mm of the wall unrecorded beside the leg and an even one none. */
export const ODD_AND_EVEN_WALL_A_MM: readonly number[] = [2827, 2828];

/** A U's wall A at each parity, with an equal-width base on either side of the right corner and a wall cabinet
 *  standing over the right leg between wall A's base and the leg's edge. */
function aCabinetOverTheLegBesideAnEqualPair(wallAMm: number): {
  label: string;
  world: MoveWorld;
} {
  const cabinetLeftMm = wallAMm - 900 - (wallAMm % 2);
  const cabinetRightMm = cabinetLeftMm + 800;
  return {
    label: `a wall cabinet over the right leg of a U with wall A of ${String(wallAMm)}, beside an equal pair`,
    world: craftedWorld({
      room: { ...STRADDLING_U_ROOM, widthMm: wallAMm },
      columns: [
        columnEndingAt("S", "A", cabinetLeftMm, 650),
        columnFrom("P", "C", 900, 650),
        columnFrom("C", "A", cabinetLeftMm, 800, { base: undefined }),
      ],
      keepGaps: (gap) =>
        gap.wall === "A" && gap.alongMm - gap.widthMm / 2 >= cabinetRightMm,
    }),
  };
}

/** Worlds in which a column stands over a corner leg: the editor reaches them, the generator never does. */
export function overTheCornerCases(): readonly {
  label: string;
  world: MoveWorld;
}[] {
  return [
    {
      label: "the seeded L with the dishwasher column deleted",
      world: seededLWithAColumnOverTheLeg(),
    },
    ...ODD_AND_EVEN_WALL_A_MM.flatMap((wallAMm) => [
      {
        label: `a U with wall A of ${String(wallAMm)} and a wall cabinet inserted over its right leg`,
        world: uWithACabinetOverTheRightLeg(wallAMm),
      },
      aCabinetOverTheLegBesideAnEqualPair(wallAMm),
    ]),
  ];
}

/** An emptied column on wall B at 900..1500, equal in width to a 600 base on wall A, whose stored width or centre is
 *  then pushed off the millimetre grid. The documents are crafted: the schema admits whole millimetres only, so
 *  these are the worlds a legacy or hand-edited frozen map would give (ADR 0195 ruling 2). Kept apart from
 *  `fixedSweepWorlds`, which every sweep that writes a jump also runs, because no jump may be written over them. */
export function offGridPartnerWorlds(): Readonly<
  Record<"width" | "centre" | "both", { label: string; world: MoveWorld }>
> {
  const partner = columnFrom("P", "B", 900, 600);
  const emptied = clearing(
    craftedWorld({
      room: CRAFTED_L_ROOM,
      columns: [columnFrom("S", "A", 900, 600), partner],
    }),
    memberIdsOf(partner),
  );
  const offGrid = (
    label: string,
    change: { alongMm: number; widthMm: number },
  ) => {
    const emptyColumns = (emptied.design.emptyColumns ?? []).map((gap) =>
      gap.wall === "B" ? { ...gap, ...change } : gap,
    );
    return {
      label,
      world: loadedWorld({ ...emptied.design, emptyColumns }, emptied.catalog),
    };
  };
  return {
    width: offGrid("a gap partner whose width is off the grid", {
      alongMm: 1200.25,
      widthMm: 600.5,
    }),
    centre: offGrid("a gap partner whose centre is off the grid", {
      alongMm: 1200.5,
      widthMm: 600,
    }),
    both: offGrid(
      "a gap partner whose width and centre are both off the grid",
      {
        alongMm: 1200.5,
        widthMm: 600.5,
      },
    ),
  };
}

export interface SweepWorld {
  readonly label: string;
  readonly world: MoveWorld;
}

/** The sample kitchens, each with every distinct gap partner it can have, then the witness rooms at both depths,
 *  the tight L rooms, and the hand-built rooms. */
export function fixedSweepWorlds(): readonly SweepWorld[] {
  const sampled = SAMPLE_KITCHENS.flatMap(({ label, world }) => [
    { label, world },
    ...worldsWithAnEmptyPartner(world).map((edited, index) => ({
      label: `${label} with partner ${String(index)} emptied`,
      world: edited,
    })),
  ]);
  const depths: readonly CabinetDepthMm[] = [600, 700];
  const rooms = depths.flatMap((depthMm) =>
    [
      ODD_U_ROOM,
      STRADDLING_U_ROOM,
      CRAFTED_U_ROOM,
      CRAFTED_L_ROOM,
      ...TIGHT_L_ROOMS,
    ].flatMap((room) => {
      const world = tryGenerated(room, depthMm);
      return world
        ? [{ label: `${JSON.stringify(room)} at ${String(depthMm)}`, world }]
        : [];
    }),
  );
  return [...sampled, ...rooms, ...craftedCases(), ...overTheCornerCases()];
}
