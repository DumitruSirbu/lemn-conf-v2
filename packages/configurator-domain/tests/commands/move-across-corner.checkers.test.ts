// The checks the re-siting tests hold a jump to are themselves held to account (ADR 0152): each is handed a jump
// written by the specification's own arithmetic, which it must accept, and then the same jump with one thing wrong,
// which it must refuse. These run now, before the command can write a jump, so the skipped tests that use the same
// checks are known able to fail for the reason their titles name.
import { describe, expect, it } from "vitest";

import type {
  ColumnsMovedEffect,
  CommandSuccess,
} from "../../src/commands/command-result.js";
import type { DesignPlacement } from "../../src/design.js";
import {
  judgeMoveTowardCorner,
  assemblyOn,
  columnsOn,
  type JumpPair,
} from "../support/corner-jump-oracle.js";
import {
  expectBodiesAndPricesUnchanged,
  expectCornerUntouched,
  expectDerivedFactsFresh,
  expectEntriesReanchored,
  expectNothingNewInsideAnything,
  expectOnlyWallAndAlongChanged,
  expectOtherEntriesUnchanged,
  expectReloadKeepsTheDocumentAndTheOpenings,
  frozenEntryOf,
  reanchored,
  referenceJump,
  survivesItsOwnReload,
} from "../support/corner-jump-resite.js";
import { seededLWithAColumnOverTheLeg } from "../support/corner-jump-over-the-corner.js";
import {
  columnFrom,
  craftedWorld,
  CRAFTED_L_ROOM,
} from "../support/corner-jump-worlds.js";
import {
  generatedWorld,
  advancedBy,
  type MoveWorld,
} from "../support/move-world.js";

function clearPairOf(
  world: MoveWorld,
  id: string,
  towards: "lower" | "higher",
): JumpPair {
  const record = world.records.find((candidate) => candidate.id === id);
  if (!record) throw new Error(`no record ${id}`);
  const judgement = judgeMoveTowardCorner(world, record, towards);
  if (judgement.kind !== "clear") throw new Error(`${id} is ${judgement.kind}`);
  return judgement.pair;
}

/** Two bodies in the selected column that leave an opening between them, so its frozen `regions` hold two bands. */
function priced0(): MoveWorld {
  return generatedWorld(CRAFTED_L_ROOM, 600);
}

function aColumnWithTwoBands(): MoveWorld {
  return craftedWorld({
    room: CRAFTED_L_ROOM,
    columns: [
      columnFrom("S", "A", 900, 600, {
        wall: undefined,
        top: "open-shelf-600",
      }),
      columnFrom("P", "B", 900, 600, {
        wall: undefined,
        top: "open-shelf-600",
      }),
    ],
  });
}

type Moved = CommandSuccess<ColumnsMovedEffect>;
type Entry = ReturnType<typeof frozenEntryOf>;

function withPlacements(
  result: Moved,
  change: (placement: DesignPlacement) => DesignPlacement,
): Moved {
  return {
    ...result,
    design: {
      ...result.design,
      placements: result.design.placements.map(change),
    },
  };
}

/** The world the result leaves, with the frozen map then changed entry by entry: the way a defect in the command's
 *  own writing would leave it, since the store's reconciliation would otherwise repair or reject the change. */
function afterWithEntries(
  world: MoveWorld,
  result: Moved,
  change: (key: string, entry: Entry) => Entry,
): MoveWorld {
  const after = advancedBy(world, result);
  const recordedColumns = new Map(
    [...after.recordedColumns].map(
      ([key, entry]) => [key, change(key, entry)] as const,
    ),
  );
  return { ...after, recordedColumns };
}

function movedKeysOf(world: MoveWorld, pair: JumpPair): ReadonlySet<string> {
  const roomWidthM = world.design.room.widthMm / 1000;
  return new Set([
    reanchored(frozenEntryOf(world, pair.selected), pair.partner, roomWidthM)
      .key,
    reanchored(frozenEntryOf(world, pair.partner), pair.selected, roomWidthM)
      .key,
  ]);
}

