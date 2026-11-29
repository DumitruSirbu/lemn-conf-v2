import {
  KITCHEN_L_DESIGN,
  presetNameFactsOf,
} from "@lemnaria/configurator-domain";
import type { Design, Finish } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakePresetRepository } from "../src/fake-preset-repository.js";
import { NeonPresetRepository } from "../src/neon-preset-repository.js";
import type { PresetToRecord } from "../src/preset-repository.js";
import { planReplacement } from "../src/staff-preset-store.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import type { SentQuery } from "./support/mocked-neon-query-driver.js";
import { normalised } from "./support/preset-library-bound-support.js";
import { rejectionOf } from "./support/rejection-of.js";
import { designInRoomOf } from "./support/staff-preset-fixtures.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

const SESSION = {
  sessionTokenHash: "a".repeat(64),
  idleLifetimeSeconds: { client: 1, operator: 1, administrator: 1 },
};
const A_FREE_COLOUR: Finish = { kind: "free-colour", value: "#b8c4a1" };

function withoutFinish(): Design["settings"] {
  return Object.fromEntries(
    Object.entries(KITCHEN_L_DESIGN.settings ?? {}).filter(
      ([key]) => key !== "finish",
    ),
  ) as Design["settings"];
}

function designWithFinish(finish: unknown): Design {
  return {
    ...designInRoomOf("L"),
    settings: { ...withoutFinish(), finish } as Design["settings"],
  };
}

function designWithNoDefaultFinish(): Design {
  return {
    ...designInRoomOf("L"),
    settings: {
      ...withoutFinish(),
      materialTierId: "material.undeclared-by-this-build",
    },
  };
}

const DESIGNS_BY_FINISH: readonly (readonly [string, Design])[] = [
  ["a free colour the customer chose", designWithFinish(A_FREE_COLOUR)],
  ["no finish at all", designWithNoDefaultFinish()],
];

function presetOf(design: Design): PresetToRecord {
  return {
    shape: "L",
    walls: { aMm: design.room.widthMm, bMm: design.room.depthMm },
    heightMm: design.room.heightMm,
    design,
    thumbnail: Uint8Array.of(1, 2, 3),
    thumbnailType: "image/png",
  };
}

function finishJsonOfTheUpdate(design: Design): string | null {
  return planReplacement({
    session: SESSION,
    presetId: "P".padEnd(21, "0"),
    expectedRevision: 1,
    design,
    thumbnail: Uint8Array.of(1, 2, 3),
    thumbnailType: "image/png",
  }).finishJson;
}

/** The insert's own values end where its `on conflict` begins, and `finish` is the last column it names. */
function valueBoundToTheInsertsLastColumn(
  sent: SentQuery | undefined,
): unknown {
  const insertText =
    sent?.text.slice(0, sent.text.indexOf("on conflict")) ?? "";
  const placeholderCount = insertText.split("?").length - 1;
  return sent?.values[placeholderCount - 1];
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

/** The save and the content replacement derive the finish from the one `storedFinishJsonOf`, so they cannot differ. */
describe("the save writes the finish the content replacement would", () => {
  it("has a design with a finish and one without, so the cases below tell the two apart", () => {
    expect(
      presetNameFactsOf(designWithFinish(A_FREE_COLOUR)).finish,
    ).toBeDefined();
    expect(
      presetNameFactsOf(designWithNoDefaultFinish()).finish,
    ).toBeUndefined();
  });

  it.each(DESIGNS_BY_FINISH)(
    "binds the same finish text to the insert's finish column for %s",
    async (_name, design) => {
      resetQueryDriver();
      answerQueryWith([{ is_recorded: true, is_library_full: false }]);

      await new NeonPresetRepository(WELL_FORMED_UNREACHABLE_VALUE).record(
        presetOf(design),
      );

      const [sent] = queryDriver.statements;
      expect(sent?.text).toMatch(
        /typed_name, thumbnail, thumbnail_type, finish\s*\)/,
      );
      expect(normalised(sent?.text ?? "")).toContain("?::jsonb from room");
      expect(valueBoundToTheInsertsLastColumn(sent)).toBe(
        finishJsonOfTheUpdate(design),
      );
    },
  );

  it.each(DESIGNS_BY_FINISH)(
    "holds the same finish in the fake for %s",
    async (_name, design) => {
      const presets = new FakePresetRepository();

      await presets.record(presetOf(design));

      const stored = presets.heldPresets()[0]?.finish;
      const planned = finishJsonOfTheUpdate(design);
      expect(stored).toEqual(
        planned === null ? undefined : (JSON.parse(planned) as Finish),
      );
    },
  );

  it.each([
    ["a free colour with an extra key", { ...A_FREE_COLOUR, extra: true }],
    ["a free colour that is no colour", { kind: "free-colour", value: "red" }],
  ])(
    "refuses a design whose finish is %s, in both repositories and before any statement",
    async (_name, finish) => {
      const preset = presetOf(designWithFinish(finish));
      const fake = new FakePresetRepository();
      const neon = new NeonPresetRepository(WELL_FORMED_UNREACHABLE_VALUE);

      const refusedByFake = await rejectionOf(fake.record(preset));
      const refusedByNeon = await rejectionOf(neon.record(preset));

      expect(refusedByFake).toBeInstanceOf(Error);
      expect(refusedByNeon).toBeInstanceOf(Error);
      expect((refusedByNeon as Error).message).toContain("finish");
      expect(queryDriver.statements).toEqual([]);
      expect(fake.heldPresets()).toEqual([]);
    },
  );
});
