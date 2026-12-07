// @vitest-environment happy-dom
//
// How long a preview, an applied outline and a confirmation may live, and what may end them early or keep them past
// their truth. `selection-handles.dom.test.ts` pins the happy lifecycles (hover then leave, click then timer, the
// handle that held the focus going away, a changed selection). This file asks what it does not: another handle's
// departure while one is still held, an edit made while a prediction is on screen, a screen that is torn down and built
// again over the same store, and a hover that is meant to leave the store untouched.
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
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
import { ro } from "../support/romanian-content";

/** On wall B of the seeded L, with the fridge strip deleted: a neighbour each side and a gap beside it. */
const SELECTED_ID = "p6";
const DELETED_FIRST = ["p7", "p24"] as const;
const CANVAS_WIDTH_PX = 1440;
const CANVAS_HEIGHT_PX = 900;

let openings = 0;
let container: HTMLDivElement;
let root: Root;
let unregisterScene: () => void;

function Screen() {
  const view = usePanelView();
  return createElement("div", null, [
    createElement(SelectionHandles, { key: "handles", view }),
    createElement(EditorPanel, { key: "panel", view }),
  ]);
}

function registerCameraLookingAt(target: readonly [number, number, number]) {
  const canvas = document.createElement("canvas");
  Object.defineProperty(canvas, "clientWidth", { value: CANVAS_WIDTH_PX });
  Object.defineProperty(canvas, "clientHeight", { value: CANVAS_HEIGHT_PX });
  const camera = new THREE.PerspectiveCamera(
    CAMERA_FIELD_OF_VIEW_DEGREES,
    CANVAS_WIDTH_PX / CANVAS_HEIGHT_PX,
    0.01,
    500,
  );
  camera.position.set(4.3, 3, 5.3);
  camera.lookAt(...target);
  act(() => {
    unregisterScene();
    unregisterScene = registerSceneView(
      projectionOf({ camera, canvas, room: new THREE.Group() }),
    );
  });
}

function openWith(canWrite: boolean | "checking" | "check-failed" = true) {
  act(() => {
    const store = useConfiguratorStore.getState();
    store.hydrate({
      design: KITCHEN_L_DESIGN,
      designId: `lifetime-${String(openings++)}`,
      revision: "1",
      canWrite,
    });
    store.attachBodyProbe(createFakeProbeFactory());
    for (const id of DELETED_FIRST) {
      store.select({ kind: "placement", id });
      store.remove();
    }
    store.select({ kind: "placement", id: SELECTED_ID });
  });
}

