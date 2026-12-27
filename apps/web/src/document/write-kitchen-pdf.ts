// Lays a kitchen document out as an A4 PDF and encodes it. The only module that imports jsPDF, and it is reached only
// by `import()` on the press of the download button, so no page's first load carries the library (M21 W7 C-6).
//
// Every text call draws in the one embedded font: no standard font is ever selected, so a letter the font lacks cannot
// be replaced by a different face unseen. The look is hierarchy through size and grey, in a single weight, with
// generous margins. A row is never cut and a heading is never left alone at the foot of a page.
import { jsPDF } from "jspdf";

import type {
  DocumentGroup,
  DocumentRow,
  DocumentViewId,
  KitchenDocument,
} from "./kitchen-document-model";

export interface DocumentPicture {
  readonly viewId: DocumentViewId;
  readonly bytes: Uint8Array;
  readonly widthPx: number;
  readonly heightPx: number;
}

export interface WriteKitchenPdfInput {
  readonly document: KitchenDocument;
  /** Matched to the document's captioned `images` by view id; one without a caption is not drawn. */
  readonly pictures: readonly DocumentPicture[];
  readonly fontBytes: Uint8Array;
  /** Off only where a test wants to read the content streams as they are written. */
  readonly isCompressed?: boolean;
}

const FONT_FILE_NAME = "NotoSans-Regular.ttf";
const FONT_FAMILY = "NotoSans";
const FONT_STYLE = "normal";
const BINARY_CHUNK_SIZE = 8192;
/** The glyph number a font answers for a character it does not hold. */
const NO_GLYPH = 0;

const PAGE_WIDTH_MM = 210;
const PAGE_HEIGHT_MM = 297;
const MARGIN_SIDE_MM = 20;
const MARGIN_TOP_MM = 22;
const MARGIN_BOTTOM_MM = 24;
const CONTENT_WIDTH_MM = PAGE_WIDTH_MM - 2 * MARGIN_SIDE_MM;
const BOTTOM_LIMIT_MM = PAGE_HEIGHT_MM - MARGIN_BOTTOM_MM;
const PAGE_NUMBER_BASELINE_MM = PAGE_HEIGHT_MM - 12;

const INK = 30;
const MUTED = 110;
const FAINT = 215;
const RULE_WIDTH_MM = 0.2;
const POINT_TO_MM = 0.3528;
const LINE_HEIGHT = 1.4;

const TITLE_SIZE = 24;
const HEADING_SIZE = 13;
const SUBHEADING_SIZE = 11;
const BODY_SIZE = 10.5;
const SMALL_SIZE = 9;

const SETTING_LABEL_WIDTH_MM = 52;
const SECTION_GAP_MM = 9;
const ROW_PADDING_MM = 2.6;
const OVERVIEW_MIN_HEIGHT_MM = 90;
const WALL_PICTURE_WIDTH_MM = 138;
const PICTURE_GAP_MM = 9;
const CAPTION_GAP_MM = 2;

/** A4 portrait as a PDF, from the document's strings and the pictures that were made. */
export function writeKitchenPdf(input: WriteKitchenPdfInput): Blob {
  const pdf = new jsPDF({
    unit: "mm",
    format: "a4",
    putOnlyUsedFonts: true,
    compress: input.isCompressed ?? true,
  });
  embedFont(pdf, input.fontBytes);
  const document = withOnlyDrawableCharacters(input.document, pdf);
  pdf.setProperties({ title: document.title });
  new Layout(pdf, { ...input, document }).draw();
  return pdf.output("blob");
}

/**
 * The document with every character the embedded font has no glyph for taken out of every string, in this one place.
 * jsPDF stops a line at the first such character below 256 (a control character or a tab, which a published translation
 * may hold) and drops the rest of it unseen, so the rest of the line is kept by leaving only that character out.
 */
