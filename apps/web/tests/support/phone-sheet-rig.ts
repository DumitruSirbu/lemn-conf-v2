// The mounted panel over the real store, for tests that drive the phone sheet by what the customer does: pick, press,
// dismiss. happy-dom applies no CSS-module rule, so a rig reads the markup the stylesheet reads (`data-sheet`,
// `data-shown`, `aria-current`) and never visibility.
import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";

import { EditorPanel } from "@/panel/editor-panel";
import { usePanelView } from "@/panel/use-panel-view";
import { useConfiguratorStore } from "@/store/configurator-store";

import { createFakeProbeFactory } from "./fake-body-probe";

/** On wall B of the seeded L, with the fridge strip deleted: a neighbour on each side, so both moves are on offer. */
export const SELECTED_ID = "p6";
export const OTHER_CABINET_ID = "p5";
const DELETED_FIRST = ["p7", "p24"] as const;

/** A new id for every opening: a save a case left waiting is restored over a design hydrated under the same id. */
let openings = 0;

function PanelAsTheScreenMountsIt() {
  return createElement(EditorPanel, { view: usePanelView() });
}

export interface PhoneSheetRig {
  readonly container: HTMLElement;
  readonly designId: string;
  /** Hydrates the seeded L, optionally clears two bodies with the store's own removes, mounts the panel, picks. */
  readonly open: (options?: OpenOptions) => void;
  readonly pick: (id: string) => void;
  readonly press: (testId: string) => void;
  readonly pressElement: (element: HTMLElement) => void;
  readonly has: (testId: string) => boolean;
  readonly sheet: () => string | null;
  readonly shownKinds: () => string[];
  readonly markedButtons: () => string[];
  readonly navKinds: () => string[];
  readonly unmount: () => void;
}

export interface OpenOptions {
  readonly canWrite?: boolean;
  readonly design?: Design;
  readonly isClearingNeighbours?: boolean;
  readonly isProbeAttached?: boolean;
  readonly selectId?: string | null;
}

/** A command is a save, and a rig's save is a real request held open and never answered. */
export function mountPhoneSheetRig(): PhoneSheetRig {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const designId = `phone-sheet-rig-${String(openings++)}`;
  return rigOver(container, root, designId);
}

function rigOver(
  container: HTMLElement,
  root: Root,
  designId: string,
): PhoneSheetRig {
  const elementAt = (testId: string): HTMLElement => {
    const found = container.querySelector<HTMLElement>(
      `[data-testid="${testId}"]`,
    );
    if (found === null) throw new Error(`the panel draws no ${testId}`);
    return found;
  };
  const pressElement = (element: HTMLElement) => {
    act(() => {
      element.click();
    });
  };
  return {
    container,
    designId,
    open: (options = {}) => {
      hydrateAndMount(root, designId, options);
      const selectId =
        options.selectId === undefined ? SELECTED_ID : options.selectId;
      if (selectId !== null) selectPlacement(selectId);
    },
    pick: selectPlacement,
    press: (testId) => {
      pressElement(elementAt(testId));
    },
    pressElement,
    has: (testId) =>
      container.querySelector(`[data-testid="${testId}"]`) !== null,
    sheet: () => elementAt("editor-panel").getAttribute("data-sheet"),
    shownKinds: () =>
      [...container.querySelectorAll<HTMLElement>('[data-shown="true"]')].map(
        (slot) => slot.dataset.sheetSection ?? "",
      ),
    markedButtons: () =>
      [
        ...elementAt("section-nav").querySelectorAll<HTMLElement>(
          '[aria-current="true"]',
        ),
      ].map((button) => button.dataset.testid ?? ""),
    navKinds: () =>
      [...elementAt("section-nav").querySelectorAll<HTMLElement>("button")].map(
        (button) => (button.dataset.testid ?? "").replace("section-nav-", ""),
      ),
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
      useConfiguratorStore.getState().detachBodyProbe();
      useConfiguratorStore.getState().deselect();
    },
  };
}

function hydrateAndMount(
  root: Root,
  designId: string,
  options: OpenOptions,
): void {
  act(() => {
    const store = useConfiguratorStore.getState();
    store.hydrate({
      design: options.design ?? KITCHEN_L_DESIGN,
      designId,
      revision: "1",
      canWrite: options.canWrite ?? true,
    });
    if (options.isProbeAttached !== false) {
      store.attachBodyProbe(createFakeProbeFactory());
    }
    if (options.isClearingNeighbours === false) return;
    for (const id of DELETED_FIRST) {
      store.select({ kind: "placement", id });
      store.remove();
    }
    store.deselect();
  });
  act(() => {
    root.render(createElement(PanelAsTheScreenMountsIt));
  });
}

export function selectPlacement(id: string): void {
  act(() => {
    useConfiguratorStore.getState().select({ kind: "placement", id });
  });
}

export function selectVoid(id: string): void {
  act(() => {
    useConfiguratorStore.getState().select({ kind: "void", id });
  });
}
