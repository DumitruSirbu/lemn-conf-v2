// A design's consumer document the way the review reaches it: the specification from the consumer catalogue, then the
// document model, with every view of the room pictured unless a test says which were not.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  projectDesignForDisplay,
  type Design,
} from "@lemnaria/configurator-domain";

import {
  describeKitchenDocument,
  type DocumentViewId,
  type KitchenDocument,
} from "@/document/kitchen-document-model";
import {
  describeKitchenSpecification,
  type KitchenSpecification,
} from "@/review/kitchen-specification";

import { contentIn, type ContentLocale } from "./content-in-locale";

export const ALL_VIEWS: readonly DocumentViewId[] = [
  "overview",
  "wallA",
  "wallB",
  "wallC",
];

export function specificationOf(
  design: Design,
  locale: ContentLocale,
): KitchenSpecification {
  const catalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(design));
  return describeKitchenSpecification({
    content: contentIn(locale),
    design,
    groups: projectDesignForDisplay(design, catalog),
    catalog,
    catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  });
}

export interface DocumentOptions {
  readonly expectedViews?: readonly DocumentViewId[];
  readonly capturedViews?: readonly DocumentViewId[];
  readonly organizationName?: string;
}

export function documentOf(
  design: Design,
  locale: ContentLocale,
  options: DocumentOptions = {},
): KitchenDocument {
  const expectedViews = options.expectedViews ?? ALL_VIEWS;
  return describeKitchenDocument({
    content: contentIn(locale),
    specification: specificationOf(design, locale),
    expectedViews,
    capturedViews: options.capturedViews ?? expectedViews,
    organizationName: options.organizationName ?? "Lemnaria",
  });
}

/** Every string a document holds, in the order it is laid out: the whole value, however deeply it nests. */
export function everyStringIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null) return [];
  return Object.values(value).flatMap(everyStringIn);
}
