import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  PRESET_AUDIT_ACTIONS,
  readPresetAuditEntry,
} from "../../src/staff/preset-audit-action.js";
import type { PresetAuditAction } from "../../src/staff/preset-audit-action.js";

/**
 * M13 wave W1b adversarial QA of the preset audit entry: what a store may write, and what it may read back from a row,
 * is closed over arbitrary input. The reader must not throw, must keep only the keys its list names, and must give the
 * same entry back when it is read again.
 */
const PRESET_ID = "P".repeat(21);
const ACTION_SHAPE = /^[a-z0-9-]{1,32}$/;

const VALID_DETAILS: Readonly<Record<PresetAuditAction, object>> = {
  "preset-hidden": { presetId: PRESET_ID },
  "preset-shown": { presetId: PRESET_ID },
  "preset-moved": { presetId: PRESET_ID, from: 3, to: 1 },
  "preset-edited": { presetId: PRESET_ID },
  "preset-deleted": { presetId: PRESET_ID, from: 2 },
  "preset-made-from-kitchen": { presetId: PRESET_ID },
};

const anyAction = fc.oneof(
  fc.constantFrom(...PRESET_AUDIT_ACTIONS),
  fc.anything(),
);

describe("readPresetAuditEntry over arbitrary input", () => {
  it("never throws, whatever the action and the detail", () => {
    fc.assert(
      fc.property(anyAction, fc.anything(), (action, detail) => {
        expect(() => readPresetAuditEntry(action, detail)).not.toThrow();
      }),
      { numRuns: 500 },
    );
  });

  it("reads an accepted entry back as itself, frozen, with the keys of its action and no others", () => {
    let acceptedCount = 0;
    fc.assert(
      fc.property(
        fc.constantFrom(...PRESET_AUDIT_ACTIONS),
        fc.dictionary(fc.string({ maxLength: 12 }), fc.anything(), {
          maxKeys: 2,
        }),
        fc.oneof(fc.constant(PRESET_ID), fc.string({ maxLength: 30 })),
        fc.oneof(fc.integer({ min: 1, max: 9 }), fc.anything()),
        (action, extras, presetId, position) => {
          const named = Object.fromEntries(
            Object.keys(VALID_DETAILS[action]).map((key) => [
              key,
              key === "presetId" ? presetId : position,
            ]),
          );
          const detail = { ...extras, ...named };

          const reading = readPresetAuditEntry(action, detail);

          const listedKeys = Object.keys(VALID_DETAILS[action]);
          if (Object.keys(extras).some((key) => !listedKeys.includes(key))) {
            expect(reading.ok).toBe(false);
          }
          if (!reading.ok) return;
          acceptedCount += 1;
          expect(Object.isFrozen(reading.entry.detail)).toBe(true);
          const expectedKeys = Object.keys(VALID_DETAILS[action]).sort();
          expect(Object.keys(reading.entry.detail).sort()).toEqual(
            expectedKeys,
          );
          expect(
            readPresetAuditEntry(reading.entry.action, reading.entry.detail),
          ).toEqual(reading);
        },
      ),
      { numRuns: 500 },
    );
    expect(acceptedCount).toBeGreaterThan(50);
  });

  it("accepts a stored shape for every action it lists, and only those", () => {
    for (const action of PRESET_AUDIT_ACTIONS) {
      expect(action).toMatch(ACTION_SHAPE);
      expect(readPresetAuditEntry(action, VALID_DETAILS[action]).ok).toBe(true);
    }
    fc.assert(
      fc.property(fc.string(), (text) => {
        fc.pre(!(PRESET_AUDIT_ACTIONS as readonly string[]).includes(text));
        expect(readPresetAuditEntry(text, { presetId: PRESET_ID })).toEqual({
          ok: false,
          code: "UNKNOWN_ACTION",
        });
      }),
    );
  });
});

describe("readPresetAuditEntry against crafted details", () => {
  it.each([
    ["a trailing newline on a well-sized id", `${"P".repeat(21)}\n`],
    ["a newline in place of a last character", `${"P".repeat(20)}\n`],
    ["an id of lookalike letters", "Р".repeat(21)],
    ["an empty id", ""],
    ["an id boxed as an object", Object("P".repeat(21)) as unknown],
  ])("refuses a preset id with %s", (_name, presetId) => {
    for (const action of PRESET_AUDIT_ACTIONS) {
      expect(
        readPresetAuditEntry(action, { ...VALID_DETAILS[action], presetId }),
      ).toEqual({ ok: false, code: "INVALID_DETAIL" });
    }
  });

  it("reads only own keys: a polluted prototype, a symbol key and an own __proto__ add nothing and hide nothing", () => {
    const inherited = Object.create(null) as Record<string, unknown>;
    inherited["presetId"] = PRESET_ID;
    const detailWithOwnProto = JSON.parse(
      `{"presetId":"${PRESET_ID}","__proto__":{"presetId":"${"Q".repeat(21)}"}}`,
    ) as object;
    const withSymbol = { presetId: PRESET_ID, [Symbol("note")]: "x" };

    expect(readPresetAuditEntry("preset-hidden", inherited)).toMatchObject({
      ok: true,
    });
    expect(readPresetAuditEntry("preset-hidden", detailWithOwnProto)).toEqual({
      ok: false,
      code: "INVALID_DETAIL",
    });
    const reading = readPresetAuditEntry("preset-hidden", withSymbol);
    expect(reading.ok).toBe(true);
    expect(reading.ok && Reflect.ownKeys(reading.entry.detail)).toEqual([
      "presetId",
    ]);
  });

  it("neither copies nor aliases the caller's detail: a later write to it cannot change the entry read", () => {
    const detail = { presetId: PRESET_ID, from: 3, to: 1 };

    const reading = readPresetAuditEntry("preset-moved", detail);
    detail.to = 99;
    detail.presetId = "Q".repeat(21);

    expect(reading).toEqual({
      ok: true,
      entry: {
        action: "preset-moved",
        detail: { presetId: PRESET_ID, from: 3, to: 1 },
      },
    });
  });

  it.each([
    ["a move from the place it ends at", { from: 2, to: 2 }],
    ["the largest safe position", { from: Number.MAX_SAFE_INTEGER, to: 1 }],
  ])(
    "accepts %s, because the domain judges shape and the store judges the move",
    (_name, positions) => {
      expect(
        readPresetAuditEntry("preset-moved", {
          presetId: PRESET_ID,
          ...positions,
        }).ok,
      ).toBe(true);
    },
  );

  it.each([
    -0,
    0.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    1e21,
    "1",
    [1],
    null,
  ])("refuses %s as a position", (bad) => {
    expect(
      readPresetAuditEntry("preset-moved", {
        presetId: PRESET_ID,
        from: bad,
        to: 1,
      }).ok,
    ).toBe(false);
    expect(
      readPresetAuditEntry("preset-deleted", { presetId: PRESET_ID, from: bad })
        .ok,
    ).toBe(false);
  });
});