function withOnlyDrawableCharacters(
  document: KitchenDocument,
  pdf: jsPDF,
): KitchenDocument {
  const font = pdf.getFont().metadata as FontGlyphs;
  const isDrawable = (character: string): boolean =>
    font.characterToGlyph(character.charCodeAt(0)) !== NO_GLYPH;
  return withEveryString(document, (text) =>
    Array.from(text).filter(isDrawable).join(""),
  ) as KitchenDocument;
}

interface FontGlyphs {
  readonly characterToGlyph: (codeUnit: number) => number;
}

/** The same value with each string in it, however deeply it nests, replaced by what `change` makes of it. */
function withEveryString(
  value: unknown,
  change: (text: string) => string,
): unknown {
  if (typeof value === "string") return change(value);
  if (Array.isArray(value)) {
    return (value as unknown[]).map((member) =>
      withEveryString(member, change),
    );
  }
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, member]): [string, unknown] => [
      key,
      withEveryString(member, change),
    ]),
  );
}

/** The font reaches jsPDF as a binary string, built in chunks so no call spreads the whole file onto the stack. */
function embedFont(pdf: jsPDF, fontBytes: Uint8Array): void {
  let binary = "";
  for (let start = 0; start < fontBytes.length; start += BINARY_CHUNK_SIZE) {
    binary += String.fromCharCode(
      ...fontBytes.subarray(start, start + BINARY_CHUNK_SIZE),
    );
  }
  pdf.addFileToVFS(FONT_FILE_NAME, binary);
  pdf.addFont(FONT_FILE_NAME, FONT_FAMILY, FONT_STYLE);
  pdf.setFont(FONT_FAMILY, FONT_STYLE);
}

interface TextStyle {
  readonly size: number;
  readonly gray: number;
}

const TITLE: TextStyle = { size: TITLE_SIZE, gray: INK };
const HEADING: TextStyle = { size: HEADING_SIZE, gray: INK };
const SUBHEADING: TextStyle = { size: SUBHEADING_SIZE, gray: INK };
const BODY: TextStyle = { size: BODY_SIZE, gray: INK };
const BODY_MUTED: TextStyle = { size: BODY_SIZE, gray: MUTED };
const SMALL_MUTED: TextStyle = { size: SMALL_SIZE, gray: MUTED };

/** The cursor down the pages: what has been drawn and what room is left. */
class Layout {
  private y = MARGIN_TOP_MM;

  constructor(
    private readonly pdf: jsPDF,
    private readonly input: WriteKitchenPdfInput,
  ) {}

  draw(): void {
    this.drawFirstPage();
    this.drawCabinets();
    this.drawWallPictures();
    this.drawPageNumbers();
  }

  private drawFirstPage(): void {
    const { document } = this.input;
    this.paragraph(document.title, TITLE);
    this.y += 1;
    this.paragraph(document.roomLine, BODY_MUTED);
    this.y += SECTION_GAP_MM;
    this.drawSettings();
    this.drawHardware();
    this.drawOverview();
  }

  private drawSettings(): void {
    const { document } = this.input;
    this.heading(document.settingsHeading);
    for (const { label, value } of document.settings) {
      const lines = this.wrap(
        value,
        CONTENT_WIDTH_MM - SETTING_LABEL_WIDTH_MM,
        BODY,
      );
      this.ensureRoom(this.heightOf(lines, BODY));
      this.text(label, MARGIN_SIDE_MM, BODY_MUTED);
      this.drawLines(lines, MARGIN_SIDE_MM + SETTING_LABEL_WIDTH_MM, BODY);
    }
    this.y += SECTION_GAP_MM;
  }

  private drawHardware(): void {
    const { document } = this.input;
    if (document.hardwareLines.length === 0) return;
    this.heading(document.hardwareHeading);
    for (const line of document.hardwareLines) this.paragraph(line, BODY);
    this.y += SECTION_GAP_MM;
  }

  private drawOverview(): void {
    const overview = this.pictureOf("overview");
    if (overview === undefined) {
      this.drawNotice();
      return;
    }
    this.place(overview, CONTENT_WIDTH_MM, OVERVIEW_MIN_HEIGHT_MM);
    this.drawNotice();
  }

