// M14 W4: the three audit actions of the translations panel and their closed details (ADR 0188 R7). A detail holds a language,
// a kind and a catalogue key by id, or two version numbers: no text of an edit has a field to be written into.
import { describe, expect, it } from "vitest";

import {
  DASHBOARD_AUDIT_ACTIONS,
  TRANSLATION_AUDIT_LOCALES,
  TRANSLATION_DRAFT_CHANGE_KINDS,
  dashboardAuditActionNamesDesign,
  isDashboardAuditAction,
  readDashboardAuditEntry,
} from "../../src/staff/dashboard-audit-action.js";
import { readStaffAuditEntry } from "../../src/staff/staff-audit-action.js";

const DRAFT_CHANGED = "translation-draft-changed";
const PUBLISHED = "translation-published";
const RESTORED = "translation-restored-to-draft";

const VALID_DRAFT_CHANGED = { locale: "ro", kind: "set", key: "room.title" };

function refusalOf(action: unknown, detail: unknown) {
  const reading = readDashboardAuditEntry(action, detail);
  return reading.ok ? "accepted" : reading.code;
}

describe("the translation audit actions are dashboard actions", () => {
  it.each([DRAFT_CHANGED, PUBLISHED, RESTORED])(
    "%s is recognised and names no design",
    (action) => {
      expect(isDashboardAuditAction(action)).toBe(true);
      expect(DASHBOARD_AUDIT_ACTIONS).toContain(action);
      if (!isDashboardAuditAction(action)) throw new Error("not recognised");
      expect(dashboardAuditActionNamesDesign(action)).toBe(false);
    },
  );

  it("are read by the staff reader as this reader reads them", () => {
    const details = [
      [DRAFT_CHANGED, VALID_DRAFT_CHANGED],
      [PUBLISHED, { sequenceNumber: 2, changeCount: 3 }],
      [RESTORED, { fromSequenceNumber: 1 }],
    ] as const;
    for (const [action, detail] of details) {
      expect(readStaffAuditEntry(action, detail)).toEqual(
        readDashboardAuditEntry(action, detail),
      );
      expect(readDashboardAuditEntry(action, detail).ok).toBe(true);
    }
  });
});

describe("translation-draft-changed", () => {
  it("names the two languages and the four kinds, and no other", () => {
    expect([...TRANSLATION_AUDIT_LOCALES]).toEqual(["ro", "ru"]);
    expect([...TRANSLATION_DRAFT_CHANGE_KINDS]).toEqual([
      "set",
      "reset",
      "keep",
      "confirm",
    ]);
  });

  it.each(
    TRANSLATION_AUDIT_LOCALES.flatMap((locale) =>
      TRANSLATION_DRAFT_CHANGE_KINDS.map((kind) => ({ locale, kind })),
    ),
  )(
    "accepts $kind of $locale and keeps exactly the three members",
    (change) => {
      const reading = readDashboardAuditEntry(DRAFT_CHANGED, {
        ...change,
        key: "room.title",
      });

      expect(reading).toEqual({
        ok: true,
        entry: {
          action: DRAFT_CHANGED,
          detail: { ...change, key: "room.title" },
        },
      });
    },
  );

  it.each([
    ["a language outside the two", { ...VALID_DRAFT_CHANGED, locale: "en" }],
    ["an empty language", { ...VALID_DRAFT_CHANGED, locale: "" }],
    ["a kind outside the four", { ...VALID_DRAFT_CHANGED, kind: "delete" }],
    ["a missing key", { locale: "ro", kind: "set" }],
    ["a key that is a number", { ...VALID_DRAFT_CHANGED, key: 5 }],
    ["an empty key", { ...VALID_DRAFT_CHANGED, key: "" }],
    [
      "a key that is a sentence",
      { ...VALID_DRAFT_CHANGED, key: "Camera noua pentru tine" },
    ],
    [
      "a key longer than 64 characters",
      { ...VALID_DRAFT_CHANGED, key: `a${"b".repeat(64)}` },
    ],
    ["a key starting with a dot", { ...VALID_DRAFT_CHANGED, key: ".room" }],
    [
      "the text of the edit as a member",
      { ...VALID_DRAFT_CHANGED, text: "Camera noua" },
    ],
    [
      "the previous text as a member",
      { ...VALID_DRAFT_CHANGED, before: "Camera" },
    ],
    ["a list", [VALID_DRAFT_CHANGED]],
    ["nothing", undefined],
    ["null", null],
  ])("refuses %s", (_what, detail) => {
    expect(refusalOf(DRAFT_CHANGED, detail)).toBe("INVALID_DETAIL");
  });

  it("reads a member by its own name only: an inherited one is not a detail", () => {
    const inherited = Object.create({
      locale: "ro",
      kind: "set",
      key: "room.title",
    }) as object;

    expect(refusalOf(DRAFT_CHANGED, inherited)).toBe("INVALID_DETAIL");
  });

  it("returns a frozen detail of its own, not the object it was handed", () => {
    const given = { ...VALID_DRAFT_CHANGED };
    const reading = readDashboardAuditEntry(DRAFT_CHANGED, given);

    if (!reading.ok) throw new Error("refused");
    expect(Object.isFrozen(reading.entry.detail)).toBe(true);
    expect(reading.entry.detail).not.toBe(given);
  });
});

