// What the consumer's PDF says, as plain strings: the title, the room, the whole-kitchen settings, the mechanisms the
// kitchen carries, every cabinet by wall and row, and a caption for each picture that was made. Nothing here draws,
// reads a price book or reads the scene: the writer lays these strings out, and a test sweeps every one of them for a
// price, an offer and a letter the embedded font lacks.
//
// The pictures arrive as view ids only. The bytes stay with the writer, which matches them to `images` by `viewId`.
import type { Content } from "@/i18n/content";
import type {
  KitchenSpecification,
  SpecificationGroup,
  SpecificationRow,
} from "@/review/kitchen-specification";

/** A view the document can picture: the fitted overview or one of the room's walls. */
export type DocumentViewId = keyof Content["configure"]["cameraPresets"];

/** Between the document's title and the organization's name in the file's title property. */
const METADATA_TITLE_SEPARATOR = " · ";

export interface DescribeKitchenDocumentInput {
  readonly content: Content;
  readonly specification: KitchenSpecification;
  /** The views the room has, in the order the document shows them. A wall with no cabinet has no group, so this
   *  cannot be read off the specification. */
  readonly expectedViews: readonly DocumentViewId[];
  /** The views whose picture was made, in any order. */
  readonly capturedViews: readonly DocumentViewId[];
  /** The organization's own name (ADR 0202). It reaches the file's title property and no visible line, so it cannot
   *  put a letter the font lacks on a page. */
  readonly organizationName: string;
}

export interface DocumentSetting {
  readonly label: string;
  readonly value: string;
}

export interface DocumentRow {
  readonly name: string;
  /** *W × H mm*. */
  readonly size: string;
  readonly finish?: string;
  readonly handle?: string;
}

export interface DocumentGroup {
  /** *Perete A · bază*. */
  readonly heading: string;
  readonly rows: readonly DocumentRow[];
}

export interface DocumentImage {
  readonly viewId: DocumentViewId;
  readonly caption: string;
}

export interface KitchenDocument {
  readonly title: string;
  /** The file's title property: the title, then the organization's name when it has one. */
  readonly metadataTitle: string;
  readonly roomLine: string;
  readonly settingsHeading: string;
  readonly settings: readonly DocumentSetting[];
  readonly hardwareHeading: string;
  /** One counted line per mechanism the kitchen has. Empty for a kitchen with none; the writer then draws no
   *  heading either. */
  readonly hardwareLines: readonly string[];
  readonly cabinetsHeading: string;
  readonly groups: readonly DocumentGroup[];
  /** The pictures that were made, in the order of `expectedViews`. */
  readonly images: readonly DocumentImage[];
  /** Present exactly when at least one expected picture is missing: one sentence for none, another for some. */
  readonly imagesNotice?: string;
}

export function describeKitchenDocument(
  input: DescribeKitchenDocumentInput,
): KitchenDocument {
  const { content, specification } = input;
  const title = content.review.document.title;
  const images = describeImages(input);
  const imagesNotice = describeImagesNotice(input, images.length);
  return {
    title,
    metadataTitle: describeMetadataTitle(title, input.organizationName),
    roomLine: specification.roomLine,
    settingsHeading: content.globalSettings.title,
    settings: specification.settings.map(({ label, value }) => ({
      label,
      value,
    })),
    hardwareHeading: content.review.hardwareCountHeading,
    hardwareLines: content.hardwareCountLines(specification.hardware),
    cabinetsHeading: content.review.document.cabinetsHeading,
    groups: specification.groups.map(describeGroup),
    images,
    ...(imagesNotice === undefined ? {} : { imagesNotice }),
  };
}

function describeMetadataTitle(title: string, organizationName: string) {
  const name = organizationName.trim();
  return name === "" ? title : `${title}${METADATA_TITLE_SEPARATOR}${name}`;
}

function describeGroup(group: SpecificationGroup): DocumentGroup {
  return { heading: group.heading, rows: group.rows.map(describeRow) };
}

function describeRow(row: SpecificationRow): DocumentRow {
  return {
    name: row.name,
    size: row.size,
    ...(row.finish === undefined ? {} : { finish: row.finish }),
    ...(row.handle === undefined ? {} : { handle: row.handle }),
  };
}

/** A caption for each expected view that was captured, in the expected order and never twice. */
function describeImages(
  input: DescribeKitchenDocumentInput,
): readonly DocumentImage[] {
  const captured = new Set(input.capturedViews);
  const captions = input.content.configure.cameraPresets;
  return [...new Set(input.expectedViews)]
    .filter((viewId) => captured.has(viewId))
    .map((viewId) => ({ viewId, caption: captions[viewId] }));
}

function describeImagesNotice(
  input: DescribeKitchenDocumentInput,
  imageCount: number,
): string | undefined {
  const { imagesNone, imagesSome } = input.content.review.document;
  if (imageCount === 0) return imagesNone;
  const expectedCount = new Set(input.expectedViews).size;
  return imageCount < expectedCount ? imagesSome : undefined;
}
