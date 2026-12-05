// @vitest-environment happy-dom
//
// The canvas handles as the screen mounts them: the real `usePanelView` feeding the real `EditorPanel` and the real
// `SelectionHandles` over the real store, with a real camera and room behind the projection. What is asserted is what
// no layout test can see: that a handle and the panel's row give one answer for one state, that hovering previews
// without touching the design, that a click applies exactly one action and outlines what it moved, and that a pointer
// on a handle never reaches an ancestor's listener (the canvas's orbit is one).
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import { CAMERA_FIELD_OF_VIEW_DEGREES } from "@lemnaria/three-adapter";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/use-content", async () => {
  const { ro } = await import("../support/romanian-content");
  return { useContent: () => ro };
});

import { EditorPanel } from "@/panel/editor-panel";
import {
  applyPositionAction,
  usePositionOutcome,
} from "@/panel/position-actions";
import { usePanelView } from "@/panel/use-panel-view";
import {
  APPLIED_OUTLINE_MS,
  clearPositionOutline,
  usePositionOutline,
} from "@/scene/position-outline";
import { registerSceneView } from "@/scene/scene-projection-registry";
import { projectionOf } from "@/scene/scene-projection";
import { SelectionHandles } from "@/scene/selection-handles";
import { useConfiguratorStore } from "@/store/configurator-store";

import { createFakeProbeFactory } from "../support/fake-body-probe";
import { declarationsFor } from "../support/css-declarations";
import { ro } from "../support/romanian-content";

/** On wall B of the seeded L: with the fridge strip deleted, `p6` has a neighbour on each side and a gap beside it. */
const SELECTED_ID = "p6";
const DELETED_FIRST = ["p7", "p24"] as const;

let openings = 0;

let container: HTMLDivElement;
let root: Root;
let unregisterScene: () => void;

function ScreenWithHandles() {
  const view = usePanelView();
  return createElement("div", null, [
    createElement(SelectionHandles, { key: "handles", view }),
    createElement(EditorPanel, { key: "panel", view }),
  ]);
}

function sceneSeenFrom(eye: readonly [number, number, number]): () => void {
  const canvas = document.createElement("canvas");
  Object.defineProperty(canvas, "clientWidth", { value: 1440 });
  Object.defineProperty(canvas, "clientHeight", { value: 900 });
  const camera = new THREE.PerspectiveCamera(
    CAMERA_FIELD_OF_VIEW_DEGREES,
    1440 / 900,
    0.01,
    500,
  );
  camera.position.set(...eye);
  camera.lookAt(1.6, 1.35, 0.85);
  return registerSceneView(
    projectionOf({ camera, canvas, room: new THREE.Group() }),
  );
}

function openOn(
  options: {
    readonly selectedId?: string;
    readonly canWrite?: boolean;
    readonly design?: Design;
  } = {},
): void {
  act(() => {
    useConfiguratorStore.getState().hydrate({
      design: options.design ?? KITCHEN_L_DESIGN,
      designId: `selection-handles-${String(openings++)}`,
      revision: "1",
      canWrite: options.canWrite ?? true,
    });
    useConfiguratorStore.getState().attachBodyProbe(createFakeProbeFactory());
    for (const id of DELETED_FIRST) {
      useConfiguratorStore.getState().select({ kind: "placement", id });
      useConfiguratorStore.getState().remove();
    }
    useConfiguratorStore
      .getState()
      .select({ kind: "placement", id: options.selectedId ?? SELECTED_ID });
  });
  act(() => {
    root.render(createElement(ScreenWithHandles));
  });
}

function handles(kind: "move" | "extend"): HTMLButtonElement[] {
  return [
    ...container.querySelectorAll<HTMLButtonElement>(
      `[data-testid="canvas-handle-${kind}"]`,
    ),
  ];
}

function handleOn(kind: "move" | "extend", side: string): HTMLButtonElement {
  const found = handles(kind).find(
    (handle) => handle.getAttribute("data-side") === side,
  );
  if (!found) throw new Error(`no ${kind} handle on the ${side} side`);
  return found;
}

function panelButtons(): HTMLButtonElement[] {
  const row = container.querySelector('[data-testid="position-row"]');
  if (row === null) throw new Error("the panel draws no position row");
  return [...row.querySelectorAll<HTMLButtonElement>("button")];
}

function placementsNow(): string {
  return JSON.stringify(useConfiguratorStore.getState().design.placements);
}

function hover(element: Element): void {
  act(() => {
    element.dispatchEvent(
      new MouseEvent("pointerover", { bubbles: true, cancelable: true }),
    );
  });
}

