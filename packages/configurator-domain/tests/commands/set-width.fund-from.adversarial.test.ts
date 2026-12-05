// ADR 0191 decision 6 under attack: `fundFrom` names the empty column that funds a growth, nothing else. It does not
// rescue a refusal from the other side, does not touch a shrink, does not change the shape of a refusal when absent,
// and an explicit `undefined` is absent. The refusals are compared whole (key set, order), because a looser match
// would let a reordered `sides` or an extra key through.
import { describe, expect, it } from "vitest";

import type { CommandResult } from "../../src/commands/command-result.js";
import type { Side } from "../../src/commands/width-resize-model.js";
import {
  extendWorldOf,
  growTo,
  type ExtendWorld,
} from "../support/extend-offers.js";
import { clearing, fixtureWorld } from "../support/move-fixtures.js";
import { generatedWorld } from "../support/move-world.js";

const SIDES: readonly Side[] = ["left", "right"];

/** A 600 mm `X` with a cleared gap of `leftMm` before it and one of `rightMm` after it; 0 leaves that side bare. */
function gapsAround(leftMm: number, rightMm: number): ExtendWorld {
  const xStartMm = 300 + leftMm;
  const columns = [
    ...(leftMm > 0
      ? [{ id: "L", alongMm: 300 + leftMm / 2, widthMm: leftMm }]
      : []),
    { id: "X", alongMm: xStartMm + 300, widthMm: 600 },
    ...(rightMm > 0
      ? [{ id: "R", alongMm: xStartMm + 600 + rightMm / 2, widthMm: rightMm }]
      : []),
  ];
  const cleared = columns
    .filter(({ id }) => id !== "X")
    .flatMap(({ id }) => [`${id}-base`, `${id}-wall`]);
  return extendWorldOf(clearing(fixtureWorld(columns), cleared));
}

function refusalOf(result: CommandResult) {
  if (result.ok) throw new Error("a refusal was expected");
  return result.reason;
}

describe("a growth refused on the named side is refused, never funded from the other", () => {
  it("names only the narrow left gap when 800 needs 200 and the left holds 100, though the right holds 300", () => {
    const world = gapsAround(100, 300);

    const reason = refusalOf(growTo(world, "X-base", 800, "left"));

    expect(reason.code).toBe("NO_EMPTY_SPACE");
    expect(reason.params).toStrictEqual({
      label: (reason.params as { label: unknown }).label,
      requestedMm: 800,
      deltaMm: 200,
      sides: [{ side: "left", reason: "too_narrow" }],
    });
    expect(growTo(world, "X-base", 800).ok).toBe(true);
    expect(growTo(world, "X-base", 800, "right").ok).toBe(true);
  });

  it("names only the right side when it is bare, though the left holds a gap that would fund it", () => {
    const world = gapsAround(300, 0);

    const reason = refusalOf(growTo(world, "X-base", 800, "right"));

    expect(reason.params).toMatchObject({
      sides: [{ side: "right", reason: "absent" }],
    });
    expect(growTo(world, "X-base", 800).ok).toBe(true);
  });

  it("refuses a width the column does not offer exactly as without a side, before any side is scanned", () => {
    const world = gapsAround(300, 300);

    for (const side of SIDES) {
      expect(growTo(world, "X-base", 850, side)).toStrictEqual(
        growTo(world, "X-base", 850),
      );
      expect(growTo(world, "X-base", 600, side)).toStrictEqual(
        growTo(world, "X-base", 600),
      );
    }
  });
});

