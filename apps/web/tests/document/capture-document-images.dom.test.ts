// @vitest-environment happy-dom
//
// C-9, C-11 and C-13 for the images of a document: which views are asked for and in what order, how each is encoded, and
// every way a view is left out instead of printed blank. WebGL is not here: a snapshotter that hands back fake canvases
// stands in for the mounted canvas, so what this proves is the capture's own logic (order, sequence, budget, release,
// omission, one design) and not what a real renderer draws. The browser run proves that.
import {
  buildKitchenLBodyCatalog,
  buildLinearShellDesign,
  buildLShellDesign,
  buildUShellDesign,
  cabinetDepthMmOf,
  derivePlacementRecords,
  KITCHEN_L_DESIGN,
  type Design,
} from "@lemnaria/configurator-domain";
import {
  cutawayWallsFor,
  overviewFittedToFrame,
  wallViewFittedToFrame,
} from "@lemnaria/three-adapter";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  captureDocumentImages,
  DOCUMENT_CAPTURE_TIMEOUT_MS,
  DOCUMENT_IMAGE_HEIGHT_PX,
  DOCUMENT_IMAGE_WIDTH_PX,
  MAX_DOCUMENT_IMAGE_BYTES,
} from "@/document/capture-document-images";
import {
  markDocumentCaptureReady,
  registerDocumentSnapshotter,
  type DocumentSnapshotter,
} from "@/scene/document-capture-registry";
import type { StillShot } from "@/scene/still-shot";
import { useConfiguratorStore } from "@/store/configurator-store";

const OCCURRED_AT = "2026-12-27T10:00:00.000Z";
const FOUR_BY_THREE = DOCUMENT_IMAGE_WIDTH_PX / DOCUMENT_IMAGE_HEIGHT_PX;

const STRAIGHT = buildLinearShellDesign({
  room: { shape: "linear", widthMm: 3000, depthMm: 3400, heightMm: 2600 },
  occurredAt: OCCURRED_AT,
});
const U = buildUShellDesign({
  room: {
    shape: "U",
    widthMm: 4000,
    depthMm: 3000,
    wallCMm: 3500,
    heightMm: 2600,
  },
  occurredAt: OCCURRED_AT,
});
const NARROW_L = buildLShellDesign({
  room: { shape: "L", widthMm: 900, depthMm: 6000, heightMm: 2600 },
  occurredAt: OCCURRED_AT,
});

// ------------------------------------------------------------------------------------------------
// The fakes: a canvas that records its release and its encodings, and a snapshotter that records its shots.
// ------------------------------------------------------------------------------------------------

interface FakeCanvas {
  width: number;
  height: number;
  toBlob: (
    callback: (blob: Blob | null) => void,
    type: string,
    quality: number,
  ) => void;
}

interface Harness {
  readonly shots: StillShot[];
  readonly canvases: FakeCanvas[];
  readonly qualitiesAsked: number[];
  maxUnreleased: number;
  contextLost: boolean;
  drawThrowsAt: ReadonlySet<number>;
  /** Size of the blob each toBlob call answers, by call number; null answers a null blob. */
  encoderAnswers: (callIndex: number) => number | null;
  blobType: string;
  /** True for the canvas drawn for this view number: its toBlob never calls back. */
  encoderHangsAt: ReadonlySet<number>;
  /** Called with the number of the view just drawn, before it is encoded. */
  afterDraw: (viewIndex: number) => void;
  frameIsBlank: boolean;
}

let harness: Harness;
let withdraw: (() => void) | null = null;
let encoderCalls = 0;

function unreleased(): number {
  return harness.canvases.filter(
    (canvas) => canvas.width > 0 || canvas.height > 0,
  ).length;
}

function fakeBlob(size: number): Blob {
  const bytes = new Uint8Array(size).fill(7);
  return {
    size,
    type: harness.blobType,
    arrayBuffer: () => Promise.resolve(bytes.buffer),
  } as unknown as Blob;
}