function mountScreen(): void {
  act(() => {
    root.render(createElement(Screen));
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

function noticeText(): string {
  return (
    container.querySelector('[data-testid="panel-notice"]')?.textContent ?? ""
  );
}

function selectedRecord() {
  const found = useConfiguratorStore
    .getState()
    .records.find(({ id }) => id === SELECTED_ID);
  if (!found) throw new Error("the selected record vanished");
  return found;
}

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  unregisterScene = () => undefined;
  registerCameraLookingAt([1.6, 1.35, 0.85]);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  act(() => {
    unregisterScene();
  });
  clearPositionOutline();
  useConfiguratorStore.getState().detachBodyProbe();
  useConfiguratorStore.getState().deselect();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Every place the camera can be turned to, nearest the overview first, as a look-at point on the floor plan. */
function* viewsAround(): Generator<readonly [number, number, number]> {
  for (let ring = 0; ring <= 24; ring += 1)
    for (let dx = -ring; dx <= ring; dx += 1)
      for (let dz = -ring; dz <= ring; dz += 1)
        if (Math.max(Math.abs(dx), Math.abs(dz)) === ring)
          yield [1.6 + dx * 0.25, 1.35, 0.85 + dz * 0.25];
}

function sidesOf(kind: "move" | "extend"): string[] {
  return handles(kind).map((handle) => handle.getAttribute("data-side") ?? "");
}

/** The first view in which `isWanted` holds of what the handles then show, or an error saying the rig found none: a
 *  search that finds nothing must fail the test, not let it pass on nothing. */
function findViewWhere(
  isWanted: () => boolean,
): readonly [number, number, number] {
  for (const target of viewsAround()) {
    registerCameraLookingAt(target);
    if (isWanted()) return target;
  }
  throw new Error("no view of the room shows the handles the test needs");
}

describe("a preview held by one handle", () => {
  it("survives the other move handle going off canvas while the held one stays", () => {
    openWith();
    mountScreen();
    const view = findViewWhere(() => handles("move").length === 1);
    const survivor = sidesOf("move")[0] ?? "";
    registerCameraLookingAt([1.6, 1.35, 0.85]);
    act(() => {
      handleOn("move", survivor).focus();
    });
    expect(usePositionOutline.getState().outline?.source).toBe("preview");

    registerCameraLookingAt(view);

    expect(sidesOf("move")).toEqual([survivor]);
    expect(usePositionOutline.getState().outline?.source).toBe("preview");
  });

  it("survives a +N going off canvas while a ‹ or › that stays holds the focus", () => {
    openWith();
    mountScreen();
    const offers = sidesOf("extend");
    expect(offers.length, "the seeded strip offers an Extinde").toBeGreaterThan(
      0,
    );
    const view = findViewWhere(
      () => sidesOf("extend").length === 0 && handles("move").length > 0,
    );
    const stays = sidesOf("move")[0] ?? "";
    registerCameraLookingAt([1.6, 1.35, 0.85]);
    act(() => {
      handleOn("move", stays).focus();
    });
    expect(usePositionOutline.getState().outline?.source).toBe("preview");

    registerCameraLookingAt(view);

    expect(sidesOf("extend")).toEqual([]);
    expect(usePositionOutline.getState().outline?.source).toBe("preview");
  });
});

describe("a preview that outlives the design it predicted", () => {
  it("is not left showing frames the store no longer predicts after an edit made while the pointer stays", () => {
    openWith();
    mountScreen();
    const held = handleOn("move", "higher");
    hover(held);
    const shown = usePositionOutline.getState().outline;
    expect(shown?.source).toBe("preview");

    // A different edit lands under the held pointer: the selected cabinet narrows by a step.
    const current = selectedRecord();
    const choices = [...useConfiguratorStore.getState().records];
    expect(choices.length).toBeGreaterThan(0);
    act(() => {
      useConfiguratorStore.getState().setWidth(current.widthMm - 100);
    });
    if (useConfiguratorStore.getState().lastRejection !== null)
      throw new Error("the narrowing the test relies on was refused");

    const outline = usePositionOutline.getState().outline;
    if (outline === null) return;
    const predicted = useConfiguratorStore
      .getState()
      .positionPreview({ kind: "move", side: "higher" });
    expect(outline.records.map(({ frame }) => frame)).toEqual(
      predicted?.map(({ frame }) => frame),
    );
  });
});

describe("an applied outline that outlives the design it shows", () => {
  it("is dropped or kept true when an edit lands within the outline's 1.2 seconds", () => {
    vi.useFakeTimers();
    openWith();
    mountScreen();
    click(handleOn("move", "higher"));
    const applied = usePositionOutline.getState().outline;
    expect(applied?.source).toBe("applied");

    const widthBefore = selectedRecord().widthMm;
    act(() => {
      useConfiguratorStore.getState().setWidth(widthBefore - 100);
    });
    if (useConfiguratorStore.getState().lastRejection !== null)
      throw new Error("the narrowing the test relies on was refused");
    act(() => {
      vi.advanceTimersByTime(APPLIED_OUTLINE_MS / 4);
    });

    const outline = usePositionOutline.getState().outline;
    const stored = useConfiguratorStore.getState().records;
    for (const outlined of outline?.records ?? [])
      expect(
        stored.find(({ id }) => id === outlined.id)?.frame,
        `the outline of ${outlined.id} is where the store has it`,
      ).toEqual(outlined.frame);
  });

  it("goes with the cabinet it outlines when that cabinet is deleted", () => {
    vi.useFakeTimers();
    openWith();
    mountScreen();
    click(handleOn("move", "higher"));
    expect(usePositionOutline.getState().outline).not.toBeNull();

    act(() => {
      useConfiguratorStore.getState().remove();
    });

    const stored = useConfiguratorStore.getState().records;
    for (const outlined of usePositionOutline.getState().outline?.records ?? [])
      expect(stored.some(({ id }) => id === outlined.id)).toBe(true);
  });

  it("is replaced, not stacked, by a second action, and the first one's timer cannot cut the second short", () => {
    vi.useFakeTimers();
    openWith();
    mountScreen();
    click(handleOn("move", "higher"));
    act(() => {
      vi.advanceTimersByTime(APPLIED_OUTLINE_MS - 100);
    });

    click(handleOn("move", "lower"));
    const second = usePositionOutline.getState().outline;
    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(second?.source).toBe("applied");
    expect(usePositionOutline.getState().outline).toBe(second);
  });
});

describe("the confirmation after a click on a canvas handle", () => {
  it("does not come back when the screen is torn down and built again over the same store", () => {
    openWith();
    mountScreen();
    click(handleOn("move", "higher"));
    expect(noticeText()).not.toBe("");

    act(() => {
      root.unmount();
    });
    root = createRoot(container);
    mountScreen();

    expect(noticeText()).toBe("");
  });

  it("is the second action's after two opposite clicks, never the first's", () => {
    openWith();
    mountScreen();
    click(handleOn("move", "higher"));
    const first = noticeText();

    click(handleOn("move", "lower"));

    expect(first).toBe(ro.panel.position.confirmMovedLeft);
    expect(noticeText()).toBe(ro.panel.position.confirmMovedRight);
  });

  it("appears after a refusal was on screen and a handle then moves the cabinet", () => {
    openWith();
    mountScreen();
    act(() => {
      useConfiguratorStore.getState().setWidth(1);
    });
    expect(useConfiguratorStore.getState().lastRejection).not.toBeNull();

    const movable = handles("move").find(
      (handle) => handle.getAttribute("aria-disabled") !== "true",
    );
    if (!movable) throw new Error("no movable handle");
    click(movable);

    expect(noticeText()).not.toBe("");
  });
});

describe("a hover that is meant to change nothing", () => {
  it("notifies no store subscriber at all, across every handle, hover, leave, focus and blur", () => {
    openWith();
    mountScreen();
    let notifications = 0;
    const stop = useConfiguratorStore.subscribe(() => {
      notifications += 1;
    });

    for (const handle of [...handles("move"), ...handles("extend")]) {
      hover(handle);
      leave(handle);
      act(() => {
        handle.focus();
      });
      act(() => {
        handle.blur();
      });
    }
    stop();

    expect(notifications).toBe(0);
  });

  it("is repeatable: the same hover shows the same frames every time", () => {
    openWith();
    mountScreen();
    const shown: string[] = [];
    for (let round = 0; round < 3; round += 1) {
      const handle = handleOn("move", "higher");
      hover(handle);
      shown.push(
        JSON.stringify(
          usePositionOutline
            .getState()
            .outline?.records.map(({ id, frame }) => [id, frame]),
        ),
      );
      leave(handle);
    }

    expect(new Set(shown).size).toBe(1);
  });
});

describe("where the browser cannot write", () => {
  it.each(["checking", "check-failed", false] as const)(
    "draws no handle while write access is %s, and none appears when the answer is yes",
    (access) => {
      openWith(access);
      mountScreen();
      expect(handles("move")).toHaveLength(0);
      expect(handles("extend")).toHaveLength(0);

      act(() => {
        useConfiguratorStore.setState({ canWrite: true });
      });

      expect(handles("move").length).toBeGreaterThan(0);
    },
  );

  it("takes the handles away, and the preview with them, when a save is refused as unauthorized", () => {
    openWith();
    mountScreen();
    hover(handleOn("move", "higher"));
    expect(usePositionOutline.getState().outline?.source).toBe("preview");

    act(() => {
      useConfiguratorStore.getState().setSaveStatus("unauthorized");
    });

    expect(handles("move")).toHaveLength(0);
    expect(usePositionOutline.getState().outline).toBeNull();
  });
});
