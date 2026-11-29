import {
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakePresetRepository } from "../src/fake-preset-repository.js";
import { NeonPresetRepository } from "../src/neon-preset-repository.js";
import { PresetRepositoryError } from "../src/preset-repository.js";
import type { PresetToRecord } from "../src/preset-repository.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * A listing reads `content_revision`, so the image address it carries names the content it describes
 * (the address itself is made in the web app; its test is there). The row guard of the Neon repository refuses a row
 * without a revision, so a database that lacks `0032` fails loudly instead of listing presets whose pictures would be
 * cached under one address through every edit.
 */
const A_PRESET_ID = "P00000000000000000001";

function aRow(change: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: A_PRESET_ID,
    shape: "L",
    wall_a_mm: KITCHEN_L_DESIGN.room.widthMm,
    wall_b_mm: KITCHEN_L_DESIGN.room.depthMm,
    wall_c_mm: null,
    height_mm: KITCHEN_L_DESIGN.room.heightMm,
    schema_version: CURRENT_SCHEMA_VERSION,
    design_document: KITCHEN_L_DESIGN,
    typed_name: null,
    thumbnail_type: "image/png",
    content_revision: 3,
    ...change,
  };
}

function withoutRevision(): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(aRow()).filter(([column]) => column !== "content_revision"),
  );
}

function aPresetToRecord(): PresetToRecord {
  return {
    shape: "L",
    walls: {
      aMm: KITCHEN_L_DESIGN.room.widthMm,
      bMm: KITCHEN_L_DESIGN.room.depthMm,
    },
    heightMm: KITCHEN_L_DESIGN.room.heightMm,
    design: KITCHEN_L_DESIGN,
    thumbnail: Uint8Array.of(1, 2, 3),
    thumbnailType: "image/png",
  };
}

const NEIGHBOURHOOD = {
  shape: "L",
  walls: { aMm: KITCHEN_L_DESIGN.room.widthMm, bMm: 2400 },
  windowMm: 600,
  limit: 8,
} as const;

function neonRepository(): NeonPresetRepository {
  return new NeonPresetRepository(WELL_FORMED_UNREACHABLE_VALUE);
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("the Neon repository reads the content revision", () => {
  it("lists a preset with the revision its row holds", async () => {
    answerQueryWith([aRow({ content_revision: 3 })]);

    const { presets } = await neonRepository().listPublishedNear(NEIGHBOURHOOD);

    expect(presets.map((preset) => preset.contentRevision)).toEqual([3]);
  });

  it("loads one preset with the revision its row holds", async () => {
    answerQueryWith([aRow({ content_revision: 12 })]);

    const found = await neonRepository().loadPublished(A_PRESET_ID);

    expect(found).toMatchObject({
      kind: "found",
      preset: { contentRevision: 12 },
    });
  });

  it.each([
    ["no revision (a database without 0032)", withoutRevision()],
    ["a revision of 0", aRow({ content_revision: 0 })],
    ["a negative revision", aRow({ content_revision: -1 })],
    ["a fractional revision", aRow({ content_revision: 1.5 })],
    ["a revision that is text", aRow({ content_revision: "2" })],
    ["a revision that is null", aRow({ content_revision: null })],
  ])("refuses a listed row with %s", async (_name, row) => {
    answerQueryWith([row]);

    const failure = await rejectionOf(
      neonRepository().listPublishedNear(NEIGHBOURHOOD),
    );

    expect(failure).toBeInstanceOf(PresetRepositoryError);
  });
});

describe("the fake repository versions a preset's content", () => {
  it("saves a preset at revision 1", async () => {
    const presets = new FakePresetRepository();

    const { id } = await presets.record(aPresetToRecord());

    const { presets: listed } = await presets.listPublishedNear(NEIGHBOURHOOD);
    expect(listed.map((preset) => [preset.id, preset.contentRevision])).toEqual(
      [[id, 1]],
    );
  });

  it("moves the revision up by one with each update and serves the bytes of the last", async () => {
    const presets = new FakePresetRepository();
    const { id } = await presets.record(aPresetToRecord());

    presets.reviseContent(id, {
      thumbnail: Uint8Array.of(9, 9),
      thumbnailType: "image/webp",
    });
    presets.reviseContent(id, {
      thumbnail: Uint8Array.of(7, 7, 7),
      thumbnailType: "image/webp",
    });

    const found = await presets.loadPublished(id);
    const image = await presets.loadPublishedImage(id);
    expect(found).toMatchObject({
      kind: "found",
      preset: { contentRevision: 3, thumbnailType: "image/webp" },
    });
    expect(image).toEqual({
      kind: "found",
      bytes: Uint8Array.of(7, 7, 7),
      type: "image/webp",
    });
  });
});
