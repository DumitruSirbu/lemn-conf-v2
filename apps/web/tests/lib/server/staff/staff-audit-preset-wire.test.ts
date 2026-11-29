import {
  PRESET_AUDIT_ACTIONS,
  readPresetAuditEntry,
} from "@lemnaria/configurator-domain";
import type { PresetAuditAction } from "@lemnaria/configurator-domain";
import type {
  StaffAuditPage,
  StaffAuditPresetRef,
} from "@lemnaria/persistence";
import { describe, expect, it } from "vitest";

import { staffAuditPageResponse } from "@/lib/server/staff/staff-responses";

import {
  AUDITED_PRESET_ID,
  presetAuditDetailOf,
} from "../../../support/preset-audit-details";

// A preset row leaves the server with the preset's name, or the facts of its generated name, or a gone marker: never
// the preset's id, and never a position.

const TYPED_NAME = "Country kitchen";
const POSITION_FROM = 31337;

function pageHoldingPresetRow(
  action: PresetAuditAction,
  preset: StaffAuditPresetRef | null,
): StaffAuditPage {
  const reading = readPresetAuditEntry(
    action,
    presetAuditDetailOf(action, AUDITED_PRESET_ID, {
      from: POSITION_FROM,
      to: POSITION_FROM + 1,
    }),
  );
  if (!reading.ok) throw new Error(`${action} was refused`);
  return {
    total: 1,
    page: 1,
    pageSize: 25,
    events: [
      {
        id: "row-0",
        occurredAt: new Date("2026-11-15T09:00:00.000Z"),
        actor: { id: "A".repeat(21), email: "ana@example.test", name: null },
        subject: null,
        design: null,
        preset,
        reading: { kind: "recognised", entry: reading.entry },
      },
    ],
  };
}

async function servedEntryOf(
  action: PresetAuditAction,
  preset: StaffAuditPresetRef | null,
): Promise<{ readonly entry: unknown; readonly text: string }> {
  const response = staffAuditPageResponse(pageHoldingPresetRow(action, preset));
  const text = await response.clone().text();
  const body = (await response.json()) as { events: { entry: unknown }[] };
  return { entry: body.events[0]?.entry, text };
}

const NAMED: StaffAuditPresetRef = {
  id: AUDITED_PRESET_ID,
  name: TYPED_NAME,
  nameFacts: null,
};
const GENERATED: StaffAuditPresetRef = {
  id: AUDITED_PRESET_ID,
  name: null,
  nameFacts: {
    shape: "L",
    wallsMm: [3200, 2400],
    finish: { kind: "palette-entry", entryId: "pal.stejar-bardolino" },
  },
};
const GONE: StaffAuditPresetRef = {
  id: AUDITED_PRESET_ID,
  name: null,
  nameFacts: null,
};

describe("a preset row in the audit page's answer", () => {
  it.each(PRESET_AUDIT_ACTIONS)(
    "%s is served as a recognised row that carries the preset's typed name",
    async (action) => {
      const { entry } = await servedEntryOf(action, NAMED);

      expect(entry).toEqual({
        kind: "recognised",
        action,
        detail: null,
        preset: { kind: "named", name: TYPED_NAME },
      });
    },
  );

  it("serves the facts of the generated name when the preset has no showable typed name", async () => {
    const { entry } = await servedEntryOf("preset-edited", GENERATED);

    expect(entry).toEqual({
      kind: "recognised",
      action: "preset-edited",
      detail: null,
      preset: {
        kind: "generated",
        nameFacts: {
          shape: "L",
          wallsMm: [3200, 2400],
          finish: { kind: "palette-entry", entryId: "pal.stejar-bardolino" },
        },
      },
    });
  });

  it("serves a gone marker for a preset that no longer exists", async () => {
    const { entry } = await servedEntryOf("preset-deleted", GONE);

    expect(entry).toEqual({
      kind: "recognised",
      action: "preset-deleted",
      detail: null,
      preset: { kind: "gone" },
    });
  });

  it("serves a recognised preset row the store gave no ref as unrecognised, its code only", async () => {
    const { entry } = await servedEntryOf("preset-hidden", null);

    expect(entry).toEqual({ kind: "unrecognised", action: "preset-hidden" });
  });

  it.each([
    ["named", NAMED],
    ["generated", GENERATED],
    ["gone", GONE],
  ] as const)(
    "never carries the preset's id or a position, for a %s preset",
    async (_kind, preset) => {
      for (const action of PRESET_AUDIT_ACTIONS) {
        const { text } = await servedEntryOf(action, preset);

        expect(text).not.toContain(AUDITED_PRESET_ID);
        expect(text).not.toContain("presetId");
        expect(text).not.toContain(String(POSITION_FROM));
      }
    },
  );
});