  private drawNotice(): void {
    const { imagesNotice } = this.input.document;
    if (imagesNotice === undefined) return;
    this.paragraph(imagesNotice, BODY_MUTED);
  }

  private drawCabinets(): void {
    const { document } = this.input;
    const [firstGroup] = document.groups;
    if (firstGroup === undefined) return;
    this.y += SECTION_GAP_MM;
    this.ensureRoom(this.headingHeight() + this.groupHeight(firstGroup));
    this.heading(document.cabinetsHeading);
    for (const group of document.groups) this.drawGroup(group);
  }

  /** A group's heading with its first row, never apart: the heading is not left alone at the foot of a page. */
  private drawGroup(group: DocumentGroup): void {
    this.ensureRoom(this.groupHeight(group));
    this.paragraph(group.heading, SUBHEADING);
    this.y += 1;
    for (const row of group.rows) this.drawRow(row);
    this.y += SECTION_GAP_MM / 2;
  }

  private drawRow(row: DocumentRow): void {
    this.ensureRoom(this.rowHeight(row));
    const top = this.y;
    this.y += ROW_PADDING_MM;
    this.alignRight(row.size, BODY_MUTED);
    this.drawLines(
      this.wrap(row.name, this.nameWidth(), BODY),
      MARGIN_SIDE_MM,
      BODY,
    );
    const details = this.detailsOf(row);
    if (details !== "") {
      this.drawLines(
        this.wrap(details, CONTENT_WIDTH_MM, SMALL_MUTED),
        MARGIN_SIDE_MM,
        SMALL_MUTED,
      );
    }
    this.y = top + this.rowHeight(row);
    this.rule();
  }

  private drawWallPictures(): void {
    const walls = this.input.document.images.filter(
      ({ viewId }) => viewId !== "overview",
    );
    if (walls.length === 0) return;
    this.newPage();
    for (const wall of walls) {
      const picture = this.pictureOf(wall.viewId);
      if (picture !== undefined)
        this.place(picture, WALL_PICTURE_WIDTH_MM, undefined);
    }
  }

  /** The picture and its caption, at `width` and its own aspect. On a page too short for it, shrunk to fit when the
   *  room left is `minHeight` or more, and otherwise moved to the next page. */
  private place(
    picture: DocumentPicture,
    width: number,
    minHeight: number | undefined,
  ): void {
    const caption = this.captionOf(picture.viewId);
    const captionHeight = this.captionHeight(caption);
    const aspect = picture.heightPx / picture.widthPx;
    let drawnWidth = width;
    let drawnHeight = width * aspect;
    const room = BOTTOM_LIMIT_MM - this.y - captionHeight;
    if (drawnHeight > room) {
      if (minHeight !== undefined && room >= minHeight) {
        drawnHeight = room;
        drawnWidth = room / aspect;
      } else {
        this.newPage();
      }
    }
    this.pdf.addImage(
      picture.bytes,
      "JPEG",
      MARGIN_SIDE_MM,
      this.y,
      drawnWidth,
      drawnHeight,
      picture.viewId,
    );
    this.y += drawnHeight + CAPTION_GAP_MM;
    this.paragraph(caption, SMALL_MUTED);
    this.y += PICTURE_GAP_MM;
  }

  private drawPageNumbers(): void {
    const pages = this.pdf.getNumberOfPages();
    if (pages < 2) return;
    this.apply(SMALL_MUTED);
    for (let page = 1; page <= pages; page += 1) {
      this.pdf.setPage(page);
      this.pdf.text(
        `${String(page)} / ${String(pages)}`,
        PAGE_WIDTH_MM / 2,
        PAGE_NUMBER_BASELINE_MM,
        { align: "center" },
      );
    }
  }

  private pictureOf(viewId: DocumentViewId): DocumentPicture | undefined {
    const isCaptioned = this.input.document.images.some(
      (image) => image.viewId === viewId,
    );
    return isCaptioned
      ? this.input.pictures.find((picture) => picture.viewId === viewId)
      : undefined;
  }

