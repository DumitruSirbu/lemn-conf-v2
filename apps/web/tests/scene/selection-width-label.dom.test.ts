// @vitest-environment happy-dom
//
// The width label as the screen mounts it: the real store, the real `SelectionHandles` beside it, and a real camera and
// room behind the projection. What is asserted is what the layout test cannot see: that it is shown exactly when there
// is a selection and a projection, that it states the record's width as it stands (so a move or an *Extinde* changes it
// with no new selection, and a hovered handle's prediction does not), that its unit is the message key's, that it takes
// no pointer and no screen-reader attention, and that it is whole or gone: hidden where chrome over the canvas meets it
// or the canvas's edge cuts its pill, and never hidden by chrome beside the canvas; and that its line stands only where
// it runs past the pill.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  KITCHEN_L_DESIGN,
  toMillimetres,
  type Design,
} from "@lemnaria/configurator-domain";
import { CAMERA_FIELD_OF_VIEW_DEGREES } from "@lemnaria/three-adapter";
import { createTranslator } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resolveContent } from "../../src/i18n/content";
import ruMessages from "../../src/messages/ru.json";

const language = vi.hoisted(() => ({ current: undefined as unknown }));

vi.mock("@/i18n/use-content", async () => {
  const { ro } = await import("../support/romanian-content");
  language.current = ro;
  return { useContent: () => language.current };
});

import { usePanelView } from "@/panel/use-panel-view";
import { clearPositionOutline } from "@/scene/position-outline";
import { projectionOf } from "@/scene/scene-projection";
import { registerSceneView } from "@/scene/scene-projection-registry";
import { SelectionHandles } from "@/scene/selection-handles";
import { SelectionWidthLabel } from "@/scene/selection-width-label";
import { useConfiguratorStore } from "@/store/configurator-store";

import { declarationsFor } from "../support/css-declarations";
import { createFakeProbeFactory } from "../support/fake-body-probe";
import { ro } from "../support/romanian-content";

/** On wall B of the seeded L: with the fridge strip deleted, `p6` has a neighbour on each side and a gap beside it. */
const SELECTED_ID = "p6";
const DELETED_FIRST = ["p7", "p24"] as const;

let openings = 0;

let stage: HTMLDivElement;
let container: HTMLDivElement;
let root: Root;
let unregisterScene: () => void;