describe("translation-published", () => {
  it.each([
    [{ sequenceNumber: 2, changeCount: 1 }],
    [{ sequenceNumber: 2, changeCount: 0 }],
    [{ sequenceNumber: Number.MAX_SAFE_INTEGER, changeCount: 4_000 }],
  ])("accepts %j", (detail) => {
    expect(refusalOf(PUBLISHED, detail)).toBe("accepted");
  });

  it.each([
    ["version 0", { sequenceNumber: 0, changeCount: 1 }],
    ["a negative version", { sequenceNumber: -2, changeCount: 1 }],
    ["a fractional version", { sequenceNumber: 2.5, changeCount: 1 }],
    ["a version that is a string", { sequenceNumber: "2", changeCount: 1 }],
    [
      "a version past the safe integers",
      { sequenceNumber: 2 ** 53, changeCount: 1 },
    ],
    ["a negative count", { sequenceNumber: 2, changeCount: -1 }],
    ["a fractional count", { sequenceNumber: 2, changeCount: 0.5 }],
    [
      "a count that is not a number",
      { sequenceNumber: 2, changeCount: Number.NaN },
    ],
    ["a missing count", { sequenceNumber: 2 }],
    ["a missing version", { changeCount: 1 }],
    [
      "a member of the draft",
      { sequenceNumber: 2, changeCount: 1, key: "room.title" },
    ],
    ["a text", { sequenceNumber: 2, changeCount: 1, text: "Camera" }],
  ])("refuses %s", (_what, detail) => {
    expect(refusalOf(PUBLISHED, detail)).toBe("INVALID_DETAIL");
  });
});

describe("translation-restored-to-draft", () => {
  it("accepts the number of the version put back", () => {
    expect(
      readDashboardAuditEntry(RESTORED, { fromSequenceNumber: 1 }),
    ).toEqual({
      ok: true,
      entry: { action: RESTORED, detail: { fromSequenceNumber: 1 } },
    });
  });

  it.each([
    ["version 0", { fromSequenceNumber: 0 }],
    ["a negative version", { fromSequenceNumber: -1 }],
    ["a fractional version", { fromSequenceNumber: 1.5 }],
    ["a version that is a string", { fromSequenceNumber: "1" }],
    ["a missing version", {}],
    [
      "the version's id as a member",
      { fromSequenceNumber: 1, versionId: "V".repeat(21) },
    ],
    ["the changes it put back", { fromSequenceNumber: 1, changeCount: 3 }],
  ])("refuses %s", (_what, detail) => {
    expect(refusalOf(RESTORED, detail)).toBe("INVALID_DETAIL");
  });
});
