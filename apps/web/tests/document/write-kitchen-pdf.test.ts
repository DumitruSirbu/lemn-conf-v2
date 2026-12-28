// The PDF writer, run against jsPDF's Node build. What it asked jsPDF to draw is recorded by a spy on the document's
// `text` and `addImage` calls (a font embedded as Identity-H writes glyph numbers, not letters, so the file's own bytes do
// not spell the words), and the file's bytes are read for what only they hold: the properties, the pages, the fonts and
// the images. Compression is off where the bytes are read.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { jsPDF } from "jspdf";
import { beforeEach, describe, expect, it, vi } from "vitest";

interface DrawnText {
  readonly text: string;
  readonly page: number;
  readonly y: number;
  readonly fontName: string;
  readonly widthMm: number;
}
interface DrawnImage {
  readonly page: number;
  readonly widthMm: number;
  readonly heightMm: number;
}

const drawn = vi.hoisted(() => ({
  texts: [] as DrawnText[],
  images: [] as DrawnImage[],
}));

vi.mock("jspdf", async (importActual) => {
  const actual = await importActual<typeof import("jspdf")>();
  function SpiedJsPdf(...args: ConstructorParameters<typeof actual.jsPDF>) {
    const pdf = new actual.jsPDF(...args);
    const text = pdf.text.bind(pdf) as (...call: unknown[]) => jsPDF;
    const addImage = pdf.addImage.bind(pdf) as (...call: unknown[]) => jsPDF;
    Object.assign(pdf, {
      text: (...call: unknown[]) => {
        const [said] = call;
        drawn.texts.push({
          text: String(said),
          page: pdf.getCurrentPageInfo().pageNumber,
          y: Number(call[2]),
          fontName: pdf.getFont().fontName,
          widthMm: pdf.getTextWidth(String(said)),
        });
        return text(...call);
      },
      addImage: (...call: unknown[]) => {
        drawn.images.push({
          page: pdf.getCurrentPageInfo().pageNumber,
          widthMm: Number(call[4]),
          heightMm: Number(call[5]),
        });
        return addImage(...call);
      },
    });
    return pdf;
  }
  return { ...actual, jsPDF: SpiedJsPdf };
});

import {
  writeKitchenPdf,
  type DocumentPicture,
} from "@/document/write-kitchen-pdf";
import type {
  DocumentGroup,
  DocumentRow,
  KitchenDocument,
} from "@/document/kitchen-document-model";

import { textShownIn } from "../support/pdf-text";
import { TINY_JPEG } from "../support/tiny-jpeg";

const FONT_BYTES = new Uint8Array(
  readFileSync(
    join(import.meta.dirname, "../../public/fonts/NotoSans-Regular.ttf"),
  ),
);

const EMBEDDED_FONT_NAME = "NotoSans";
const PAGE_HEIGHT_MM = 297;
const BOTTOM_MARGIN_MM = 24;
const PAGE_NUMBER = /^\d+ \/ \d+$/u;

function rowsOf(count: number, firstNumber = 1): readonly DocumentRow[] {
  return Array.from({ length: count }, (_, index) => ({
    name: `Cabinet ${String(firstNumber + index).padStart(3, "0")}`,
    size: `${String(600 + index)} × 720 mm`,
    ...(index % 2 === 0
      ? { finish: `Finish ${String(index)}`, handle: "Steel bar" }
      : {}),
  }));
}

function groupsOf(rowsPerGroup: readonly number[]): readonly DocumentGroup[] {
  let next = 1;
  return rowsPerGroup.map((count, index) => {
    const rows = rowsOf(count, next);
    next += count;
    return { heading: `Wall ${String(index)} · row`, rows };
  });
}

function documentWith(
  overrides: Partial<KitchenDocument> = {},
): KitchenDocument {
  return {
    title: "Your kitchen",
    roomLine: "L · 3600 × 2400 mm",
    settingsHeading: "Settings",
    settings: [
      { label: "Material", value: "Melamine" },
      { label: "Handles", value: "Steel bar" },
    ],
    hardwareHeading: "Hardware",
    hardwareLines: ["12 hinges", "4 drawer slides"],
    cabinetsHeading: "Cabinets",
    groups: groupsOf([5, 4]),
    images: [],
    ...overrides,
  };
}

function pictureOf(viewId: DocumentPicture["viewId"]): DocumentPicture {
  return { viewId, bytes: TINY_JPEG, widthPx: 1280, heightPx: 960 };
}

async function write(
  document: KitchenDocument,
  pictures: readonly DocumentPicture[] = [],
): Promise<string> {
  const blob = writeKitchenPdf({
    document,
    pictures,
    fontBytes: FONT_BYTES,
    isCompressed: false,
  });
  return Buffer.from(await blob.arrayBuffer()).toString("latin1");
}

function pageCountOf(bytes: string): number {
  return Number(/\/Count (\d+)/u.exec(bytes)?.[1] ?? 0);
}