function newFakeCanvas(viewIndex: number): FakeCanvas {
  return {
    width: DOCUMENT_IMAGE_WIDTH_PX,
    height: DOCUMENT_IMAGE_HEIGHT_PX,
    toBlob: (callback, _type, quality) => {
      harness.qualitiesAsked.push(quality);
      if (harness.encoderHangsAt.has(viewIndex)) return;
      const size = harness.encoderAnswers(encoderCalls);
      encoderCalls += 1;
      queueMicrotask(() => {
        callback(size === null ? null : fakeBlob(size));
      });
    },
  };
}

function snapshotter(): DocumentSnapshotter {
  return {
    isContextLost: () => harness.contextLost,
    draw: (shot) => {
      const viewIndex = harness.shots.length;
      harness.shots.push(shot);
      if (harness.drawThrowsAt.has(viewIndex)) throw new Error("draw failed");
      const canvas = newFakeCanvas(viewIndex);
      harness.canvases.push(canvas);
      harness.maxUnreleased = Math.max(harness.maxUnreleased, unreleased());
      harness.afterDraw(viewIndex);
      return canvas as unknown as HTMLCanvasElement;
    },
  };
}

/** The probe canvas the blank check scales a frame onto: it reads back the background, or something drawn. */
function stubProbePixels(): void {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () =>
      ({
        drawImage: vi.fn(),
        getImageData: () => ({
          data: harness.frameIsBlank
            ? backgroundPixels()
            : new Uint8ClampedArray(32 * 24 * 4).fill(10),
        }),
      }) as unknown as RenderingContext,
  );
}

function backgroundPixels(): Uint8ClampedArray {
  const data = new Uint8ClampedArray(32 * 24 * 4);
  for (let pixel = 0; pixel < 32 * 24; pixel += 1) {
    data.set([0xf2, 0xf0, 0xea, 255], pixel * 4);
  }
  return data;
}

function hold(design: Design): Design {
  act(() => {
    useConfiguratorStore.getState().hydrate({
      design,
      designId: "capture-images",
      revision: "1",
      canWrite: true,
    });
  });
  return useConfiguratorStore.getState().design;
}

function mountReadyCanvas(): void {
  withdraw = registerDocumentSnapshotter(snapshotter());
  markDocumentCaptureReady();
}

beforeEach(() => {
  encoderCalls = 0;
  harness = {
    shots: [],
    canvases: [],
    qualitiesAsked: [],
    maxUnreleased: 0,
    contextLost: false,
    drawThrowsAt: new Set(),
    encoderAnswers: () => 100_000,
    blobType: "image/jpeg",
    encoderHangsAt: new Set(),
    afterDraw: () => undefined,
    frameIsBlank: false,
  };
  stubProbePixels();
});

