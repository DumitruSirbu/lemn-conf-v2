// The preset actions in the staff audit list. A stored detail is untrusted data, so the reading of it never throws and
// accepts exactly the shapes the contract names (ADR 0173 F5), over an input space and not only over the examples a
// person thought of; the actions listed before them keep their readers and their classification.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  PRESET_AUDIT_ACTIONS,
  isPresetAuditAction,
  type PresetAuditAction,
} from "../../src/staff/preset-audit-action.js";
import {
  STAFF_AUDIT_ACTIONS,
  STAFF_AUDIT_ACTION_NAMES_DESIGN,
  auditActionAcceptsDesignId,
  auditActionNamesDesign,
  isStaffAuditAction,
  readStaffAuditEntry,
} from "../../src/staff/staff-audit-action.js";

const PRESET_ID = "P".repeat(21);
const ID_SHAPE = /^[A-Za-z0-9_-]{21}$/;

const KEYS_OF: Readonly<Record<PresetAuditAction, readonly string[]>> = {
  "preset-hidden": ["presetId"],
  "preset-shown": ["presetId"],
  "preset-moved": ["presetId", "from", "to"],
  "preset-edited": ["presetId"],
  "preset-deleted": ["presetId", "from"],
  "preset-made-from-kitchen": ["presetId"],
};

const ACTIONS_BEFORE_THE_PRESETS = STAFF_AUDIT_ACTIONS.filter(
  (action) => !isPresetAuditAction(action),
);

