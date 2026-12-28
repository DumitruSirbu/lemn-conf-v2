/* eslint-disable no-restricted-syntax -- this file feeds the PDF writer Romanian and Russian text as test subjects (diacritics, Cyrillic, hostile strings), not as copy a screen shows */
// M21 W7 adversarial QA, C-3 and C-17 at the file level: over generated kitchens (every shape, both hands, every material
// and hardware tier, kitchen and cabinet colours and handles, depths, widths and removals, all made by the store's own
// commands) the REAL pipeline writes the REAL compressed PDF, and this file reads the PDF's own bytes back: content
// streams inflated, glyph numbers mapped through every ToUnicode block, each text's page and position taken from its
// `Td`, each picture's from its `cm`. It does not read what the writer was asked to draw (the wave's suite spies on
// `text`); it reads what was written, so a row the writer lost, doubled, cut or put below the margin is found.
//
// Expected rows come from the design's placements (their count) and from the review's own specification (their words);
// the sequence in the file is compared group by group, row by row, so identical cabinets cannot hide each other.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

import { fc } from "@fast-check/vitest";
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  generateKitchen,
  freeColourFinish,
  paletteFinish,
  projectDesignForDisplay,
  type Design,
  type Handle,
  type PaletteEntryId,
} from "@lemnaria/configurator-domain";
import { cameraPresetsForRoom } from "@lemnaria/three-adapter";
import { jsPDF } from "jspdf";
import { describe, expect, it } from "vitest";

import {
  describeKitchenDocument,
  type DocumentViewId,
  type KitchenDocument,
} from "@/document/kitchen-document-model";
import { writeKitchenPdf } from "@/document/write-kitchen-pdf";
import { describeKitchenSpecification } from "@/review/kitchen-specification";
import { useConfiguratorStore } from "@/store/configurator-store";

import { contentIn, type ContentLocale } from "../support/content-in-locale";
import { createFakeProbeFactory } from "../support/fake-body-probe";
import { TINY_JPEG } from "../support/tiny-jpeg";
import { priceWordsIn } from "../support/price-words";
import { VARIED_ARMS } from "../support/varied-kitchens";

const FONT_BYTES = new Uint8Array(
  readFileSync(
    join(import.meta.dirname, "../../public/fonts/NotoSans-Regular.ttf"),
  ),
);

const PAGE_HEIGHT_MM = 297;
const PAGE_WIDTH_MM = 210;
const SIDE_MARGIN_MM = 20;
const BOTTOM_LIMIT_MM = PAGE_HEIGHT_MM - 24;
const RIGHT_LIMIT_MM = PAGE_WIDTH_MM - SIDE_MARGIN_MM;
const POINT_TO_MM = 25.4 / 72;
const TOLERANCE_MM = 0.05;
const SEED = 21_070_007;
/** The column the writer reserves for a setting's label before its value starts. */
const SETTING_LABEL_WIDTH_MM = 52;

interface ShownText {
  readonly page: number;
  readonly xMm: number;
  readonly baselineMm: number;
  readonly sizePt: number;
  readonly text: string;
}
interface ShownImage {
  readonly page: number;
  readonly xMm: number;
  readonly topMm: number;
  readonly widthMm: number;
  readonly heightMm: number;
}
interface ReadPdf {
  readonly pageCount: number;
  readonly texts: readonly ShownText[];
  readonly images: readonly ShownImage[];
}

interface PdfObject {
  readonly dictionary: string;
  readonly data: Buffer | undefined;
}

function objectsOf(bytes: Buffer): Map<number, PdfObject> {
  const latin1 = bytes.toString("latin1");
  const objects = new Map<number, PdfObject>();
  for (const match of latin1.matchAll(/(?:^|\n)(\d+) 0 obj\r?\n/gu)) {
    const number = Number(match[1]);
    const bodyStart = match.index + match[0].length;
    const streamAt = latin1.indexOf("stream", bodyStart);
    const objectEnd = latin1.indexOf("endobj", bodyStart);
    const hasStream = streamAt !== -1 && streamAt < objectEnd;
    const dictionary = latin1.slice(
      bodyStart,
      hasStream ? streamAt : objectEnd,
    );
    const length = Number(/\/Length (\d+)/u.exec(dictionary)?.[1] ?? 0);
    const dataStart = streamAt + "stream\n".length;
    const raw = hasStream
      ? bytes.subarray(dataStart, dataStart + length)
      : undefined;
    const data =
      raw !== undefined && dictionary.includes("/FlateDecode")
        ? inflateSync(raw)
        : raw;
    objects.set(number, { dictionary, data });
  }
  return objects;
}

