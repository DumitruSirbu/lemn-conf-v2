// The page can be left while the pictures are being drawn. The capture never rejects, so it answers whatever it made, and
// the build must notice the abort itself: it makes no document, no file name and no writer call for a page that is gone.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  controller: undefined as AbortController | undefined,
  writes: 0,
}));

vi.mock("@/document/capture-document-images", () => ({
  captureDocumentImages: () => {
    world.controller?.abort();
    return Promise.resolve({
      requested: ["overview", "wallA", "wallB"],
      images: [],
    });
  },
}));
vi.mock("@/document/write-kitchen-pdf", () => ({
  writeKitchenPdf: () => {
    world.writes += 1;
    return new Blob(["%PDF-"]);
  },
}));

import {
  buildKitchenPdf,
  KitchenPdfAbortedError,
} from "@/document/build-kitchen-pdf";

import { contentIn } from "../support/content-in-locale";

beforeEach(() => {
  world.writes = 0;
  world.controller = new AbortController();
  vi.stubGlobal("fetch", () =>
    Promise.resolve(new Response(new Uint8Array(8), { status: 200 })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a page left while the pictures are drawn", () => {
  it("ends the build with the aborted error and writes nothing", async () => {
    const controller = world.controller ?? new AbortController();

    await expect(
      buildKitchenPdf({
        design: KITCHEN_L_DESIGN,
        catalog: buildKitchenLBodyCatalog(cabinetDepthMmOf(KITCHEN_L_DESIGN)),
        catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
        content: contentIn("ro"),
        locale: "ro",
        signal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(KitchenPdfAbortedError);
    expect(world.writes).toBe(0);
  });
});
