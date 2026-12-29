// A preset row whose preset's columns the table's checks would refuse (a script around the store wrote them), taken the
// whole way: the audit store reads the columns, the route serves the row, the page reads the answer (M13 W2d, A2d-1:
// each row shows its label and the name, "or Preset"). The two ends decide what a usable wall is separately
// (`presetRefOf` in the persistence package, `areWallsOf` in the page's reader), so what is under attack is that they
// never disagree in a way that turns a row of a listed action into "an action this build does not know".
import { fc } from "@fast-check/vitest";
import {
  PRESET_AUDIT_ACTIONS,
  type PresetAuditAction,
} from "@lemnaria/configurator-domain";
import {
  FakeStaffAuditStore,
  type SessionStore,
  type StaffAuditPage,
  type StaffAuditPresetRef,
} from "@lemnaria/persistence";
import { describe, expect, it } from "vitest";

import { staffAuditPageResponse } from "@/lib/server/staff/staff-responses";
import { staffAuditPageFrom } from "@/staff/staff-audit-wire-reading";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  AUDITED_PRESET_ID,
  presetAuditDetailOf,
} from "../../../support/preset-audit-details";

const ACTOR_ID = "A".repeat(21);
const EVENT_ID = "E".repeat(21);
const NOT_A_LIVE_SESSION = {
  findLive: () => Promise.resolve({ kind: "none" }),
} as unknown as SessionStore;

interface HeldColumns {
  readonly typedName: string | null;
  readonly shape: unknown;
  readonly wallsMm: readonly unknown[];
  readonly finish: unknown;
}

/** The row the page reads for `action` when `presets` holds `columns`, through the fake audit store's own resolution. */
async function pageOfRowAbout(
  action: PresetAuditAction,
  columns: HeldColumns | undefined,
): Promise<StaffAuditPage> {
  const audit = new FakeStaffAuditStore(LEMNARIA_ORGANIZATION_ID, {
    sessions: NOT_A_LIVE_SESSION,
    directory: {
      accountOf: () => undefined,
      designOf: () => undefined,
      presetOf: () => columns,
    },
  });
  audit.plant({
    id: EVENT_ID,
    occurredAt: new Date("2026-11-15T09:00:00.000Z"),
    actorAccountId: ACTOR_ID,
    action,
    designId: null,
    subjectAccountId: null,
    detail: presetAuditDetailOf(action, AUDITED_PRESET_ID),
  });
  return audit.page(
    {
      actorAccountId: null,
      action: null,
      occurredFrom: null,
      occurredBefore: null,
      page: 1,
    },
    "sent-or-owned",
  );
}

/** What the browser's reader makes of the row the route served for it. */
async function readEntryOfRowAbout(
  action: PresetAuditAction,
  columns: HeldColumns | undefined,
) {
  const served: unknown = await staffAuditPageResponse(
    await pageOfRowAbout(action, columns),
  ).json();
  return staffAuditPageFrom(served)?.events[0]?.entry;
}

function columnsOf(
  shape: unknown,
  wallsMm: readonly unknown[],
  typedName: string | null = null,
): HeldColumns {
  return { typedName, shape, wallsMm, finish: null };
}