function glyphTable(objects: Map<number, PdfObject>): Map<string, string> {
  const table = new Map<string, string>();
  for (const { data } of objects.values()) {
    const text = data?.toString("latin1") ?? "";
    if (!text.includes("beginbfchar")) continue;
    for (const [, glyph, character] of text.matchAll(
      /<([0-9a-f]{4})>\s*<([0-9a-f]{4})>/giu,
    )) {
      if (glyph !== undefined && character !== undefined)
        table.set(
          glyph.toLowerCase(),
          String.fromCharCode(parseInt(character, 16)),
        );
    }
  }
  return table;
}

function pageObjectNumbersOf(objects: Map<number, PdfObject>): number[] {
  for (const { dictionary } of objects.values()) {
    if (!dictionary.includes("/Type /Pages")) continue;
    const kids = /\/Kids \[([^\]]*)\]/u.exec(dictionary)?.[1] ?? "";
    return [...kids.matchAll(/(\d+) 0 R/gu)].map((ref) => Number(ref[1]));
  }
  throw new Error("the PDF has no page tree");
}

function readPdf(bytes: Buffer): ReadPdf {
  const objects = objectsOf(bytes);
  const table = glyphTable(objects);
  const pageNumbers = pageObjectNumbersOf(objects);
  const texts: ShownText[] = [];
  const images: ShownImage[] = [];
  for (const [index, pageNumber] of pageNumbers.entries()) {
    const page = index + 1;
    const contents = Number(
      /\/Contents (\d+) 0 R/u.exec(
        objects.get(pageNumber)?.dictionary ?? "",
      )?.[1],
    );
    const stream = objects.get(contents)?.data?.toString("latin1") ?? "";
    for (const block of stream.matchAll(/BT([\s\S]*?)ET/gu)) {
      const body = block[1] ?? "";
      const size = Number(/\/F\d+ ([\d.]+) Tf/u.exec(body)?.[1]);
      const position = /([\d.-]+) ([\d.-]+) Td/u.exec(body);
      const glyphs = [...body.matchAll(/<([0-9a-f]+)>\s*Tj/giu)]
        .map(([, hex]) => hex ?? "")
        .join("");
      texts.push({
        page,
        xMm: Number(position?.[1]) * POINT_TO_MM,
        baselineMm: PAGE_HEIGHT_MM - Number(position?.[2]) * POINT_TO_MM,
        sizePt: size,
        text: (glyphs.match(/.{4}/gu) ?? [])
          .map((glyph) => table.get(glyph.toLowerCase()) ?? "\uFFFD")
          .join(""),
      });
    }
    for (const image of stream.matchAll(
      /q\s+([\d.-]+) 0 0 ([\d.-]+) ([\d.-]+) ([\d.-]+) cm\s+\/I\d+ Do\s+Q/gu,
    )) {
      const widthMm = Number(image[1]) * POINT_TO_MM;
      const heightMm = Number(image[2]) * POINT_TO_MM;
      images.push({
        page,
        xMm: Number(image[3]) * POINT_TO_MM,
        topMm: PAGE_HEIGHT_MM - Number(image[4]) * POINT_TO_MM - heightMm,
        widthMm,
        heightMm,
      });
    }
  }
  return { pageCount: pageNumbers.length, texts, images };
}

const ruler = (() => {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  let binary = "";
  for (const byte of FONT_BYTES) binary += String.fromCharCode(byte);
  pdf.addFileToVFS("NotoSans-Regular.ttf", binary);
  pdf.addFont("NotoSans-Regular.ttf", "NotoSans", "normal");
  pdf.setFont("NotoSans", "normal");
  return pdf;
})();

