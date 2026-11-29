import { PRESET_AUDIT_ACTIONS } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { staffAuditPageFrom } from "@/staff/staff-audit-wire-reading";

import { wireAuditEvent, wireAuditPage } from "../support/staff-audit-wire";

// What the audit page believes of a preset row: the preset is read member by member, and a row whose preset is not
// what the contract says is told as unrecognised, its action code only, never drawn as a name.

const FACTS = {
  shape: "L",
  wallsMm: [3200, 2400],
  finish: { kind: "palette-entry", entryId: "pal.stejar-bardolino" },
};

function entryOf(preset: unknown, action = "preset-edited") {
  const page = staffAuditPageFrom(
    wireAuditPage([
      wireAuditEvent(1, {
        entry: { kind: "recognised", action, detail: null, preset },
      }),
    ]),
  );
  return page?.events[0]?.entry;
}

const UNRECOGNISED = { kind: "unrecognised", action: "preset-edited" };

describe("the audit page's reading of a preset row", () => {
  it.each(PRESET_AUDIT_ACTIONS)(
    "keeps %s as recognised with its named preset",
    (action) => {
      expect(entryOf({ kind: "named", name: "Compact" }, action)).toEqual({
        kind: "recognised",
        action,
        detail: null,
        preset: { kind: "named", name: "Compact" },
      });
    },
  );

  it("keeps the facts of a generated name, and a gone marker", () => {
    expect(entryOf({ kind: "generated", nameFacts: FACTS })).toMatchObject({
      kind: "recognised",
      preset: { kind: "generated", nameFacts: FACTS },
    });
    expect(entryOf({ kind: "gone" })).toMatchObject({
      kind: "recognised",
      preset: { kind: "gone" },
    });
  });

  it("keeps a generated name that has no finish", () => {
    const withoutFinish = { shape: FACTS.shape, wallsMm: FACTS.wallsMm };

    expect(
      entryOf({ kind: "generated", nameFacts: withoutFinish }),
    ).toMatchObject({ kind: "recognised" });
  });

  it("carries only the members it names, never one the body adds", () => {
    const entry = entryOf({
      kind: "named",
      name: "Compact",
      id: "P".repeat(21),
    });

    expect(entry).toEqual({
      kind: "recognised",
      action: "preset-edited",
      detail: null,
      preset: { kind: "named", name: "Compact" },
    });
  });

  it.each([
    ["no preset", undefined],
    ["a null preset", null],
    ["a preset of an unknown kind", { kind: "removed" }],
    ["a named preset with no name", { kind: "named" }],
    ["a named preset whose name is not text", { kind: "named", name: 7 }],
    ["a named preset whose name is empty", { kind: "named", name: "" }],
    [
      "a named preset whose name has a bidi control",
      { kind: "named", name: "Ana‮evil" },
    ],
    [
      "a named preset whose name has surrounding space",
      { kind: "named", name: " Ana " },
    ],
    ["a generated preset with no facts", { kind: "generated" }],
  ])("tells %s as unrecognised", (_title, preset) => {
    expect(entryOf(preset)).toEqual(UNRECOGNISED);
  });

  it.each([
    ["an unknown shape", { ...FACTS, shape: "Z" }],
    ["a shape that is not text", { ...FACTS, shape: 1 }],
    ["walls that are not a list", { ...FACTS, wallsMm: "3200" }],
    ["no walls", { ...FACTS, wallsMm: [] }],
    ["too few walls for the shape", { ...FACTS, wallsMm: [3200] }],
    ["too many walls for the shape", { ...FACTS, wallsMm: [3200, 2400, 100] }],
    ["a wall that is not a number", { ...FACTS, wallsMm: [3200, "2400"] }],
    ["a wall that is not whole", { ...FACTS, wallsMm: [3200, 2400.5] }],
    ["a wall that is zero", { ...FACTS, wallsMm: [3200, 0] }],
    ["a wall that is negative", { ...FACTS, wallsMm: [3200, -1] }],
    [
      "a wall beyond what a number holds",
      { ...FACTS, wallsMm: [3200, 2 ** 60] },
    ],
    [
      "a finish of an unknown palette entry",
      {
        ...FACTS,
        finish: { kind: "palette-entry", entryId: "nope" },
      },
    ],
    [
      "a free colour that is not a colour",
      {
        ...FACTS,
        finish: { kind: "free-colour", value: "<script>" },
      },
    ],
    ["a finish that is not a finish", { ...FACTS, finish: "white" }],
    ["a finish that is null", { ...FACTS, finish: null }],
    [
      "a finish with a member it does not name",
      {
        ...FACTS,
        finish: {
          kind: "palette-entry",
          entryId: "pal.stejar-bardolino",
          extra: "<img>",
        },
      },
    ],
  ])("refuses generated-name facts with %s", (_title, nameFacts) => {
    expect(entryOf({ kind: "generated", nameFacts })).toEqual(UNRECOGNISED);
  });

  it("refuses walls with a hole in the list, which a check of the present members alone would pass", () => {
    const walls: number[] = [];
    walls[1] = 2400;
    walls.length = 2;

    expect(
      entryOf({ kind: "generated", nameFacts: { ...FACTS, wallsMm: walls } }),
    ).toEqual(UNRECOGNISED);
  });

  it("refuses a preset row that still carries a detail", () => {
    const page = staffAuditPageFrom(
      wireAuditPage([
        wireAuditEvent(1, {
          entry: {
            kind: "recognised",
            action: "preset-edited",
            detail: { presetId: "P".repeat(21) },
            preset: { kind: "gone" },
          },
        }),
      ]),
    );

    expect(page?.events[0]?.entry).toEqual(UNRECOGNISED);
    expect(JSON.stringify(page)).not.toContain("P".repeat(21));
  });
});
