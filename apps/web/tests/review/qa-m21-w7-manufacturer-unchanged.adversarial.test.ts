// @vitest-environment happy-dom
//
// M21 W7 adversarial QA, C-1, C-6 and C-16: a manufacturer organization's review is the review it was. The page is
// MOUNTED in a real React root in quote mode (effects run, promises are flushed), so a font request or a writer import
// started from an effect or a render is seen: it asks for no font, loads no writer chunk, offers its scene to no document,
// shows the call to action and the figure and no download, and keeps the registry of document captures empty. Then the
// census of who may reach the new button, the new capture offer and the writer, read from the source tree.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  writerLoads: 0,
  sceneProps: [] as Record<string, unknown>[],
}));

vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "supported",
}));
vi.mock("@/review/review-scene", () => ({
  ReviewScene: (props: Record<string, unknown>) => {
    world.sceneProps.push(props);
    return null;
  },
}));
vi.mock("@/app/configurator/configure/locale-menu", () => ({
  LocaleMenu: () => null,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children?: ReactNode;
    [key: string]: unknown;
  }) =>
    createElement(
      "a",
      { href: typeof href === "string" ? href : "#", ...rest },
      children,
    ),
}));
vi.mock("@/document/write-kitchen-pdf", () => {
  world.writerLoads += 1;
  return { writeKitchenPdf: () => new Blob() };
});

import { ReviewScreen } from "@/app/d/[id]/review/review-screen";
import { PriceBookProvider } from "@/price/price-book-provider";
import { documentCaptureState } from "@/scene/document-capture-registry";
import { ConfiguratorSnapshotProvider } from "@/store/configurator-snapshot";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { pastTheWall } from "../support/review-edits";
import { flushPromises } from "../support/render-hook";
import { SAMPLE_PRICE_ROOT } from "../support/sample-price-root";

const MESSAGES = { ro: roMessages, ru: ruMessages as typeof roMessages };
const fetchStub = vi.fn<(url: string) => Promise<Response>>();

let mounted:
  | { readonly root: Root; readonly container: HTMLDivElement }
  | undefined;

async function manufacturerPage(
  design: Design,
  locale: "ro" | "ru",
): Promise<HTMLElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mounted = { root, container };
  act(() => {
    root.render(
      createElement(PriceBookProvider, {
        root: SAMPLE_PRICE_ROOT,
        display: "shown",
        reviewMode: "quote",
        catalogue: undefined,
        children: createElement(NextIntlClientProvider, {
          locale,
          messages: MESSAGES[locale],
          timeZone: "Europe/Chisinau",
          children: createElement(ConfiguratorSnapshotProvider, {
            loaded: {
              design,
              designId: "design-under-review",
              revision: "1",
              canWrite: false,
            },
            children: createElement(ReviewScreen, {
              designId: "design-under-review",
            }),
          }),
        }),
      }),
    );
  });
  await flushPromises(6);
  return container;
}

function fontRequests(): string[] {
  return fetchStub.mock.calls
    .map(([url]) => url)
    .filter((url) => /\/fonts\/|\.ttf/u.test(url));
}

beforeEach(() => {
  world.sceneProps.length = 0;
  fetchStub.mockReset();
  fetchStub.mockImplementation(() =>
    Promise.resolve(new Response("", { status: 404 })),
  );
  vi.stubGlobal("fetch", fetchStub);
});

afterEach(() => {
  if (mounted !== undefined) {
    const { root, container } = mounted;
    act(() => {
      root.unmount();
    });
    container.remove();
    mounted = undefined;
  }
  vi.unstubAllGlobals();
});

