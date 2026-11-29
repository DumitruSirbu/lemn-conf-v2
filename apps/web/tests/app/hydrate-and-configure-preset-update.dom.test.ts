// @vitest-environment happy-dom
//
// The server's first-frame hint reaches the screen, and the `presetToUpdate` that `GET /api/designs/{id}` answers
// reaches the authoring store through both of the page's probes.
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

import { presetTargetFor } from "../support/design-page-first-frame";

const DESIGN_ID = "design-under-update" as DesignId;
const PRESET_TARGET = presetTargetFor("preset-under-update", 5);

let container: HTMLDivElement;
let root: Root;

function answerTheProbeWith(presetToUpdate: unknown): void {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          id: DESIGN_ID,
          design: KITCHEN_L_DESIGN,
          revision: "1",
          canWrite: true,
          canAuthorPresets: true,
          presetToUpdate,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    ),
  );
}

async function show(presetUpdateCandidate: boolean): Promise<void> {
  await act(async () => {
    root.render(
      createElement(HydrateAndConfigure, {
        design: KITCHEN_L_DESIGN,
        designId: DESIGN_ID,
        revision: "1",
        presetUpdateCandidate,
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

describe("HydrateAndConfigure: the first-frame hint", () => {
  it("hands the screen the server's candidate flag", async () => {
    answerTheProbeWith(null);

    await show(true);

    expect(container.innerHTML).toBe(
      '<span data-update-candidate="true"></span>',
    );
  });

  it("hands the screen no candidate when the server said none", async () => {
    answerTheProbeWith(null);

    await show(false);

    expect(container.innerHTML).toBe(
      '<span data-update-candidate="false"></span>',
    );
  });
});

describe("HydrateAndConfigure: presetToUpdate reaches the authoring store", () => {
  it("records the target with its content revision from the write-access probe", async () => {
    answerTheProbeWith(PRESET_TARGET);

    await show(true);

    expect(usePresetAuthoring.getState()).toMatchObject({
      designId: DESIGN_ID,
      canAuthorPresets: true,
      presetToUpdate: PRESET_TARGET,
    });
  });

  it("records it from the authoring probe too, when the session already holds the design as writable", async () => {
    useConfiguratorStore.getState().hydrate({
      design: KITCHEN_L_DESIGN,
      designId: DESIGN_ID,
      revision: "1",
      canWrite: true,
    });
    answerTheProbeWith(PRESET_TARGET);

    await show(true);

    expect(usePresetAuthoring.getState()).toMatchObject({
      designId: DESIGN_ID,
      presetToUpdate: PRESET_TARGET,
    });
  });

  it("replaces an earlier target with none when the server now names none", async () => {
    usePresetAuthoring.getState().record({
      designId: DESIGN_ID,
      canAuthorPresets: true,
      presetToUpdate: PRESET_TARGET,
    });
    answerTheProbeWith(null);

    await show(true);

    expect(usePresetAuthoring.getState()).toMatchObject({
      designId: DESIGN_ID,
      presetToUpdate: null,
    });
  });
});
