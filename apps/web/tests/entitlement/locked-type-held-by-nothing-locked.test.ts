// With nothing locked the question has one answer and costs nothing: the catalogue of a kitchen is not built to learn it.
// A list is empty for every organization that locks nothing, and the question is asked once per preset on every render of
// Step 1's list.
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { beforeEach, describe, expect, it, vi } from "vitest";

const catalogue = vi.hoisted(() => ({ built: vi.fn() }));

vi.mock("@lemnaria/configurator-domain", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@lemnaria/configurator-domain")>();
  return {
    ...actual,
    buildKitchenLBodyCatalog: (depthMm: number) => {
      catalogue.built(depthMm);
      return actual.buildKitchenLBodyCatalog(depthMm);
    },
  };
});

import { lockedTypeHeldBy } from "@/entitlement/cabinet-locks";

import {
  PREMIUM_TYPE_ID,
  kitchenHoldingPremium,
} from "../support/premium-candidates";

beforeEach(() => {
  catalogue.built.mockClear();
});

describe("lockedTypeHeldBy", () => {
  it("answers undefined for an empty list without building the kitchen's catalogue", () => {
    const holding = kitchenHoldingPremium();
    catalogue.built.mockClear();

    expect(lockedTypeHeldBy(holding, [])).toBeUndefined();
    expect(lockedTypeHeldBy(KITCHEN_L_DESIGN, [])).toBeUndefined();

    expect(catalogue.built).not.toHaveBeenCalled();
  });

  it("still names the locked type a design holds when the list names it", () => {
    const holding = kitchenHoldingPremium();
    catalogue.built.mockClear();

    expect(lockedTypeHeldBy(holding, [PREMIUM_TYPE_ID])).toBe(PREMIUM_TYPE_ID);
    expect(catalogue.built).toHaveBeenCalledTimes(1);
  });

  it("answers undefined for a design that holds none of the listed types", () => {
    expect(
      lockedTypeHeldBy(KITCHEN_L_DESIGN, [PREMIUM_TYPE_ID]),
    ).toBeUndefined();
  });
});