function leave(element: Element): void {
  act(() => {
    element.dispatchEvent(
      new MouseEvent("pointerout", { bubbles: true, cancelable: true }),
    );
  });
}

function click(element: Element): void {
  act(() => {
    (element as HTMLElement).click();
  });
}

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  unregisterScene = sceneSeenFrom([4.3, 3, 5.3]);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  unregisterScene();
  clearPositionOutline();
  useConfiguratorStore.getState().detachBodyProbe();
  useConfiguratorStore.getState().deselect();
  vi.useRealTimers();
});

describe("what is drawn", () => {
  it("stands a ‹ and a › on the selected body, each bound to the domain side of its own edge", () => {
    openOn();

    const moves = handles("move");

    expect(
      moves.map((handle) => handle.getAttribute("data-side")).sort(),
    ).toEqual(["higher", "lower"]);
    // Wall B reads reversed at the overview preset: its higher edge is the screen's left one.
    expect(handleOn("move", "higher").getAttribute("data-glyph")).toBe("‹");
    expect(handleOn("move", "lower").getAttribute("data-glyph")).toBe("›");
  });

  it("draws a +N in each gap the panel offers an Extinde into, and none where it offers none", () => {
    openOn();
    const offered = panelButtons().filter((button) =>
      button.getAttribute("data-testid")?.startsWith("position-extend"),
    );

    expect(handles("extend")).toHaveLength(offered.length);
    expect(offered.length).toBeGreaterThan(0);
  });

  it("draws nothing before the scene has registered a projection", () => {
    unregisterScene();
    openOn();

    expect(
      container.querySelector('[data-testid="canvas-handles"]'),
    ).toBeNull();
  });

  it("draws nothing for a void or with nothing selected", () => {
    openOn();
    act(() => {
      useConfiguratorStore.getState().deselect();
    });

    expect(
      container.querySelector('[data-testid="canvas-handles"]'),
    ).toBeNull();
  });
});

describe("one answer for the handles and the panel's row", () => {
  /** Every selectable placement in turn, so a state with a refused move is found rather than assumed. */
  function everyHandleAgreesWithARowButton(): number {
    let disabled = 0;
    for (const handle of [...handles("move"), ...handles("extend")]) {
      const name = handle.getAttribute("aria-label");
      const matches = panelButtons().filter(
        (button) => button.getAttribute("aria-label") === name,
      );
      expect(
        matches,
        `the row has one button named ${String(name)}`,
      ).toHaveLength(1);
      expect(handle.getAttribute("aria-disabled")).toBe(
        matches[0]?.getAttribute("aria-disabled"),
      );
      if (handle.getAttribute("aria-disabled") === "true") disabled += 1;
    }
    return disabled;
  }

  it("gives each handle the enablement and the reason of the row button it stands for, in a free state", () => {
    openOn();

    expect(everyHandleAgreesWithARowButton()).toBe(0);
  });

  it("gives the refusal's own sentence in a state where a move is refused", () => {
    openOn();
    const refusedAt = useConfiguratorStore
      .getState()
      .records.map((record) => record.id)
      .find((id) => {
        act(() => {
          useConfiguratorStore.getState().select({ kind: "placement", id });
        });
        return handles("move").some(
          (handle) => handle.getAttribute("aria-disabled") === "true",
        );
      });
    if (refusedAt === undefined) throw new Error("no refused move on the L");

    expect(everyHandleAgreesWithARowButton()).toBeGreaterThan(0);
    const refused = handles("move").find(
      (handle) => handle.getAttribute("aria-disabled") === "true",
    );
    expect(refused?.getAttribute("aria-label")).toContain(". ");
    expect(refused?.getAttribute("title")).toBeTruthy();
  });

  it("draws no handle where this browser cannot write, while the panel's row stays, disabled", () => {
    openOn({ canWrite: false });

    expect(handles("move")).toHaveLength(0);
    expect(handles("extend")).toHaveLength(0);
    expect(
      container.querySelector('[data-testid="canvas-handles"]'),
    ).toBeNull();
    expect(panelButtons().length).toBeGreaterThan(0);
    for (const button of panelButtons())
      expect(button.getAttribute("aria-disabled")).toBe("true");
  });
});

