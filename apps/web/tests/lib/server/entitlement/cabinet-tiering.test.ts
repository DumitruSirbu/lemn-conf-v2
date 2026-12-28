import {
  INSERTABLE_BODY_DEFINITIONS,
  KITCHEN_L_DESIGN,
  buildKitchenLBodyCatalog,
  cabinetTierOf,
  type BodyCatalog,
  type Design,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { cabinetTieringOf } from "@/lib/server/entitlement/cabinet-tiering";

const INSERTABLE_BUILD_IDS = INSERTABLE_BODY_DEFINITIONS.map(
  ([buildId]) => buildId,
);
const DEPTHS_MM = [600, 700] as const;

function designAtDepth(cabinetDepthMm: number): Design {
  return {
    ...KITCHEN_L_DESIGN,
    settings: { ...KITCHEN_L_DESIGN.settings, cabinetDepthMm },
  };
}

function frameDepthsOf(catalog: BodyCatalog): [string, number][] {
  return [...catalog].map(([buildId, { frameDepthMm }]) => [
    buildId,
    frameDepthMm,
  ]);
}

describe("cabinetTieringOf", () => {
  it.each(INSERTABLE_BUILD_IDS)(
    "names the domain's own tier for the insertable cabinet type %s",
    (buildId) => {
      const tiering = cabinetTieringOf(KITCHEN_L_DESIGN);

      expect(tiering.tierOf(buildId)).toBe(cabinetTierOf(buildId));
    },
  );

  it("is the domain's own function, not a wrapper that could answer differently", () => {
    expect(cabinetTieringOf(KITCHEN_L_DESIGN).tierOf).toBe(cabinetTierOf);
  });

  it.each(DEPTHS_MM)(
    "judges against the catalogue at the design's own depth of %i mm",
    (cabinetDepthMm) => {
      const { catalog } = cabinetTieringOf(designAtDepth(cabinetDepthMm));

      expect(frameDepthsOf(catalog)).toEqual(
        frameDepthsOf(buildKitchenLBodyCatalog(cabinetDepthMm)),
      );
    },
  );

  it("builds catalogues that differ between the two depths, so the depth test above can fail", () => {
    expect(frameDepthsOf(buildKitchenLBodyCatalog(600))).not.toEqual(
      frameDepthsOf(buildKitchenLBodyCatalog(700)),
    );
  });

  it("takes the design and nothing else: no flag or setting can change a tier", () => {
    expect(cabinetTieringOf.length).toBe(1);
  });
});
