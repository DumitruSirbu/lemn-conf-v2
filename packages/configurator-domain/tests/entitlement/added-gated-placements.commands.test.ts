// The count is keyed by resolved type because the editor's own commands rewrite a seeded body's id to its catalogue
// equivalent. These cases run the real commands and judge the design they publish against the one they started from.
import { describe, expect, it } from "vitest";

import { setCabinetDepth } from "../../src/commands/set-cabinet-depth.js";
import {
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
  addedGatedPlacements,
  buildKitchenLBodyCatalog,
  type CabinetTiering,
  type Design,
} from "../../src/index.js";
import { clearBodies, insertInto, resizeTo } from "../support/commands.js";
import { createFakeProbeFactory } from "../support/fake-probe.js";
import { tieringWithPremium } from "../support/injected-premium-tiering.js";
import { createWorld, type KitchenWorld } from "../support/kitchen-world.js";

const OCCURRED_AT = "2026-12-25T10:00:00.000Z";
const NOTHING_ADDED = { premium: [], unresolved: [] };

const kitchen = (): KitchenWorld =>
  createWorld(KITCHEN_L_DESIGN, KITCHEN_L_BODY_CATALOG);

const tiering = (premiumTypeId: string): CabinetTiering =>
  tieringWithPremium(buildKitchenLBodyCatalog(600), [premiumTypeId]);

function rawIdOf(design: Design, placementId: string): string | undefined {
  return design.placements.find(({ id }) => id === placementId)?.body.buildId;
}

function rawIds(design: Design): readonly (readonly [string, string])[] {
  return design.placements.map(({ id, body }) => [id, body.buildId]);
}

function resizedSink(): { stored: Design; candidate: Design } {
  const world = clearBodies(kitchen(), ["p1", "p12", "p18"]);
  const result = resizeTo(world, "p0", 600);
  if (!result.ok) throw new Error(`resize refused: ${result.reason.code}`);
  return { stored: world.design, candidate: result.design };
}

describe("a resize the editor performs on a seeded body", () => {
  it("really rewrites the raw id, so the cases below are not vacuous", () => {
    const { stored, candidate } = resizedSink();

    expect(rawIdOf(stored, "p0")).toBe("base-sink-800");
    expect(rawIdOf(candidate, "p0")).toBe("base-sink");
    expect(rawIdOf(stored, "p11")).toBe("wall-2door-800");
    expect(rawIdOf(candidate, "p11")).toBe("wall-cabinet");
  });

  it.each(["base-sink", "wall-cabinet"])(
    "adds nothing when %s is the premium type",
    (premiumTypeId) => {
      const revisions = resizedSink();

      expect(addedGatedPlacements(revisions, tiering(premiumTypeId))).toEqual(
        NOTHING_ADDED,
      );
    },
  );
});

describe("a depth change from 600 to 700 mm on the seeded kitchen", () => {
  it("really rewrites raw ids, yet adds nothing when wall-cabinet is premium", () => {
    const result = setCabinetDepth({
      design: KITCHEN_L_DESIGN,
      catalogAt: buildKitchenLBodyCatalog,
      cabinetDepthMm: 700,
      probeAt: createFakeProbeFactory(),
      occurredAt: OCCURRED_AT,
    });
    if (!result.ok)
      throw new Error(`depth change refused: ${result.reason.code}`);

    const before = new Map(rawIds(KITCHEN_L_DESIGN));
    const rewritten = rawIds(result.design).filter(
      ([id, buildId]) => before.get(id) !== buildId,
    );
    expect(rewritten.length).toBeGreaterThan(0);
    expect(rawIdOf(KITCHEN_L_DESIGN, "p11")).toBe("wall-2door-800");
    expect(rawIdOf(result.design, "p11")).toBe("wall-cabinet");
    expect(
      addedGatedPlacements(
        { stored: KITCHEN_L_DESIGN, candidate: result.design },
        tieringWithPremium(buildKitchenLBodyCatalog(700), ["wall-cabinet"]),
      ),
    ).toEqual(NOTHING_ADDED);
  });
});

describe("a swap of a seeded body into the row it is an instance of", () => {
  it("replaces the placement, yet adds nothing when that row is premium", () => {
    const world = kitchen();

    const result = insertInto(
      world,
      { kind: "placement", id: "p0" },
      "base-sink",
    );

    if (!result.ok) throw new Error(`swap refused: ${result.reason.code}`);
    expect(rawIdOf(result.design, "p0")).toBeUndefined();
    expect(result.design.placements).toHaveLength(
      world.design.placements.length,
    );
    expect(
      result.design.placements.some(
        ({ id, body }) => body.buildId === "base-sink" && id !== "p0",
      ),
    ).toBe(true);
    expect(
      addedGatedPlacements(
        { stored: world.design, candidate: result.design },
        tiering("base-sink"),
      ),
    ).toEqual(NOTHING_ADDED);
  });

  it("adds one when a different body is swapped into the premium row", () => {
    const world = kitchen();

    const result = insertInto(
      world,
      { kind: "placement", id: "p0" },
      "base-cabinet",
    );

    if (!result.ok) throw new Error(`swap refused: ${result.reason.code}`);
    expect(
      addedGatedPlacements(
        { stored: world.design, candidate: result.design },
        tiering("base-cabinet"),
      ).premium,
    ).toEqual([{ typeId: "base-cabinet", count: 1 }]);
  });
});
