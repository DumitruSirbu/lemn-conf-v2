// A preset row leaves the server with the preset's name or the facts of its generated name, or a gone marker, and
// nothing else a preset holds (ADR 0186 d5, ADR 0173 F5; W2d), and the page reads whatever arrives for one the same way.
// What is attacked: that the wire does not depend on the preset's id or the row's positions at all (invariance, over
// arbitrary rows), that a hostile body cannot make the reader carry a detail across, that the filter and the catalogues
// know every listed action, and that the other rows are told as they were.
import { fc } from "@fast-check/vitest";
import {
  PRESET_AUDIT_ACTIONS,
  STAFF_AUDIT_ACTIONS,
  readStaffAuditEntry,
} from "@lemnaria/configurator-domain";
import type { PresetAuditAction } from "@lemnaria/configurator-domain";
import type { StaffAuditPage, StaffAuditPageRow } from "@lemnaria/persistence";
import { describe, expect, it } from "vitest";

import { resolveStaffAuditCopy } from "@/i18n/content";
import type { ContentTranslator } from "@/i18n/content";
import { readStaffAuditQuery } from "@/lib/server/staff/staff-audit-query";
import { staffAuditPageResponse } from "@/lib/server/staff/staff-responses";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";
import { staffAuditPageFrom } from "@/staff/staff-audit-wire-reading";

import {
  AUDITED_PRESET_ID,
  presetAuditDetailOf,
} from "../../../support/preset-audit-details";

type StaffAuditPresetRef = NonNullable<StaffAuditPageRow["preset"]>;

const ID_ALPHABET = /^[A-Za-z0-9_-]{21}$/;
const ACTOR_ID = "A".repeat(21);

function presetRowOf(
  action: PresetAuditAction,
  detail: Record<string, unknown>,
  preset: StaffAuditPresetRef | null,
  design: StaffAuditPageRow["design"] = null,
): StaffAuditPageRow {
  const reading = readStaffAuditEntry(action, detail);
  if (!reading.ok) throw new Error(`${action} was refused`);
  return {
    id: "row-0",
    occurredAt: new Date("2026-11-15T09:00:00.000Z"),
    actor: { id: ACTOR_ID, email: "ana@example.test", name: null },
    subject: null,
    design,
    preset,
    reading: { kind: "recognised", entry: reading.entry },
  };
}

function pageOf(...events: StaffAuditPageRow[]): StaffAuditPage {
  return { total: events.length, page: 1, pageSize: 25, events };
}

async function bodyTextOf(page: StaffAuditPage): Promise<string> {
  return staffAuditPageResponse(page).text();
}

const arbitraryPresetId = fc.stringMatching(ID_ALPHABET);
const arbitraryPosition = fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER });
const arbitraryPresetRef = fc.oneof(
  fc.constant(null),
  fc.record({
    id: arbitraryPresetId,
    name: fc.option(fc.string({ minLength: 1, maxLength: 80 }), { nil: null }),
    nameFacts: fc.constant(null),
  }),
  fc.record({
    id: arbitraryPresetId,
    name: fc.constant(null),
    nameFacts: fc.record({
      shape: fc.constantFrom("linear" as const, "L" as const, "U" as const),
      wallsMm: fc.array(fc.integer({ min: 1, max: 99_999 }), {
        minLength: 1,
        maxLength: 3,
      }),
      finish: fc.constant(undefined),
    }),
  }),
);

