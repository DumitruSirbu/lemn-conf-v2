// @vitest-environment happy-dom
//
// M21 W7 adversarial QA, C-9, C-11 and the "never mixes two kitchens" rule of the pictures: a fault scripted at EACH view
// of EACH room shape in turn (context lost, a blank frame, a throw, a null blob, the design swapped, the canvas replaced),
// asserting what the document keeps: the pictures it holds are a prefix-respecting, in-order, duplicate-free subset of the
// views asked for; no picture is drawn after the kitchen or the canvas has changed; at most one copy is ever held; every
// copy is released; the call never rejects. A scene that never settles and one in a hidden tab (which draws no frame) end in
// a document without pictures after the capture's own limit.
import {
  buildLinearShellDesign,
  buildLShellDesign,
  buildUShellDesign,
  type Design,
} from "@lemnaria/configurator-domain";
import { cameraPresetsForRoom } from "@lemnaria/three-adapter";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  captureDocumentImages,
  DOCUMENT_CAPTURE_TIMEOUT_MS,
} from "@/document/capture-document-images";
import {
  markDocumentCaptureReady,
  registerDocumentSnapshotter,
  type DocumentSnapshotter,
} from "@/scene/document-capture-registry";
import { useConfiguratorStore } from "@/store/configurator-store";

const OCCURRED_AT = "2026-12-28T10:00:00.000Z";
const DESIGNS: Readonly<Record<string, Design>> = {
  straight: buildLinearShellDesign({
    room: { shape: "linear", widthMm: 3000, depthMm: 3400, heightMm: 2600 },
    occurredAt: OCCURRED_AT,
  }),
  L: buildLShellDesign({
    room: { shape: "L", widthMm: 3600, depthMm: 2400, heightMm: 2600 },
    occurredAt: OCCURRED_AT,
  }),
  U: buildUShellDesign({
    room: {
      shape: "U",
      widthMm: 4000,
      depthMm: 3000,
      wallCMm: 3500,
      heightMm: 2600,
    },
    occurredAt: OCCURRED_AT,
  }),
};

/** The L room, named once: the index of a record by name may be absent for the type checker, never for this file. */
const L_DESIGN: Design =
  DESIGNS.L ??
  buildLShellDesign({
    room: { shape: "L", widthMm: 3600, depthMm: 2400, heightMm: 2600 },
    occurredAt: OCCURRED_AT,
  });

type Fault =
  | "context-lost"
  | "blank"
  | "throw"
  | "null-blob"
  | "design-swapped"
  | "canvas-replaced";

interface FakeCanvas {
  width: number;
  height: number;
  toBlob: (
    cb: (blob: Blob | null) => void,
    type: string,
    quality: number,
  ) => void;
}

interface Run {
  readonly drawn: number[];
  readonly canvases: FakeCanvas[];
  maxHeld: number;
  isLost: boolean;
  isBlank: boolean;
}

function install(
  fault: Fault | undefined,
  at: number,
  designs: { held: Design },
) {
  const run: Run = {
    drawn: [],
    canvases: [],
    maxHeld: 0,
    isLost: false,
    isBlank: false,
  };
  let withdrawn: (() => void) | undefined;
  let nextViewToDraw = 0;
  const swapDesign = (): void => {
    act(() => {
      useConfiguratorStore.getState().hydrate({
        design: { ...designs.held, placements: [...designs.held.placements] },
        designId: "capture-faults",
        revision: "1",
        canWrite: true,
      });
    });
  };
  const snapshotter: DocumentSnapshotter = {
    isContextLost: () => run.isLost,
    draw: () => {
      const view = nextViewToDraw;
      nextViewToDraw += 1;
      run.drawn.push(view);
      if (fault === "throw" && view === at) throw new Error("draw failed");
      const canvas: FakeCanvas = {
        width: 1280,
        height: 960,
        toBlob: (callback) => {
          queueMicrotask(() => {
            callback(
              fault === "null-blob" && view === at
                ? null
                : ({
                    size: 1000,
                    type: "image/jpeg",
                    arrayBuffer: () => Promise.resolve(new ArrayBuffer(1000)),
                  } as unknown as Blob),
            );
          });
        },
      };
      run.canvases.push(canvas);
      run.maxHeld = Math.max(
        run.maxHeld,
        run.canvases.filter((held) => held.width > 0 || held.height > 0).length,
      );
      run.isBlank = fault === "blank" && view === at;
      // The fault arrives after view `at` was drawn: before the next view is asked for.
      queueMicrotask(() => {
        if (view !== at) return;
        if (fault === "context-lost") run.isLost = true;
        if (fault === "design-swapped") swapDesign();
        if (fault === "canvas-replaced") {
          withdrawn?.();
          // Another canvas, as a remount makes: a different object that draws through the same fake.
          withdrawn = registerDocumentSnapshotter({
            draw: (shot) => snapshotter.draw(shot),
            isContextLost: () => run.isLost,
          });
          markDocumentCaptureReady();
        }
      });
      return canvas as unknown as HTMLCanvasElement;
    },
  };
  withdrawn = registerDocumentSnapshotter(snapshotter);
  markDocumentCaptureReady();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () =>
      ({
        drawImage: vi.fn(),
        getImageData: () => ({
          data: run.isBlank
            ? Uint8ClampedArray.from(
                { length: 32 * 24 * 4 },
                (_, index) => [0xf2, 0xf0, 0xea, 255][index % 4] ?? 0,
              )
            : new Uint8ClampedArray(32 * 24 * 4).fill(10),
        }),
      }) as unknown as RenderingContext,
  );
  return { run, withdraw: () => withdrawn?.() };
}

