import {
  PRESET_AUDIT_ACTIONS,
  readPresetAuditEntry,
} from "@lemnaria/configurator-domain";
import type { PresetAuditAction } from "@lemnaria/configurator-domain";
import type { StaffAuditPage } from "@lemnaria/persistence";
import { describe, expect, it } from "vitest";

import { staffAuditPageResponse } from "@/lib/server/staff/staff-responses";

import {
  AUDITED_PRESET_ID,
  presetAuditDetailOf,
} from "../../../support/preset-audit-details";

// A preset row leaves the server as an unrecognised row, its action code only: neither the preset's id, nor its name,
// nor a position leaves with it.

const SECRET_PRESET_NAME = "Secret typed name for a client";

function pageHoldingPresetRow(action: PresetAuditAction): StaffAuditPage {
  const reading = readPresetAuditEntry(action, presetAuditDetailOf(action));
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
        preset: {
          id: AUDITED_PRESET_ID,
          name: SECRET_PRESET_NAME,
          nameFacts: null,
        },
        reading: { kind: "recognised", entry: reading.entry },
      },
    ],
  };
}

describe("a preset row in the audit page's answer", () => {
  it.each(PRESET_AUDIT_ACTIONS)(
    "%s is served as an unrecognised row with its code and no preset id, name or position",
    async (action) => {
      const response = staffAuditPageResponse(pageHoldingPresetRow(action));
      const text = await response.clone().text();
      const body: unknown = await response.json();

      const [served] = (body as { events: { entry: unknown }[] }).events;
      expect(served?.entry).toEqual({ kind: "unrecognised", action });
      expect(text).not.toContain(AUDITED_PRESET_ID);
      expect(text).not.toContain(SECRET_PRESET_NAME);
      expect(text).not.toContain("presetId");
    },
  );
});