function isPositionHeld(value: unknown): boolean {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

/** The contract, written independently of the reader: what a detail of this action must be to be accepted. */
function isAcceptedByContract(
  action: PresetAuditAction,
  detail: unknown,
): boolean {
  if (typeof detail !== "object" || detail === null) return false;
  const prototype: unknown = Object.getPrototypeOf(detail);
  if (prototype !== Object.prototype && prototype !== null) return false;
  const record = detail as Record<string, unknown>;
  const allowed = KEYS_OF[action];
  if (Object.keys(record).some((key) => !allowed.includes(key))) return false;
  return allowed.every((key) => {
    if (!Object.hasOwn(record, key)) return false;
    const value = record[key];
    return key === "presetId"
      ? typeof value === "string" && ID_SHAPE.test(value)
      : isPositionHeld(value);
  });
}

const LOOKALIKE_IDS = [
  `${"P".repeat(20)}\n`,
  `\n${"P".repeat(20)}`,
  `${"P".repeat(20)}А`,
  `${"P".repeat(20)} `,
  ` ${"P".repeat(20)}`,
  `${"P".repeat(20)}\u0000`,
  "P".repeat(20),
  "P".repeat(22),
  "",
  `${"P".repeat(10)}\u{1F600}${"P".repeat(9)}`,
  `${"P".repeat(21)}\n${"P".repeat(21)}`,
];

const arbitraryPresetId = fc.oneof(
  fc.constant(PRESET_ID),
  fc.stringMatching(ID_SHAPE),
  fc.constantFrom(...LOOKALIKE_IDS),
  fc.string({ maxLength: 30 }),
  fc.integer(),
  fc.constant(null),
  fc.constant(undefined),
  fc.constant(["P".repeat(21)]),
  fc.constant({ toString: () => PRESET_ID }),
  fc.constant(Object("P".repeat(21))),
  fc.constant(Object.create(null) as object),
);

const arbitraryPosition = fc.oneof(
  fc.integer({ min: 1, max: 100_000 }),
  fc.constantFrom(
    0,
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.MAX_SAFE_INTEGER,
    Number.MAX_SAFE_INTEGER + 1,
    2 ** 53 + 2,
    1e308,
    Number.MIN_VALUE,
    -0,
  ),
  fc.constantFrom("1", "", "0x1", " 1", true, false, null, undefined, [1], {
    valueOf: () => 1,
  }),
  fc.double(),
);

const arbitraryExtraKey = fc.constantFrom(
  "note",
  "name",
  "typedName",
  "designId",
  "kitchenId",
  "position",
  "__proto__",
  "constructor",
  "prototype",
  "toString",
  "hasOwnProperty",
  "presetid",
  "PresetId",
  "presetId ",
  "",
);

/** A detail built key by key, so a key like `__proto__` is an own property exactly as `JSON.parse` makes it. */
const arbitraryDetail = fc
  .record({
    presetId: fc.option(arbitraryPresetId, { nil: undefined }),
    from: fc.option(arbitraryPosition, { nil: undefined }),
    to: fc.option(arbitraryPosition, { nil: undefined }),
    extras: fc.array(fc.tuple(arbitraryExtraKey, fc.jsonValue()), {
      maxLength: 2,
    }),
    isBare: fc.boolean(),
  })
  .map(({ presetId, from, to, extras, isBare }) => {
    const entries: [string, unknown][] = [];
    if (presetId !== undefined) entries.push(["presetId", presetId]);
    if (from !== undefined) entries.push(["from", from]);
    if (to !== undefined) entries.push(["to", to]);
    entries.push(...extras);
    const record = Object.fromEntries(entries) as object;
    return isBare
      ? Object.assign(Object.create(null) as object, record)
      : record;
  });

/**
 * A detail of this action that the contract accepts, whatever the draw: its own keys, in any order, an id of the
 * right shape and positive safe-integer positions, on a plain or a prototype-less object. The properties over
 * accepted details draw from it so that every action is checked on every run, not on the few draws of
 * `arbitraryDetail` that happen to be accepted (ADR 0152 decision 1.5, a floor per arm).
 */
function arbitraryAcceptedDetail(action: PresetAuditAction) {
  const keys = KEYS_OF[action];
  return fc
    .record({
      presetId: fc.oneof(fc.constant(PRESET_ID), fc.stringMatching(ID_SHAPE)),
      position: fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
      order: fc.shuffledSubarray([...keys], {
        minLength: keys.length,
        maxLength: keys.length,
      }),
      isBare: fc.boolean(),
    })
    .map(({ presetId, position, order, isBare }) => {
      const record = Object.fromEntries(
        order.map((key) => [key, key === "presetId" ? presetId : position]),
      );
      return isBare
        ? Object.assign(Object.create(null) as object, record)
        : record;
    });
}

const arbitraryNonObject = fc.oneof(
  fc.constant(null),
  fc.constant(undefined),
  fc.string(),
  fc.integer(),
  fc.boolean(),
  fc.array(fc.jsonValue(), { maxLength: 3 }),
  fc.constant(new Map([["presetId", PRESET_ID]])),
  fc.constant(new Date(0)),
  fc.constant(() => ({ presetId: PRESET_ID })),
  fc.constant(Symbol("detail")),
);

describe("a stored preset detail, read for each of the six actions", () => {
  it.each(PRESET_AUDIT_ACTIONS)(
    "%s is accepted exactly when the contract accepts it, and never throws",
    (action) => {
      fc.assert(
        fc.property(arbitraryDetail, (detail) => {
          const reading = readStaffAuditEntry(action, detail);

          expect(reading.ok).toBe(isAcceptedByContract(action, detail));
        }),
        { numRuns: 1500 },
      );
    },
  );

  it.each(PRESET_AUDIT_ACTIONS)(
    "%s given anything that is not a plain object is refused as INVALID_DETAIL, never thrown on",
    (action) => {
      fc.assert(
        fc.property(arbitraryNonObject, (detail) => {
          expect(readStaffAuditEntry(action, detail)).toEqual({
            ok: false,
            code: "INVALID_DETAIL",
          });
        }),
      );
    },
  );

  it.each(PRESET_AUDIT_ACTIONS)(
    "%s keeps of an accepted detail its own keys and nothing else, and what it keeps is frozen",
    (action) => {
      fc.assert(
        fc.property(arbitraryAcceptedDetail(action), (detail) => {
          expect(isAcceptedByContract(action, detail)).toBe(true);
          const reading = readStaffAuditEntry(action, detail);
          if (!reading.ok) {
            expect.unreachable("an accepted detail was refused");
          }

          const kept = reading.entry.detail as object;
          expect(Object.keys(kept).sort()).toEqual([...KEYS_OF[action]].sort());
          expect(Object.isFrozen(kept)).toBe(true);
          expect(reading.entry.action).toBe(action);
        }),
        { numRuns: 800 },
      );
    },
  );

  it.each(PRESET_AUDIT_ACTIONS)(
    "%s reading its own output again gives the same entry (the write path reads what the read path returns)",
    (action) => {
      fc.assert(
        fc.property(arbitraryAcceptedDetail(action), (detail) => {
          const first = readStaffAuditEntry(action, detail);
          if (!first.ok) {
            expect.unreachable("an accepted detail was refused");
          }

          expect(readStaffAuditEntry(action, first.entry.detail)).toEqual(
            first,
          );
        }),
        { numRuns: 500 },
      );
    },
  );

  it.each(LOOKALIKE_IDS)(
    "refuses the lookalike id %j for every preset action",
    (presetId) => {
      for (const action of PRESET_AUDIT_ACTIONS) {
        const detail = { presetId, from: 1, to: 2 };
        const named = Object.fromEntries(
          KEYS_OF[action].map((key) => [
            key,
            detail[key as keyof typeof detail],
          ]),
        );

        expect(readStaffAuditEntry(action, named).ok).toBe(
          ID_SHAPE.test(presetId),
        );
      }
    },
  );

  it.each(PRESET_AUDIT_ACTIONS)(
    "refuses %s for a key that JSON.parse makes an own property of the stored detail, __proto__ included",
    (action) => {
      const valid = Object.fromEntries(
        KEYS_OF[action].map((key) => [key, key === "presetId" ? PRESET_ID : 1]),
      );
      for (const extra of ["__proto__", "constructor", "toString"]) {
        const validText = JSON.stringify(valid).slice(0, -1);
        const stored: unknown = JSON.parse(
          `${validText},"${extra}":{"presetId":"${PRESET_ID}"}}`,
        );

        expect(Object.keys(stored as object)).toContain(extra);
        expect(readStaffAuditEntry(action, stored)).toEqual({
          ok: false,
          code: "INVALID_DETAIL",
        });
      }
    },
  );

  it.each(PRESET_AUDIT_ACTIONS)(
    "does not read %s's keys from the prototype chain of Object.prototype",
    (action) => {
      const polluted = KEYS_OF[action].filter((key) => key !== "presetId");
      const holder = Object.prototype as Record<string, unknown>;
      try {
        holder["presetId"] = PRESET_ID;
        for (const key of polluted) holder[key] = 1;

        expect(readStaffAuditEntry(action, {})).toEqual({
          ok: false,
          code: "INVALID_DETAIL",
        });
      } finally {
        Reflect.deleteProperty(holder, "presetId");
        for (const key of polluted) Reflect.deleteProperty(holder, key);
      }
    },
  );

  it("accepts the largest positions a stored number can be, and refuses the first beyond", () => {
    const edge = Number.MAX_SAFE_INTEGER;

    expect(
      readStaffAuditEntry("preset-moved", {
        presetId: PRESET_ID,
        from: edge,
        to: edge,
      }).ok,
    ).toBe(true);
    expect(
      readStaffAuditEntry("preset-deleted", {
        presetId: PRESET_ID,
        from: edge + 1,
      }).ok,
    ).toBe(false);
    expect(
      readStaffAuditEntry("preset-moved", {
        presetId: PRESET_ID,
        from: 1,
        to: edge + 1,
      }).ok,
    ).toBe(false);
  });

  it("treats a move's two positions independently: each missing, either zero, and a delete's lone position", () => {
    expect(
      readStaffAuditEntry("preset-moved", { presetId: PRESET_ID, from: 1 }).ok,
    ).toBe(false);
    expect(
      readStaffAuditEntry("preset-moved", { presetId: PRESET_ID, to: 1 }).ok,
    ).toBe(false);
    expect(
      readStaffAuditEntry("preset-deleted", { presetId: PRESET_ID }).ok,
    ).toBe(false);
    expect(
      readStaffAuditEntry("preset-deleted", {
        presetId: PRESET_ID,
        from: 1,
        to: 1,
      }).ok,
    ).toBe(false);
    expect(
      readStaffAuditEntry("preset-hidden", { presetId: PRESET_ID, from: 1 }).ok,
    ).toBe(false);
  });
});

describe("a preset action's detail under another action's reader", () => {
  it.each(ACTIONS_BEFORE_THE_PRESETS)(
    "is refused by %s, and its own detail is not accepted by a preset action",
    (action) => {
      expect(readStaffAuditEntry(action, { presetId: PRESET_ID }).ok).toBe(
        false,
      );
    },
  );

  it.each(PRESET_AUDIT_ACTIONS)(
    "%s with no detail at all is refused (a preset action always names its preset)",
    (action) => {
      expect(readStaffAuditEntry(action, null)).toEqual({
        ok: false,
        code: "INVALID_DETAIL",
      });
    },
  );
});

describe("the staff audit list with the presets in it", () => {
  it("is frozen, so no caller can add an action at run time", () => {
    expect(Object.isFrozen(STAFF_AUDIT_ACTIONS)).toBe(true);
  });

  it("classifies every listed action for a design, and only the preset made from a kitchen among the presets", () => {
    expect(Object.keys(STAFF_AUDIT_ACTION_NAMES_DESIGN).sort()).toEqual(
      [...STAFF_AUDIT_ACTIONS].sort(),
    );
    expect(
      PRESET_AUDIT_ACTIONS.filter((action) => auditActionNamesDesign(action)),
    ).toEqual(["preset-made-from-kitchen"]);
  });

  it.each(PRESET_AUDIT_ACTIONS)(
    "%s accepts a design id exactly when it names one",
    (action) => {
      const names = action === "preset-made-from-kitchen";

      expect(auditActionAcceptsDesignId(action, "D".repeat(21))).toBe(names);
      expect(auditActionAcceptsDesignId(action, null)).toBe(!names);
    },
  );

  it("recognises a preset action by its exact spelling only", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...PRESET_AUDIT_ACTIONS),
        fc.constantFrom(
          (value: string) => value.toUpperCase(),
          (value: string) => ` ${value}`,
          (value: string) => `${value} `,
          (value: string) => value.replace("-", "_"),
          (value: string) => `${value}\n`,
          (value: string) => value.slice(0, -1),
          (value: string) => `${value}s`,
        ),
        (action, corrupt) => {
          const corrupted = corrupt(action);

          expect(isStaffAuditAction(corrupted)).toBe(false);
          expect(
            readStaffAuditEntry(corrupted, { presetId: PRESET_ID }),
          ).toEqual({
            ok: false,
            code: "UNKNOWN_ACTION",
          });
        },
      ),
    );
  });

  it("keeps the readers of the actions before the presets, for one detail each (regression)", () => {
    expect(readStaffAuditEntry("kitchen-opened", null).ok).toBe(true);
    expect(
      readStaffAuditEntry("status-changed", { from: "new", to: "closed" }).ok,
    ).toBe(true);
    expect(readStaffAuditEntry("kitchen-seen", {}).ok).toBe(true);
    expect(
      readStaffAuditEntry("price-catalogue-viewed", { section: "history" }).ok,
    ).toBe(true);
    expect(
      readStaffAuditEntry("kitchen-opened", { presetId: PRESET_ID }),
    ).toEqual({
      ok: false,
      code: "INVALID_DETAIL",
    });
  });
});
