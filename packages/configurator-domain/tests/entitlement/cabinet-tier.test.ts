import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  INSERTABLE_BODY_DEFINITIONS,
  UnknownCabinetTypeError,
  cabinetTierOf,
  tieredBuildIds,
} from "../../src/index.js";

const INSERTABLE_BUILD_IDS = INSERTABLE_BODY_DEFINITIONS.map(
  ([buildId]) => buildId,
);

describe("cabinetTierOf", () => {
  it.each(INSERTABLE_BUILD_IDS)(
    "declares a tier for the insertable catalogue row %s",
    (buildId) => {
      expect(() => cabinetTierOf(buildId)).not.toThrow();
    },
  );

  it("declares no tier for an id that is not an insertable catalogue row", () => {
    const declaredIds = tieredBuildIds();

    const strayIds = declaredIds.filter(
      (buildId) => !INSERTABLE_BUILD_IDS.includes(buildId),
    );

    expect(strayIds).toEqual([]);
  });

  it("makes every insertable cabinet type basic until the owner names a premium one", () => {
    const tiers = new Set(INSERTABLE_BUILD_IDS.map(cabinetTierOf));

    expect([...tiers]).toEqual(["basic"]);
  });

  it.each(["no-such-cabinet", "", "constructor", "__proto__", "toString"])(
    "throws UnknownCabinetTypeError naming the id for %j",
    (buildId) => {
      expect(() => cabinetTierOf(buildId)).toThrow(UnknownCabinetTypeError);
      expect(() => cabinetTierOf(buildId)).toThrow(`"${buildId}"`);
    },
  );

  it("hands out a copy of the declared ids, so changing it leaves the map alone", () => {
    const handedOut = tieredBuildIds() as string[];
    handedOut.length = 0;

    expect(tieredBuildIds()).toHaveLength(INSERTABLE_BUILD_IDS.length);
  });

  it("throws UnknownCabinetTypeError for any string that is not a declared id", () => {
    const declaredIds = tieredBuildIds();

    fc.assert(
      fc.property(
        fc.string().filter((text) => !declaredIds.includes(text)),
        (buildId) => {
          expect(() => cabinetTierOf(buildId)).toThrow(UnknownCabinetTypeError);
        },
      ),
    );
  });
});