describe("hovering and focusing", () => {
  it("outlines both columns at their new places without touching the design", () => {
    openOn();
    const designBefore = useConfiguratorStore.getState().design;
    const placementsBefore = placementsNow();

    hover(handleOn("move", "higher"));

    const outline = usePositionOutline.getState().outline;
    expect(outline?.source).toBe("preview");
    expect(outline?.records.map((record) => record.id)).toContain(SELECTED_ID);
    expect(outline?.records.length).toBeGreaterThan(1);
    expect(useConfiguratorStore.getState().design).toBe(designBefore);
    expect(placementsNow()).toBe(placementsBefore);
  });

  it("outlines the extended column and labels the new width on a +N", () => {
    openOn();
    const designBefore = useConfiguratorStore.getState().design;
    const extend = handles("extend")[0];
    if (!extend) throw new Error("no +N handle");

    hover(extend);

    const outline = usePositionOutline.getState().outline;
    const extended = outline?.records.find(
      (record) => record.id === SELECTED_ID,
    );
    expect(outline?.source).toBe("preview");
    expect(extended?.widthMm).toBeGreaterThan(
      useConfiguratorStore
        .getState()
        .records.find((record) => record.id === SELECTED_ID)?.widthMm ?? 0,
    );
    expect(
      container.querySelector('[data-testid="canvas-handle-width"]')
        ?.textContent,
    ).toBe(ro.panel.widthValue(extended?.widthMm ?? 0));
    expect(useConfiguratorStore.getState().design).toBe(designBefore);
  });

  it("removes the outline and the label when the pointer leaves", () => {
    openOn();
    const extend = handles("extend")[0];
    if (!extend) throw new Error("no +N handle");
    hover(extend);

    leave(extend);

    expect(usePositionOutline.getState().outline).toBeNull();
    expect(
      container.querySelector('[data-testid="canvas-handle-width"]'),
    ).toBeNull();
  });

  it("outlines on keyboard focus and clears on blur, as on hover", () => {
    openOn();
    const move = handleOn("move", "higher");

    act(() => {
      move.focus();
    });
    expect(usePositionOutline.getState().outline?.source).toBe("preview");

    act(() => {
      move.blur();
    });
    expect(usePositionOutline.getState().outline).toBeNull();
  });

  it("shows nothing for a move the engine refuses", () => {
    openOn();
    const refusedId = useConfiguratorStore
      .getState()
      .records.map((record) => record.id)
      .find((id) => {
        act(() => {
          useConfiguratorStore.getState().select({ kind: "placement", id });
        });
        return handles("move").some(
          (handle) => handle.getAttribute("aria-disabled") === "true",
        );
      });
    if (refusedId === undefined) throw new Error("no refused move on the L");
    const refused = handles("move").find(
      (handle) => handle.getAttribute("aria-disabled") === "true",
    );

    hover(refused as Element);

    expect(usePositionOutline.getState().outline).toBeNull();
  });

  it("clears the outline when the handle that held the focus leaves the canvas", () => {
    openOn();
    act(() => {
      handleOn("move", "higher").focus();
    });
    expect(usePositionOutline.getState().outline).not.toBeNull();

    // The camera swings away from the kitchen: every anchor is off the canvas and the handles go.
    const away = new THREE.PerspectiveCamera(35, 1440 / 900, 0.01, 500);
    away.position.set(4.3, 3, 5.3);
    away.lookAt(9, 1.35, 12);
    act(() => {
      registerSceneView(
        projectionOf({
          camera: away,
          canvas: Object.assign(document.createElement("canvas"), {}),
          room: new THREE.Group(),
        }),
      );
    });

    expect(handles("move")).toHaveLength(0);
    expect(usePositionOutline.getState().outline).toBeNull();
  });

  it("clears the outline when the handles go away with the selection", () => {
    openOn();
    hover(handleOn("move", "higher"));
    expect(usePositionOutline.getState().outline).not.toBeNull();

    act(() => {
      useConfiguratorStore.getState().deselect();
    });

    expect(usePositionOutline.getState().outline).toBeNull();
  });
});

/** Selects the first cabinet of the seeded L whose move handle is refused, and returns that handle. */
function selectACabinetWithARefusedMoveHandle(): Element {
  for (const { id } of useConfiguratorStore.getState().records) {
    act(() => {
      useConfiguratorStore.getState().select({ kind: "placement", id });
    });
    const refused = handles("move").find(
      (handle) => handle.getAttribute("aria-disabled") === "true",
    );
    if (refused !== undefined) return refused;
  }
  throw new Error("no refused move on the L");
}

