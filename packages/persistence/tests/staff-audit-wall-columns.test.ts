import { describe, expect, it } from "vitest";

import { presetRefOf, wallsInColumnOrder } from "../src/staff-audit-store.js";

const PRESET_ID = "P".repeat(21);

describe("wallsInColumnOrder", () => {
  it.each([
    ["a straight room", [3200, null, null], [3200]],
    ["an L", [3200, 2400, null], [3200, 2400]],
    ["a U", [3200, 2400, 1800], [3200, 2400, 1800]],
    ["no walls", [null, null, null], []],
    [
      "a column the driver left undefined",
      [3200, undefined, undefined],
      [3200],
    ],
  ])(
    "keeps the walls of %s by position, leaving out those after the last",
    (_title, columns, walls) => {
      expect(
        wallsInColumnOrder(columns as [unknown, unknown, unknown]),
      ).toEqual(walls);
    },
  );

  it("keeps a gap where it is, so that it is not closed up", () => {
    expect(wallsInColumnOrder([3200, null, 1800])).toEqual([3200, null, 1800]);
  });
});

describe("presetRefOf over wall columns", () => {
  const named = (wallsMm: readonly unknown[]) =>
    presetRefOf(PRESET_ID, {
      typedName: null,
      shape: "U",
      wallsMm,
      finish: null,
    });

  it("names a U by its three walls", () => {
    expect(named(wallsInColumnOrder([3200, 2400, 1800])).nameFacts).toEqual({
      shape: "U",
      wallsMm: [3200, 2400, 1800],
      finish: undefined,
    });
  });

  it("reads a U with a gap between its walls as a preset with no name, as a missing preset reads", () => {
    expect(named(wallsInColumnOrder([3200, null, 1800]))).toEqual({
      id: PRESET_ID,
      name: null,
      nameFacts: null,
    });
  });
});
