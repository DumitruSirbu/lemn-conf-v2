// @vitest-environment happy-dom
//
// The phone sheet's collapsed and open states on the mounted panel: the real `usePanelView` feeding the real
// `EditorPanel` over the real store. happy-dom applies no CSS-module rule, so what is asserted is the markup the
// stylesheet reads (`data-sheet` on the shell, `data-shown` on each section's slot, `aria-current` on the buttons) and
// the lifetime of that state; whether a hidden section is invisible and unfocusable is measured in the browser
// (`tests/e2e/phone-sheet.e2e.spec.ts`).
import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import { act, createElement, useLayoutEffect } from "react";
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
import { ro } from "../support/romanian-content";

/** On wall B of the seeded L, with the fridge strip deleted: a neighbour on each side, so both moves are on offer. */
const SELECTED_ID = "p6";
const OTHER_CABINET_ID = "p5";
/** Wider than any wall: the engine refuses it, whichever cabinet is selected. */
const WIDTH_NO_COLUMN_CAN_TAKE_MM = 100_000;
const DELETED_FIRST = ["p7", "p24"] as const;

/** A new id for every opening: a save a case left waiting is restored over a design hydrated under the same id. */
let openings = 0;

let container: HTMLDivElement;
let root: Root;
const commits: { selectionId: string; sheet: string | null }[] = [];

/** What `ConfigureScreen` does with the two, plus a record of what each commit painted: a layout effect on the parent
 *  runs after the child's DOM is committed, so a frame painted at the wrong state shows up as an entry. */
function PanelAsTheScreenMountsIt() {
  const view = usePanelView();
  useLayoutEffect(() => {
    commits.push({
      selectionId: useConfiguratorStore.getState().selection?.id ?? "",
      sheet: shell()?.getAttribute("data-sheet") ?? null,
    });
  });
  return createElement(EditorPanel, { view });
}

function openThePanelOn(
  options: { readonly canWrite?: boolean; readonly design?: Design } = {},
): void {
  act(() => {
    const store = useConfiguratorStore.getState();
    store.hydrate({
      design: options.design ?? KITCHEN_L_DESIGN,
      designId: `phone-sheet-${String(openings++)}`,
      revision: "1",
      canWrite: options.canWrite ?? true,
    });
    store.attachBodyProbe(createFakeProbeFactory());
    for (const id of DELETED_FIRST) {
      store.select({ kind: "placement", id });
      store.remove();
    }
  });
  act(() => {
    root.render(createElement(PanelAsTheScreenMountsIt));
  });
  pick(SELECTED_ID);
}

function pick(id: string): void {
  act(() => {
    useConfiguratorStore.getState().select({ kind: "placement", id });
  });
}

function shell(): HTMLElement | null {
  return container.querySelector<HTMLElement>('[data-testid="editor-panel"]');
}

function elementAt(testId: string): HTMLElement {
  const element = container.querySelector<HTMLElement>(
    `[data-testid="${testId}"]`,
  );
  if (element === null) throw new Error(`the panel draws no ${testId}`);
  return element;
}

function press(element: HTMLElement): void {
  act(() => {
    element.click();
  });
}

function sheetState(): string | null {
  return elementAt("editor-panel").getAttribute("data-sheet");
}

/** The kinds of the section slots the stylesheet would show. */
function shownKinds(): string[] {
  return [
    ...container.querySelectorAll<HTMLElement>('[data-shown="true"]'),
  ].map((slot) => slot.dataset.sheetSection ?? "");
}

function markedButtons(): string[] {
  return [
    ...elementAt("section-nav").querySelectorAll<HTMLElement>(
      '[aria-current="true"]',
    ),
  ].map((button) => button.dataset.testid ?? "");
}

function placementsNow(): string {
  return JSON.stringify(useConfiguratorStore.getState().design.placements);
}

beforeEach(() => {
  // A command is a save, and this store's save is a real request: held open, never answered.
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  commits.length = 0;
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  useConfiguratorStore.getState().detachBodyProbe();
  useConfiguratorStore.getState().deselect();
});