describe("the checks on a jump written by the specification's arithmetic", () => {
  const worlds: readonly { label: string; world: MoveWorld; id: string }[] = [
    {
      label: "the owner's case",
      world: generatedWorld(CRAFTED_L_ROOM, 600),
      id: "n1",
    },
    {
      label: "the owner's case at depth 700",
      world: generatedWorld(CRAFTED_L_ROOM, 700),
      id: "n1",
    },
    {
      label: "a column with two bands",
      world: aColumnWithTwoBands(),
      id: "S-base",
    },
  ];

  it.each(worlds)("accept $label", ({ world, id }) => {
    const pair = clearPairOf(world, id, "lower");
    const result = referenceJump(world, pair);
    const after = advancedBy(world, result);

    expectOnlyWallAndAlongChanged(world, result, pair);
    expectCornerUntouched(
      world,
      after,
      assemblyOn(columnsOn(world, pair.selected.wall), pair.corner),
    );
    expect(expectEntriesReanchored(world, after, pair).isMerged).toBe(false);
    expectOtherEntriesUnchanged(world, after, pair);
    expectNothingNewInsideAnything(world, after);
    expectBodiesAndPricesUnchanged(world, after);
    expectDerivedFactsFresh(after);
  });
});

describe("the checks refuse a jump with one thing wrong", () => {
  const world = aColumnWithTwoBands();
  const pair = clearPairOf(world, "S-base", "lower");
  const right = referenceJump(world, pair);
  const structuralIds = new Set(
    world.records.filter((r) => r.corner).map(({ id }) => id),
  );

  it("starts from a jump with two frozen bands, so a collapse can be seen", () => {
    expect(frozenEntryOf(world, pair.selected).regions.length).toBeGreaterThan(
      1,
    );
  });

  // Fails if: `wall` is not written, so a column slides along the wrong wall.
  it("refuses a jump that did not write the wall", () => {
    const wrong = withPlacements(right, (placement) =>
      pair.selected.ids.includes(placement.id)
        ? { ...placement, wall: pair.selected.wall }
        : placement,
    );

    expect(() => {
      expectOnlyWallAndAlongChanged(world, wrong, pair);
    }).toThrow();
  });

  it("refuses a jump that shifted by one millimetre too many, or too few", () => {
    for (const error of [-1, 1]) {
      const wrong = withPlacements(right, (placement) =>
        pair.selected.ids.includes(placement.id)
          ? { ...placement, alongMm: placement.alongMm + error }
          : placement,
      );

      expect(() => {
        expectOnlyWallAndAlongChanged(world, wrong, pair);
      }, String(error)).toThrow();
    }
  });

  it("refuses a jump that changed another field of a moved body", () => {
    const wrong = withPlacements(right, (placement) =>
      pair.partner.ids.includes(placement.id)
        ? {
            ...placement,
            body: { ...placement.body, heightMm: placement.body.heightMm + 1 },
          }
        : placement,
    );

    expect(() => {
      expectOnlyWallAndAlongChanged(world, wrong, pair);
    }).toThrow();
  });

  it("refuses a jump that moved a body outside the two columns", () => {
    const wrong = withPlacements(right, (placement) =>
      structuralIds.has(placement.id)
        ? { ...placement, alongMm: placement.alongMm + 1 }
        : placement,
    );

    expect(() => {
      expectOnlyWallAndAlongChanged(world, wrong, pair);
    }).toThrow();
    const after = advancedBy(world, wrong);
    expect(() => {
      expectCornerUntouched(
        world,
        after,
        assemblyOn(columnsOn(world, pair.selected.wall), pair.corner),
      );
    }).toThrow();
  });

  // Fails if: a moved frozen entry keeps the old wall's yaw, or its x or z (plan risk: a stale frame).
  it.each(["ry", "x", "z"] as const)(
    "refuses a moved entry that kept its old wall's %s",
    (field) => {
      const moved = movedKeysOf(world, pair);
      const stale = frozenEntryOf(world, pair.selected)[field];
      const wrong = afterWithEntries(world, right, (key, entry) =>
        moved.has(key) && entry.wall === pair.partner.wall
          ? { ...entry, [field]: stale }
          : entry,
      );

      expect(() => expectEntriesReanchored(world, wrong, pair)).toThrow();
    },
  );

  it("refuses a moved entry that kept its old wall", () => {
    const moved = movedKeysOf(world, pair);
    const wrong = afterWithEntries(world, right, (key, entry) =>
      moved.has(key)
        ? { ...entry, wall: entry.wall === "A" ? "B" : "A" }
        : entry,
    );

    expect(() => expectEntriesReanchored(world, wrong, pair)).toThrow();
  });

  // Fails if: the entry goes through the stored round trip, which collapses `regions` to `[y0, top]`.
  it("refuses a moved entry whose regions collapsed to one interval", () => {
    const moved = movedKeysOf(world, pair);
    const wrong = afterWithEntries(world, right, (key, entry) => {
      const first = entry.regions[0];
      return moved.has(key) && first !== undefined
        ? { ...entry, regions: [[first[0], entry.top]] }
        : entry;
    });

    expect(() => expectEntriesReanchored(world, wrong, pair)).toThrow();
  });

  it("refuses a moved entry that lost its depth, its top or the build its depth came from", () => {
    const moved = movedKeysOf(world, pair);
    for (const change of [
      { d: 0.5 },
      { top: 2.5 },
      { depthFromBuildId: "base-cabinet" },
    ]) {
      const wrong = afterWithEntries(world, right, (key, entry) =>
        moved.has(key) ? { ...entry, ...change } : entry,
      );

      expect(
        () => expectEntriesReanchored(world, wrong, pair),
        JSON.stringify(change),
      ).toThrow();
    }
  });

  it("refuses a moved entry left under its old key", () => {
    const oldKey = frozenEntryOf(world, pair.selected).key;
    const moved = movedKeysOf(world, pair);
    const wrong = afterWithEntries(world, right, (key, entry) =>
      moved.has(key) && entry.wall === pair.partner.wall
        ? { ...entry, key: oldKey }
        : entry,
    );

    expect(() => expectEntriesReanchored(world, wrong, pair)).toThrow();
  });

  it("refuses a jump that rewrote an entry it should not touch", () => {
    const moved = movedKeysOf(world, pair);
    const oldKeys = [pair.selected, pair.partner].map(
      (column) => frozenEntryOf(world, column).key,
    );
    const untouched = [...world.recordedColumns.keys()].find(
      (key) => !moved.has(key) && !oldKeys.includes(key),
    );
    const wrong = afterWithEntries(world, right, (key, entry) =>
      key === untouched ? { ...entry, top: entry.top + 0.01 } : entry,
    );

    expect(untouched).toBeDefined();
    expect(() => {
      expectOtherEntriesUnchanged(world, wrong, pair);
    }).toThrow();
  });

  // Fails if: a jump that lands a column on the wrong span is allowed to put two frames in one place.
  it("refuses a jump that leaves the partner overlapping the column beside it along the wall", () => {
    const kitchen = generatedWorld(CRAFTED_L_ROOM, 600);
    const kitchenPair = clearPairOf(kitchen, "n1", "lower");
    const correct = referenceJump(kitchen, kitchenPair);
    const overlapping = withPlacements(correct, (placement) =>
      kitchenPair.partner.ids.includes(placement.id)
        ? { ...placement, alongMm: placement.alongMm + 100 }
        : placement,
    );

    expectNothingNewInsideAnything(kitchen, advancedBy(kitchen, correct));
    expect(() => {
      expectNothingNewInsideAnything(kitchen, advancedBy(kitchen, overlapping));
    }).toThrow();
  });

  // Fails if: only frames on one wall are compared, so a body landing in the square where the walls meet passes.
  it("refuses a jump that lands a column in the corner square, among frames on the other wall", () => {
    const kitchen = generatedWorld(CRAFTED_L_ROOM, 600);
    const kitchenPair = clearPairOf(kitchen, "n1", "lower");
    const inTheCorner = withPlacements(
      referenceJump(kitchen, kitchenPair),
      (placement) =>
        kitchenPair.selected.ids.includes(placement.id)
          ? { ...placement, wall: "B", alongMm: 300 }
          : placement,
    );
    const after = advancedBy(kitchen, inTheCorner);

    expect(() => {
      expectNothingNewInsideAnything(kitchen, after);
    }).toThrow(/intersect/);
  });

  it("refuses a jump that rebuilt a body", () => {
    const priced = generatedWorld(CRAFTED_L_ROOM, 600);
    const pairOfTheSink = clearPairOf(priced, "n1", "lower");
    const jumped = referenceJump(priced, pairOfTheSink);
    const wider = withPlacements(jumped, (placement) =>
      placement.id === "n1"
        ? {
            ...placement,
            body: { ...placement.body, widthMm: placement.body.widthMm + 100 },
          }
        : placement,
    );

    expectBodiesAndPricesUnchanged(priced, advancedBy(priced, jumped));
    expect(() => {
      expectBodiesAndPricesUnchanged(priced, advancedBy(priced, wider));
    }).toThrow();
  });

  // The bodies are untouched, so only the price half of the check can see this: a depth setting that moved.
  it("refuses a result whose price differs although no body changed", () => {
    const priced = generatedWorld(CRAFTED_L_ROOM, 600);
    const jumped = referenceJump(priced, clearPairOf(priced, "n1", "lower"));
    const deeper = {
      ...jumped,
      design: { ...jumped.design, settings: { cabinetDepthMm: 700 } },
    };

    expect(() => {
      expectBodiesAndPricesUnchanged(priced, advancedBy(priced, deeper));
    }).toThrow(/./);
    expect(
      advancedBy(priced, deeper).design.placements.map((p) => p.body),
    ).toEqual(priced.design.placements.map((p) => p.body));
  });

  it("refuses a kitchen the sample book cannot price, rather than comparing nothing", () => {
    const kitchen = priced0();
    const unpriceable = {
      ...kitchen,
      design: {
        ...kitchen.design,
        placements: kitchen.design.placements.map((placement) =>
          placement.id === "n1"
            ? {
                ...placement,
                body: { ...placement.body, buildId: "not-in-the-catalogue" },
              }
            : placement,
        ),
      },
    };

    expect(() => {
      expectBodiesAndPricesUnchanged(unpriceable, unpriceable);
    }).toThrow(/priced/);
  });

  it("refuses a jump that left a half millimetre in a written position", () => {
    const wrong = withPlacements(right, (placement) =>
      pair.selected.ids.includes(placement.id)
        ? { ...placement, alongMm: placement.alongMm + 0.5 }
        : placement,
    );

    expect(() => {
      expectOnlyWallAndAlongChanged(world, wrong, pair);
    }).toThrow();
  });

  it("refuses published flags that are not a fresh derivation", () => {
    const stale = afterWithEntries(world, right, (_key, entry) => ({
      ...entry,
      hasFullHeightUnder: !entry.hasFullHeightUnder,
    }));

    expect(() => {
      expectDerivedFactsFresh(stale);
    }).toThrow();
  });
  // Fails if: the reload check passes a result whose openings are not the ones the saved document yields.
  it("refuses a result whose held openings are not those its saved document yields", () => {
    const after = advancedBy(world, right);
    const tampered = { ...after, voids: after.voids.slice(1) };

    expect(() => {
      expectReloadKeepsTheDocumentAndTheOpenings(world, tampered, "tampered");
    }).toThrow();
  });

  // Fails if: the check holds a result to a round trip its own start cannot make, or leaves one out silently.
  it("answers `excluded`, and asserts nothing, for a start that does not survive its own reload", () => {
    const start = seededLWithAColumnOverTheLeg();
    const unrelated = advancedBy(world, right);

    expect(survivesItsOwnReload(start)).toBe(false);
    expect(
      expectReloadKeepsTheDocumentAndTheOpenings(
        start,
        { ...unrelated, voids: [] },
        "excluded",
      ),
    ).toBe("excluded");
  });

  it("answers `checked` for a start that survives, and for the result of a correct jump", () => {
    expect(survivesItsOwnReload(world)).toBe(true);
    expect(
      expectReloadKeepsTheDocumentAndTheOpenings(
        world,
        advancedBy(world, right),
        "correct",
      ),
    ).toBe("checked");
  });
});
