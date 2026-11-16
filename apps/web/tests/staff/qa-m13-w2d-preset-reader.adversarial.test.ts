// The audit page's reader, attacked at the edges the first reading tests do not reach (M13 W2d): the name rule's
// boundaries, members it must never copy, bodies built by `JSON.parse` with a `__proto__` member, inherited members,
// whole-number limits, and an entry whose action is not a preset's but which carries a preset anyway.
import { PRESET_AUDIT_ACTIONS } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { staffAuditPageFrom } from "@/staff/staff-audit-wire-reading";
import type { StaffAuditEntryWire } from "@/staff/staff-kitchens-wire-contract";

import { wireAuditEvent, wireAuditPage } from "../support/staff-audit-wire";

const MARKER = "HOSTILE-MEMBER-MARKER-77b";
const PALETTE_FINISH = {
  kind: "palette-entry",
  entryId: "pal.stejar-bardolino",
};
const FREE_FINISH = { kind: "free-colour", value: "#b8c4a1" };
const UNRECOGNISED = { kind: "unrecognised", action: "preset-edited" };

function entryWith(entry: unknown) {
  const page = staffAuditPageFrom(
    wireAuditPage([wireAuditEvent(1, { entry })]),
  );
  return page?.events[0]?.entry;
}

function entryOf(preset: unknown, action = "preset-edited") {
  return entryWith({ kind: "recognised", action, detail: null, preset });
}

function entryOfJson(text: string) {
  return entryWith(JSON.parse(text) as unknown);
}

function generatedOf(nameFacts: unknown) {
  return entryOf({ kind: "generated", nameFacts });
}

describe("a typed name at the edges of the name rule", () => {
  it.each([
    ["80 characters", "a".repeat(80)],
    ["80 astral characters, which are 160 code units", "\u{1F600}".repeat(80)],
    ["a name that is a property name of every object", "__proto__"],
    ["a name that is another property name", "constructor"],
    ["a name that is markup", "<b>Ana</b>"],
    ["a name of one character", "A"],
    ["a name with an inner space", "Ana Maria"],
  ])("is kept: %s", (_label, name) => {
    expect(entryOf({ kind: "named", name })).toEqual({
      kind: "recognised",
      action: "preset-edited",
      detail: null,
      preset: { kind: "named", name },
    });
  });

  it.each([
    ["81 characters", "a".repeat(81)],
    ["81 astral characters", "\u{1F600}".repeat(81)],
    ["a name that is not in NFC", "Café".normalize("NFD")],
    ["a name with a lone surrogate", "An\uD800a"],
    ["a name with a NUL", "An\u0000a"],
    ["a name with a zero-width space", "An​a"],
    ["a name with a line feed", "An\na"],
    ["a name with a trailing no-break space", "Ana "],
    ["a name that is an object", { toString: (): string => "Ana" }],
    ["a name that is a list", ["Ana"]],
    ["a name that is null", null],
  ])("is refused as unrecognised: %s", (_label, name) => {
    expect(entryOf({ kind: "named", name })).toEqual(UNRECOGNISED);
  });
});

describe("what the reader never copies", () => {
  it("copies from a generated preset only its kind and its facts", () => {
    expect(
      entryOf({ kind: "generated", nameFacts: nameFactsWith({}), id: MARKER }),
    ).toEqual({
      kind: "recognised",
      action: "preset-edited",
      detail: null,
      preset: {
        kind: "generated",
        nameFacts: { shape: "L", wallsMm: [3200, 2400], finish: undefined },
      },
    });
  });

  it("copies from the facts only the shape, the walls and the finish", () => {
    const entry = generatedOf(
      nameFactsWith({ note: MARKER, id: MARKER, finish: PALETTE_FINISH }),
    );

    expect(Object.keys(presetOf(entry).nameFacts as object).sort()).toEqual([
      "finish",
      "shape",
      "wallsMm",
    ]);
    expect(JSON.stringify(entry)).not.toContain(MARKER);
  });

  it("copies from a gone preset only its kind", () => {
    expect(
      presetOf(entryOf({ kind: "gone", id: MARKER, name: MARKER })),
    ).toEqual({ kind: "gone" });
  });

  it("copies from a named preset only its kind and its name", () => {
    const preset = presetOf(
      entryOf({ kind: "named", name: "Ana", nameFacts: nameFactsWith({}) }),
    );

    expect(Object.keys(preset).sort()).toEqual(["kind", "name"]);
  });

  it("copies from the row only the members of its own arm, whatever else the body holds", () => {
    const entry = entryWith({
      kind: "recognised",
      action: "preset-moved",
      detail: null,
      preset: { kind: "gone" },
      id: MARKER,
      presetId: MARKER,
      from: 31337,
      to: 31338,
    });

    expect(Object.keys(entry ?? {}).sort()).toEqual([
      "action",
      "detail",
      "kind",
      "preset",
    ]);
  });

  it.each([
    ["kitchen-opened", null],
    ["status-changed", { from: "new", to: "closed" }],
  ])(
    "gives a %s row no preset member, though the body carries one",
    (action, detail) => {
      const entry = entryWith({
        kind: "recognised",
        action,
        detail,
        preset: { kind: "named", name: MARKER },
      });

      expect(entry).toMatchObject({ kind: "recognised", action });
      expect(entry).not.toHaveProperty("preset");
      expect(JSON.stringify(entry)).not.toContain(MARKER);
    },
  );

  it("gives an unrecognised row its action and nothing else, though the body carries a preset", () => {
    const entry = entryWith({
      kind: "unrecognised",
      action: "preset-edited",
      preset: { kind: "named", name: MARKER },
    });

    expect(entry).toEqual(UNRECOGNISED);
  });
});

