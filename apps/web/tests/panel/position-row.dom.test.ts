// @vitest-environment happy-dom
//
// The *Poziție* row as the screen mounts it: the real `usePanelView` feeding the real `EditorPanel` over the
// real store. What is asserted here is what no model test can see: which keys reach the row, that a refused
// control stays reachable by Tab, and that the notice the panel announces is the one the action earned.
import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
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
import { ro } from "../support/romanian-content";

/** On wall B of the seeded L: with the fridge strip deleted, `p6` has a neighbour on each side and a gap beside it
 *  to extend into. Wall B crosses on screen in a left-hand room, so the screen's left is the wall's higher side. */
const SELECTED_ID = "p6";
const DELETED_FIRST = ["p7", "p24"] as const;

/** A new id for every opening: a save a case left waiting is restored over a design hydrated under the same id. */
let openings = 0;

let container: HTMLDivElement;
let root: Root;

function PanelAsTheScreenMountsIt() {
  return createElement(EditorPanel, { view: usePanelView() });
}

function openTheRowOn(
  options: {
    readonly canWrite?: boolean;
    readonly design?: Design;
    readonly alsoDeleted?: readonly string[];
  } = {},
): void {
  act(() => {
    useConfiguratorStore.getState().hydrate({
      design: options.design ?? KITCHEN_L_DESIGN,
      designId: `position-row-${String(openings++)}`,
      revision: "1",
      canWrite: options.canWrite ?? true,
    });
    useConfiguratorStore.getState().attachBodyProbe(createFakeProbeFactory());
    for (const id of [...DELETED_FIRST, ...(options.alsoDeleted ?? [])]) {
      useConfiguratorStore.getState().select({ kind: "placement", id });
      useConfiguratorStore.getState().remove();
    }
    useConfiguratorStore
      .getState()
      .select({ kind: "placement", id: SELECTED_ID });
  });
  act(() => {
    root.render(createElement(PanelAsTheScreenMountsIt));
  });
}

function elementAt(testId: string): HTMLElement {
  const element = container.querySelector<HTMLElement>(
    `[data-testid="${testId}"]`,
  );
  if (element === null) throw new Error(`the panel draws no ${testId}`);
  return element;
}

function pressKey(target: HTMLElement, key: string): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  });
}

function press(element: HTMLElement): void {
  act(() => {
    element.click();
  });
}

function placementsNow(): string {
  return JSON.stringify(useConfiguratorStore.getState().design.placements);
}

function noticeText(): string {
  return elementAt("panel-notice").textContent;
}

beforeEach(() => {
  // A command is a save, and this store's save is a real request: held open, never answered.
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
  useConfiguratorStore.getState().detachBodyProbe();
  useConfiguratorStore.getState().deselect();
});

