// @vitest-environment happy-dom
//
// M21 W5 S4, the browser's half: a client render of `HydrateAndConfigure` hands the page's lock list to the session store
// before the editor reads it, every render, and a caller that names no list says nothing is locked.
import { KITCHEN_L_DESIGN, type DesignId } from "@lemnaria/configurator-domain";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const seenByEditor = vi.hoisted(() => ({
  readLocks: (): unknown => {
    throw new Error("store reader was not installed");
  },
  locks: undefined as unknown,
}));

vi.mock("@/app/configurator/configure/configure-screen", () => ({
  ConfigureScreen: () => {
    seenByEditor.locks = seenByEditor.readLocks();
    return null;
  },
}));

const [{ HydrateAndConfigure }, { useConfiguratorStore }] = await Promise.all([
  import("@/app/d/[id]/hydrate-and-configure"),
  import("@/store/configurator-store"),
]);

const DESIGN_ID = "locks-design" as DesignId;

function render(cabinetLocks?: readonly string[]): void {
  renderToStaticMarkup(
    createElement(HydrateAndConfigure, {
      design: KITCHEN_L_DESIGN,
      designId: DESIGN_ID,
      revision: "1",
      presetUpdateCandidate: false,
      ...(cabinetLocks === undefined ? {} : { cabinetLocks }),
    }),
  );
}

beforeEach(() => {
  seenByEditor.locks = undefined;
  seenByEditor.readLocks = () =>
    useConfiguratorStore.getState().lockedCabinetTypes;
  useConfiguratorStore.getState().applyCabinetLocks([]);
});

describe("HydrateAndConfigure and the lock list", () => {
  it("has written the page's list to the session store before the editor renders", () => {
    render(["wall-lift"]);

    expect(seenByEditor.locks).toEqual(["wall-lift"]);
    expect(useConfiguratorStore.getState().lockedCabinetTypes).toEqual([
      "wall-lift",
    ]);
  });

  it("writes a changed list on a later render, and an emptied one", () => {
    render(["wall-lift"]);

    render(["wall-lift", "tall-fridge-housing"]);
    expect(useConfiguratorStore.getState().lockedCabinetTypes).toEqual([
      "wall-lift",
      "tall-fridge-housing",
    ]);

    render([]);
    expect(useConfiguratorStore.getState().lockedCabinetTypes).toEqual([]);
  });

  it("reads a page that names none as nothing locked, so an older list does not outlive the server's newer answer", () => {
    render(["wall-lift"]);

    render();

    expect(useConfiguratorStore.getState().lockedCabinetTypes).toEqual([]);
  });
});