describe("clicking a handle", () => {
  it("applies exactly one action, the one the same side's row button applies", () => {
    openOn();
    const initial = placementsNow();
    const byTheRow = (() => {
      const row = panelButtons().find(
        (button) => button.getAttribute("data-testid") === "position-move-left",
      );
      click(row as Element);
      return placementsNow();
    })();

    openOn();
    let applications = 0;
    const stop = useConfiguratorStore.subscribe((state, previous) => {
      if (state.design !== previous.design) applications += 1;
    });
    // Wall B's higher edge is the screen's left one, which is what the row's left button moves towards.
    click(handleOn("move", "higher"));
    stop();

    expect(byTheRow).not.toBe(initial);
    expect(placementsNow()).toBe(byTheRow);
    expect(applications).toBe(1);
  });

  it("applies nothing from a refused handle", () => {
    openOn();
    const refusedHandle = selectACabinetWithARefusedMoveHandle();
    const before = placementsNow();

    click(refusedHandle);

    expect(placementsNow()).toBe(before);
    expect(usePositionOutline.getState().outline).toBeNull();
  });

  // DEVELOPMENT-SPEC §13.1, "Disable, don't warn": a refused control is disabled, and pressing it says nothing.
  it("raises no refusal for a click on a refused handle: it is disabled, not a way to be told off", () => {
    openOn();
    const refusedHandle = selectACabinetWithARefusedMoveHandle();

    click(refusedHandle);

    expect(useConfiguratorStore.getState().lastRejection).toBeNull();
    expect(
      container.querySelector('[data-testid="panel-rejection"]'),
    ).toBeNull();
  });

  it("keeps the same body selected and outlines it at the applied design, then lets the outline go", () => {
    vi.useFakeTimers();
    openOn();

    click(handleOn("move", "higher"));

    const outline = usePositionOutline.getState().outline;
    const applied = useConfiguratorStore.getState();
    expect(applied.selection).toEqual({ kind: "placement", id: SELECTED_ID });
    expect(outline?.source).toBe("applied");
    // The records outlined are the store's own, already applied: there is no pending state to wait out.
    for (const record of outline?.records ?? [])
      expect(applied.records).toContain(record);

    act(() => {
      vi.advanceTimersByTime(APPLIED_OUTLINE_MS);
    });
    expect(usePositionOutline.getState().outline).toBeNull();
  });

  it("keeps the applied outline when the pointer then leaves the handle", () => {
    vi.useFakeTimers();
    openOn();
    const move = handleOn("move", "higher");
    hover(move);

    click(move);
    leave(move);

    expect(usePositionOutline.getState().outline?.source).toBe("applied");
  });

  it("outlines an applied extension at the width it reached", () => {
    vi.useFakeTimers();
    openOn();
    const extend = handles("extend")[0];
    if (!extend) throw new Error("no +N handle");

    click(extend);

    const outlined = usePositionOutline
      .getState()
      .outline?.records.find((record) => record.id === SELECTED_ID);
    expect(outlined?.widthMm).toBe(
      useConfiguratorStore
        .getState()
        .records.find((record) => record.id === SELECTED_ID)?.widthMm,
    );
  });
});

function noticeText(): string {
  return (
    container.querySelector('[data-testid="panel-notice"]')?.textContent ?? ""
  );
}

describe("the confirmation after a handle click", () => {
  it("reads the row's own line for a move, in the panel's status notice", () => {
    openOn();
    expect(noticeText()).toBe("");

    // Wall B's higher edge is the screen's left one, which the row's left button also moves towards.
    click(handleOn("move", "higher"));

    expect(
      container
        .querySelector('[data-testid="panel-notice"]')
        ?.getAttribute("role"),
    ).toBe("status");
    expect(noticeText()).toBe(ro.panel.position.confirmMovedLeft);
  });

  it("reads the width the column ended at for an extension", () => {
    openOn();
    const extend = handles("extend")[0];
    if (!extend) throw new Error("no +N handle");

    click(extend);

    expect(noticeText()).toBe(
      ro.panel.position.confirmExtended(
        useConfiguratorStore
          .getState()
          .records.find(({ id }) => id === SELECTED_ID)?.widthMm ?? 0,
      ),
    );
  });

  it("says nothing for a click on a refused handle", () => {
    openOn();
    click(selectACabinetWithARefusedMoveHandle());

    expect(noticeText()).toBe("");
  });

  it("is dropped on another selection and does not come back when this cabinet is selected again", () => {
    openOn();
    click(handleOn("move", "higher"));
    expect(noticeText()).not.toBe("");

    act(() => {
      useConfiguratorStore.getState().select({ kind: "placement", id: "p5" });
    });
    expect(noticeText()).toBe("");
    act(() => {
      useConfiguratorStore
        .getState()
        .select({ kind: "placement", id: SELECTED_ID });
    });

    expect(noticeText()).toBe("");
  });

  it("is dropped by a later edit of the design", () => {
    openOn();
    click(handleOn("move", "higher"));
    expect(noticeText()).not.toBe("");

    act(() => {
      useConfiguratorStore.getState().setHandle("push");
    });

    expect(noticeText()).toBe("");
  });

  it("gives way to a refusal the store raises, and does not return once it clears", () => {
    openOn();
    click(handleOn("move", "higher"));
    expect(noticeText()).not.toBe("");

    act(() => {
      useConfiguratorStore.getState().setWidth(1);
    });
    expect(noticeText()).toBe("");
    expect(useConfiguratorStore.getState().lastRejection).not.toBeNull();
    // Tapping the selected cabinet again clears the refusal and keeps the selection key and the design, so only the
    // confirmation's own refusal clause can drop the line (a deselect then select would drop it by the key).
    act(() => {
      useConfiguratorStore
        .getState()
        .select({ kind: "placement", id: SELECTED_ID });
    });
    expect(useConfiguratorStore.getState().lastRejection).toBeNull();

    expect(noticeText()).toBe("");
  });
});