describe("a preset row whose preset's columns cannot name it stays a row of its action", () => {
  it.each([
    ["a straight room with two walls", columnsOf("linear", [3200, 2400])],
    ["an L with one wall", columnsOf("L", [3200])],
    ["a U with two walls", columnsOf("U", [3200, 2400])],
    ["a straight room with no wall", columnsOf("linear", [])],
    ["a wall of zero", columnsOf("linear", [0])],
    ["a negative wall", columnsOf("linear", [-5])],
    [
      "a wall beyond what a number holds exactly",
      columnsOf("linear", [2 ** 60]),
    ],
    ["a wall of 2 ** 53", columnsOf("linear", [2 ** 53])],
  ])(
    "keeps its action, and does not tell it as unrecognised, for %s",
    async (_label, columns) => {
      for (const action of PRESET_AUDIT_ACTIONS) {
        const entry = await readEntryOfRowAbout(action, columns);

        expect(entry, `${action}: ${JSON.stringify(entry)}`).toMatchObject({
          kind: "recognised",
          action,
          preset: expect.objectContaining({}) as unknown,
        });
      }
    },
  );

  it("keeps its action for any shape and any whole walls, however many, however large or small (sweep)", async () => {
    const arbitraryWall = fc.oneof(
      fc.integer({ min: -5, max: 5 }),
      fc.constantFrom(
        2 ** 31 - 1,
        2 ** 31,
        2 ** 53 - 1,
        2 ** 53,
        2 ** 60,
        1e21,
      ),
      fc.integer({ min: 1, max: 100_000 }),
    );

    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom("linear", "L", "U"),
        fc.array(arbitraryWall, { maxLength: 4 }),
        fc.constantFrom(...PRESET_AUDIT_ACTIONS),
        async (shape, wallsMm, action) => {
          const entry = await readEntryOfRowAbout(
            action,
            columnsOf(shape, wallsMm),
          );

          expect(entry?.kind, JSON.stringify({ shape, wallsMm })).toBe(
            "recognised",
          );
        },
      ),
      { numRuns: 400 },
    );
  });

  it("still names a preset whose walls fit its shape, at the widest wall a column holds", async () => {
    const entry = await readEntryOfRowAbout(
      "preset-edited",
      columnsOf("L", [2 ** 31 - 1, 1]),
    );

    expect(entry).toMatchObject({
      kind: "recognised",
      preset: {
        kind: "generated",
        nameFacts: { shape: "L", wallsMm: [2 ** 31 - 1, 1] },
      },
    });
  });

  it("reads a preset that is not there as a gone preset, on the row of any action", async () => {
    for (const action of PRESET_AUDIT_ACTIONS) {
      expect(await readEntryOfRowAbout(action, undefined)).toEqual({
        kind: "recognised",
        action,
        detail: null,
        preset: { kind: "gone" },
      });
    }
  });
});

describe("the route's answer for a preset row carries only the members it names", () => {
  const MARKER = "HOSTILE-MEMBER-MARKER-9c1";

  function pageHoldingRef(
    action: PresetAuditAction,
    preset: unknown,
  ): StaffAuditPage {
    return {
      total: 1,
      page: 1,
      pageSize: 25,
      events: [
        {
          id: EVENT_ID,
          occurredAt: new Date("2026-11-15T09:00:00.000Z"),
          actor: { id: ACTOR_ID, email: "ana@example.test", name: null },
          subject: null,
          design: null,
          preset: preset as StaffAuditPresetRef,
          reading: {
            kind: "recognised",
            entry: {
              action,
              detail: presetAuditDetailOf(action),
            } as never,
          },
        },
      ],
    };
  }

  it.each(PRESET_AUDIT_ACTIONS)(
    "leaves a member the ref, its facts and its finish hold beyond the declared ones out of the %s row",
    async (action) => {
      const ref = {
        id: AUDITED_PRESET_ID,
        name: null,
        nameFacts: {
          shape: "L",
          wallsMm: [3200, 2400],
          finish: { kind: "free-colour", value: "#b8c4a1", note: MARKER },
          note: MARKER,
        },
        note: MARKER,
      };

      const text = await staffAuditPageResponse(
        pageHoldingRef(action, ref),
      ).text();

      expect(text).not.toContain(MARKER);
      expect(text).not.toContain(AUDITED_PRESET_ID);
    },
  );

  it("serves the typed name alone when a ref holds both a name and facts", async () => {
    const ref = {
      id: AUDITED_PRESET_ID,
      name: "Typed",
      nameFacts: { shape: "linear", wallsMm: [3200], finish: undefined },
    };

    const body = (await staffAuditPageResponse(
      pageHoldingRef("preset-shown", ref),
    ).json()) as { events: { entry: { preset: unknown } }[] };

    expect(body.events[0]?.entry.preset).toEqual({
      kind: "named",
      name: "Typed",
    });
  });
});