function widthMmOf(text: string, sizePt: number): number {
  ruler.setFontSize(sizePt);
  return ruler.getTextWidth(text);
}

/** The design as the review reaches it: the store's own, so that every edit is one the editor can make. */
let hydrations = 0;
function hydrated(design: Design): void {
  const store = useConfiguratorStore.getState();
  store.attachBodyProbe(createFakeProbeFactory());
  store.hydrate({
    design,
    designId: `qa-w7-contents-${String((hydrations += 1))}`,
    revision: "1",
    canWrite: true,
  });
}

type Edit =
  | {
      readonly kind: "settings";
      readonly material: number;
      readonly hardware: number;
      readonly depth: 600 | 700;
    }
  | { readonly kind: "kitchenColour"; readonly entry: PaletteEntryId }
  | { readonly kind: "kitchenHandle"; readonly handle: Handle }
  | {
      readonly kind: "cabinetColour";
      readonly at: number;
      readonly entry: PaletteEntryId;
    }
  | {
      readonly kind: "cabinetHandle";
      readonly at: number;
      readonly handle: Handle;
    }
  | { readonly kind: "widen"; readonly at: number; readonly widthMm: number }
  | { readonly kind: "remove"; readonly at: number }
  | { readonly kind: "insert"; readonly at: number; readonly buildId: string }
  | { readonly kind: "paintedKitchenFreeColour"; readonly value: string }
  | {
      readonly kind: "cabinetFreeColour";
      readonly at: number;
      readonly value: string;
    };

const ENTRIES: readonly PaletteEntryId[] = [
  "pal.alb",
  "pal.antracit",
  "pal.stejar-halifax",
  "veneer.nuc",
];
const HANDLES: readonly Handle[] = ["steel", "black", "push"];
const index = fc.nat({ max: 400 });

const editArbitrary: fc.Arbitrary<Edit> = fc.oneof(
  fc.record({
    kind: fc.constant("settings" as const),
    material: fc.nat({ max: 2 }),
    hardware: fc.nat({ max: 2 }),
    depth: fc.constantFrom(600 as const, 700 as const),
  }),
  fc.record({
    kind: fc.constant("kitchenColour" as const),
    entry: fc.constantFrom(...ENTRIES),
  }),
  fc.record({
    kind: fc.constant("kitchenHandle" as const),
    handle: fc.constantFrom(...HANDLES),
  }),
  fc.record({
    kind: fc.constant("cabinetColour" as const),
    at: index,
    entry: fc.constantFrom(...ENTRIES),
  }),
  fc.record({
    kind: fc.constant("cabinetHandle" as const),
    at: index,
    handle: fc.constantFrom(...HANDLES),
  }),
  fc.record({
    kind: fc.constant("widen" as const),
    at: index,
    widthMm: fc.constantFrom(-100, -50, 50, 100, 150),
  }),
  fc.record({ kind: fc.constant("remove" as const), at: index }),
  fc.record({
    kind: fc.constant("insert" as const),
    at: index,
    buildId: fc.constantFrom("base-cabinet", "wall-cabinet", "base-3drawer"),
  }),
  fc.record({
    kind: fc.constant("paintedKitchenFreeColour" as const),
    value: fc.constantFrom("#cbc3b8", "#8d9a84", "#2f3b52"),
  }),
  fc.record({
    kind: fc.constant("cabinetFreeColour" as const),
    at: index,
    value: fc.constantFrom("#cbc3b8", "#8d9a84", "#2f3b52"),
  }),
);

function selectBody(at: number): void {
  const { records, select } = useConfiguratorStore.getState();
  const record = records[at % Math.max(records.length, 1)];
  if (record !== undefined) select({ kind: "placement", id: record.id });
}

