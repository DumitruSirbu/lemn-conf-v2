// M21 W5 S4, the server's half (ADR 0133 decision 4): node environment, no `window`. A server render of
// `HydrateAndConfigure` writes no module store, the lock list included: the process-wide store is shared by every request.
import { KITCHEN_L_DESIGN, type DesignId } from "@lemnaria/configurator-domain";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/configurator/configure/configure-screen", () => ({
  ConfigureScreen: () => null,
}));

const [{ HydrateAndConfigure }, { useConfiguratorStore }] = await Promise.all([
  import("@/app/d/[id]/hydrate-and-configure"),
  import("@/store/configurator-store"),
]);

describe("HydrateAndConfigure on the server", () => {
  it("has no window, so this is what a request does", () => {
    expect(typeof window).toBe("undefined");
  });

  it("writes no lock list to the module store, whatever the page hands it", () => {
    const subscriber = vi.fn();
    const unsubscribe = useConfiguratorStore.subscribe(subscriber);

    renderToString(
      createElement(HydrateAndConfigure, {
        design: KITCHEN_L_DESIGN,
        designId: "server-design" as DesignId,
        revision: "1",
        presetUpdateCandidate: false,
        cabinetLocks: ["wall-lift"],
      }),
    );
    unsubscribe();

    expect(subscriber).not.toHaveBeenCalled();
    expect(useConfiguratorStore.getState().lockedCabinetTypes).toEqual([]);
  });
});
