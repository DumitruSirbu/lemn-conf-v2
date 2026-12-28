// Which canvases offer themselves to a document (M21 W7 S4, C-16 in part): the view-only canvas only when a screen asks,
// and the editor's, the confirmation's and the shared link's never. Read from the element tree each canvas returns, with
// react-three-fiber's `Canvas` and drei's controls replaced by strings, as `kitchen-canvas-view-only.test.ts` does.
import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@react-three/fiber", () => ({
  Canvas: "canvas-stub",
  useFrame: vi.fn(),
  useThree: vi.fn(),
}));
vi.mock("@react-three/drei", () => ({ OrbitControls: "orbit-stub" }));

import KitchenCanvas, {
  ViewOnlyKitchenCanvas,
  type ViewOnlyKitchenCanvasProps,
} from "../../src/scene/kitchen-canvas";
import { DocumentCaptureRegistration } from "../../src/scene/document-capture-registration";
import {
  hasDocumentSceneSettled,
  registerDocumentSnapshotter,
} from "../../src/scene/document-capture-registry";
import { KitchenStage } from "../../src/scene/kitchen-stage";
import { SceneCaptureRegistration } from "../../src/scene/scene-capture-registration";

const VIEW = { kind: "preset", id: "overview" } as const;

interface SceneCanvasElement {
  readonly props: { readonly children: ReactNode };
}

function sceneCanvasOf(
  canvas: (props: ViewOnlyKitchenCanvasProps) => ReactElement,
  props: Partial<ViewOnlyKitchenCanvasProps> = {},
): SceneCanvasElement {
  const wrapper = canvas({ view: VIEW, ...props }) as ReactElement<{
    view: unknown;
  }>;
  return (wrapper.type as (props: unknown) => SceneCanvasElement)(
    wrapper.props,
  );
}

function childTypes(canvas: SceneCanvasElement): unknown[] {
  return Children.toArray(canvas.props.children).flatMap((child) =>
    isValidElement(child) ? [child.type] : [],
  );
}

function stageProps(canvas: SceneCanvasElement): {
  readonly onSettled?: () => void;
} {
  const stage = Children.toArray(canvas.props.children).find(
    (child): child is ReactElement<{ onSettled?: () => void }> =>
      isValidElement(child) && child.type === KitchenStage,
  );
  if (stage === undefined) throw new Error("the canvas mounts no KitchenStage");
  return stage.props;
}

let withdraw: (() => void) | null = null;

afterEach(() => {
  withdraw?.();
  withdraw = null;
});

describe("which canvases a document can capture", () => {
  it("does not offer the view-only canvas unless a screen asks", () => {
    expect(childTypes(sceneCanvasOf(ViewOnlyKitchenCanvas))).not.toContain(
      DocumentCaptureRegistration,
    );
    expect(
      childTypes(sceneCanvasOf(ViewOnlyKitchenCanvas, { isCapturable: false })),
    ).not.toContain(DocumentCaptureRegistration);
  });

  it("offers it when a screen asks", () => {
    expect(
      childTypes(sceneCanvasOf(ViewOnlyKitchenCanvas, { isCapturable: true })),
    ).toContain(DocumentCaptureRegistration);
  });

  it("never offers the editor's canvas, which has its own capture for a preset's thumbnail", () => {
    const types = childTypes(
      sceneCanvasOf(
        KitchenCanvas as (props: ViewOnlyKitchenCanvasProps) => ReactElement,
      ),
    );

    expect(types).not.toContain(DocumentCaptureRegistration);
    expect(types).toContain(SceneCaptureRegistration);
  });

  it("keeps the view-only canvas clear of the preset thumbnail's capture, offered or not", () => {
    expect(
      childTypes(sceneCanvasOf(ViewOnlyKitchenCanvas, { isCapturable: true })),
    ).not.toContain(SceneCaptureRegistration);
  });
});

describe("when the camera lands", () => {
  it("tells the document registry and then the screen, on a capturable canvas", () => {
    withdraw = registerDocumentSnapshotter({
      draw: () => document.createElement("canvas"),
      isContextLost: () => false,
    });
    const screenHeard = vi.fn(() => {
      expect(hasDocumentSceneSettled()).toBe(true);
    });

    const canvas = sceneCanvasOf(ViewOnlyKitchenCanvas, {
      isCapturable: true,
      onSettled: screenHeard,
    });
    stageProps(canvas).onSettled?.();

    expect(screenHeard).toHaveBeenCalledOnce();
  });

  it("tells a capturable canvas's registry even when the screen listens for nothing", () => {
    withdraw = registerDocumentSnapshotter({
      draw: () => document.createElement("canvas"),
      isContextLost: () => false,
    });

    stageProps(
      sceneCanvasOf(ViewOnlyKitchenCanvas, { isCapturable: true }),
    ).onSettled?.();

    expect(hasDocumentSceneSettled()).toBe(true);
  });

  it("hands a canvas that is not capturable the screen's listener as it is, and marks nothing", () => {
    withdraw = registerDocumentSnapshotter({
      draw: () => document.createElement("canvas"),
      isContextLost: () => false,
    });
    const screenHeard = vi.fn();

    const canvas = sceneCanvasOf(ViewOnlyKitchenCanvas, {
      onSettled: screenHeard,
    });

    expect(stageProps(canvas).onSettled).toBe(screenHeard);
    expect(hasDocumentSceneSettled()).toBe(false);
  });

  it("gives a canvas with no listener and no capture no listener at all", () => {
    expect(
      stageProps(sceneCanvasOf(ViewOnlyKitchenCanvas)).onSettled,
    ).toBeUndefined();
  });
});