function apply(edit: Edit): void {
  const store = useConfiguratorStore.getState();
  const materialIds = CONSUMER_WHOLE_KITCHEN_CATALOGUE.material.tiers.map(
    (t) => t.tierId,
  );
  const hardwareIds = CONSUMER_WHOLE_KITCHEN_CATALOGUE.hardware.tiers.map(
    (t) => t.tierId,
  );
  switch (edit.kind) {
    case "settings":
      store.applyWholeKitchenSettings({
        materialTierId: materialIds[edit.material],
        hardwareTierId: hardwareIds[edit.hardware],
        cabinetDepthMm: edit.depth,
        availableMaterialTierIds: materialIds,
        availableHardwareTierIds: hardwareIds,
      });
      return;
    case "kitchenColour":
      store.applyWholeKitchenSettings({
        finish: paletteFinish(edit.entry),
        availableMaterialTierIds: materialIds,
        availableHardwareTierIds: hardwareIds,
      });
      return;
    case "kitchenHandle":
      store.applyWholeKitchenSettings({
        handle: edit.handle,
        availableMaterialTierIds: materialIds,
        availableHardwareTierIds: hardwareIds,
      });
      return;
    case "cabinetColour":
      selectBody(edit.at);
      store.setFinish(paletteFinish(edit.entry));
      return;
    case "cabinetHandle":
      selectBody(edit.at);
      store.setHandle(edit.handle);
      return;
    case "widen": {
      selectBody(edit.at);
      const { selection, design } = useConfiguratorStore.getState();
      const held = design.placements.find(({ id }) => id === selection?.id);
      if (held !== undefined) store.setWidth(held.body.widthMm + edit.widthMm);
      return;
    }
    case "remove":
      selectBody(edit.at);
      store.remove();
      return;
    case "insert": {
      const { voids, select } = useConfiguratorStore.getState();
      const space = voids[edit.at % Math.max(voids.length, 1)];
      if (space !== undefined) select({ kind: "void", id: space.id });
      store.insert(edit.buildId);
      return;
    }
    case "paintedKitchenFreeColour":
      store.applyWholeKitchenSettings({
        materialTierId: "material.painted-mdf",
        availableMaterialTierIds: materialIds,
        availableHardwareTierIds: hardwareIds,
      });
      store.applyWholeKitchenSettings({
        finish: freeColourFinish(edit.value),
        availableMaterialTierIds: materialIds,
        availableHardwareTierIds: hardwareIds,
      });
      return;
    case "cabinetFreeColour":
      selectBody(edit.at);
      store.setFinish(freeColourFinish(edit.value));
      return;
  }
}

/** How many edits of each kind changed the design, over the whole file: a generator whose edits are all refused tests nothing. */
const committedByKind = new Map<string, number>();

interface Scenario {
  readonly design: Design;
  readonly views: readonly DocumentViewId[];
}

function scenarioOf(
  room: Design["room"],
  edits: readonly Edit[],
): Scenario | undefined {
  const result = generateKitchen({
    room,
    occurredAt: "2026-12-28T09:00:00.000Z",
    probeAt: createFakeProbeFactory(),
  });
  if (!result.ok) return undefined;
  hydrated(result.design);
  for (const edit of edits) {
    const before = useConfiguratorStore.getState().design;
    apply(edit);
    if (useConfiguratorStore.getState().design !== before)
      committedByKind.set(edit.kind, (committedByKind.get(edit.kind) ?? 0) + 1);
  }
  const { design } = useConfiguratorStore.getState();
  return { design, views: cameraPresetsForRoom(room).map(({ id }) => id) };
}

async function written(
  scenario: Scenario,
  locale: ContentLocale,
  pictured: readonly DocumentViewId[],
): Promise<{ document: KitchenDocument; read: ReadPdf }> {
  const { design } = scenario;
  const catalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(design));
  const content = contentIn(locale);
  const document = describeKitchenDocument({
    content,
    specification: describeKitchenSpecification({
      content,
      design,
      groups: projectDesignForDisplay(design, catalog),
      catalog,
      catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
    }),
    expectedViews: scenario.views,
    capturedViews: pictured,
  });
  const blob = writeKitchenPdf({
    document,
    pictures: pictured.map((viewId) => ({
      viewId,
      bytes: TINY_JPEG,
      widthPx: 1280,
      heightPx: 960,
    })),
    fontBytes: FONT_BYTES,
  });
  return { document, read: readPdf(Buffer.from(await blob.arrayBuffer())) };
}

const PAGE_NUMBER = /^\d+ \/ \d+$/u;
const SIZE_TEXT = /^\d+ × \d+ (?:mm|мм)$/u;