describe("the sheet when a cabinet is picked", () => {
  it("opens collapsed, with every section still in the markup and no button marked", () => {
    openThePanelOn();

    expect(sheetState()).toBe("collapsed");
    expect(shownKinds()).toEqual([]);
    expect(markedButtons()).toEqual([]);
    for (const kind of ["replace", "finish", "handle"]) {
      expect(elementAt(`section-${kind}`)).toBeDefined();
    }
  });

  it("keeps the position row outside the slots the phone hides", () => {
    openThePanelOn();

    expect(
      elementAt("section-position").closest("[data-sheet-section]"),
    ).toBeNull();
  });

  it("draws an icon above each button's label that a reader and the button's text both skip", () => {
    openThePanelOn();

    const buttons = [...elementAt("section-nav").querySelectorAll("button")];

    expect(buttons.length).toBeGreaterThan(1);
    for (const button of buttons) {
      const icon = button.querySelector("svg");
      expect(icon?.getAttribute("aria-hidden")).toBe("true");
      expect(icon?.querySelector("title")).toBeNull();
      expect(button.firstElementChild).toBe(icon);
    }
  });

  it("offers one button per section with a separator before the replace count", () => {
    openThePanelOn();

    const replace = elementAt("section-nav-replace");
    const rowCount = container.querySelectorAll(
      '[data-testid^="offer-"]',
    ).length;
    expect(rowCount).toBeGreaterThan(0);
    expect(replace.textContent).toBe(
      `${ro.panel.replaceTitleOccupied} ${String(rowCount)}`,
    );
    expect(elementAt("section-nav").getAttribute("aria-label")).toBe(
      ro.panel.sectionNavLabel,
    );
  });
});

describe("pressing a section button", () => {
  it("opens the sheet at that section and marks only that button", () => {
    openThePanelOn();

    press(elementAt("section-nav-finish"));

    expect(sheetState()).toBe("open");
    expect(shownKinds()).toEqual(["finish"]);
    expect(markedButtons()).toEqual(["section-nav-finish"]);
  });

  it("moves the mark to the next section when another button is pressed", () => {
    openThePanelOn();
    press(elementAt("section-nav-finish"));

    press(elementAt("section-nav-handle"));

    expect(shownKinds()).toEqual(["handle"]);
    expect(markedButtons()).toEqual(["section-nav-handle"]);
  });

  it("does nothing when the marked button is pressed again", () => {
    openThePanelOn();
    press(elementAt("section-nav-finish"));
    elementAt("panel-body").scrollTop = 240;
    const before = elementAt("editor-panel").outerHTML;

    press(elementAt("section-nav-finish"));

    expect(elementAt("editor-panel").outerHTML).toBe(before);
    expect(elementAt("panel-body").scrollTop).toBe(240);
  });

  it("leaves focus on the button that was pressed", () => {
    openThePanelOn();
    const button = elementAt("section-nav-handle");
    button.focus();

    press(button);

    expect(elementAt("section-nav-handle")).toBe(button);
    expect(document.activeElement).toBe(button);
  });

  it("starts the new section at its top, not where the last one was scrolled to", () => {
    openThePanelOn();
    press(elementAt("section-nav-replace"));
    elementAt("panel-body").scrollTop = 240;

    press(elementAt("section-nav-finish"));

    expect(elementAt("panel-body").scrollTop).toBe(0);
  });

  it("stays pressable, never disabled, when this browser cannot write", () => {
    openThePanelOn({ canWrite: false });

    const buttons = [...elementAt("section-nav").querySelectorAll("button")];
    expect(buttons.length).toBeGreaterThan(1);
    for (const button of buttons) {
      expect(button.disabled).toBe(false);
      expect(button.hasAttribute("aria-disabled")).toBe(false);
    }
    press(elementAt("section-nav-finish"));
    expect(markedButtons()).toEqual(["section-nav-finish"]);
  });
});