const wordsOnly = () =>
  drawn.texts.filter(({ text }) => !PAGE_NUMBER.test(text));

beforeEach(() => {
  drawn.texts.length = 0;
  drawn.images.length = 0;
});

describe("the PDF's fonts", () => {
  it("draws every text call in the embedded font and in no standard one", async () => {
    await write(
      documentWith({
        images: [{ viewId: "overview", caption: "Overview" }],
        imagesNotice: "Some pictures could not be made.",
      }),
      [pictureOf("overview")],
    );

    expect(drawn.texts.length).toBeGreaterThan(20);
    expect(new Set(drawn.texts.map(({ fontName }) => fontName))).toEqual(
      new Set([EMBEDDED_FONT_NAME]),
    );
  });

  it("writes the embedded font as a subset and the unused standard fonts not at all", async () => {
    const bytes = await write(documentWith());

    expect(bytes).toContain("/Subtype /Type0");
    expect(bytes).toContain("/FontFile2");
    expect(bytes).not.toContain("/BaseFont /Helvetica");
    expect(bytes).not.toContain("/BaseFont /Times");
  });
});

describe("the PDF's properties", () => {
  it("carries the document's title property, and holds no address and no author", async () => {
    const bytes = await write(documentWith());

    expect(bytes).toMatch(/\/Title \(Your kitchen\)/u);
    expect(bytes).toMatch(/\/Producer \(jsPDF 4\.2\.1\)/u);
    expect(bytes).not.toMatch(/\/Author \([^)]/u);
    expect(bytes).not.toContain("/d/");
    expect(bytes).not.toContain("http");
  });
});

describe("a character the font lacks, as a published translation may hold", () => {
  // jsPDF stops a line at the first character below 256 that the font has no glyph for (a control character, a tab);
  // an emoji it already skips. Both must leave the rest of the line standing.
  const LACKED = ["\u{1F600}", "\u0001", "\t", "\u0085"];

  it.each(LACKED)(
    "%j is left out alone, so the rest of its line, and of every other line, is still drawn",
    async (lacked) => {
      const bytes = await write(
        documentWith({
          title: `Your kitchen ${lacked}`,
          roomLine: `L ${lacked} 3600 × 2400 mm`,
          settings: [
            { label: "Material", value: `Melamine ${lacked}and steel` },
          ],
          hardwareLines: [`${lacked}12 hinges`],
          groups: [
            {
              heading: `Wall ${lacked}A`,
              rows: [{ name: `Sink ${lacked} double`, size: "800 × 720 mm" }],
            },
          ],
        }),
      );

      expect(bytes).toMatch(/\/Title \(Your kitchen \)/u);
      const shown = textShownIn(bytes);

      expect(shown).toContain("Your kitchen ");
      expect(shown).toContain("L  3600 × 2400 mm");
      expect(shown).toContain("Melamine and steel");
      expect(shown).toContain("12 hinges");
      expect(shown).toContain("Wall A");
      expect(shown).toContain("Sink  double");
      expect(shown.join("")).not.toContain("\uFFFD");
    },
  );
});

describe("a kitchen long enough for several pages", () => {
  const groups = groupsOf([30, 28, 26]);
  const rows = groups.flatMap((group) => group.rows);

  it("runs to at least three pages, with a page number on each", async () => {
    const bytes = await write(documentWith({ groups }));
    const pages = pageCountOf(bytes);

    expect(pages).toBeGreaterThanOrEqual(3);
    const numbers = drawn.texts.filter(({ text }) => PAGE_NUMBER.test(text));
    expect(numbers.map(({ text }) => text)).toEqual(
      Array.from(
        { length: pages },
        (_, index) => `${String(index + 1)} / ${String(pages)}`,
      ),
    );
  });

  it("draws every cabinet's name exactly once", async () => {
    await write(documentWith({ groups }));

    for (const { name } of rows) {
      expect(
        wordsOnly().filter(({ text }) => text === name),
        name,
      ).toHaveLength(1);
    }
  });

  it("spells every cabinet's name once in the file's own bytes, with its size, finish and handle", async () => {
    const bytes = await write(documentWith({ groups }));
    const shown = textShownIn(bytes);

    for (const { name, size, finish, handle } of rows) {
      expect(
        shown.filter((text) => text === name),
        name,
      ).toHaveLength(1);
      expect(shown).toContain(size);
      if (finish !== undefined)
        expect(shown).toContain(`${finish} · ${handle ?? ""}`);
    }
  });

  it("draws nothing below the bottom margin but the page numbers", async () => {
    await write(documentWith({ groups }));

    const limit = PAGE_HEIGHT_MM - BOTTOM_MARGIN_MM;
    expect(wordsOnly().filter(({ y }) => y > limit)).toEqual([]);
  });

  it("keeps each row's lines on one page", async () => {
    await write(documentWith({ groups }));

    const calls = wordsOnly();
    for (const row of rows) {
      const at = calls.findIndex(({ text }) => text === row.name);
      const rowCalls = [
        calls[at - 1],
        calls[at],
        ...(row.finish === undefined ? [] : [calls[at + 1]]),
      ];
      expect(rowCalls[0]?.text, row.name).toBe(row.size);
      expect(new Set(rowCalls.map((call) => call?.page)).size, row.name).toBe(
        1,
      );
    }
  });

  it.each(Array.from({ length: 20 }, (_, index) => index + 1))(
    "never leaves a heading alone at the foot of a page, with %i cabinets before the second group",
    async (firstGroupSize) => {
      const swept = groupsOf([firstGroupSize, 6, 9, 3]);
      await write(documentWith({ groups: swept }));

      const calls = wordsOnly();
      const headings = new Set([
        "Cabinets",
        ...swept.map(({ heading }) => heading),
      ]);
      for (const [at, call] of calls.entries()) {
        if (!headings.has(call.text)) continue;
        expect(calls[at + 1]?.page, call.text).toBe(call.page);
      }
    },
  );
});

