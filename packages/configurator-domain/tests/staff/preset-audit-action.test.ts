import { describe, expect, it } from "vitest";

import {
  PRESET_AUDIT_ACTIONS,
  PRESET_AUDIT_ACTION_NAMES_DESIGN,
  isPresetAuditAction,
  isPresetAuditEntry,
  readPresetAuditEntry,
  type PresetAuditAction,
} from "../../src/staff/preset-audit-action.js";
import {
  STAFF_AUDIT_ACTIONS,
  auditActionNamesDesign,
  isStaffAuditAction,
  readStaffAuditEntry,
} from "../../src/staff/staff-audit-action.js";

const PRESET_ID = "P".repeat(21);
const STORED_ACTION_SHAPE = /^[a-z0-9-]{1,32}$/;

const VALID_DETAILS: Readonly<Record<PresetAuditAction, object>> = {
  "preset-hidden": { presetId: PRESET_ID },
  "preset-shown": { presetId: PRESET_ID },
  "preset-moved": { presetId: PRESET_ID, from: 3, to: 1 },
  "preset-edited": { presetId: PRESET_ID },
  "preset-deleted": { presetId: PRESET_ID, from: 2 },
  "preset-made-from-kitchen": { presetId: PRESET_ID },
};

describe("the preset audit actions", () => {
  it("are the six the staff screen writes, each in the shape the audit table stores", () => {
    expect(PRESET_AUDIT_ACTIONS).toEqual([
      "preset-hidden",
      "preset-shown",
      "preset-moved",
      "preset-edited",
      "preset-deleted",
      "preset-made-from-kitchen",
    ]);
    for (const action of PRESET_AUDIT_ACTIONS) {
      expect(action).toMatch(STORED_ACTION_SHAPE);
    }
  });

  it("follow the dashboard's actions in the staff audit list, each recognised by the staff reader", () => {
    expect(STAFF_AUDIT_ACTIONS.slice(-PRESET_AUDIT_ACTIONS.length)).toEqual(
      PRESET_AUDIT_ACTIONS,
    );
    for (const action of PRESET_AUDIT_ACTIONS) {
      expect(isStaffAuditAction(action)).toBe(true);
      expect(readStaffAuditEntry(action, VALID_DETAILS[action])).toEqual({
        ok: true,
        entry: { action, detail: VALID_DETAILS[action] },
      });
    }
  });

  it.each(PRESET_AUDIT_ACTIONS)(
    "%s read through the staff reader refuses a detail key outside its list (ADR 0173 F5)",
    (action) => {
      const detail = { ...VALID_DETAILS[action], note: "x" };

      expect(readStaffAuditEntry(action, detail)).toEqual({
        ok: false,
        code: "INVALID_DETAIL",
      });
    },
  );

  it("is classified for a design by the staff list's own record, equal to the preset module's", () => {
    for (const action of PRESET_AUDIT_ACTIONS) {
      expect(auditActionNamesDesign(action)).toBe(
        PRESET_AUDIT_ACTION_NAMES_DESIGN[action],
      );
    }
  });

  it("name a design for a preset made from a kitchen and for no other action", () => {
    const naming = PRESET_AUDIT_ACTIONS.filter(
      (action) => PRESET_AUDIT_ACTION_NAMES_DESIGN[action],
    );

    expect(naming).toEqual(["preset-made-from-kitchen"]);
  });

  it.each(PRESET_AUDIT_ACTIONS)(
    "reads %s with its own detail, frozen, and nothing else",
    (action) => {
      const reading = readPresetAuditEntry(action, VALID_DETAILS[action]);

      expect(reading).toEqual({
        ok: true,
        entry: { action, detail: VALID_DETAILS[action] },
      });
      if (reading.ok) expect(Object.isFrozen(reading.entry.detail)).toBe(true);
    },
  );

  it.each(PRESET_AUDIT_ACTIONS)(
    "refuses %s with a key outside its list, a missing key, a null detail and a detail that is not plain data",
    (action) => {
      const valid = VALID_DETAILS[action] as Record<string, unknown>;
      const [firstKey = ""] = Object.keys(valid);
      const withoutFirstKey = Object.fromEntries(
        Object.entries(valid).filter(([key]) => key !== firstKey),
      );

      for (const detail of [
        { ...valid, note: "x" },
        withoutFirstKey,
        null,
        undefined,
        [valid],
        Object.create(valid) as object,
      ]) {
        expect(readPresetAuditEntry(action, detail)).toEqual({
          ok: false,
          code: "INVALID_DETAIL",
        });
      }
    },
  );

  it.each([
    ["an id of another length", "short"],
    ["an id with a character outside the id alphabet", `${"P".repeat(20)}!`],
    ["a number", 7],
    ["a missing value", undefined],
  ])("refuses a preset id that is %s", (_name, presetId) => {
    expect(readPresetAuditEntry("preset-hidden", { presetId })).toMatchObject({
      ok: false,
      code: "INVALID_DETAIL",
    });
  });

  it.each([
    ["zero", 0],
    ["a fraction", 1.5],
    ["negative", -1],
    ["not a number", "2"],
    ["past the safe integers", Number.MAX_SAFE_INTEGER + 1],
  ])(
    "refuses a position that is %s, in a move and in a delete",
    (_name, bad) => {
      expect(
        readPresetAuditEntry("preset-moved", {
          presetId: PRESET_ID,
          from: bad,
          to: 1,
        }),
      ).toMatchObject({ ok: false, code: "INVALID_DETAIL" });
      expect(
        readPresetAuditEntry("preset-moved", {
          presetId: PRESET_ID,
          from: 1,
          to: bad,
        }),
      ).toMatchObject({ ok: false, code: "INVALID_DETAIL" });
      expect(
        readPresetAuditEntry("preset-deleted", {
          presetId: PRESET_ID,
          from: bad,
        }),
      ).toMatchObject({ ok: false, code: "INVALID_DETAIL" });
    },
  );

  it.each(["kitchen-opened", "price-published", "", 7, null])(
    "refuses %s, which is no preset action",
    (action) => {
      expect(isPresetAuditAction(action)).toBe(false);
      expect(readPresetAuditEntry(action, { presetId: PRESET_ID })).toEqual({
        ok: false,
        code: "UNKNOWN_ACTION",
      });
    },
  );
});

describe("the test for a preset entry", () => {
  it.each(PRESET_AUDIT_ACTIONS)("holds for the entry of %s", (action) => {
    expect(isPresetAuditEntry({ action, detail: VALID_DETAILS[action] })).toBe(
      true,
    );
  });

  it.each([
    ["a kitchen action", { action: "kitchen-opened", detail: null }],
    ["a dashboard action", { action: "kitchen-seen", detail: {} }],
  ])("does not hold for the entry of %s", (_label, entry) => {
    expect(isPresetAuditEntry(entry)).toBe(false);
  });
});