describe("how long the open section lives", () => {
  it("opens collapsed again when the same cabinet is picked after the sheet was dismissed", () => {
    openThePanelOn();
    press(elementAt("section-nav-handle"));
    act(() => {
      useConfiguratorStore.getState().deselect();
    });

    pick(SELECTED_ID);

    expect(sheetState()).toBe("collapsed");
    expect(markedButtons()).toEqual([]);
  });

  it("opens collapsed again when the sheet was dismissed with its × button", () => {
    openThePanelOn();
    press(elementAt("section-nav-handle"));
    press(elementAt("panel-close"));

    pick(SELECTED_ID);

    expect(sheetState()).toBe("collapsed");
  });

  it("opens collapsed again after Gata", () => {
    openThePanelOn();
    press(elementAt("section-nav-finish"));
    press(elementAt("panel-done"));

    pick(SELECTED_ID);

    expect(sheetState()).toBe("collapsed");
  });

  it("collapses when another cabinet is picked", () => {
    openThePanelOn();
    press(elementAt("section-nav-handle"));

    pick(OTHER_CABINET_ID);

    expect(sheetState()).toBe("collapsed");
  });

  it("never paints the next cabinet's sheet open at the previous cabinet's section", () => {
    openThePanelOn();
    press(elementAt("section-nav-handle"));
    commits.length = 0;

    pick(OTHER_CABINET_ID);

    const paintedForTheNewCabinet = commits.filter(
      (commit) => commit.selectionId === OTHER_CABINET_ID,
    );
    expect(paintedForTheNewCabinet.length).toBeGreaterThan(0);
    expect(paintedForTheNewCabinet.map((commit) => commit.sheet)).toEqual(
      paintedForTheNewCabinet.map(() => "collapsed"),
    );
  });

  it("leaves the sheet where it is when the selected cabinet is tapped again", () => {
    openThePanelOn();
    press(elementAt("section-nav-finish"));

    pick(SELECTED_ID);

    expect(sheetState()).toBe("open");
    expect(markedButtons()).toEqual(["section-nav-finish"]);
  });

  it("stays open at the replace list through a swap, which selects a body with a new id", () => {
    openThePanelOn();
    press(elementAt("section-nav-replace"));
    const idBefore = useConfiguratorStore.getState().selection?.id;
    const replacement = container.querySelector<HTMLElement>(
      '[data-testid^="offer-"][data-current="false"]',
    );
    if (replacement === null) throw new Error("the panel offers no swap");

    press(replacement);

    expect(useConfiguratorStore.getState().selection?.id).not.toBe(idBefore);
    expect(sheetState()).toBe("open");
    expect(markedButtons()).toEqual(["section-nav-replace"]);
  });

  it("stays open at the finish section when a colour is chosen", () => {
    openThePanelOn();
    press(elementAt("section-nav-finish"));
    const designBefore = useConfiguratorStore.getState().design;

    press(elementAt("finish-pal.antracit"));

    expect(useConfiguratorStore.getState().design).not.toBe(designBefore);
    expect(markedButtons()).toEqual(["section-nav-finish"]);
  });

  it("stays open at the handle section through a move and an extension of the cabinet", () => {
    openThePanelOn();
    press(elementAt("section-nav-handle"));
    const placementsBefore = placementsNow();

    press(elementAt("position-move-left"));
    const afterTheMove = placementsNow();
    const extension = container.querySelector<HTMLElement>(
      '[data-testid^="position-extend-"]',
    );
    if (extension === null) throw new Error("the row offers no extension");
    press(extension);

    expect(afterTheMove).not.toBe(placementsBefore);
    expect(placementsNow()).not.toBe(afterTheMove);
    expect(useConfiguratorStore.getState().selection?.id).toBe(SELECTED_ID);
    expect(markedButtons()).toEqual(["section-nav-handle"]);
    expect(sheetState()).toBe("open");
  });

  it("stays open when the whole kitchen changes from the settings sheet and the selection is carried", () => {
    openThePanelOn();
    press(elementAt("section-nav-handle"));
    const designBefore = useConfiguratorStore.getState().design;

    act(() => {
      useConfiguratorStore
        .getState()
        .setHardwareTier("premium", ["standard", "premium"]);
    });

    expect(useConfiguratorStore.getState().design).not.toBe(designBefore);
    expect(useConfiguratorStore.getState().selection?.id).toBe(SELECTED_ID);
    expect(markedButtons()).toEqual(["section-nav-handle"]);
  });

  it("opens the slot at its one section when removing the cabinet leaves a slot selected", () => {
    openThePanelOn();
    press(elementAt("section-nav-handle"));

    press(elementAt("panel-remove"));

    expect(useConfiguratorStore.getState().selection?.kind).toBe("void");
    expect(sheetState()).toBe("open");
    expect(markedButtons()).toEqual(["section-nav-replace"]);
    expect(shownKinds()).toEqual(["replace"]);
  });

  it("opens a picked slot at its one section", () => {
    openThePanelOn();
    press(elementAt("panel-remove"));
    const slot = useConfiguratorStore.getState().selection;
    if (slot?.kind !== "void") throw new Error("expected a slot selected");
    act(() => {
      useConfiguratorStore.getState().deselect();
    });

    act(() => {
      useConfiguratorStore.getState().select(slot);
    });

    expect(sheetState()).toBe("open");
    expect(markedButtons()).toEqual(["section-nav-replace"]);
  });

  it("stays on the replace list when a slot is filled and the new body is selected", () => {
    openThePanelOn();
    press(elementAt("panel-remove"));
    const replacement = container.querySelector<HTMLElement>(
      '[data-testid^="offer-"]',
    );
    if (replacement === null) throw new Error("the slot offers nothing");

    press(replacement);

    expect(useConfiguratorStore.getState().selection?.kind).toBe("placement");
    expect(markedButtons()).toEqual(["section-nav-replace"]);
  });

  it("is fresh when the editor screen is built again over the same store", () => {
    openThePanelOn();
    press(elementAt("section-nav-handle"));
    act(() => {
      root.render(createElement("div"));
    });

    act(() => {
      root.render(createElement(PanelAsTheScreenMountsIt));
    });

    expect(sheetState()).toBe("collapsed");
  });

  it("does not read the viewport, so crossing 900 px changes nothing about it", () => {
    const matchMedia = vi.fn();
    vi.stubGlobal("matchMedia", matchMedia);
    openThePanelOn();
    press(elementAt("section-nav-handle"));
    const before = elementAt("editor-panel").outerHTML;

    vi.stubGlobal("innerWidth", 1440);
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });

    expect(matchMedia).not.toHaveBeenCalled();
    expect(elementAt("editor-panel").outerHTML).toBe(before);
  });
});