describe("the audit answer for a preset row does not depend on the preset's id or the row's positions", () => {
  it.each(PRESET_AUDIT_ACTIONS)(
    "is, for %s, the same text whatever the preset's id and positions are (invariance)",
    async (action) => {
      await fc.assert(
        fc.asyncProperty(
          arbitraryPresetId,
          arbitraryPosition,
          arbitraryPosition,
          arbitraryPresetRef,
          async (presetId, from, to, preset) => {
            const textFor = (
              id: string,
              positions: { from: number; to: number },
            ) =>
              bodyTextOf(
                pageOf(
                  presetRowOf(
                    action,
                    presetAuditDetailOf(action, id, positions),
                    preset === null ? null : { ...preset, id },
                  ),
                ),
              );

            const baseline = await textFor(AUDITED_PRESET_ID, {
              from: 7,
              to: 9,
            });

            expect(await textFor(presetId, { from, to })).toBe(baseline);
            expect(baseline).not.toContain(presetId);
            expect(baseline).not.toContain("presetId");
          },
        ),
        { numRuns: 300 },
      );
    },
  );

  it("keeps the kitchen a preset was made from on the row, and the actor, as it does for any row", async () => {
    const kitchenId = "K".repeat(21);
    const row = presetRowOf(
      "preset-made-from-kitchen",
      { presetId: AUDITED_PRESET_ID },
      { id: AUDITED_PRESET_ID, name: "Typed name E", nameFacts: null },
      {
        id: kitchenId,
        name: "Casa Ana",
        client: {
          id: "C".repeat(21),
          email: "client@example.test",
          name: null,
        },
      },
    );

    const body = JSON.parse(await bodyTextOf(pageOf(row))) as {
      events: { kitchen: unknown; actor: unknown; entry: unknown }[];
    };

    expect(body.events[0]?.kitchen).toEqual({
      id: kitchenId,
      name: "Casa Ana",
    });
    expect(body.events[0]?.entry).toEqual({
      kind: "recognised",
      action: "preset-made-from-kitchen",
      detail: null,
      preset: { kind: "named", name: "Typed name E" },
    });
    expect(await bodyTextOf(pageOf(row))).not.toContain(AUDITED_PRESET_ID);
  });

  it("keeps a page of preset rows and older rows whole: every row served, in order, the older ones as they were", async () => {
    const preset = { id: AUDITED_PRESET_ID, name: null, nameFacts: null };
    const older: StaffAuditPageRow = {
      ...presetRowOf("preset-hidden", { presetId: AUDITED_PRESET_ID }, null),
      id: "row-older",
      reading: {
        kind: "recognised",
        entry: { action: "kitchen-opened", detail: null },
      },
    };
    const events = [
      {
        ...presetRowOf(
          "preset-hidden",
          { presetId: AUDITED_PRESET_ID },
          preset,
        ),
        id: "row-1",
      },
      older,
      {
        ...presetRowOf(
          "preset-deleted",
          { presetId: AUDITED_PRESET_ID, from: 4 },
          preset,
        ),
        id: "row-3",
      },
    ];

    const body = JSON.parse(await bodyTextOf(pageOf(...events))) as {
      events: { id: string; entry: unknown }[];
    };

    expect(body.events.map(({ id, entry }) => [id, entry])).toEqual([
      [
        "row-1",
        {
          kind: "recognised",
          action: "preset-hidden",
          detail: null,
          preset: { kind: "gone" },
        },
      ],
      [
        "row-older",
        { kind: "recognised", action: "kitchen-opened", detail: null },
      ],
      [
        "row-3",
        {
          kind: "recognised",
          action: "preset-deleted",
          detail: null,
          preset: { kind: "gone" },
        },
      ],
    ]);
  });
});

describe("the page's reading of an entry that names a preset action", () => {
  const HOSTILE_MARKER = "HOSTILE-DETAIL-MARKER-55d";

  function wireBodyWith(entry: unknown): unknown {
    return {
      total: 1,
      page: 1,
      pageSize: 25,
      events: [
        {
          id: "row-0",
          occurredAt: "2026-11-15T09:00:00.000Z",
          entry,
          actor: { id: ACTOR_ID, email: null },
          subject: null,
          kitchen: null,
        },
      ],
    };
  }

  it.each(PRESET_AUDIT_ACTIONS)(
    "tells %s as unrecognised, with its code and nothing else, whatever kind, detail and extra members the body gives it",
    (action) => {
      fc.assert(
        fc.property(
          fc.constantFrom("recognised", "unrecognised"),
          fc.oneof(
            fc.jsonValue(),
            fc
              .tuple(arbitraryPresetId, arbitraryPosition, arbitraryPosition)
              .map(([presetId, from, to]) =>
                presetAuditDetailOf(action, presetId, { from, to }),
              ),
          ),
          fc.dictionary(
            fc.constantFrom("presetId", "name", "from", "to", "detail", "note"),
            fc.jsonValue(),
            { maxKeys: 4 },
          ),
          (kind, detail, extras) => {
            const entry = { ...extras, kind, action, detail };

            const [event] =
              staffAuditPageFrom(wireBodyWith(entry))?.events ?? [];

            expect(event?.entry).toEqual({ kind: "unrecognised", action });
            expect(Object.keys(event?.entry ?? {}).sort()).toEqual([
              "action",
              "kind",
            ]);
          },
        ),
        { numRuns: 300 },
      );
    },
  );

  it.each(PRESET_AUDIT_ACTIONS)(
    "tells %s with a __proto__ member in its detail, as JSON.parse makes it, as unrecognised and carries none of it",
    (action) => {
      const text = `{"kind":"recognised","action":"${action}","detail":{"presetId":"${AUDITED_PRESET_ID}","__proto__":{"note":"${HOSTILE_MARKER}"}},"__proto__":{"kind":"recognised"}}`;

      const page = staffAuditPageFrom(wireBodyWith(JSON.parse(text)));

      expect(page?.events[0]?.entry).toEqual({ kind: "unrecognised", action });
      expect(JSON.stringify(page)).not.toContain(HOSTILE_MARKER);
      expect(JSON.stringify(page)).not.toContain(AUDITED_PRESET_ID);
    },
  );

  it("does not let a preset action named under a kind it does not know through as a row", () => {
    for (const kind of ["Recognised", "preset", "", null, 3, undefined]) {
      const page = staffAuditPageFrom(
        wireBodyWith({
          kind,
          action: "preset-hidden",
          detail: { presetId: AUDITED_PRESET_ID },
        }),
      );

      expect(page).toBeUndefined();
    }
  });

  it("tells a recognised row of an older action as it was, detail and all (regression)", () => {
    const page = staffAuditPageFrom(
      wireBodyWith({
        kind: "recognised",
        action: "status-changed",
        detail: { from: "new", to: "closed" },
      }),
    );

    expect(page?.events[0]?.entry).toEqual({
      kind: "recognised",
      action: "status-changed",
      detail: { from: "new", to: "closed" },
    });
  });
});

