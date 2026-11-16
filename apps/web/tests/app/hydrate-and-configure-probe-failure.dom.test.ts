// @vitest-environment happy-dom
//
// A failed `GET /api/designs/{id}` is an answer of 'no control, no target', so a pending update button stops waiting.
// Nothing is offered on a failure.
import { KITCHEN_L_DESIGN, type DesignId } from "@lemnaria/configurator-domain";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/configurator/configure/configure-screen", () =>
  import("../support/design-page-first-frame").then((world) =>
    world.configureScreenProbeModule(),
  ),
);

import { HydrateAndConfigure } from "@/app/d/[id]/hydrate-and-configure";
import { usePresetAuthoring } from "@/preset/preset-authoring-store";
import { useConfiguratorStore } from "@/store/configurator-store";

const DESIGN_ID = "design-probe-fails" as DesignId;

let container: HTMLDivElement;
let root: Root;

function failTheProbeWith(failure: "network" | "status"): void {
  vi.stubGlobal("fetch", () =>
    failure === "network"
      ? Promise.reject(new TypeError("offline"))
      : Promise.resolve(new Response("{}", { status: 500 })),
  );
}

async function show(): Promise<void> {
  await act(async () => {
    root.render(
      createElement(HydrateAndConfigure, {
        design: KITCHEN_L_DESIGN,
        designId: DESIGN_ID,
        revision: "1",
        presetUpdateCandidate: true,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

beforeEach(() => {
  useConfiguratorStore.setState(useConfiguratorStore.getInitialState());
  usePresetAuthoring.setState(usePresetAuthoring.getInitialState());
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
});

describe("HydrateAndConfigure when the design read fails", () => {
  it.each(["network", "status"] as const)(
    "records no control and no target from the write-access probe (%s)",
    async (failure) => {
      failTheProbeWith(failure);

      await show();

      expect(usePresetAuthoring.getState()).toMatchObject({
        designId: DESIGN_ID,
        canAuthorPresets: false,
        presetToUpdate: null,
      });
    },
  );

  it("records the same from the authoring probe, when the session already holds the design as writable", async () => {
    useConfiguratorStore.getState().hydrate({
      design: KITCHEN_L_DESIGN,
      designId: DESIGN_ID,
      revision: "1",
      canWrite: true,
    });
    failTheProbeWith("network");

    await show();

    expect(usePresetAuthoring.getState()).toMatchObject({
      designId: DESIGN_ID,
      canAuthorPresets: false,
      presetToUpdate: null,
    });
  });
});