describe("a refusal", () => {
  function refuseAWidth(): void {
    act(() => {
      useConfiguratorStore.getState().setWidth(WIDTH_NO_COLUMN_CAN_TAKE_MM);
    });
  }

  it("sits in the always-shown region while the sheet is collapsed", () => {
    openThePanelOn();

    refuseAWidth();

    expect(sheetState()).toBe("collapsed");
    expect(
      elementAt("panel-rejection").closest("[data-sheet-section]"),
    ).toBeNull();
  });

  it("sits in the always-shown region while a section is open", () => {
    openThePanelOn();
    press(elementAt("section-nav-width"));

    refuseAWidth();

    expect(sheetState()).toBe("open");
    expect(markedButtons()).toEqual(["section-nav-width"]);
    expect(
      elementAt("panel-rejection").closest("[data-sheet-section]"),
    ).toBeNull();
  });
});

describe("the arrow keys", () => {
  function arrowOn(target: HTMLElement, key: "ArrowLeft" | "ArrowRight") {
    act(() => {
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    });
  }

  it("stands outside the position row, so its keys cannot reach a section button", () => {
    openThePanelOn();

    expect(
      elementAt("section-nav").closest('[data-testid="position-row"]'),
    ).toBeNull();
    expect(
      elementAt("section-position").contains(elementAt("section-nav")),
    ).toBe(false);
  });

  it("move nothing while focus is on a section button", () => {
    openThePanelOn();
    const before = placementsNow();

    arrowOn(elementAt("section-nav-finish"), "ArrowLeft");
    arrowOn(elementAt("section-nav-finish"), "ArrowRight");

    expect(placementsNow()).toBe(before);
  });

  it("still move a cabinet from inside the position row, which is what the control above rules out", () => {
    openThePanelOn();
    const before = placementsNow();

    arrowOn(elementAt("position-move-left"), "ArrowLeft");

    expect(placementsNow()).not.toBe(before);
  });
});