describe("a body built by JSON.parse with a __proto__ member", () => {
  it("does not take the kind or the name of a preset from the prototype", () => {
    const text = `{"kind":"recognised","action":"preset-edited","detail":null,"preset":{"__proto__":{"kind":"named","name":"${MARKER}"}}}`;

    expect(entryOfJson(text)).toEqual(UNRECOGNISED);
  });

  it("does not take the shape or the walls of facts from the prototype", () => {
    const text = `{"kind":"recognised","action":"preset-edited","detail":null,"preset":{"kind":"generated","nameFacts":{"__proto__":{"shape":"L","wallsMm":[3200,2400]}}}}`;

    expect(entryOfJson(text)).toEqual(UNRECOGNISED);
  });

  it("does not take the finish of facts from the prototype, and keeps the facts without one", () => {
    const text = `{"kind":"recognised","action":"preset-edited","detail":null,"preset":{"kind":"generated","nameFacts":{"shape":"linear","wallsMm":[3200],"__proto__":{"finish":{"kind":"free-colour","value":"#b8c4a1"}}}}}`;

    const preset = presetOf(entryOfJson(text));

    expect(preset.nameFacts?.finish).toBeUndefined();
    expect(JSON.stringify(preset)).not.toContain("free-colour");
  });

  it("does not let a __proto__ member of a gone preset add a name to it", () => {
    const text = `{"kind":"recognised","action":"preset-edited","detail":null,"preset":{"kind":"gone","__proto__":{"name":"${MARKER}"}}}`;

    expect(presetOf(entryOfJson(text))).toEqual({ kind: "gone" });
  });

  it("refuses a finish that carries a __proto__ member", () => {
    const text = `{"kind":"recognised","action":"preset-edited","detail":null,"preset":{"kind":"generated","nameFacts":{"shape":"linear","wallsMm":[3200],"finish":{"kind":"free-colour","value":"#b8c4a1","__proto__":{"note":"${MARKER}"}}}}}`;

    expect(entryOfJson(text)).toEqual(UNRECOGNISED);
  });

  it("does not read members the preset or its facts only inherit", () => {
    const inheritedFacts = Object.create(nameFactsWith({})) as object;
    const inheritedPreset = Object.create({
      kind: "named",
      name: "Ana",
    }) as object;

    expect(generatedOf(inheritedFacts)).toEqual(UNRECOGNISED);
    expect(entryOf(inheritedPreset)).toEqual(UNRECOGNISED);
  });

  it("does not read the kind of a preset it only inherits, where no other member is needed to draw it", () => {
    const inheritedGone = Object.create({ kind: "gone" }) as object;

    expect(entryOf(inheritedGone)).toEqual(UNRECOGNISED);
  });
});