/** The words of the file in drawing order, the page numbers left out. */
function wordsOf(read: ReadPdf): readonly ShownText[] {
  return read.texts.filter(({ text }) => !PAGE_NUMBER.test(text));
}

/** Takes consecutive drawn lines until they spell `expected` (a wrapped paragraph is several lines); undefined if they never do. */
function consume(
  words: readonly ShownText[],
  from: number,
  expected: string,
): number | undefined {
  let spelled = "";
  for (let at = from; at < words.length; at += 1) {
    spelled =
      spelled === ""
        ? (words[at]?.text ?? "")
        : `${spelled} ${words[at]?.text ?? ""}`;
    if (spelled === expected) return at + 1;
    if (!expected.startsWith(spelled)) return undefined;
  }
  return undefined;
}

/** Where the cabinet section stands in the file: every group, every row, in the order the review shows them. Returns the position after it. */
function walkCabinets(
  words: readonly ShownText[],
  document: KitchenDocument,
): { readonly end: number; readonly problems: readonly string[] } {
  const problems: string[] = [];
  const start = words.findIndex(
    ({ text }) => text === document.cabinetsHeading,
  );
  if (document.groups.length === 0) return { end: words.length, problems };
  if (start === -1)
    return { end: 0, problems: ["the cabinets' heading is not in the file"] };
  let at = start + 1;
  for (const group of document.groups) {
    const afterHeading = consume(words, at, group.heading);
    if (afterHeading === undefined) {
      problems.push(
        `heading "${group.heading}" is not next at ${String(at)}: "${words[at]?.text ?? "end"}"`,
      );
      return { end: at, problems };
    }
    at = afterHeading;
    for (const row of group.rows) {
      const afterSize = consume(words, at, row.size);
      const afterName =
        afterSize === undefined
          ? undefined
          : consume(words, afterSize, row.name);
      const details = [row.finish, row.handle]
        .filter((part) => part !== undefined)
        .join(" · ");
      const afterDetails =
        afterName === undefined
          ? undefined
          : details === ""
            ? afterName
            : consume(words, afterName, details);
      if (afterDetails === undefined) {
        problems.push(
          `row "${row.name}" (${row.size}) in "${group.heading}" is not next at ${String(at)}: "${words[at]?.text ?? "end"}"`,
        );
        return { end: at, problems };
      }
      at = afterDetails;
    }
  }
  return { end: at, problems };
}

