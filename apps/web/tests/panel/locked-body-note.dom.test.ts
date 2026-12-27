// @vitest-environment happy-dom
//
// M21 W5 S6 (R11a), as the screen mounts it: the real `usePanelView` over the real store, with the list in the store.
// The note is about the type the selected body resolves to through the catalogue, so a seeded body carrying a raw id of
// its own is judged by the type it stands for.
import {
  KITCHEN_L_DESIGN,
  type Design,
  type DesignId,
} from "@lemnaria/configurator-domain";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/use-content", async () => {
  const { ro } = await import("../support/romanian-content");
  return { useContent: () => ro };
});

import { EditorPanel } from "@/panel/editor-panel";
import { usePanelView } from "@/panel/use-panel-view";
import { useConfiguratorStore } from "@/store/configurator-store";

import { createFakeProbeFactory } from "../support/fake-body-probe";
import {
  FIRST_WALL_UNIT,
  PREMIUM_TYPE_ID,
  kitchenHoldingPremium,
  premiumPlacementIdsOf,
} from "../support/premium-candidates";
import { ro } from "../support/romanian-content";

const NOTE = "panel-locked-body-note";
const SEEDED_WALL_UNIT = "p8";

let container: HTMLDivElement;
let root: Root;

function PanelAsTheScreenMountsIt() {
  return createElement(EditorPanel, { view: usePanelView() });
}

function openPanelOn(
  design: Design,
  selectedId: string,
  lockedTypes: readonly string[],
  canWrite = true,
): void {
  const store = useConfiguratorStore.getState();
  store.hydrate({
    design,
    designId: "locked-note" as DesignId,
    revision: "1",
    canWrite,
  });
  useConfiguratorStore.getState().applyCabinetLocks(lockedTypes);
  useConfiguratorStore.getState().attachBodyProbe(createFakeProbeFactory());
  useConfiguratorStore.getState().select({ kind: "placement", id: selectedId });
  act(() => {
    root.render(createElement(PanelAsTheScreenMountsIt));
  });
}

function note(): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[data-testid="${NOTE}"]`);
}

/** Whether `first` comes before `second` in the document: the note is above the list it warns about. */
function isBefore(first: Node | null, second: Node | null): boolean {
  if (first === null || second === null) return false;
  const following = Node.DOCUMENT_POSITION_FOLLOWING;
  return first.compareDocumentPosition(second) === following;
}

function heldPremiumId(design: Design): string {
  const [held] = premiumPlacementIdsOf(design);
  if (held === undefined) throw new Error("the design holds no premium body");
  return held;
}

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  useConfiguratorStore.getState().applyCabinetLocks([]);
});

describe("the note on the mounted panel", () => {
  it("is drawn for the premium body the design holds, with the catalogue's sentence, above the replace list", () => {
    const design = kitchenHoldingPremium();
    openPanelOn(design, heldPremiumId(design), [PREMIUM_TYPE_ID]);

    const drawn = note();
    const replace = container.querySelector('[data-testid="section-replace"]');

    expect(drawn?.textContent).toBe(ro.panel.lockedBodyNote);
    expect(replace).not.toBeNull();
    expect(isBefore(drawn, replace)).toBe(true);
  });

  it("is not drawn for the same body when the list is empty, or lists another type", () => {
    const design = kitchenHoldingPremium();

    openPanelOn(design, heldPremiumId(design), []);
    expect(note()).toBeNull();

    openPanelOn(design, heldPremiumId(design), ["tall-fridge-housing"]);
    expect(note()).toBeNull();
  });

  it("is not drawn for a basic body while another type is locked", () => {
    openPanelOn(kitchenHoldingPremium(), FIRST_WALL_UNIT, [PREMIUM_TYPE_ID]);

    expect(note()).toBeNull();
  });

  it("is drawn for a seeded body by the type its raw id resolves to", () => {
    const seeded = KITCHEN_L_DESIGN.placements.find(
      ({ id }) => id === SEEDED_WALL_UNIT,
    );
    expect(seeded?.body.buildId).toBe("wall-2door-600");

    openPanelOn(KITCHEN_L_DESIGN, SEEDED_WALL_UNIT, ["wall-cabinet"]);

    expect(note()?.textContent).toBe(ro.panel.lockedBodyNote);
  });

  it("is not drawn when this browser may not write, where nothing can be removed or swapped", () => {
    const design = kitchenHoldingPremium();

    openPanelOn(design, heldPremiumId(design), [PREMIUM_TYPE_ID], false);

    expect(note()).toBeNull();
  });

  it("goes away with the body: once it is removed, the empty slot says nothing", () => {
    const design = kitchenHoldingPremium();
    openPanelOn(design, heldPremiumId(design), [PREMIUM_TYPE_ID]);
    expect(note()).not.toBeNull();

    act(() => {
      useConfiguratorStore.getState().remove();
    });

    expect(note()).toBeNull();
  });
});
