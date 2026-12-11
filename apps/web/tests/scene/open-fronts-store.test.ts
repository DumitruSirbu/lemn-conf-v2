// The open-fronts view's state (`scene/open-fronts-store.ts`): a way of looking, never part of the design.
import { afterEach, describe, expect, it } from "vitest";

import {
  isDampedHardwareTier,
  useOpenFronts,
} from "../../src/scene/open-fronts-store";

afterEach(() => {
  useOpenFronts.getState().setOpenMode(false);
});

describe("the open-fronts view", () => {
  it("opens and closes one cabinet at a time, each change a new set", () => {
    const store = useOpenFronts;
    store.getState().setOpenMode(true);
    const before = store.getState().openIds;

    store.getState().toggle("p1");
    const opened = store.getState().openIds;
    expect(opened).not.toBe(before);
    expect([...opened]).toEqual(["p1"]);

    store.getState().toggle("p2");
    store.getState().toggle("p1");
    expect([...store.getState().openIds]).toEqual(["p2"]);
  });

  it("opens everything at once and closes everything at once", () => {
    useOpenFronts.getState().setOpenMode(true);
    useOpenFronts.getState().openAll(["a", "b", "c"]);
    expect(useOpenFronts.getState().openIds.size).toBe(3);
    useOpenFronts.getState().closeAll();
    expect(useOpenFronts.getState().openIds.size).toBe(0);
    expect(useOpenFronts.getState().isOpenMode).toBe(true);
  });

  it("leaving the view shuts every cabinet", () => {
    useOpenFronts.getState().setOpenMode(true);
    useOpenFronts.getState().toggle("p1");
    useOpenFronts.getState().setOpenMode(false);
    expect(useOpenFronts.getState().openIds.size).toBe(0);
    expect(useOpenFronts.getState().isOpenMode).toBe(false);
  });
});

describe("how the hardware tier moves the fronts", () => {
  it("the standard tier, and a kitchen with none recorded, close without a damper", () => {
    expect(isDampedHardwareTier(undefined)).toBe(false);
    expect(isDampedHardwareTier("hardware.standard")).toBe(false);
  });

  it("every other tier closes on a damper", () => {
    expect(isDampedHardwareTier("hardware.soft-close")).toBe(true);
    expect(isDampedHardwareTier("hardware.premium")).toBe(true);
  });
});