afterEach(() => {
  withdraw?.();
  withdraw = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ------------------------------------------------------------------------------------------------
// Views.
// ------------------------------------------------------------------------------------------------

describe("which views are asked for, and in what order", () => {
  it.each([
    ["a straight room", STRAIGHT, ["overview", "wallA"]],
    ["an L", KITCHEN_L_DESIGN, ["overview", "wallA", "wallB"]],
    ["a U", U, ["overview", "wallA", "wallB", "wallC"]],
  ] as const)(
    "%s: the overview, then each wall it has, and every one is made",
    async (_name, design, expected) => {
      const held = hold(design);
      mountReadyCanvas();

      const answer = await captureDocumentImages({ design: held });

      expect(answer.requested).toEqual(expected);
      expect(answer.images.map((image) => image.view)).toEqual(expected);
      expect(harness.shots).toHaveLength(expected.length);
    },
  );

  it("draws each view at 1280 by 960, and fits the overview and each wall as the adapter does for the room", async () => {
    const held = hold(U);
    const records = derivePlacementRecords(
      held,
      buildKitchenLBodyCatalog(cabinetDepthMmOf(held)),
    );
    mountReadyCanvas();

    await captureDocumentImages({ design: held });

    expect(harness.shots.map((shot) => [shot.widthPx, shot.heightPx])).toEqual(
      Array.from({ length: 4 }, () => [1280, 960]),
    );
    expect(harness.shots[0]?.preset).toEqual(
      overviewFittedToFrame(held.room, FOUR_BY_THREE),
    );
    for (const [index, id] of (
      ["wallA", "wallB", "wallC"] as const
    ).entries()) {
      expect(harness.shots[index + 1]?.preset).toEqual(
        wallViewFittedToFrame({
          id,
          room: held.room,
          records,
          aspect: FOUR_BY_THREE,
        }),
      );
    }
  });

  it("derives the records at the design's own cabinet depth, so a 700 mm kitchen is framed on its deeper bodies", async () => {
    const deep: Design = {
      ...KITCHEN_L_DESIGN,
      settings: { ...KITCHEN_L_DESIGN.settings, cabinetDepthMm: 700 },
    };
    const held = hold(deep);
    const shallowRecords = derivePlacementRecords(
      held,
      buildKitchenLBodyCatalog(600),
    );
    mountReadyCanvas();

    await captureDocumentImages({ design: held });

    const shallowFraming = wallViewFittedToFrame({
      id: "wallA",
      room: held.room,
      records: shallowRecords,
      aspect: FOUR_BY_THREE,
    });
    expect(harness.shots[1]?.preset).not.toEqual(shallowFraming);
  });
});

describe("which walls a shot hides", () => {
  it("hides the wall the eye is inside, never the wall the shot is of, and for the overview, which names none, whichever it is inside", async () => {
    const held = hold(NARROW_L);
    mountReadyCanvas();
    await captureDocumentImages({ design: held });
    const [overview, wallA, wallB] = harness.shots;
    const insideWallB = [0.5, 1.8, 3.4] as const;
    const insideWallA = [0.85, 1.8, 0.4] as const;

    expect(overview?.wallsToCut(insideWallB)).toEqual(["B"]);
    expect(overview?.wallsToCut(insideWallA)).toEqual(["A"]);
    expect(wallA?.wallsToCut(insideWallB)).toEqual(["B"]);
    expect(wallB?.wallsToCut(insideWallB)).toEqual([]);
    expect(wallB?.wallsToCut(insideWallA)).toEqual(["A"]);
  });

  it("cuts a U as the live view does, and never the wall the shot is of", async () => {
    const held = hold(U);
    mountReadyCanvas();
    await captureDocumentImages({ design: held });
    const behindWallC = [4.4, 1.9, 1.5] as const;
    const live = cutawayWallsFor(
      behindWallC,
      held.room,
      cabinetDepthMmOf(held),
    );

    expect(live).toEqual(["C"]);
    for (const shot of harness.shots.slice(0, 3)) {
      expect(shot.wallsToCut(behindWallC)).toEqual(live);
    }
    expect(harness.shots[3]?.wallsToCut(behindWallC)).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------
// Sequence, size, encoding and release (C-11).
// ------------------------------------------------------------------------------------------------

describe("one image at a time, and each copy released", () => {
  it("never holds two copies at once, and releases each after encoding it", async () => {
    const held = hold(U);
    mountReadyCanvas();

    const answer = await captureDocumentImages({ design: held });

    expect(answer.images).toHaveLength(4);
    expect(harness.maxUnreleased).toBe(1);
    expect(unreleased()).toBe(0);
  });

  it("encodes a view before it draws the next", async () => {
    const held = hold(U);
    const order: string[] = [];
    harness.afterDraw = (index) => order.push(`draw ${String(index)}`);
    harness.encoderAnswers = (call) => {
      order.push(`encode ${String(call)}`);
      return 100_000;
    };
    mountReadyCanvas();

    await captureDocumentImages({ design: held });

    expect(order).toEqual([
      "draw 0",
      "encode 0",
      "draw 1",
      "encode 1",
      "draw 2",
      "encode 2",
      "draw 3",
      "encode 3",
    ]);
  });

  it("releases the copy of a view that fails too", async () => {
    const held = hold(STRAIGHT);
    harness.encoderAnswers = () => null;
    mountReadyCanvas();

    await captureDocumentImages({ design: held });

    expect(harness.canvases).toHaveLength(2);
    expect(unreleased()).toBe(0);
  });
});

describe("the JPEG, and its budget", () => {
  it("is encoded at quality 0.85, as bytes of the size the encoder made", async () => {
    const held = hold(STRAIGHT);
    harness.encoderAnswers = () => 123_456;
    mountReadyCanvas();

    const answer = await captureDocumentImages({ design: held });

    expect(harness.qualitiesAsked).toEqual([0.85, 0.85]);
    const [image] = answer.images;
    expect(image?.bytes).toBeInstanceOf(Uint8Array);
    expect(image?.bytes.byteLength).toBe(123_456);
    expect(image?.contentType).toBe("image/jpeg");
    expect([image?.widthPx, image?.heightPx]).toEqual([1280, 960]);
  });

  it("keeps an image of exactly the budget at the first quality", async () => {
    const held = hold(STRAIGHT);
    harness.encoderAnswers = () => MAX_DOCUMENT_IMAGE_BYTES;
    mountReadyCanvas();

    const answer = await captureDocumentImages({ design: held });

    expect(answer.images).toHaveLength(2);
    expect(harness.qualitiesAsked).toEqual([0.85, 0.85]);
  });

  it("encodes an image over the budget again at 0.7, once, and keeps it when that fits", async () => {
    const held = hold(STRAIGHT);
    harness.encoderAnswers = (call) =>
      call % 2 === 0 ? MAX_DOCUMENT_IMAGE_BYTES + 1 : 300_000;
    mountReadyCanvas();

    const answer = await captureDocumentImages({ design: held });

    expect(harness.qualitiesAsked).toEqual([0.85, 0.7, 0.85, 0.7]);
    expect(answer.images.map((image) => image.bytes.byteLength)).toEqual([
      300_000, 300_000,
    ]);
  });

  it("leaves an image out when it is still over the budget at 0.7, and never asks a third time", async () => {
    const held = hold(STRAIGHT);
    harness.encoderAnswers = () => MAX_DOCUMENT_IMAGE_BYTES + 1;
    mountReadyCanvas();

    const answer = await captureDocumentImages({ design: held });

    expect(answer.images).toEqual([]);
    expect(answer.requested).toEqual(["overview", "wallA"]);
    expect(harness.qualitiesAsked).toEqual([0.85, 0.7, 0.85, 0.7]);
  });

  it("leaves an image out when the encoder answers another type", async () => {
    const held = hold(STRAIGHT);
    harness.blobType = "image/png";
    mountReadyCanvas();

    const answer = await captureDocumentImages({ design: held });

    expect(answer.images).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------
// Omission (C-9): never a blank, never a rejection, never a hang.
// ------------------------------------------------------------------------------------------------

describe("a view that cannot be made well is left out, and the others are still tried", () => {
  it("with no canvas mounted: no image, every view still named as asked for, and at once", async () => {
    const held = hold(KITCHEN_L_DESIGN);

    const answer = await captureDocumentImages({ design: held });

    expect(answer).toEqual({
      requested: ["overview", "wallA", "wallB"],
      images: [],
    });
  });

  it("on a lost context: no image, and nothing is drawn", async () => {
    const held = hold(STRAIGHT);
    harness.contextLost = true;
    mountReadyCanvas();

    const answer = await captureDocumentImages({ design: held });

    expect(answer.images).toEqual([]);
    expect(harness.shots).toEqual([]);
  });

  it("on a throw while drawing one view: that view only", async () => {
    const held = hold(KITCHEN_L_DESIGN);
    harness.drawThrowsAt = new Set([1]);
    mountReadyCanvas();

    const answer = await captureDocumentImages({ design: held });

    expect(answer.images.map((image) => image.view)).toEqual([
      "overview",
      "wallB",
    ]);
  });

  it("on a null blob: that view only", async () => {
    const held = hold(KITCHEN_L_DESIGN);
    harness.encoderAnswers = (call) => (call === 0 ? null : 100_000);
    mountReadyCanvas();

    const answer = await captureDocumentImages({ design: held });

    expect(answer.images.map((image) => image.view)).toEqual([
      "wallA",
      "wallB",
    ]);
  });

  it("on a uniform frame, one in which nothing was drawn: no image, and nothing is encoded", async () => {
    const held = hold(STRAIGHT);
    harness.frameIsBlank = true;
    mountReadyCanvas();

    const answer = await captureDocumentImages({ design: held });

    expect(answer.images).toEqual([]);
    expect(harness.qualitiesAsked).toEqual([]);
    expect(unreleased()).toBe(0);
  });

  it("never rejects, whatever the canvas does", async () => {
    const held = hold(U);
    harness.drawThrowsAt = new Set([0, 1, 2, 3]);
    mountReadyCanvas();

    await expect(captureDocumentImages({ design: held })).resolves.toEqual({
      requested: ["overview", "wallA", "wallB", "wallC"],
      images: [],
    });
  });

  it("when an encoder never answers: after the timeout, that view is left out and the next is tried", async () => {
    vi.useFakeTimers();
    const held = hold(STRAIGHT);
    harness.encoderHangsAt = new Set([0]);
    mountReadyCanvas();

    const pending = captureDocumentImages({ design: held });
    await vi.advanceTimersByTimeAsync(DOCUMENT_CAPTURE_TIMEOUT_MS);
    const answer = await pending;

    expect(answer.images.map((image) => image.view)).toEqual(["wallA"]);
  });
});

describe("a scene that is not ready, or is gone", () => {
  it("waits for a settling canvas, and leaves every image out if it has not settled after 5 s", async () => {
    vi.useFakeTimers();
    const held = hold(KITCHEN_L_DESIGN);
    withdraw = registerDocumentSnapshotter(snapshotter());

    const pending = captureDocumentImages({ design: held });
    await vi.advanceTimersByTimeAsync(DOCUMENT_CAPTURE_TIMEOUT_MS - 1);
    markDocumentCaptureReady();
    await vi.advanceTimersByTimeAsync(0);
    expect((await pending).images).toHaveLength(3);

    withdraw();
    withdraw = registerDocumentSnapshotter(snapshotter());
    const neverReady = captureDocumentImages({ design: held });
    await vi.advanceTimersByTimeAsync(DOCUMENT_CAPTURE_TIMEOUT_MS);

    await expect(neverReady).resolves.toEqual({
      requested: ["overview", "wallA", "wallB"],
      images: [],
    });
  });

  it("resolves when the canvas unmounts during the wait, without waiting out the 5 s", async () => {
    vi.useFakeTimers();
    const held = hold(STRAIGHT);
    withdraw = registerDocumentSnapshotter(snapshotter());
    const pending = captureDocumentImages({ design: held });

    withdraw();
    withdraw = null;

    await expect(pending).resolves.toMatchObject({ images: [] });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("resolves with what it has when the canvas unmounts between two views", async () => {
    const held = hold(U);
    harness.afterDraw = (index) => {
      if (index === 1) {
        withdraw?.();
        withdraw = null;
      }
    };
    mountReadyCanvas();

    const answer = await captureDocumentImages({ design: held });

    expect(answer.images.map((image) => image.view)).toEqual([
      "overview",
      "wallA",
    ]);
    expect(harness.shots).toHaveLength(2);
  });

  it("resolves when the caller aborts, leaving the remaining views out", async () => {
    const held = hold(U);
    const controller = new AbortController();
    harness.afterDraw = (index) => {
      if (index === 0) controller.abort();
    };
    mountReadyCanvas();

    const answer = await captureDocumentImages({
      design: held,
      signal: controller.signal,
    });

    expect(answer.images.map((image) => image.view)).toEqual(["overview"]);
  });
});

// ------------------------------------------------------------------------------------------------
// One design (C-13).
// ------------------------------------------------------------------------------------------------

describe("the images are of one design", () => {
  it("leaves the remaining views out when the live design changes between two captures", async () => {
    const held = hold(U);
    harness.afterDraw = (index) => {
      if (index === 1) hold(STRAIGHT);
    };
    mountReadyCanvas();

    const answer = await captureDocumentImages({ design: held });

    expect(answer.requested).toEqual(["overview", "wallA", "wallB", "wallC"]);
    expect(answer.images.map((image) => image.view)).toEqual([
      "overview",
      "wallA",
    ]);
  });

  it("makes no image of a design the store no longer holds", async () => {
    const held = hold(U);
    hold(STRAIGHT);
    mountReadyCanvas();

    const answer = await captureDocumentImages({ design: held });

    expect(answer.images).toEqual([]);
    expect(harness.shots).toEqual([]);
  });
});