function hold(design: Design): Design {
  act(() => {
    useConfiguratorStore.getState().hydrate({
      design,
      designId: "capture-faults",
      revision: "1",
      canWrite: true,
    });
  });
  return useConfiguratorStore.getState().design;
}

let teardown: (() => void) | undefined;

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
});

afterEach(() => {
  teardown?.();
  teardown = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const FAULTS: readonly Fault[] = [
  "context-lost",
  "blank",
  "throw",
  "null-blob",
  "design-swapped",
  "canvas-replaced",
];

describe.each(Object.entries(DESIGNS))(
  "a %s room's pictures with a fault at each view (C-9)",
  (_shape, design) => {
    const viewCount = cameraPresetsForRoom(design.room).length;

    it.each(
      FAULTS.flatMap((fault) =>
        Array.from({ length: viewCount }, (_, at) => [fault, at] as const),
      ),
    )(
      "fault %s after view %i keeps only pictures of the kitchen and the canvas that were asked, in order, once each",
      async (fault, at) => {
        const held = hold(design);
        const { run, withdraw } = install(fault, at, { held });
        teardown = withdraw;

        const result = await captureDocumentImages({ design: held });

        const views = cameraPresetsForRoom(design.room).map(({ id }) => id);
        const made = result.images.map(({ view }) => view);
        expect(result.requested).toEqual(views);
        expect(
          made.every(
            (view, position) =>
              position === 0 ||
              views.indexOf(view) > views.indexOf(made[position - 1] ?? view),
          ),
        ).toBe(true);
        expect(new Set(made).size).toBe(made.length);
        expect(run.maxHeld).toBeLessThanOrEqual(1);
        expect(
          run.canvases.filter(
            (canvas) => canvas.width > 0 || canvas.height > 0,
          ),
        ).toEqual([]);

        const isLaterViewAffected =
          fault === "context-lost" ||
          fault === "design-swapped" ||
          fault === "canvas-replaced";
        if (isLaterViewAffected) {
          // Nothing is drawn after the kitchen or the canvas changed: the views after `at` are never asked of the scene.
          expect(Math.max(-1, ...run.drawn)).toBeLessThanOrEqual(at);
          expect(made).toEqual(views.slice(0, at + 1));
        } else {
          expect(made).toEqual(views.filter((_, position) => position !== at));
          expect(run.drawn).toEqual(views.map((_, position) => position));
        }
      },
    );
  },
);

describe("a scene that is not there to read (C-9)", () => {
  it("never settling: no picture and no draw, once the capture's own limit has passed", async () => {
    vi.useFakeTimers();
    const held = hold(L_DESIGN);
    const draw = vi.fn();
    teardown = registerDocumentSnapshotter({
      draw,
      isContextLost: () => false,
    });

    const settled = captureDocumentImages({ design: held });
    await vi.advanceTimersByTimeAsync(DOCUMENT_CAPTURE_TIMEOUT_MS + 1);
    const result = await settled;

    expect(result.images).toEqual([]);
    expect(draw).not.toHaveBeenCalled();
  });

  it("a canvas that unmounts while the capture waits ends the wait at once, without a picture", async () => {
    vi.useFakeTimers();
    const held = hold(L_DESIGN);
    const withdraw = registerDocumentSnapshotter({
      draw: vi.fn(),
      isContextLost: () => false,
    });

    const settled = captureDocumentImages({ design: held });
    withdraw();
    const result = await settled;

    expect(result.images).toEqual([]);
  });

  it("a page left while the capture waits ends the wait at once, and never rejects", async () => {
    vi.useFakeTimers();
    const held = hold(L_DESIGN);
    teardown = registerDocumentSnapshotter({
      draw: vi.fn(),
      isContextLost: () => false,
    });
    const controller = new AbortController();

    const settled = captureDocumentImages({
      design: held,
      signal: controller.signal,
    });
    controller.abort();

    await expect(settled).resolves.toMatchObject({ images: [] });
  });

  it("a design that is not the one the store holds at the press draws nothing at all", async () => {
    const held = hold(L_DESIGN);
    const draw = vi.fn();
    teardown = registerDocumentSnapshotter({
      draw,
      isContextLost: () => false,
    });
    markDocumentCaptureReady();

    const result = await captureDocumentImages({ design: { ...held } });

    expect(draw).not.toHaveBeenCalled();
    expect(result.images).toEqual([]);
  });
});