  private captionOf(viewId: DocumentViewId): string {
    return (
      this.input.document.images.find((image) => image.viewId === viewId)
        ?.caption ?? ""
    );
  }

  private captionHeight(caption: string): number {
    return (
      CAPTION_GAP_MM +
      this.heightOf(
        this.wrap(caption, CONTENT_WIDTH_MM, SMALL_MUTED),
        SMALL_MUTED,
      )
    );
  }

  private detailsOf(row: DocumentRow): string {
    return [row.finish, row.handle]
      .filter((part) => part !== undefined)
      .join(" · ");
  }

  private nameWidth(): number {
    return CONTENT_WIDTH_MM - 38;
  }

  private rowHeight(row: DocumentRow): number {
    const name = this.heightOf(
      this.wrap(row.name, this.nameWidth(), BODY),
      BODY,
    );
    const details = this.detailsOf(row);
    const detailsHeight =
      details === ""
        ? 0
        : this.heightOf(
            this.wrap(details, CONTENT_WIDTH_MM, SMALL_MUTED),
            SMALL_MUTED,
          );
    return name + detailsHeight + ROW_PADDING_MM * 2;
  }

  private groupHeight(group: DocumentGroup): number {
    const heading =
      this.heightOf(
        this.wrap(group.heading, CONTENT_WIDTH_MM, SUBHEADING),
        SUBHEADING,
      ) + 1;
    const [firstRow] = group.rows;
    return heading + (firstRow === undefined ? 0 : this.rowHeight(firstRow));
  }

  private headingHeight(): number {
    return this.lineHeight(HEADING) + 2.5;
  }

  private heading(text: string): void {
    this.ensureRoom(this.headingHeight());
    this.paragraph(text, HEADING);
    this.y += 1;
    this.rule();
    this.y += 1.5;
  }

  private rule(): void {
    this.pdf.setDrawColor(FAINT);
    this.pdf.setLineWidth(RULE_WIDTH_MM);
    this.pdf.line(
      MARGIN_SIDE_MM,
      this.y,
      PAGE_WIDTH_MM - MARGIN_SIDE_MM,
      this.y,
    );
  }

  /** A paragraph at the left margin, wrapped to the content width. */
  private paragraph(text: string, style: TextStyle): void {
    const lines = this.wrap(text, CONTENT_WIDTH_MM, style);
    this.ensureRoom(this.heightOf(lines, style));
    this.drawLines(lines, MARGIN_SIDE_MM, style);
  }

  private text(text: string, x: number, style: TextStyle): void {
    this.apply(style);
    this.pdf.text(text, x, this.y + this.ascent(style));
  }

  private alignRight(text: string, style: TextStyle): void {
    this.apply(style);
    this.pdf.text(
      text,
      PAGE_WIDTH_MM - MARGIN_SIDE_MM,
      this.y + this.ascent(style),
      { align: "right" },
    );
  }

  private drawLines(
    lines: readonly string[],
    x: number,
    style: TextStyle,
  ): void {
    this.apply(style);
    for (const line of lines) {
      this.pdf.text(line, x, this.y + this.ascent(style));
      this.y += this.lineHeight(style);
    }
  }

  private wrap(text: string, width: number, style: TextStyle): string[] {
    this.apply(style);
    return this.pdf.splitTextToSize(text, width) as string[];
  }

  private heightOf(lines: readonly string[], style: TextStyle): number {
    return lines.length * this.lineHeight(style);
  }

  private lineHeight(style: TextStyle): number {
    return style.size * POINT_TO_MM * LINE_HEIGHT;
  }

  private ascent(style: TextStyle): number {
    return style.size * POINT_TO_MM;
  }

  private apply(style: TextStyle): void {
    this.pdf.setFont(FONT_FAMILY, FONT_STYLE);
    this.pdf.setFontSize(style.size);
    this.pdf.setTextColor(style.gray);
  }

  private ensureRoom(height: number): void {
    if (this.y + height > BOTTOM_LIMIT_MM) this.newPage();
  }

  private newPage(): void {
    this.pdf.addPage();
    this.y = MARGIN_TOP_MM;
  }
}