describe("a refusal keeps its shape", () => {
  it("lists the right side then the left, with exactly four params keys, when no side is named and none abuts", () => {
    const world = gapsAround(0, 0);

    const reason = refusalOf(growTo(world, "X-base", 800));

    expect(reason.code).toBe("NO_EMPTY_SPACE");
    expect(Object.keys(reason.params).sort()).toStrictEqual([
      "deltaMm",
      "label",
      "requestedMm",
      "sides",
    ]);
    expect((reason.params as { sides: unknown }).sides).toStrictEqual([
      { side: "right", reason: "absent" },
      { side: "left", reason: "absent" },
    ]);
  });

  it("treats an explicit undefined as absent, down to the refusal", () => {
    const world = gapsAround(0, 0);

    const explicit = growTo(world, "X-base", 800, undefined);

    expect(explicit).toStrictEqual(growTo(world, "X-base", 800));
  });

  it("carries the same four keys when a side is named, and only that side", () => {
    const world = gapsAround(0, 0);

    const reason = refusalOf(growTo(world, "X-base", 800, "left"));

    expect(Object.keys(reason.params).sort()).toStrictEqual([
      "deltaMm",
      "label",
      "requestedMm",
      "sides",
    ]);
    expect((reason.params as { sides: unknown }).sides).toStrictEqual([
      { side: "left", reason: "absent" },
    ]);
  });

  it("a collision on the named side is reported as that one side absent, and the other side is not tried", () => {
    // The U's sink `n1`: both sides refuse 650 (a wall-row-only strip over a standing base). Named, each side is
    // refused on its own and the answer lists only that side.
    const world = extendWorldOf(
      generatedWorld(
        {
          shape: "U",
          widthMm: 2700,
          depthMm: 1600,
          wallCMm: 5700,
          heightMm: 2600,
        },
        600,
      ),
    );
    expect(growTo(world, "n1", 650).ok).toBe(false);

    for (const side of SIDES) {
      const reason = refusalOf(growTo(world, "n1", 650, side));

      expect(reason.code).toBe("NO_EMPTY_SPACE");
      expect(
        (reason.params as { sides: readonly { side: Side }[] }).sides.map(
          (entry) => entry.side,
        ),
      ).toStrictEqual([side]);
    }
  });
});

describe("fundFrom is ignored on a shrink and on a width that does not change", () => {
  const SHRINKS_MM = [550, 500, 400, 300, 200];
  const WORLDS: readonly (readonly [string, number, number])[] = [
    ["no gap", 0, 0],
    ["a gap on the right only", 0, 300],
    ["a gap on the left only", 300, 0],
    ["a gap on each side", 200, 300],
  ];

  it.each(WORLDS)(
    "is byte for byte today's shrink beside %s, whichever side is named",
    (_label, leftMm, rightMm) => {
      const world = gapsAround(leftMm, rightMm);

      for (const widthMm of [...SHRINKS_MM, 600]) {
        const bare = growTo(world, "X-base", widthMm);
        for (const side of SIDES) {
          expect(
            growTo(world, "X-base", widthMm, side),
            `${side} to ${String(widthMm)}`,
          ).toStrictEqual(bare);
        }
      }
    },
  );

  it("still creates the vacated strip on the right when the named left side has no gap and the right abuts one", () => {
    const world = gapsAround(0, 200);

    const result = growTo(world, "X-base", 550, "left");

    expect(result.ok && result.effect).toMatchObject({
      emptyColumnWidthMm: 250,
    });
  });
});

describe("a funding side that does fund returns exactly the command's own result", () => {
  it("equals the unnamed growth when the named side is the one the default tries first", () => {
    const world = gapsAround(200, 300);

    expect(growTo(world, "X-base", 800, "right")).toStrictEqual(
      growTo(world, "X-base", 800),
    );
  });

  it("equals the unnamed growth of a world that has only that gap, when the named side is the left", () => {
    const both = gapsAround(200, 300);
    const leftOnly = gapsAround(200, 0);

    const named = growTo(both, "X-base", 800, "left");
    const alone = growTo(leftOnly, "X-base", 800);

    expect(named.ok && alone.ok).toBe(true);
    if (!named.ok || !alone.ok) return;
    expect(named.design.placements).toStrictEqual(alone.design.placements);
    expect(named.effect).toMatchObject({ emptyColumnWidthMm: 0 });
  });
});
