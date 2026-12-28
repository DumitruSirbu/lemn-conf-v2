// One press of the download button, start to finish: the font and the writer are fetched, the kitchen's pictures are drawn,
// the document's words are made from the design as it was read at the press, and the writer lays them out. It
// requests only static files of this origin, the font and the writer's code; nothing of the design leaves the browser.
import {
  projectDesignForDisplay,
  type BodyCatalog,
  type Design,
  type WholeKitchenCatalogue,
} from "@lemnaria/configurator-domain";

import type { Content } from "@/i18n/content";
import type { AppLocale } from "@/i18n/routing";
import { describeKitchenSpecification } from "@/review/kitchen-specification";

import { captureDocumentImages } from "./capture-document-images";
import { documentFileName } from "./document-file-name";
import { describeKitchenDocument } from "./kitchen-document-model";

/** The one file a build fetches. Same origin, so the page's policy needs no new source. */
export const DOCUMENT_FONT_URL = "/fonts/NotoSans-Regular.ttf";

/** How long the font may take before the build fails and the press can be tried again. */
export const DOCUMENT_FONT_TIMEOUT_MS = 30_000;

/** The build was stopped because the page that asked for it is gone. */
export class KitchenPdfAbortedError extends Error {
  constructor() {
    super("The kitchen's PDF was not finished: the page was left first.");
    this.name = "KitchenPdfAbortedError";
  }
}

export interface BuildKitchenPdfInput {
  /** The design as read once, at the press: rows and pictures are of this object. */
  readonly design: Design;
  readonly catalog: BodyCatalog;
  readonly catalogue: WholeKitchenCatalogue;
  readonly content: Content;
  readonly locale: AppLocale;
  readonly signal: AbortSignal;
}

export interface BuiltKitchenPdf {
  readonly blob: Blob;
  readonly fileName: string;
  /** At least one of the room's views has no picture in the file. */
  readonly isMissingPictures: boolean;
}

export async function buildKitchenPdf(
  input: BuildKitchenPdfInput,
): Promise<BuiltKitchenPdf> {
  const { design, signal } = input;
  const [writer, fontBytes] = await Promise.all([
    loadWriter(),
    fetchFontBytes(signal),
  ]);
  stopIfAborted(signal);
  const images = await captureDocumentImages({
    design,
    catalog: input.catalog,
    signal,
  });
  stopIfAborted(signal);
  const document = describeKitchenDocument({
    content: input.content,
    specification: describeKitchenSpecification({
      content: input.content,
      design,
      groups: projectDesignForDisplay(design, input.catalog),
      catalog: input.catalog,
      catalogue: input.catalogue,
    }),
    expectedViews: images.requested,
    capturedViews: images.images.map(({ view }) => view),
  });
  const pictures = images.images.map(({ view, bytes, widthPx, heightPx }) => ({
    viewId: view,
    bytes,
    widthPx,
    heightPx,
  }));
  return {
    blob: writer.writeKitchenPdf({ document, pictures, fontBytes }),
    fileName: documentFileName(input.locale, new Date()),
    isMissingPictures: images.images.length < images.requested.length,
  };
}

/** Fetched afresh on every build, so a chunk that failed to load once is tried again by the next press. */
function loadWriter(): Promise<typeof import("./write-kitchen-pdf")> {
  return import("./write-kitchen-pdf");
}

/**
 * The font, from this origin, within `DOCUMENT_FONT_TIMEOUT_MS`: a connection that stalls ends the build as a failure the
 * customer can retry, instead of leaving the button on "preparing" for as long as the page stays. The page's own abort
 * still ends it at once, and either one cancels the request.
 */
function fetchFontBytes(signal: AbortSignal): Promise<Uint8Array> {
  const request = new AbortController();
  const cancelRequest = () => {
    request.abort();
  };
  signal.addEventListener("abort", cancelRequest, { once: true });
  return new Promise<Uint8Array>((resolve, reject) => {
    const timer = setTimeout(() => {
      request.abort();
      reject(
        new Error(
          `The PDF's font did not arrive within ${String(DOCUMENT_FONT_TIMEOUT_MS)} ms.`,
        ),
      );
    }, DOCUMENT_FONT_TIMEOUT_MS);
    readFontBytes(request.signal)
      .then(resolve, reject)
      .finally(() => {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancelRequest);
      });
  });
}

async function readFontBytes(signal: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(DOCUMENT_FONT_URL, { signal });
  if (!response.ok) {
    throw new Error(
      `The PDF's font could not be loaded: ${DOCUMENT_FONT_URL} answered ${String(response.status)}.`,
    );
  }
  return new Uint8Array(await response.arrayBuffer());
}

function stopIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new KitchenPdfAbortedError();
}