function assertFileIsSound(
  document: KitchenDocument,
  read: ReadPdf,
  placements: number,
  pictured: readonly DocumentViewId[],
  locale: ContentLocale,
): string[] {
  const problems: string[] = [];
  const words = wordsOf(read);
  const rowsInDocument = document.groups.reduce(
    (sum, group) => sum + group.rows.length,
    0,
  );
  if (rowsInDocument !== placements)
    problems.push(
      `the review shows ${String(rowsInDocument)} cabinets for ${String(placements)} placements`,
    );

  const walk = walkCabinets(words, document);
  problems.push(...walk.problems);
  const sizeLines = words.filter(({ text }) => SIZE_TEXT.test(text));
  if (sizeLines.length !== placements)
    problems.push(
      `${String(sizeLines.length)} size lines in the file for ${String(placements)} cabinets`,
    );

  const tail = words
    .slice(walk.end)
    .map(({ text }) => text)
    .join(" ");
  const wallCaptions = document.images
    .filter(({ viewId }) => viewId !== "overview")
    .map(({ caption }) => caption)
    .join(" ");
  if (walk.problems.length === 0 && tail !== wallCaptions)
    problems.push(
      `after the cabinets the file says "${tail}", not only the wall captions "${wallCaptions}"`,
    );

  for (const { text } of read.texts) {
    for (const word of priceWordsIn(text, locale))
      problems.push(`the file says the price word "${word}"`);
    if (OFFER_OR_QUOTE_WORD.test(text) || CURRENCY_SYMBOL.test(text))
      problems.push(
        `the file says an offer, a quote or a currency in "${text}"`,
      );
  }
  for (const text of read.texts) {
    if (text.text.includes("\uFFFD"))
      problems.push(`a glyph with no character in "${text.text}"`);
    const isPageNumber = PAGE_NUMBER.test(text.text);
    if (!isPageNumber && text.baselineMm > BOTTOM_LIMIT_MM + TOLERANCE_MM)
      problems.push(
        `"${text.text}" stands at ${text.baselineMm.toFixed(1)} mm, below the margin`,
      );
    if (text.xMm < SIDE_MARGIN_MM - TOLERANCE_MM)
      problems.push(
        `"${text.text}" starts at ${text.xMm.toFixed(1)} mm, left of the margin`,
      );
    if (
      !isPageNumber &&
      text.xMm + widthMmOf(text.text, text.sizePt) > RIGHT_LIMIT_MM + 0.5
    )
      problems.push(`"${text.text}" ends right of the margin`);
  }
  for (const { label } of document.settings) {
    const drawn = words.find(({ text }) => text === label);
    if (drawn === undefined)
      problems.push(`the setting "${label}" is not in the file`);
    else if (widthMmOf(label, drawn.sizePt) > SETTING_LABEL_WIDTH_MM - 1)
      problems.push(`the label "${label}" runs into its value`);
  }
  for (const image of read.images) {
    if (image.topMm + image.heightMm > BOTTOM_LIMIT_MM + TOLERANCE_MM)
      problems.push(
        `a picture ends at ${(image.topMm + image.heightMm).toFixed(1)} mm`,
      );
    if (image.xMm + image.widthMm > RIGHT_LIMIT_MM + TOLERANCE_MM)
      problems.push("a picture crosses the right margin");
  }
  if (read.images.length !== pictured.length)
    problems.push(
      `${String(read.images.length)} pictures in the file for ${String(pictured.length)} made`,
    );

  for (let page = 1; page <= read.pageCount; page += 1) {
    const onPage = words.filter((word) => word.page === page);
    const pictures = read.images.filter((image) => image.page === page);
    if (onPage.length === 0 && pictures.length === 0)
      problems.push(`page ${String(page)} is blank`);
    const last = [...onPage].sort((a, b) => b.baselineMm - a.baselineMm)[0];
    const headings = new Set([
      document.settingsHeading,
      document.hardwareHeading,
      document.cabinetsHeading,
      ...document.groups.map((g) => g.heading),
    ]);
    if (
      last !== undefined &&
      headings.has(last.text) &&
      pictures.every((p) => p.topMm < last.baselineMm)
    )
      problems.push(
        `the heading "${last.text}" ends page ${String(page)} alone`,
      );
  }
  return problems;
}

const LOCALES: readonly ContentLocale[] = ["ro", "ru"];
const OFFER_OR_QUOTE_WORD =
  /(^|[^\p{L}])(ofert|предложени|коммерческ|devi[sz]|quot|offer|смет)/iu;
const CURRENCY_SYMBOL = /[₽€$]|\bMDL\b|\blei\b|\bлей\b|\bруб/iu;

describe.each(VARIED_ARMS)(
  "a $name kitchen's PDF, read from its own bytes (C-3)",
  (arm) => {
    it.each(LOCALES)(
      "holds every cabinet the review shows exactly once, with its size, inside the margins, with no blank page and no stranded heading, in %s",
      async (locale) => {
        const samples = fc.sample(
          fc.tuple(
            arm.sampledRooms,
            fc.array(editArbitrary, { minLength: 0, maxLength: 6 }),
            fc.constantFrom("all", "none", "some"),
          ),
          { numRuns: 14, seed: SEED },
        );
        let kitchensChecked = 0;
        let rowsChecked = 0;
        let pagesSeen = 0;
        const problems: string[] = [];
        for (const [room, edits, pictureCase] of samples) {
          const scenario = scenarioOf(room, edits);
          if (scenario === undefined) continue;
          const pictured =
            pictureCase === "all"
              ? scenario.views
              : pictureCase === "none"
                ? []
                : scenario.views.slice(0, 2);
          const { document, read } = await written(scenario, locale, pictured);
          const found = assertFileIsSound(
            document,
            read,
            scenario.design.placements.length,
            pictured,
            locale,
          );
          problems.push(
            ...found.map(
              (problem) =>
                `${JSON.stringify(room)} ${JSON.stringify(edits)}: ${problem}`,
            ),
          );
          kitchensChecked += 1;
          rowsChecked += scenario.design.placements.length;
          pagesSeen += read.pageCount;
        }
        expect(kitchensChecked).toBeGreaterThan(8);
        expect(rowsChecked).toBeGreaterThan(100);
        expect(problems).toEqual([]);
        expect(pagesSeen).toBeGreaterThan(kitchensChecked);
      },
      120_000,
    );
  },
);