describe("the row on the mounted panel", () => {
  it("stands above the replace list, with a move at each end and an Extinde between", () => {
    openTheRowOn();

    const position = elementAt("section-position");
    const replace = elementAt("section-replace");
    const row = elementAt("position-row");
    const testIds = [...row.querySelectorAll("button")].map((button) =>
      button.getAttribute("data-testid"),
    );

    expect(
      position.compareDocumentPosition(replace) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(testIds[0]).toBe("position-move-left");
    expect(testIds.at(-1)).toBe("position-move-right");
    expect(testIds.slice(1, -1).length).toBeGreaterThan(0);
  });

  it("draws all four controls when a gap abuts the cabinet on each side", () => {
    openTheRowOn({ alsoDeleted: ["p5", "p22"] });

    const testIds = [
      ...elementAt("position-row").querySelectorAll("button"),
    ].map((button) => button.getAttribute("data-testid"));

    expect(testIds).toEqual([
      "position-move-left",
      "position-extend-left",
      "position-extend-right",
      "position-move-right",
    ]);
  });

  it("labels the move buttons with the catalogue's words", () => {
    openTheRowOn();

    expect(elementAt("position-move-left").textContent).toContain(
      ro.panel.position.moveLeft,
    );
    expect(elementAt("position-move-right").textContent).toContain(
      ro.panel.position.moveRight,
    );
  });
});

describe("pressing a move", () => {
  it("moves the selected cabinet, keeps it selected and the panel open, and confirms in the notice", () => {
    openTheRowOn();
    const before = placementsNow();

    press(elementAt("position-move-left"));

    expect(placementsNow()).not.toBe(before);
    expect(useConfiguratorStore.getState().selection).toEqual({
      kind: "placement",
      id: SELECTED_ID,
    });
    expect(
      container.querySelector('[data-testid="editor-panel"]'),
    ).not.toBeNull();
    const notice = elementAt("panel-notice");
    expect(notice.getAttribute("role")).toBe("status");
    expect(noticeText()).toBe(ro.panel.position.confirmMovedLeft);
    expect(notice.querySelector("button")).toBeNull();
  });

  it("says nothing before anything was pressed", () => {
    openTheRowOn();

    expect(noticeText()).toBe("");
  });

  it("confirms an extension with the width it ended at", () => {
    openTheRowOn();
    const extend = elementAt("position-extend-left");
    const before = placementsNow();

    press(extend);

    expect(placementsNow()).not.toBe(before);
    expect(noticeText()).toBe(
      ro.panel.position.confirmExtended(
        useConfiguratorStore
          .getState()
          .records.find(({ id }) => id === SELECTED_ID)?.widthMm ?? 0,
      ),
    );
  });

  it("lets the confirmation go once the kitchen is edited some other way", () => {
    openTheRowOn();
    press(elementAt("position-move-left"));
    expect(noticeText()).toBe(ro.panel.position.confirmMovedLeft);

    press(elementAt("handle-push"));

    expect(noticeText()).toBe("");
  });

  it("does not carry the confirmation over to another cabinet", () => {
    openTheRowOn();
    press(elementAt("position-move-left"));
    expect(noticeText()).not.toBe("");

    act(() => {
      useConfiguratorStore.getState().select({ kind: "placement", id: "p5" });
    });

    expect(noticeText()).toBe("");
  });
});

describe("the arrow keys", () => {
  it("move the cabinet while focus is on a button of the row, exactly as the button does", () => {
    openTheRowOn();
    press(elementAt("position-move-left"));
    const byTheButton = placementsNow();

    openTheRowOn();
    pressKey(elementAt("position-move-left"), "ArrowLeft");

    expect(placementsNow()).toBe(byTheButton);
    expect(noticeText()).toBe(ro.panel.position.confirmMovedLeft);
  });

  it("send ← to the screen's left and → to the screen's right, from any button of the row", () => {
    openTheRowOn();
    const initial = placementsNow();
    pressKey(elementAt("position-move-right"), "ArrowLeft");
    const afterLeft = placementsNow();

    openTheRowOn();
    pressKey(elementAt("position-move-left"), "ArrowRight");
    const afterRight = placementsNow();

    expect(afterLeft).not.toBe(initial);
    expect(afterRight).not.toBe(initial);
    expect(afterLeft).not.toBe(afterRight);
  });

  it("do nothing when the width stepper has the focus", () => {
    openTheRowOn();
    const before = placementsNow();

    pressKey(elementAt("width-step-wider"), "ArrowLeft");
    pressKey(elementAt("width-step-wider"), "ArrowRight");

    expect(placementsNow()).toBe(before);
  });

  it("do nothing in a text field outside the row", () => {
    openTheRowOn();
    const field = document.createElement("input");
    field.type = "text";
    container.append(field);
    const before = placementsNow();

    pressKey(field, "ArrowLeft");
    pressKey(field, "ArrowRight");

    expect(placementsNow()).toBe(before);
  });

  it("do nothing on the panel's own header or footer", () => {
    openTheRowOn();
    const before = placementsNow();

    pressKey(elementAt("panel-close"), "ArrowLeft");
    pressKey(elementAt("panel-done"), "ArrowRight");

    expect(placementsNow()).toBe(before);
  });

  it("ignore a held key's repeats, so one press is one swap", () => {
    openTheRowOn();
    const initial = placementsNow();
    const left = elementAt("position-move-left");

    act(() => {
      left.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowLeft",
          repeat: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(placementsNow()).toBe(initial);

    pressKey(left, "ArrowLeft");
    expect(placementsNow()).not.toBe(initial);
  });

  it.each(
    (["altKey", "ctrlKey", "metaKey", "shiftKey"] as const).flatMap(
      (modifier) =>
        (["ArrowLeft", "ArrowRight"] as const).map(
          (key) => [modifier, key] as const,
        ),
    ),
  )(
    "ignore %s held with %s, a chord that belongs to the browser, and still move on the plain key",
    (modifier, key) => {
      openTheRowOn();
      const before = placementsNow();
      const target = elementAt("position-move-left");

      act(() => {
        target.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            [modifier]: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      expect(placementsNow()).toBe(before);

      pressKey(target, key);
      expect(placementsNow()).not.toBe(before);
    },
  );

  it("ignore every other key", () => {
    openTheRowOn();
    const before = placementsNow();

    pressKey(elementAt("position-move-left"), "ArrowUp");
    pressKey(elementAt("position-move-left"), "a");

    expect(placementsNow()).toBe(before);
  });
});

describe("a refused move", () => {
  function openOnACabinetWithARefusedMove(): HTMLElement {
    openTheRowOn();
    const records = useConfiguratorStore.getState().records;
    for (const { id } of records) {
      act(() => {
        useConfiguratorStore.getState().select({ kind: "placement", id });
      });
      const refused = container.querySelector<HTMLElement>(
        '[data-testid^="position-move-"][aria-disabled="true"]',
      );
      if (refused) return refused;
    }
    throw new Error("no cabinet of the seeded kitchen has a refused move");
  }

  it("stays in the tab order, announces its reason, and does nothing when pressed", () => {
    const refused = openOnACabinetWithARefusedMove();
    const before = placementsNow();

    press(refused);
    pressKey(
      refused,
      refused.dataset.side === "left" ? "ArrowLeft" : "ArrowRight",
    );

    expect(refused.hasAttribute("disabled")).toBe(false);
    expect(refused.tabIndex).toBeGreaterThanOrEqual(0);
    const shownReason =
      refused.querySelector('[class*="chipReason"]')?.textContent ?? "";
    expect(shownReason).not.toBe("");
    expect(refused.getAttribute("aria-label")).toContain(shownReason);
    expect(placementsNow()).toBe(before);
    expect(noticeText()).toBe("");
  });
});

describe("a panel that may not write", () => {
  it("disables every control of the row, and no press or key changes the kitchen", () => {
    openTheRowOn({ canWrite: false });
    const buttons = [
      ...elementAt("position-row").querySelectorAll<HTMLElement>("button"),
    ];
    const before = placementsNow();

    for (const button of buttons) {
      press(button);
      pressKey(button, "ArrowLeft");
      pressKey(button, "ArrowRight");
    }

    expect(buttons.length).toBeGreaterThanOrEqual(3);
    for (const button of buttons) {
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.getAttribute("aria-label")).toContain(
        ro.panel.readOnlyReason,
      );
    }
    expect(placementsNow()).toBe(before);
  });
});
