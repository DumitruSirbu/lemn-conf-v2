// One build, end to end, with a real writer and a stubbed network and canvas: the only request is the static font from
// this origin, a failed font stops it, an aborted page stops it, the pictures that were not made are said so, and the
// file is named by the pattern and carries no address.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const capture = vi.hoisted(() => ({
  answer: undefined as
    | undefined
    | import("@/document/capture-document-images").DocumentImages,
}));

const written = vi.hoisted(() => ({
  inputs: [] as import("@/document/write-kitchen-pdf").WriteKitchenPdfInput[],
}));

vi.mock("@/document/write-kitchen-pdf", async (importActual) => {
  const actual =
    await importActual<typeof import("@/document/write-kitchen-pdf")>();
  return {
    writeKitchenPdf: (
      input: import("@/document/write-kitchen-pdf").WriteKitchenPdfInput,
    ) => {
      written.inputs.push(input);
      return actual.writeKitchenPdf(input);
    },
  };
});

vi.mock("@/document/capture-document-images", () => ({
  captureDocumentImages: () => Promise.resolve(capture.answer),
}));

import {
  buildKitchenPdf,
  DOCUMENT_FONT_URL,
  KitchenPdfAbortedError,
  type BuildKitchenPdfInput,
} from "@/document/build-kitchen-pdf";

import { TINY_JPEG } from "../support/tiny-jpeg";
import { contentIn } from "../support/content-in-locale";

const FONT_BYTES = readFileSync(
  join(import.meta.dirname, "../../public/fonts/NotoSans-Regular.ttf"),
);

const fetchStub =
  vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

function inputFor(signal: AbortSignal): BuildKitchenPdfInput {
  return {
    design: KITCHEN_L_DESIGN,
    catalog: buildKitchenLBodyCatalog(cabinetDepthMmOf(KITCHEN_L_DESIGN)),
    catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
    content: contentIn("ro"),
    locale: "ro",
    signal,
  };
}

const image = (view: "overview" | "wallA") => ({
  view,
  contentType: "image/jpeg" as const,
  widthPx: 1280,
  heightPx: 960,
  bytes: TINY_JPEG,
});

beforeEach(() => {
  written.inputs.length = 0;
  capture.answer = {
    requested: ["overview", "wallA", "wallB"],
    images: [image("overview"), image("wallA")],
  };
  fetchStub.mockReset();
  fetchStub.mockImplementation(() =>
    Promise.resolve(new Response(FONT_BYTES, { status: 200 })),
  );
  vi.stubGlobal("fetch", fetchStub);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a build", () => {
  it("makes one request only, a plain GET of the static font from this origin, and sends nothing of the design", async () => {
    await buildKitchenPdf(inputFor(new AbortController().signal));

    expect(fetchStub).toHaveBeenCalledTimes(1);
    const [url, init] = fetchStub.mock.calls[0] ?? [];
    expect(url).toBe("/fonts/NotoSans-Regular.ttf");
    expect(url).toBe(DOCUMENT_FONT_URL);
    expect(init?.method).toBeUndefined();
    expect(init?.body).toBeUndefined();
  });

  it("makes a PDF named for the day and the language, which carries no address", async () => {
    const built = await buildKitchenPdf(inputFor(new AbortController().signal));
    const bytes = Buffer.from(await built.blob.arrayBuffer()).toString(
      "latin1",
    );

    expect(built.fileName).toMatch(/^bucatarie-\d{4}-\d{2}-\d{2}\.pdf$/u);
    expect(built.blob.type).toBe("application/pdf");
    expect(bytes.startsWith("%PDF-")).toBe(true);
    expect(bytes).not.toContain("/d/");
    expect(bytes).not.toContain("http");
  });

  it("fails, and makes no PDF, when the font cannot be fetched", async () => {
    fetchStub.mockImplementation(() =>
      Promise.resolve(new Response("", { status: 404 })),
    );

    await expect(
      buildKitchenPdf(inputFor(new AbortController().signal)),
    ).rejects.toThrow(/font could not be loaded/u);
  });

  it("fails, and can be asked again, when the font request itself fails", async () => {
    fetchStub.mockImplementationOnce(() =>
      Promise.reject(new TypeError("offline")),
    );

    await expect(
      buildKitchenPdf(inputFor(new AbortController().signal)),
    ).rejects.toThrow("offline");
    await expect(
      buildKitchenPdf(inputFor(new AbortController().signal)),
    ).resolves.toBeDefined();
  });

  it("stops with its own error when the page was left", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      buildKitchenPdf(inputFor(controller.signal)),
    ).rejects.toBeInstanceOf(KitchenPdfAbortedError);
  });

  it("is still made when no picture could be, and says so in the one sentence for none", async () => {
    capture.answer = { requested: ["overview", "wallA", "wallB"], images: [] };

    const built = await buildKitchenPdf(inputFor(new AbortController().signal));

    expect(built.blob.size).toBeGreaterThan(20_000);
    expect(built.isMissingPictures).toBe(true);
    expect(written.inputs[0]?.pictures).toEqual([]);
    expect(written.inputs[0]?.document.imagesNotice).toBe(
      contentIn("ro").review.document.imagesNone,
    );
  });

  it("says only some are missing when a wall's picture was not made, and hands the writer the ones that were", async () => {
    const built = await buildKitchenPdf(inputFor(new AbortController().signal));

    const [input] = written.inputs;
    expect(built.isMissingPictures).toBe(true);
    expect(input?.pictures.map(({ viewId }) => viewId)).toEqual([
      "overview",
      "wallA",
    ]);
    expect(input?.document.images.map(({ viewId }) => viewId)).toEqual([
      "overview",
      "wallA",
    ]);
    expect(input?.document.imagesNotice).toBe(
      contentIn("ro").review.document.imagesSome,
    );
  });

  it("reports no missing picture when every view was made", async () => {
    capture.answer = {
      requested: ["overview", "wallA"],
      images: [image("overview"), image("wallA")],
    };

    const built = await buildKitchenPdf(inputFor(new AbortController().signal));

    expect(built.isMissingPictures).toBe(false);
  });

  it("writes the rows of the design it was given", async () => {
    await buildKitchenPdf(inputFor(new AbortController().signal));

    const rows = written.inputs[0]?.document.groups.flatMap(
      (group) => group.rows,
    );
    expect(rows).toHaveLength(KITCHEN_L_DESIGN.placements.length);
  });
});