describe("a kitchen long enough to need several pages (C-17's second page)", () => {
  it("loses no row and cuts none when the cabinet list runs over a page, in both languages", async () => {
    const room = {
      shape: "U" as const,
      widthMm: 6000,
      depthMm: 3600,
      wallCMm: 3600,
      heightMm: 2600,
    };
    const scenario = scenarioOf(room, []);
    if (scenario === undefined)
      throw new Error("the generator composed no U of this size");
    for (const locale of LOCALES) {
      const { document, read } = await written(
        scenario,
        locale,
        scenario.views,
      );
      expect(read.pageCount).toBeGreaterThan(1);
      expect(
        assertFileIsSound(
          document,
          read,
          scenario.design.placements.length,
          scenario.views,
          locale,
        ),
      ).toEqual([]);
    }
  });
});

describe("the generator's edits took effect (the property above is not run over unedited kitchens)", () => {
  it("committed at least one edit of every kind over the sweep, free colours and inserts included", () => {
    const kinds = [
      "settings",
      "kitchenColour",
      "kitchenHandle",
      "cabinetColour",
      "cabinetHandle",
      "widen",
      "remove",
      "insert",
      "paintedKitchenFreeColour",
      "cabinetFreeColour",
    ];

    for (const kind of kinds)
      expect(committedByKind.get(kind) ?? 0, kind).toBeGreaterThanOrEqual(1);
  });
});

function hostileDocument(overrides: Partial<KitchenDocument>): KitchenDocument {
  return {
    title: "Bucătăria mea",
    roomLine: "L · 3600 × 2400 mm",
    settingsHeading: "Setări",
    settings: [{ label: "Material", value: "PAL" }],
    hardwareHeading: "Feronerie",
    hardwareLines: ["12 balamale"],
    cabinetsHeading: "Corpuri",
    groups: [
      {
        heading: "Perete A · bază",
        rows: [
          {
            name: "Corp 600",
            size: "600 × 720 mm",
            finish: "Alb",
            handle: "Bară",
          },
        ],
      },
    ],
    images: [],
    ...overrides,
  };
}

async function writtenFrom(
  document: KitchenDocument,
): Promise<{ read: ReadPdf; raw: string }> {
  const blob = writeKitchenPdf({
    document,
    pictures: [],
    fontBytes: FONT_BYTES,
  });
  const bytes = Buffer.from(await blob.arrayBuffer());
  return { read: readPdf(bytes), raw: bytes.toString("latin1") };
}

