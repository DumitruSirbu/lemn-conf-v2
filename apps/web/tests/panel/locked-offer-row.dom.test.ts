// @vitest-environment happy-dom
//
// M21 W5 S7, as the screen mounts it: the real `usePanelView` and `EditorPanel` over the real store, with the page's list in
// it. A locked row is shown, last, `aria-disabled` and never `disabled`, with its reason inside the button; a press
// changes nothing; and with nothing locked the rows' markup is the markup there always was.
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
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
} from "../support/premium-candidates";
import { ro } from "../support/romanian-content";

const LOCKED_ROW = `offer-${PREMIUM_TYPE_ID}`;
const USABLE_ROW = "offer-wall-cabinet";

let container: HTMLDivElement;
let root: Root;
let fetchCalls: number;
let openedPanels = 0;

function PanelAsTheScreenMountsIt() {
  return createElement(EditorPanel, { view: usePanelView() });
}

function openPanel(lockedTypes: readonly string[], canWrite = true): void {
  openedPanels += 1;
  useConfiguratorStore.getState().hydrate({
    design: KITCHEN_L_DESIGN,
    // A design of its own each time: a press leaves a save waiting, and a hydrate of the same id keeps what is waiting.
    designId: `locked-offers-${String(openedPanels)}`,
    revision: "1",
    canWrite,
  });
  useConfiguratorStore.getState().applyCabinetLocks(lockedTypes);
  useConfiguratorStore.getState().attachBodyProbe(createFakeProbeFactory());
  useConfiguratorStore
    .getState()
    .select({ kind: "placement", id: FIRST_WALL_UNIT });
  act(() => {
    root.render(createElement(PanelAsTheScreenMountsIt));
  });
}

function rowIds(): string[] {
  return [
    ...container.querySelectorAll<HTMLElement>(
      '[data-testid="replace-rows"] button',
    ),
  ].map((button) => button.dataset.testid ?? "");
}

function row(testId: string): HTMLButtonElement {
  const found = container.querySelector<HTMLButtonElement>(
    `[data-testid="${testId}"]`,
  );
  if (found === null) throw new Error(`the panel draws no ${testId}`);
  return found;
}

function rowsMarkup(): string {
  return (
    container.querySelector('[data-testid="replace-rows"]')?.innerHTML ?? ""
  );
}

beforeEach(() => {
  fetchCalls = 0;
  vi.stubGlobal("fetch", () => {
    fetchCalls += 1;
    return new Promise<Response>(() => undefined);
  });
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

describe("the locked row on the mounted panel", () => {
  it("is the last row, aria-disabled and not disabled, with its reason and the lock inside the button", () => {
    openPanel([PREMIUM_TYPE_ID]);

    const locked = row(LOCKED_ROW);

    expect(rowIds().at(-1)).toBe(LOCKED_ROW);
    expect(locked.getAttribute("aria-disabled")).toBe("true");
    expect(locked.hasAttribute("disabled")).toBe(false);
    expect(locked.textContent).toContain(ro.panel.offerLocked);
    const lock = locked.querySelector("svg");
    expect(lock?.getAttribute("aria-hidden")).toBe("true");
  });

  it("is reached by Tab and acts on neither a click nor a key: the design, the selection and the save queue stay", () => {
    openPanel([PREMIUM_TYPE_ID]);
    const locked = row(LOCKED_ROW);
    const held = useConfiguratorStore.getState();

    locked.focus();
    expect(document.activeElement).toBe(locked);
    act(() => {
      locked.click();
      locked.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
      locked.dispatchEvent(
        new KeyboardEvent("keydown", { key: " ", bubbles: true }),
      );
    });

    const after = useConfiguratorStore.getState();
    expect(after.design).toBe(held.design);
    expect(after.selection).toBe(held.selection);
    expect(after.lastRejection).toBeNull();
    expect(fetchCalls).toBe(0);
  });

  it("leaves a usable row pressable, which does swap the body (the control)", () => {
    openPanel([PREMIUM_TYPE_ID]);
    const held = useConfiguratorStore.getState().design;

    act(() => {
      row(USABLE_ROW).click();
    });

    expect(useConfiguratorStore.getState().design).not.toBe(held);
  });

  it("lists the same rows the unlocked panel does, with the locked one moved to the end", () => {
    openPanel([]);
    const unlocked = rowIds();
    expect(unlocked).toContain(LOCKED_ROW);

    openPanel([PREMIUM_TYPE_ID]);
    const locked = rowIds();

    expect([...locked].sort()).toEqual([...unlocked].sort());
    expect(locked.filter((id) => id !== LOCKED_ROW)).toEqual(
      unlocked.filter((id) => id !== LOCKED_ROW),
    );
    expect(locked.at(-1)).toBe(LOCKED_ROW);
  });

  it("keeps the native disabled and the read-only reason on a read-only panel, and still puts the row last", () => {
    openPanel([PREMIUM_TYPE_ID], false);

    const locked = row(LOCKED_ROW);

    expect(locked.hasAttribute("disabled")).toBe(true);
    expect(locked.hasAttribute("aria-disabled")).toBe(false);
    expect(locked.textContent).not.toContain(ro.panel.offerLocked);
    expect(rowIds().at(-1)).toBe(LOCKED_ROW);
  });
});

describe("with nothing locked", () => {
  it("draws the rows' markup as it always did, whatever the list says about types that are not offered", () => {
    openPanel([]);
    const plain = rowsMarkup();

    openPanel(["tall-fridge-housing"]);

    expect(plain).toContain(LOCKED_ROW);
    expect(rowsMarkup()).toBe(plain);
    expect(plain).not.toContain("data-locked");
    expect(plain).not.toContain("aria-disabled");
    expect(plain).not.toContain("<svg");
  });
});
