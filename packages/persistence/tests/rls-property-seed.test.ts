// M18 W9-1, offline: the property's seed is the environment's when it names one, a fresh random one otherwise, and a
// malformed one is refused rather than replaced by another: a run that cannot be replayed is not evidence.
import { describe, expect, it } from "vitest";

import { chooseSeed, SEED_VARIABLE } from "./support/rls-property-seed.js";

describe("the property's seed", () => {
  it("is the one the environment names, so a failure can be replayed", () => {
    expect(chooseSeed({ [SEED_VARIABLE]: "20261216" }, () => 1)).toEqual({
      seed: 20_261_216,
      source: "environment",
    });
  });

  it("is drawn at random when none is named, and says so", () => {
    expect(chooseSeed({}, () => 42)).toEqual({ seed: 42, source: "random" });
    expect(chooseSeed({ [SEED_VARIABLE]: "  " }, () => 43)).toEqual({
      seed: 43,
      source: "random",
    });
  });

  it("draws below the 32-bit bound fast-check accepts", () => {
    const bounds: number[] = [];

    chooseSeed({}, (bound) => {
      bounds.push(bound);
      return 0;
    });

    expect(bounds).toEqual([2 ** 31 - 1]);
  });

  it.each(["abc", "1.5", "1e3", "99999999999", "0x10"])(
    "refuses %s instead of replacing it",
    (value) => {
      expect(() => chooseSeed({ [SEED_VARIABLE]: value }, () => 1)).toThrow(
        /W9_PROPERTY_SEED must be a whole number/,
      );
    },
  );
});