describe("a confirmation that follows what the customer saw", () => {
  it("names the screen side of the glyph on the clicked handle, not the panel's static mapping, after an orbit", () => {
    openOn();
    // From beyond wall B its +along reads to the right: the higher handle wears › although the panel's own
    // button for that side says left.
    act(() => {
      unregisterScene();
      unregisterScene = sceneSeenFrom([-3, 3, 5.3]);
    });
    const higher = handleOn("move", "higher");
    expect(higher.getAttribute("data-glyph")).toBe("›");
    const rowLabel = panelButtons()
      .map((button) => button.getAttribute("aria-label"))
      .find((label) => label === ro.panel.position.moveLeft);
    expect(rowLabel, "the row still says left for the higher side").toBe(
      ro.panel.position.moveLeft,
    );

    click(higher);

    expect(noticeText()).toBe(ro.panel.position.confirmMovedRight);
  });

  it("drops an earlier confirmation when a later click changes nothing", () => {
    openOn();
    click(handleOn("move", "higher"));
    expect(noticeText()).not.toBe("");
    const offered = handles("extend").map((handle) =>
      handle.getAttribute("data-side"),
    );
    const unoffered = (["lower", "higher"] as const).find(
      (side) => !offered.includes(side),
    );
    if (unoffered === undefined)
      throw new Error("every side offers an Extinde");

    act(() => {
      applyPositionAction(
        { kind: "extend", side: unoffered },
        { kind: "extend", widthMm: 0 },
      );
    });

    expect(noticeText()).toBe("");
    expect(usePositionOutcome.getState().outcome).toBeNull();
  });
});

describe("one behaviour on both shells", () => {
  it("outlines what the panel's own button moved, as a handle's click does", () => {
    vi.useFakeTimers();
    openOn();
    const left = panelButtons().find(
      (button) => button.getAttribute("data-testid") === "position-move-left",
    );

    click(left as Element);

    const outline = usePositionOutline.getState().outline;
    expect(outline?.source).toBe("applied");
    expect(outline?.records.map((record) => record.id)).toContain(SELECTED_ID);
  });
});

describe("a pointer on a handle", () => {
  it("never reaches a listener above the layer, as an orbit's pointer down would", () => {
    openOn();
    const orbit = vi.fn();
    document.body.addEventListener("pointerdown", orbit);

    act(() => {
      handleOn("move", "higher").dispatchEvent(
        new MouseEvent("pointerdown", { bubbles: true, cancelable: true }),
      );
    });
    document.body.removeEventListener("pointerdown", orbit);

    expect(orbit).not.toHaveBeenCalled();
  });
});

describe("the stylesheet", () => {
  const css = readFileSync(
    join(import.meta.dirname, "../../src/scene/selection-handles.module.css"),
    "utf8",
  );

  it("takes no pointer events on the layer, so a drag beside a handle still orbits, and gives them to the buttons", () => {
    expect(declarationsFor(css, "layer", "pointer-events")).toEqual([
      expect.objectContaining({ value: "none", media: "" }),
    ]);
    expect(declarationsFor(css, "handle", "pointer-events")).toEqual([
      expect.objectContaining({ value: "auto", media: "" }),
    ]);
  });

  it("keeps a 44 px target that is never scaled by distance", () => {
    expect(
      declarationsFor(css, "handle", "min-width").map(({ value }) => value),
    ).toEqual(["44px"]);
    expect(
      declarationsFor(css, "handle", "min-height").map(({ value }) => value),
    ).toEqual(["44px"]);
    expect(css).not.toMatch(/scale\(/);
  });

  it("hides the layer on the phone shell and nowhere else", () => {
    expect(declarationsFor(css, "layer", "display")).toEqual([
      expect.objectContaining({
        value: "none",
        media: "@media (max-width: 899.98px)",
      }),
    ]);
  });
});