describe("the filter and the words for every listed action", () => {
  it.each(PRESET_AUDIT_ACTIONS)(
    "reads action=%s as the filter and not as an issue",
    (action) => {
      const reading = readStaffAuditQuery(new URLSearchParams({ action }));

      expect(reading).toMatchObject({ ok: true, request: { action } });
    },
  );

  it.each([
    "Preset-Hidden",
    "preset-hidden ",
    "preset_hidden",
    "preset-hide",
    "preset-",
    "preset",
    "presets-hidden",
    "preset-hidden,preset-shown",
    "preset-hidden%00",
    "__proto__",
  ])(
    "refuses action=%j as an unknown value, so no text reaches the store's filter",
    (action) => {
      const reading = readStaffAuditQuery(new URLSearchParams({ action }));

      expect(reading).toEqual({
        ok: false,
        issues: [{ field: "action", code: "UNKNOWN_VALUE" }],
      });
    },
  );

  it("offers every listed action a label, through the closed map the page asks", () => {
    const catalogue = roMessages as unknown as {
      staffAudit: Record<string, string>;
    };
    const translate = ((key: string) =>
      key
        .split(".")
        .reduce<unknown>(
          (node, part) => (node as Record<string, unknown>)[part],
          roMessages,
        )) as unknown as ContentTranslator;

    const { actionLabels } = resolveStaffAuditCopy(translate);

    expect([...actionLabels.keys()]).toEqual([...STAFF_AUDIT_ACTIONS]);
    expect(Object.keys(catalogue.staffAudit)).toContain("actionPresetHidden");
  });
});

const LOCALES = [
  ["ro", roMessages],
  ["ru", ruMessages],
] as const;

describe.each(LOCALES)(
  "the words for the audit actions in %s",
  (locale, messages) => {
    const audit = (
      messages as unknown as { staffAudit: Record<string, string> }
    ).staffAudit;
    const keyOf = (action: string) =>
      `action${action
        .split("-")
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join("")}`;

    it("holds, for each listed action, the words under the key its own code spells, once, apart from every other", () => {
      const labels = STAFF_AUDIT_ACTIONS.map((action) => audit[keyOf(action)]);

      expect(
        labels.every(
          (label) => typeof label === "string" && label.trim() !== "",
        ),
      ).toBe(true);
      expect(new Set(labels).size).toBe(STAFF_AUDIT_ACTIONS.length);
    });

    it("gives the presets' words a form a log line can carry: trimmed, one line, no placeholder, no markup", () => {
      for (const action of PRESET_AUDIT_ACTIONS) {
        const label = audit[keyOf(action)] ?? "";

        expect(label, action).toBe(label.trim());
        expect(label, action).not.toMatch(/[\n\r\t{}<>]/);
        expect(label.length, action).toBeLessThan(60);
      }
    });

    it("keeps each language's own script in the presets' words", () => {
      for (const action of PRESET_AUDIT_ACTIONS) {
        const label = audit[keyOf(action)] ?? "";

        expect(/\p{Script=Cyrillic}/u.test(label), `${locale} ${action}`).toBe(
          locale === "ru",
        );
      }
    });

    it("is mapped by the copy resolver to the words of its own key, for every listed action (no two swapped)", () => {
      const translate = ((key: string) =>
        key
          .split(".")
          .reduce<unknown>(
            (node, part) => (node as Record<string, unknown>)[part],
            messages,
          )) as unknown as ContentTranslator;

      const { actionLabels } = resolveStaffAuditCopy(translate);

      for (const action of STAFF_AUDIT_ACTIONS) {
        expect(actionLabels.get(action), action).toBe(audit[keyOf(action)]);
      }
    });
  },
);
