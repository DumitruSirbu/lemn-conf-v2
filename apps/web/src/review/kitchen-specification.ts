// What a consumer organization's kitchen is, as words: the room, the whole-kitchen settings, every cabinet by wall and
// row, and the hardware it carries. Plain strings and ids with no React, so the review screen and the PDF's document
// model read one value.
//
// It reads no price book and no availability: a tier's name is the consumer catalogue's, and a stored tier the
// catalogue does not declare is called *unavailable*, never the default's name. No accessory is named.
import {
  cabinetDepthMmOf,
  countDisplayedBodies,
  countHardwareMechanisms,
  DEFAULT_HANDLE,
  DEFAULT_MATERIAL_ID,
  lookUpMaterial,
  nameOfTier,
  type BodyCatalog,
  type CatalogueTierName,
  type Design,
  type DisplayEntry,
  type DisplayGroup,
  type Finish,
  type HardwareMechanismCounts,
  type TierKind,
  type WholeKitchenCatalogue,
} from "@lemnaria/configurator-domain";

import type { Content } from "@/i18n/content";
import {
  describePlacementLabel,
  describePlacementName,
  describeGroupHeading,
} from "@/price/price-breakdown-model";

import { describeFinish, describeRoomLine } from "./review-model";

/** One whole-kitchen setting: what it is called and what the kitchen has. */
export interface SpecificationSetting {
  readonly key: "material" | "colour" | "handle" | "hardware" | "depth";
  readonly label: string;
  readonly value: string;
}

/** One cabinet. `finish` is present exactly when the body carries a finish of its own (a body on the kitchen's colour
 *  names none), and `handle` exactly when it wears one. */
export interface SpecificationRow {
  readonly placementId: string;
  /** The name and the width together, which is what a refusal calls the body. */
  readonly label: string;
  readonly name: string;
  /** *W × H mm*. */
  readonly size: string;
  readonly finish?: string;
  readonly handle?: string;
}

export interface SpecificationGroup {
  readonly key: string;
  /** *Perete A · bază*. */
  readonly heading: string;
  readonly rows: readonly SpecificationRow[];
}

export interface KitchenSpecification {
  readonly title: string;
  readonly roomLine: string;
  readonly bodyCount: number;
  readonly settings: readonly SpecificationSetting[];
  readonly groups: readonly SpecificationGroup[];
  readonly hardware: HardwareMechanismCounts;
  /** The counts as lines, worded here once: the screen and the document both read these. */
  readonly hardwareLines: readonly string[];
}

export interface DescribeKitchenSpecificationInput {
  readonly content: Content;
  readonly design: Design;
  /** `projectDesignForDisplay`'s answer for `design`, verbatim. */
  readonly groups: readonly DisplayGroup[];
  /** The catalogue the bodies were built from, which the hardware count reads. */
  readonly catalog: BodyCatalog;
  readonly catalogue: WholeKitchenCatalogue;
}

export function describeKitchenSpecification(
  input: DescribeKitchenSpecificationInput,
): KitchenSpecification {
  const { content, design, groups, catalog } = input;
  const bodyCount = countDisplayedBodies(groups);
  const hardware = countHardwareMechanisms(
    groups.flatMap((group) => group.entries),
    catalog,
  );
  return {
    title: content.review.title,
    roomLine: content.reviewRoomLine(describeRoomLine(design, bodyCount)),
    bodyCount,
    settings: describeSettings(input),
    groups: groups.map((group) => describeGroup(group, content)),
    hardware,
    hardwareLines: content.hardwareCountLines(hardware),
  };
}

/** The order the settings sheet and the document read them in: material, colour, handle, hardware, depth. */
function describeSettings(
  input: DescribeKitchenSpecificationInput,
): readonly SpecificationSetting[] {
  const { content, design } = input;
  const categories = content.priceBreakdown.wholeKitchenCategories;
  const settings = design.settings;
  const colour = describeKitchenColour(design, content);
  return [
    {
      key: "material",
      label: categories.material,
      value: describeTier(input, "material", settings?.materialTierId),
    },
    ...(colour === undefined
      ? []
      : [
          {
            key: "colour" as const,
            label: content.globalSettings.colourHeading,
            value: colour,
          },
        ]),
    {
      key: "handle",
      label: content.globalSettings.kitchenHandleHeading,
      value: content.panel.handleLabels[settings?.handle ?? DEFAULT_HANDLE],
    },
    {
      key: "hardware",
      label: categories.hardware,
      value: describeTier(input, "hardware", settings?.hardwareTierId),
    },
    {
      key: "depth",
      label: content.globalSettings.depthHeading,
      value: content.globalSettings.depthOption(cabinetDepthMmOf(design)),
    },
  ];
}

/** A tier the kitchen carries, or the catalogue's declared default when it carries none. An id the catalogue does not
 *  declare is *unavailable*: naming the default would say the kitchen has a tier it was never offered. */
function describeTier(
  input: DescribeKitchenSpecificationInput,
  kind: TierKind,
  storedTierId: string | undefined,
): string {
  const { content, catalogue } = input;
  const lookup = nameOfTier(
    catalogue,
    kind,
    storedTierId ?? catalogue[kind].defaultTierId,
  );
  return lookup.kind === "undeclared"
    ? content.review.tierUnavailable
    : describeTierName(lookup.name, content);
}

function describeTierName(name: CatalogueTierName, content: Content): string {
  return "nameKey" in name
    ? content.bookText(name.nameKey, name.nameKey)
    : name.brandName;
}

/** The kitchen's colour: the design's own, else its material's default. Nothing where the material is not one the
 *  domain declares and no colour is stored, because there is then no colour to name. */
function describeKitchenColour(
  design: Design,
  content: Content,
): string | undefined {
  const finish = kitchenFinishOf(design);
  return finish === undefined ? undefined : describeFinish(finish, content);
}

function kitchenFinishOf(design: Design): Finish | undefined {
  const stored = design.settings?.finish;
  if (stored !== undefined) return stored;
  const lookup = lookUpMaterial(
    design.settings?.materialTierId ?? DEFAULT_MATERIAL_ID,
  );
  return lookup.kind === "declared" ? lookup.material.defaultFinish : undefined;
}

function describeGroup(
  group: DisplayGroup,
  content: Content,
): SpecificationGroup {
  return {
    key: `${group.wall}-${group.band}`,
    heading: describeGroupHeading(group, content),
    rows: group.entries.map((entry) => describeRow(entry, content)),
  };
}

function describeRow(entry: DisplayEntry, content: Content): SpecificationRow {
  return {
    placementId: entry.placementId,
    label: describePlacementLabel(entry, content),
    name: describePlacementName(entry, content),
    size: content.panel.offerSize(entry.widthMm, entry.heightMm),
    ...(entry.finish === undefined
      ? {}
      : { finish: describeFinish(entry.finish, content) }),
    ...(entry.wornHandle === undefined
      ? {}
      : { handle: content.panel.handleLabels[entry.wornHandle] }),
  };
}
