import {
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
  migrateDesign,
  type Design,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonStaffPresetStore } from "../src/neon-staff-preset-store.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * The preset update compares the stored room with the design's room, so the stored document must be compared as this
 * build reads it (P-12a: "the migrated rooms are compared whole"). The route's own tests run against the fake store,
 * which never migrates, so only this file can show that the comparison input is the migrated document and that a
 * document this build cannot migrate reads as no preset.
 */

const PRESET_ID = "P00000000000000000001";
const OLDER_VERSION_WITHOUT_CABINET_DEPTH = 3;

/** The document as a version-3 build stored it: the same kitchen with no cabinet depth in its settings. */
function documentStoredAtVersionThree(): object {
  const stored = structuredClone(KITCHEN_L_DESIGN) as Record<string, unknown>;
  const settings = { ...(stored["settings"] as Record<string, unknown>) };
  delete settings["cabinetDepthMm"];
  return { ...stored, settings };
}

function rowOf(schemaVersion: number, document: unknown) {
  return {
    position: 1,
    typed_name: null,
    content_revision: 4,
    schema_version: schemaVersion,
    design_document: document,
  };
}

function aStore(): NeonStaffPresetStore {
  return new NeonStaffPresetStore(WELL_FORMED_UNREACHABLE_VALUE);
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("loading a live preset's content from an older stored document", () => {
  it("answers the migrated design, never the raw document, so the room is compared as this build reads it", async () => {
    const legacy = documentStoredAtVersionThree();
    const migrated: Design = migrateDesign(
      OLDER_VERSION_WITHOUT_CABINET_DEPTH,
      legacy,
    );
    answerQueryWith([rowOf(OLDER_VERSION_WITHOUT_CABINET_DEPTH, legacy)]);

    const lookup = await aStore().loadLiveContent(PRESET_ID);

    expect(lookup.kind).toBe("found");
    const design = lookup.kind === "found" ? lookup.content.design : undefined;
    expect(design).toEqual(migrated);
    expect(design?.settings?.cabinetDepthMm).toBeDefined();
    expect(legacy).not.toHaveProperty("settings.cabinetDepthMm");
  });

  it("keeps the stored revision beside the migrated document: the revision is the row's, not the migration's", async () => {
    answerQueryWith([
      rowOf(
        OLDER_VERSION_WITHOUT_CABINET_DEPTH,
        documentStoredAtVersionThree(),
      ),
    ]);

    const lookup = await aStore().loadLiveContent(PRESET_ID);

    expect(lookup.kind === "found" && lookup.content.contentRevision).toBe(4);
  });

  it.each([
    ["a version from the future", CURRENT_SCHEMA_VERSION + 1],
    ["version zero", 0],
    ["a negative version", -1],
  ])(
    "answers none for %s, so an update of it is refused as a design that does not exist",
    async (_name, schemaVersion) => {
      answerQueryWith([rowOf(schemaVersion, KITCHEN_L_DESIGN)]);

      expect(await aStore().loadLiveContent(PRESET_ID)).toEqual({
        kind: "none",
      });
    },
  );

  it.each([
    ["a fraction", 4.5],
    ["text", "5"],
    ["null", null],
  ])(
    "refuses a version that is %s as an unexpected answer rather than guessing the document's shape",
    async (_name, schemaVersion) => {
      answerQueryWith([rowOf(schemaVersion as number, KITCHEN_L_DESIGN)]);

      await expect(aStore().loadLiveContent(PRESET_ID)).rejects.toMatchObject({
        failure: "unexpected-answer",
      });
    },
  );

  it("sends the preset id as a bound parameter and never inside the statement text", async () => {
    answerQueryWith([]);

    await aStore().loadLiveContent(PRESET_ID);

    const sent = queryDriver.statements.at(-1);
    expect(sent?.text).not.toContain(PRESET_ID);
    expect(sent?.values).toContain(PRESET_ID);
  });
});