describe("text that is too long for a line", () => {
  it("wraps within the content width and loses no word", async () => {
    const longName = Array.from(
      { length: 40 },
      (_, index) => `word${String(index)}`,
    ).join(" ");
    await write(
      documentWith({
        groups: [
          {
            heading: "Wall A · base",
            rows: [{ name: longName, size: "600 × 720 mm" }],
          },
        ],
      }),
    );

    const lines = wordsOnly().filter(({ text }) => text.startsWith("word"));
    const widestAllowedMm = 210 - 2 * 20;
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.map(({ text }) => text).join(" ")).toBe(longName);
    expect(
      Math.max(...lines.map(({ widthMm }) => widthMm)),
    ).toBeLessThanOrEqual(widestAllowedMm);
  });
});

describe("the sections of the first page", () => {
  it("has no hardware heading for a kitchen with no mechanism", async () => {
    await write(documentWith({ hardwareLines: [] }));

    expect(wordsOnly().map(({ text }) => text)).not.toContain("Hardware");
  });

  it("has the hardware heading and its lines when the kitchen has mechanisms", async () => {
    await write(documentWith());

    const said = wordsOnly().map(({ text }) => text);
    expect(said).toContain("Hardware");
    expect(said).toContain("12 hinges");
  });

  it("has no page number on a single page", async () => {
    await write(documentWith({ groups: groupsOf([2]) }));

    expect(drawn.texts.filter(({ text }) => PAGE_NUMBER.test(text))).toEqual(
      [],
    );
  });
});

describe("the pictures", () => {
  const views = ["overview", "wallA", "wallB", "wallC"] as const;
  const captioned = views.map((viewId) => ({
    viewId,
    caption: `Caption ${viewId}`,
  }));

  it("embeds each captioned picture as a JPEG, once, and captions it", async () => {
    const bytes = await write(
      documentWith({ images: captioned }),
      views.map(pictureOf),
    );

    expect(drawn.images).toHaveLength(4);
    expect(bytes.match(/\/Subtype \/Image/gu)).toHaveLength(4);
    expect(bytes.match(/\/Filter \/DCTDecode/gu)).toHaveLength(4);
    for (const { caption } of captioned)
      expect(wordsOnly().filter(({ text }) => text === caption)).toHaveLength(
        1,
      );
  });

  it("keeps each picture's proportions", async () => {
    await write(documentWith({ images: captioned }), views.map(pictureOf));

    for (const { widthMm, heightMm } of drawn.images)
      expect(heightMm / widthMm).toBeCloseTo(960 / 1280, 5);
  });

  it("puts two wall pictures on a page where they fit", async () => {
    await write(documentWith({ images: captioned }), views.map(pictureOf));

    const wallPages = drawn.images.slice(1).map(({ page }) => page);
    expect(wallPages[0]).toBe(wallPages[1]);
    expect(wallPages[2]).toBe((wallPages[0] ?? 0) + 1);
  });

  it("draws no picture for a view the document does not caption, and none that was not made", async () => {
    await write(
      documentWith({ images: [{ viewId: "overview", caption: "Overview" }] }),
      [pictureOf("overview"), pictureOf("wallA")],
    );
    expect(drawn.images).toHaveLength(1);

    drawn.images.length = 0;
    await write(
      documentWith({ images: [{ viewId: "overview", caption: "Overview" }] }),
      [],
    );
    expect(drawn.images).toHaveLength(0);

    drawn.images.length = 0;
    await write(documentWith({ images: [] }), [pictureOf("overview")]);
    expect(drawn.images).toHaveLength(0);
  });

  it("prints the notice where pictures are missing", async () => {
    await write(documentWith({ imagesNotice: "Pictures could not be made." }));

    expect(
      wordsOnly().filter(({ text }) => text === "Pictures could not be made."),
    ).toHaveLength(1);
  });
});