function ScreenWithHandlesAndLabel() {
  const view = usePanelView();
  return createElement("div", null, [
    createElement(SelectionHandles, { key: "handles", view }),
    createElement(SelectionWidthLabel, { key: "label" }),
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
    readonly selectedId?: string | null;
    readonly design?: Design;
  } = {},
): void {
  act(() => {
    useConfiguratorStore.getState().hydrate({
      design: options.design ?? KITCHEN_L_DESIGN,
      designId: `selection-width-label-${String(openings++)}`,
      revision: "1",
      canWrite: true,
    });
    useConfiguratorStore.getState().attachBodyProbe(createFakeProbeFactory());
    for (const id of DELETED_FIRST) {
      useConfiguratorStore.getState().select({ kind: "placement", id });
      useConfiguratorStore.getState().remove();
    }
    useConfiguratorStore.getState().deselect();
    if (options.selectedId !== null)
      useConfiguratorStore
        .getState()
        .select({ kind: "placement", id: options.selectedId ?? SELECTED_ID });
  });
  act(() => {
    root.render(createElement(ScreenWithHandlesAndLabel));
  });
}

function pill(): HTMLElement | null {
  return container.querySelector('[data-testid="selection-width-label"]');
}

function layer(): HTMLElement | null {
  return container.querySelector('[data-testid="selection-width-layer"]');
}

function selectedWidthMm(): number {
  const record = useConfiguratorStore
    .getState()
    .records.find((held) => held.id === SELECTED_ID);
  if (!record) throw new Error(`the store holds no ${SELECTED_ID}`);
  return record.widthMm;
}

function extendHandle(): HTMLButtonElement {
  const handle = container.querySelector<HTMLButtonElement>(
    '[data-testid="canvas-handle-extend"]',
  );
  if (!handle) throw new Error("no +N handle");
  return handle;
}

function hover(element: Element): void {
  act(() => {
    element.dispatchEvent(
      new MouseEvent("pointerover", { bubbles: true, cancelable: true }),
    );
  });
}

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  // The screen's own shape: the scene's stage holds the scene's cell and, beside it, the chrome that draws over it.
  stage = document.createElement("div");
  stage.setAttribute("data-scene-stage", "true");
  container = document.createElement("div");
  stage.append(container);
  document.body.append(stage);
  root = createRoot(container);
  unregisterScene = sceneSeenFrom([4.3, 3, 5.3]);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  stage.remove();
  document.querySelectorAll("[data-over-scene]").forEach((overlay) => {
    overlay.remove();
  });
  unregisterScene();
  clearPositionOutline();
  useConfiguratorStore.getState().detachBodyProbe();
  useConfiguratorStore.getState().deselect();
  language.current = ro;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("what it says", () => {
  it("states the selected body's width in the panel's own millimetre format", () => {
    openOn();

    expect(pill()?.textContent).toBe(ro.panel.widthValue(selectedWidthMm()));
    expect(pill()?.textContent).toMatch(/^\d+ mm$/);
  });

  it("states a selected empty space's width, which the document keeps only in metres", () => {
    openOn({ selectedId: null });
    const opening = useConfiguratorStore.getState().voids[0];
    if (!opening) throw new Error("deleting two bodies left no empty space");

    act(() => {
      useConfiguratorStore.getState().select({ kind: "void", id: opening.id });
    });

    expect(pill()?.textContent).toBe(
      ro.panel.widthValue(toMillimetres(opening.w)),
    );
  });

  it("takes its unit from the message key, so another language's unit is the one drawn", () => {
    language.current = resolveContent(
      createTranslator({ locale: "ru", messages: ruMessages }),
    );
    openOn();

    expect(pill()?.textContent).toMatch(/^\d+ мм$/);
  });

  it("writes no unit of its own: the label is exactly what the catalogue's width message returns", () => {
    const marker = (widthMm: number) => `<${String(widthMm)}>`;
    language.current = {
      ...ro,
      panel: { ...ro.panel, widthValue: marker },
    };

    openOn();

    expect(layer()?.textContent).toBe(marker(selectedWidthMm()));
  });

  it("changes with the applied width and needs no new selection", () => {
    openOn();
    const before = pill()?.textContent;
    const side = extendHandle().getAttribute("data-side");
    if (side !== "lower" && side !== "higher")
      throw new Error(`the +N handle names no side: ${String(side)}`);

    act(() => {
      useConfiguratorStore.getState().extendSelected(side);
    });

    expect(selectedWidthMm()).toBeGreaterThan(0);
    expect(pill()?.textContent).toBe(ro.panel.widthValue(selectedWidthMm()));
    expect(pill()?.textContent).not.toBe(before);
  });

  it("keeps the current width while a handle's own tag predicts the new one", () => {
    openOn();
    const current = ro.panel.widthValue(selectedWidthMm());

    hover(extendHandle());

    const predicted = container.querySelector(
      '[data-testid="canvas-handle-width"]',
    )?.textContent;
    expect(predicted).toBeTruthy();
    expect(predicted).not.toBe(current);
    expect(pill()?.textContent).toBe(current);
  });
});

describe("when it is drawn", () => {
  it("is drawn for a selected body, and gone with the selection", () => {
    openOn();
    expect(layer()).not.toBeNull();

    act(() => {
      useConfiguratorStore.getState().deselect();
    });

    expect(layer()).toBeNull();
  });

  it("is not drawn with nothing selected", () => {
    openOn({ selectedId: null });

    expect(layer()).toBeNull();
  });

  it("is not drawn before the scene has registered a projection", () => {
    unregisterScene();

    openOn();

    expect(layer()).toBeNull();
  });

  it("is not drawn when the selected body's front stands off the canvas", () => {
    openOn();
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

    expect(layer()).toBeNull();
  });

  it("is not drawn for a selection the store holds no record of", () => {
    openOn();

    act(() => {
      useConfiguratorStore
        .getState()
        .select({ kind: "placement", id: "no-such-body" });
    });

    expect(layer()).toBeNull();
  });
});

describe("what it never does", () => {
  // happy-dom applies no CSS-module rule (see `support/phone-sheet-rig.ts`), so these stylesheet rules can only be read
  // as text.
  const css = readFileSync(
    join(__dirname, "../../src/scene/selection-width-label.module.css"),
    "utf8",
  );
  const handlesCss = readFileSync(
    join(__dirname, "../../src/scene/selection-handles.module.css"),
    "utf8",
  );

  it("is hidden from the accessibility tree: the panel already says the width", () => {
    openOn();

    expect(layer()?.getAttribute("aria-hidden")).toBe("true");
  });

  it("takes no pointer events, on any element of it, so a drag that starts on it orbits", () => {
    const declared = ["layer", "dimension", "tick", "pill"].flatMap(
      (className) => declarationsFor(css, className, "pointer-events"),
    );

    expect(declared.map(({ selector }) => selector)).toEqual([".layer"]);
    expect(declared.map(({ value }) => value)).toEqual(["none"]);
  });

  it("stands below the handles' layer and the phone's sheet, so it can cover neither", () => {
    const own = declarationsFor(css, "layer", "z-index");
    const handles = declarationsFor(handlesCss, "layer", "z-index");

    expect(own).toHaveLength(1);
    expect(handles).toHaveLength(1);
    expect(Number(own[0]?.value)).toBeLessThan(Number(handles[0]?.value));
  });

  it("is not hidden by the handles' own rule: it stands on the phone, where theirs does not", () => {
    const hiddenBelow900 = declarationsFor(css, "layer", "display");

    expect(hiddenBelow900).toEqual([]);
  });

  it("draws the end ticks on desktop only", () => {
    const ticks = declarationsFor(css, "tick", "display");

    expect(ticks).toHaveLength(1);
    expect(ticks[0]?.media).toContain("max-width: 899.98px");
    expect(ticks[0]?.value).toBe("none");
  });
});

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

describe("chrome over the canvas and the canvas's edge", () => {
  const CANVAS: Box = { left: 0, right: 1000, top: 0, bottom: 800 };
  const PILL: Box = { left: 150, right: 230, top: 400, bottom: 440 };
  // Apart from the pill, so a test that puts chrome by one never meets the other.
  const LINE: Box = { left: 100, right: 280, top: 600, bottom: 602 };
  /** The line level with the pill, as the label draws it, for the sheet that meets both. */
  const SHEET_ROW_LINE: Box = { left: 100, right: 280, top: 410, bottom: 412 };
  const NO_BOX: Box = { left: 0, right: 0, top: 0, bottom: 0 };
  const overlayBoxes = new Map<Element, Box>();
  const resizeCallbacks: (() => void)[] = [];
  const observed: Element[] = [];

  /** Boxes happy-dom does not compute: the label's three elements stand where a test puts them, an overlay where it was
   *  registered, and an unregistered one nowhere. */
  function layOut(parts: { canvas?: Box; pill?: Box; line?: Box } = {}): void {
    const laid = { canvas: CANVAS, pill: PILL, line: LINE, ...parts };
    const boxOf = (element: Element): Box => {
      switch (element.getAttribute("data-testid")) {
        case "selection-width-layer":
          return laid.canvas;
        case "selection-width-label":
          return laid.pill;
        case "selection-width-line":
          return laid.line;
        default:
          return overlayBoxes.get(element) ?? NO_BOX;
      }
    };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function (this: Element) {
        const box = boxOf(this);
        return {
          ...box,
          width: box.right - box.left,
          height: box.bottom - box.top,
          x: box.left,
          y: box.top,
        } as DOMRect;
      },
    );
  }

  /** Chrome marked as drawing over the scene, beside the scene's cell in its stage unless a test puts it elsewhere. */
  function overlay(box: Box, parent: Element = stage): HTMLElement {
    const element = document.createElement("aside");
    element.setAttribute("data-over-scene", "true");
    parent.append(element);
    overlayBoxes.set(element, box);
    return element;
  }

  /** A stack whose own box spans `box` and whose children draw where they are put. */
  function stack(box: Box): HTMLElement {
    const element = document.createElement("div");
    element.setAttribute("data-over-scene", "children");
    stage.append(element);
    overlayBoxes.set(element, box);
    return element;
  }

  function childOf(parent: HTMLElement, box: Box): HTMLElement {
    const child = document.createElement("div");
    parent.append(child);
    overlayBoxes.set(child, box);
    return child;
  }

  /** The observers deliver their records after the current task. */
  function settleObservers(): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }

  function isClear(): string | null | undefined {
    return layer()?.getAttribute("data-clear");
  }

  function resizeEverything(): void {
    act(() => {
      for (const resized of resizeCallbacks) resized();
    });
  }

  beforeEach(() => {
    overlayBoxes.clear();
    resizeCallbacks.length = 0;
    observed.length = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resizeCallbacks.push(callback);
        }
        observe = (element: Element) => observed.push(element);
        disconnect = () => undefined;
      },
    );
  });

  describe("the phone's sheet", () => {
    it("hides the whole label where the sheet would cover any of it", () => {
      layOut({ line: SHEET_ROW_LINE });
      overlay({ left: 0, right: 390, top: 420, bottom: 844 });

      openOn();

      expect(isClear()).toBe("false");
    });

    it("keeps the label whole above the sheet", () => {
      layOut({ line: SHEET_ROW_LINE });
      overlay({ left: 0, right: 390, top: 441, bottom: 844 });

      openOn();

      expect(isClear()).toBe("true");
    });

    it("follows the sheet when it grows without the label rendering again", () => {
      layOut({ line: SHEET_ROW_LINE });
      const sheet = overlay({
        left: 0,
        right: 390,
        top: 441,
        bottom: 844,
      });
      openOn();
      expect(isClear()).toBe("true");

      overlayBoxes.set(sheet, { left: 0, right: 390, top: 300, bottom: 844 });
      resizeEverything();

      expect(isClear()).toBe("false");
    });
  });

  describe("the desktop rail beside the canvas", () => {
    const RAIL: Box = { left: 1000, right: 1440, top: 0, bottom: 800 };

    it("does not hide a label that stands clear of it", () => {
      layOut();
      overlay(RAIL);

      openOn();

      expect(isClear()).toBe("true");
    });

    it("does not hide a label whose line runs on into it, since only the part inside the canvas counts", () => {
      layOut({ line: { left: 900, right: 1100, top: 600, bottom: 602 } });
      overlay(RAIL);

      openOn();

      expect(isClear()).toBe("true");
    });

    it("does not hide a label whose line lies wholly beyond the canvas", () => {
      layOut({ line: { left: 1010, right: 1200, top: 600, bottom: 602 } });
      overlay(RAIL);

      openOn();

      expect(isClear()).toBe("true");
    });

    it("hides the label once the same rail reaches into the canvas where the line stands", () => {
      layOut({ line: { left: 900, right: 1100, top: 600, bottom: 602 } });
      overlay({ ...RAIL, left: 950 });

      openOn();

      expect(isClear()).toBe("false");
    });
  });

  describe("chrome that draws over the canvas", () => {
    const BESIDE_PILL_TOP = PILL.top;

    function chromeBeside(
      edge: "left" | "right" | "top" | "bottom",
      gapPx: number,
    ): Box {
      const size = 60;
      switch (edge) {
        case "left":
          return {
            left: PILL.right + gapPx,
            right: PILL.right + gapPx + size,
            top: BESIDE_PILL_TOP,
            bottom: PILL.bottom,
          };
        case "right":
          return {
            left: PILL.left - gapPx - size,
            right: PILL.left - gapPx,
            top: BESIDE_PILL_TOP,
            bottom: PILL.bottom,
          };
        case "top":
          return {
            left: PILL.left,
            right: PILL.right,
            top: PILL.bottom + gapPx,
            bottom: PILL.bottom + gapPx + size,
          };
        case "bottom":
          return {
            left: PILL.left,
            right: PILL.right,
            top: PILL.top - gapPx - size,
            bottom: PILL.top - gapPx,
          };
      }
    }

    it.each(["left", "right", "top", "bottom"] as const)(
      "hides the label whole when a marked overlay meets the pill by 1 px from its %s",
      (edge) => {
        layOut();
        overlay(chromeBeside(edge, -1));

        openOn();

        expect(isClear()).toBe("false");
      },
    );

    it.each(["left", "right", "top", "bottom"] as const)(
      "keeps the label when a marked overlay only touches the pill's %s edge",
      (edge) => {
        layOut();
        overlay(chromeBeside(edge, 0));

        openOn();

        expect(isClear()).toBe("true");
      },
    );

    it("keeps the label when a marked overlay stands 1 px clear of the pill", () => {
      layOut();
      overlay(chromeBeside("left", 1));

      openOn();

      expect(isClear()).toBe("true");
    });

    it("hides the label when a marked overlay meets only the line's part inside the canvas", () => {
      layOut();
      overlay({
        left: 100,
        right: 140,
        top: 595,
        bottom: 605,
      });

      openOn();

      expect(isClear()).toBe("false");
    });

    it("keeps the label when the overlay meets only the part of the line the canvas clips", () => {
      layOut({ line: { left: 900, right: 1100, top: 600, bottom: 602 } });
      overlay({
        left: 1020,
        right: 1060,
        top: 595,
        bottom: 605,
      });

      openOn();

      expect(isClear()).toBe("true");
    });

    it("is not hidden by an overlay with no box, which draws nothing", () => {
      layOut();
      overlay(NO_BOX);

      openOn();

      expect(isClear()).toBe("true");
    });

    it("follows an overlay that grows without the label rendering again", () => {
      layOut();
      const card = overlay(chromeBeside("left", 40));
      openOn();
      expect(isClear()).toBe("true");

      overlayBoxes.set(card, chromeBeside("left", -1));
      resizeEverything();

      expect(isClear()).toBe("false");
    });

    it("follows an overlay mounted after the label, found when it mounts", async () => {
      layOut();
      openOn();
      expect(isClear()).toBe("true");

      await act(async () => {
        overlay(chromeBeside("left", -1));
        await settleObservers();
      });

      expect(isClear()).toBe("false");
    });

    it("follows an overlay that moves under the label by a class change, with no resize", async () => {
      layOut();
      const card = overlay(chromeBeside("left", 40));
      openOn();
      expect(isClear()).toBe("true");

      overlayBoxes.set(card, chromeBeside("left", -1));
      await act(async () => {
        card.setAttribute("class", "moved");
        await settleObservers();
      });

      expect(isClear()).toBe("false");
    });

    it("follows a marker put on chrome that was already there", async () => {
      layOut();
      const card = overlay(chromeBeside("left", -1));
      card.removeAttribute("data-over-scene");
      openOn();
      expect(isClear()).toBe("true");

      await act(async () => {
        card.setAttribute("data-over-scene", "true");
        await settleObservers();
      });

      expect(isClear()).toBe("false");
    });

    it("ignores marked chrome outside the scene's stage", async () => {
      layOut();
      openOn();

      await act(async () => {
        overlay(chromeBeside("left", -1), document.body);
        await settleObservers();
      });
      resizeEverything();

      expect(isClear()).toBe("true");
    });

    it("does not look for overlays again when only its own line and pill move", async () => {
      layOut();
      openOn();
      const lookups = vi.spyOn(stage, "querySelectorAll");

      await act(async () => {
        pill()?.setAttribute("style", "left: 12px; top: 40px");
        layer()?.append(document.createElement("span"));
        await settleObservers();
      });

      expect(lookups).not.toHaveBeenCalled();
    });

    it("looks for overlays again when something is added to the scene's stage", async () => {
      layOut();
      openOn();
      const lookups = vi.spyOn(stage, "querySelectorAll");

      await act(async () => {
        overlay(NO_BOX);
        await settleObservers();
      });

      expect(lookups).toHaveBeenCalled();
    });

    it("observes the canvas and every overlay for a change of size", () => {
      layOut();
      const card = overlay(chromeBeside("left", 40));
      const sheet = overlay({ ...CANVAS, top: 700, bottom: 800 });

      openOn();

      expect(observed).toContain(card);
      expect(observed).toContain(sheet);
      expect(observed).toContain(layer());
    });
  });

  describe("a stack whose own box spans the canvas's width and whose height follows its content", () => {
    const STRIP: Box = { left: 0, right: 1000, top: 380, bottom: 460 };

    it("keeps a label standing in the stack's empty part", () => {
      layOut();
      childOf(stack(STRIP), { left: 700, right: 900, top: 400, bottom: 450 });

      openOn();

      expect(isClear()).toBe("true");
    });

    it("hides the label where a child of the stack meets it", () => {
      layOut();
      childOf(stack(STRIP), { left: 220, right: 420, top: 400, bottom: 450 });

      openOn();

      expect(isClear()).toBe("false");
    });

    it("never measures the stack's own box", () => {
      layOut();
      stack(STRIP);

      openOn();

      expect(isClear()).toBe("true");
    });

    it("follows a child that appears in the stack, which resizes the stack", () => {
      layOut();
      const bottomStack = stack(STRIP);
      openOn();
      expect(isClear()).toBe("true");

      childOf(bottomStack, { left: 220, right: 420, top: 400, bottom: 450 });
      resizeEverything();

      expect(isClear()).toBe("false");
    });

    it("observes the stack, so a child that appears is noticed", () => {
      layOut();
      const bottomStack = stack(STRIP);

      openOn();

      expect(observed).toContain(bottomStack);
    });
  });

  describe("the canvas's edge", () => {
    it.each([
      ["left", { left: 0, right: 80 }, { left: -1, right: 79 }],
      ["right", { left: 920, right: 1000 }, { left: 921, right: 1001 }],
      ["top", { top: 0, bottom: 22 }, { top: -1, bottom: 21 }],
      ["bottom", { top: 778, bottom: 800 }, { top: 779, bottom: 801 }],
    ] as const)(
      "keeps a pill lying exactly on the %s edge and hides one 1 px past it",
      (_edge, onTheEdge, onePastIt) => {
        layOut({ pill: { ...PILL, ...onTheEdge } });
        openOn();
        expect(isClear()).toBe("true");

        layOut({ pill: { ...PILL, ...onePastIt } });
        resizeEverything();

        expect(isClear()).toBe("false");
      },
    );

    it("keeps a label whose line runs past the edge while the pill lies inside", () => {
      layOut({
        line: { left: 900, right: 1100, top: 600, bottom: 602 },
        pill: { ...PILL, left: 920, right: 1000 },
      });

      openOn();

      expect(isClear()).toBe("true");
    });
  });

  describe("a line too short to read beside its pill", () => {
    const CLEARANCE_PX = 8;
    const CLEARANCE_BOTH_SIDES_PX = 2 * CLEARANCE_PX;

    function line(): HTMLElement | null {
      return container.querySelector('[data-testid="selection-width-line"]');
    }

    function drawnLineLengthPx(): number {
      layOut();
      openOn();
      const drawn = line();
      if (!drawn)
        throw new Error("the line is not drawn beside the default pill");
      return Number.parseFloat(drawn.style.width);
    }

    function pillOfWidth(widthPx: number): Box {
      return { ...PILL, left: 150, right: 150 + widthPx };
    }

    function layOutPillOfWidth(widthPx: number): void {
      layOut({ pill: pillOfWidth(widthPx) });
      resizeEverything();
    }

    it("draws the line and its ticks when it runs past the pill by the clearance on both sides", () => {
      const lengthPx = drawnLineLengthPx();

      layOutPillOfWidth(lengthPx - CLEARANCE_BOTH_SIDES_PX - 0.5);

      expect(line()).not.toBeNull();
      expect(layer()?.querySelectorAll("[data-end]")).toHaveLength(2);
    });

    it("hides the line and its ticks, leaving the pill alone, when it runs past by less than the clearance", () => {
      const lengthPx = drawnLineLengthPx();

      layOutPillOfWidth(lengthPx - CLEARANCE_BOTH_SIDES_PX + 0.5);

      expect(line()).toBeNull();
      expect(layer()?.querySelectorAll("[data-end]")).toHaveLength(0);
      expect(pill()).not.toBeNull();
      expect(isClear()).toBe("true");
    });

    it("hides the line when it is hardly longer than the pill, as a 300 mm body's is", () => {
      const lengthPx = drawnLineLengthPx();

      layOutPillOfWidth(lengthPx);

      expect(line()).toBeNull();
    });

    it("draws the line again once the pill narrows", () => {
      const lengthPx = drawnLineLengthPx();
      layOutPillOfWidth(lengthPx);
      expect(line()).toBeNull();

      layOutPillOfWidth(lengthPx / 2);

      expect(line()).not.toBeNull();
    });

    it("does not let chrome over the hidden line hide the pill", () => {
      const lengthPx = drawnLineLengthPx();
      overlay({ left: 100, right: 140, top: 595, bottom: 605 });
      layOutPillOfWidth(lengthPx / 2);
      expect(isClear()).toBe("false");

      layOutPillOfWidth(lengthPx);

      expect(line()).toBeNull();
      expect(isClear()).toBe("true");
    });
  });
});