describe.each(["ro", "ru"] as const)(
  "a manufacturer's review in quote mode, in %s (C-1)",
  (locale) => {
    it("keeps its call to action to the contact page and its figure, and draws no download, no link to a file and no document wording", async () => {
      const page = await manufacturerPage(KITCHEN_L_DESIGN, locale);

      const cta = page.querySelector<HTMLAnchorElement>(
        '[data-testid="review-cta"]',
      );
      expect(cta?.textContent).toContain(
        MESSAGES[locale].reviewScreen.callToAction,
      );
      expect(cta?.getAttribute("href")).toBe("/d/design-under-review/contact");
      expect(page.querySelector('[data-section="figure"]')).not.toBeNull();
      expect(
        page.querySelector('[data-testid="review-download-pdf"]'),
      ).toBeNull();
      expect(page.querySelector('[data-testid="review-open-pdf"]')).toBeNull();
      for (const word of Object.values(MESSAGES[locale].review.document))
        expect(page.textContent).not.toContain(word);
    });

    it("still refuses a body past its wall with its own sentence and offers no download in its place", async () => {
      const first = KITCHEN_L_DESIGN.placements[0]?.id ?? "";
      const page = await manufacturerPage(
        pastTheWall(KITCHEN_L_DESIGN, new Set([first])),
        locale,
      );

      expect(
        page.querySelector('[data-testid="review-download-pdf"]'),
      ).toBeNull();
      expect(page.textContent).not.toContain(
        MESSAGES[locale].review.documentRefusalReasons.BODIES_PAST_WALL,
      );
    });

    it("never loads the writer, never asks for the font, never offers its picture to a document, and leaves the capture registry empty", async () => {
      await manufacturerPage(KITCHEN_L_DESIGN, locale);

      expect(world.writerLoads).toBe(0);
      expect(fontRequests()).toEqual([]);
      expect(world.sceneProps.length).toBeGreaterThan(0);
      for (const props of world.sceneProps)
        expect(props).not.toHaveProperty("isCapturable");
      expect(documentCaptureState()).toBe("absent");
    });
  },
);

function sourceFilesUnder(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return sourceFilesUnder(path);
    return /\.(ts|tsx)$/u.test(entry) ? [path] : [];
  });
}

const SRC = join(import.meta.dirname, "../../src");
const SOURCES = sourceFilesUnder(SRC).map((path) => ({
  file: relative(SRC, path),
  text: readFileSync(path, "utf8"),
}));

function filesMatching(pattern: RegExp): string[] {
  return SOURCES.filter(({ text }) => pattern.test(text))
    .map(({ file }) => file)
    .sort();
}

describe("who can reach the new things (C-6, C-16, census)", () => {
  it("only the consumer review screen asks for a capturable scene: the share view, the done page and the editor do not", () => {
    expect(filesMatching(/<ReviewScene[^>]*\bisCapturable\b/u)).toEqual([
      "app/d/[id]/review/document-review-screen.tsx",
    ]);
    // The review's scene passes the offer through only when its caller made one; no other canvas user names it.
    expect(
      filesMatching(/<ViewOnlyKitchenCanvas[^>]*\bisCapturable\b/u),
    ).toEqual(["review/review-scene.tsx"]);
  });

  it("only the consumer review screen mounts the download button, and only the button builds", () => {
    expect(filesMatching(/<DownloadPdfButton\b/u)).toEqual([
      "app/d/[id]/review/document-review-screen.tsx",
    ]);
    expect(filesMatching(/\buseKitchenPdf\b/u)).toEqual([
      "document/use-kitchen-pdf.ts",
      "review/download-pdf-button.tsx",
    ]);
  });

  it("jspdf is imported by the writer alone, and the writer is reached by a dynamic import alone", () => {
    expect(
      filesMatching(/from "jspdf"|require\("jspdf"\)|import\("jspdf"\)/u),
    ).toEqual(["document/write-kitchen-pdf.ts"]);
    const reachingTheWriter = SOURCES.filter(({ text }) =>
      text.includes("write-kitchen-pdf"),
    )
      .map(({ file }) => file)
      .sort();
    expect(reachingTheWriter).toEqual(["document/build-kitchen-pdf.ts"]);
    const build =
      SOURCES.find(({ file }) => file === "document/build-kitchen-pdf.ts")
        ?.text ?? "";
    expect(build).toMatch(/import\("\.\/write-kitchen-pdf"\)/u);
    expect(build).not.toMatch(/^import[^;]*write-kitchen-pdf/mu);
  });

  it("the font is named by one file and fetched from the page's own origin", () => {
    expect(filesMatching(/NotoSans-Regular\.ttf/u)).toEqual(
      ["document/build-kitchen-pdf.ts", "document/write-kitchen-pdf.ts"].sort(),
    );
    expect(filesMatching(/https?:\/\/[^"'`\s]*\.(?:ttf|woff2?)/u)).toEqual([]);
  });

  it("no route, page or layout file of the application mentions the document pipeline's modules", () => {
    const pipeline =
      /@\/document\/|use-kitchen-pdf|download-pdf-button|capture-document-images/u;
    const offenders = SOURCES.filter(
      ({ file }) =>
        /(^|\/)(route|layout|loading|not-found)\.tsx?$/u.test(file) ||
        /app\/.*\/page\.tsx$/u.test(file),
    )
      .filter(({ text }) => pipeline.test(text))
      .map(({ file }) => file);

    expect(offenders).toEqual([]);
  });
});