describe("text a published translation or a stored name could hold (C-5, C-9 of the writer)", () => {
  it("never lets a name with no space in it run off the right edge of the page", async () => {
    const unbreakable = "Ș".repeat(90);
    const { read } = await writtenFrom(
      hostileDocument({
        groups: [
          {
            heading: "Perete A · bază",
            rows: [{ name: unbreakable, size: "600 × 720 mm" }],
          },
        ],
      }),
    );

    const drawn = read.texts.filter(({ text }) => text.includes("Ș"));
    expect(drawn.length).toBeGreaterThan(0);
    for (const text of drawn)
      expect(text.xMm + widthMmOf(text.text, text.sizePt)).toBeLessThanOrEqual(
        RIGHT_LIMIT_MM + 0.5,
      );
    expect(drawn.map(({ text }) => text).join("")).toBe(unbreakable);
  });

  it.each([
    ["Hebrew", "שלום עולם"],
    ["Arabic", "مطبخ جديد"],
    ["an emoji", "Corp \u{1F600} bun"],
    ["a control character", "Corp\u0007 bun"],
    ["a lone surrogate", "Corp \uD83D bun"],
    ["a right-to-left override", "Corp \u202Ebun"],
    ["a zero-width joiner", "Co\u200Drp bun"],
  ])(
    "%s in a cabinet's name leaves the file made, with no replacement glyph and the rest of the row in place",
    async (_kind, hostile) => {
      const { read } = await writtenFrom(
        hostileDocument({
          groups: [
            {
              heading: "Perete A · bază",
              rows: [
                { name: hostile, size: "600 × 720 mm", finish: "Alb" },
                { name: "Corp 700", size: "700 × 720 mm" },
              ],
            },
          ],
        }),
      );

      const said = read.texts.map(({ text }) => text);
      expect(said.join("")).not.toContain("\uFFFD");
      expect(said).toContain("600 × 720 mm");
      expect(said).toContain("Alb");
      expect(said).toContain("Corp 700");
      expect(said).toContain("700 × 720 mm");
    },
  );

  it("keeps a letter and its combining accent together, or drops the accent alone, never the letter", async () => {
    const { read } = await writtenFrom(
      hostileDocument({
        groups: [
          {
            heading: "Perete A · bază",
            rows: [
              { name: "Cre\u0301me a\u0306 s\u0326", size: "600 × 720 mm" },
            ],
          },
        ],
      }),
    );

    const name = read.texts
      .map(({ text }) => text)
      .find((text) => text.startsWith("Cr"));
    expect(name?.replace(/[\u0300-\u036f]/gu, "")).toBe("Creme a s");
  });

  it("makes a file for empty strings where a row has no name and no size", async () => {
    const { read } = await writtenFrom(
      hostileDocument({
        groups: [{ heading: "", rows: [{ name: "", size: "" }] }],
        settings: [{ label: "", value: "" }],
        hardwareLines: [""],
      }),
    );

    expect(read.pageCount).toBe(1);
  });

  it("puts a title with a closing bracket and a fake key inside the one Title string, never as another entry of the file's information", async () => {
    const { raw } = await writtenFrom(
      hostileDocument({ title: "Kitchen) /Author (Mallory) /Subject (x" }),
    );

    const info = /\/Title \(([\s\S]*?)\)\s*\n/u.exec(raw);
    expect(info).not.toBeNull();
    expect(raw).not.toMatch(/\/Author \(Mallory/u);
    expect(raw).not.toMatch(/\n\/Subject \(/u);
  });

  it("carries only a title, a producer and a creation time among the file's properties: no author, subject, keywords, address, token or cookie", async () => {
    const { raw } = await writtenFrom(
      hostileDocument({ title: "Kitchen) /Author (Mallory) /Subject (x" }),
    );

    const info = /<<\s*\/Producer[\s\S]*?>>/u.exec(raw)?.[0] ?? "";
    expect(
      [...info.matchAll(/\n\/(\w+) /gu)].map(([, key]) => key).sort(),
    ).toEqual(["CreationDate", "Producer", "Title"]);
    expect(info).toContain(
      "/Title (Kitchen\\) /Author \\(Mallory\\) /Subject \\(x)",
    );
    expect(info).not.toMatch(/https?:|\/d\/|token|cookie|lemnaria/iu);
  });

  it("writes five hundred cabinets without loss, doubling or a cabinet below the margin", async () => {
    const rows = Array.from({ length: 500 }, (_, number) => ({
      name: `Corp ${String(number).padStart(3, "0")}`,
      size: `${String(300 + number)} × 720 mm`,
    }));
    const { read } = await writtenFrom(
      hostileDocument({ groups: [{ heading: "Perete A · bază", rows }] }),
    );

    const words = wordsOf(read);
    expect(words.filter(({ text }) => SIZE_TEXT.test(text))).toHaveLength(500);
    expect(words.filter(({ text }) => text.startsWith("Corp "))).toHaveLength(
      500,
    );
    expect(
      words.filter(
        ({ baselineMm }) => baselineMm > BOTTOM_LIMIT_MM + TOLERANCE_MM,
      ),
    ).toEqual([]);
    expect(read.pageCount).toBeGreaterThan(5);
  });
});