describe("the walls of a generated name, at the limits of a whole number", () => {
  it.each([
    [
      "the largest whole number a number holds exactly",
      Number.MAX_SAFE_INTEGER,
    ],
    ["one millimetre", 1],
    ["what an integer column holds at most", 2 ** 31 - 1],
  ])("keeps a wall of %s", (_label, wall) => {
    expect(
      presetOf(generatedOf(nameFactsWith({ wallsMm: [wall, 1] }))).kind,
    ).toBe("generated");
  });

  it.each([
    ["the first whole number a number holds loosely", 2 ** 53],
    ["a number beyond any room", Number.MAX_VALUE],
    ["a number written with an exponent", 1e21],
    ["minus zero", -0],
    ["not a number", Number.NaN],
    ["infinity", Number.POSITIVE_INFINITY],
    ["a fraction just above a whole number", 1.0000000000000002],
    ["a number as text", "3200"],
    ["a number as a list", [3200]],
    ["a missing wall", undefined],
    ["a null wall", null],
  ])("refuses a wall of %s", (_label, wall) => {
    expect(generatedOf(nameFactsWith({ wallsMm: [3200, wall] }))).toEqual(
      UNRECOGNISED,
    );
  });

  it.each([
    ["linear", []],
    ["linear", [1, 2]],
    ["L", [1]],
    ["L", [1, 2, 3]],
    ["U", [1, 2]],
    ["U", [1, 2, 3, 4]],
  ])("refuses a %s room with the walls %j", (shape, wallsMm) => {
    expect(generatedOf({ shape, wallsMm })).toEqual(UNRECOGNISED);
  });

  it.each([
    ["linear", [3200]],
    ["L", [3200, 2400]],
    ["U", [3200, 2400, 2800]],
  ])("keeps a %s room with the walls %j", (shape, wallsMm) => {
    expect(presetOf(generatedOf({ shape, wallsMm })).kind).toBe("generated");
  });

  it.each([
    ["an object with a length", { length: 1, 0: 3200 }],
    ["text", "3200"],
    ["null", null],
  ])("refuses walls that are %s", (_label, wallsMm) => {
    expect(generatedOf({ shape: "linear", wallsMm })).toEqual(UNRECOGNISED);
  });
});

describe("the finish of a generated name", () => {
  it.each([
    ["a palette entry", PALETTE_FINISH],
    ["a free colour", FREE_FINISH],
  ])("keeps %s with its own members only", (_label, finish) => {
    const preset = presetOf(generatedOf(nameFactsWith({ finish })));

    expect(preset.nameFacts?.finish).toEqual(finish);
  });

  it.each([
    ["a free colour of three digits", { kind: "free-colour", value: "#fff" }],
    [
      "a free colour with an alpha channel",
      { kind: "free-colour", value: "#b8c4a1ff" },
    ],
    [
      "a free colour in a CSS function",
      { kind: "free-colour", value: "rgb(0,0,0)" },
    ],
    [
      "a free colour with a trailing line feed",
      { kind: "free-colour", value: "#b8c4a1\n" },
    ],
    [
      "a palette entry that is a property name",
      { kind: "palette-entry", entryId: "__proto__" },
    ],
    [
      "a palette entry that is another entry's prefix",
      { kind: "palette-entry", entryId: "pal." },
    ],
    ["a finish of the wrong case", { kind: "Free-Colour", value: "#b8c4a1" }],
  ])("refuses %s", (_label, finish) => {
    expect(generatedOf(nameFactsWith({ finish }))).toEqual(UNRECOGNISED);
  });
});

describe("every one of the six actions reads a preset alike", () => {
  it.each(PRESET_AUDIT_ACTIONS)(
    "keeps %s with a generated preset and a gone preset, and tells it unrecognised with a bad preset",
    (action) => {
      const generated = entryOf(
        { kind: "generated", nameFacts: nameFactsWith({}) },
        action,
      );
      const gone = entryOf({ kind: "gone" }, action);
      const bad = entryOf(
        { kind: "generated", nameFacts: { shape: "Z" } },
        action,
      );

      expect(generated).toMatchObject({ kind: "recognised", action });
      expect(gone).toMatchObject({ kind: "recognised", action });
      expect(bad).toEqual({ kind: "unrecognised", action });
    },
  );
});

function nameFactsWith(overrides: Record<string, unknown>) {
  return { shape: "L", wallsMm: [3200, 2400], ...overrides };
}

function presetOf(entry: ReturnType<typeof entryOf>): {
  kind: string;
  nameFacts?: { finish?: unknown };
  name?: string;
} {
  if (entry === undefined || !("preset" in entry)) {
    throw new Error(`the row has no preset: ${JSON.stringify(entry)}`);
  }
  return entry.preset as ReturnType<typeof presetOf>;
}

type IsOnTheWire<Entry> = Entry extends StaffAuditEntryWire ? true : false;

describe("the wire's type admits a preset action only in its preset arm", () => {
  it("does not admit a preset action without its preset, or with a detail in place of it", () => {
    const withoutPreset: IsOnTheWire<{
      kind: "recognised";
      action: "preset-hidden";
      detail: null;
    }> = false;
    const withDetail: IsOnTheWire<{
      kind: "recognised";
      action: "preset-moved";
      detail: { presetId: string; from: number; to: number };
    }> = false;
    const withItsPreset: IsOnTheWire<{
      kind: "recognised";
      action: "preset-moved";
      detail: null;
      preset: { kind: "gone" };
    }> = true;

    expect([withoutPreset, withDetail, withItsPreset]).toEqual([
      false,
      false,
      true,
    ]);
  });
});
