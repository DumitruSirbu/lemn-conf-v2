import { SAMPLE_PRICE_BOOK } from "@lemnaria/configurator-domain";

import { isMintedId, stampedWithVersion } from "./dashboard-store-shapes.js";

/**
 * What a new organization's version 1 of the price book is written from: the platform template, `SAMPLE_PRICE_BOOK`,
 * never another organization's book. The label and the note are the owner-run seed's, so that no shop's own wording
 * enters its history.
 */
export const TEMPLATE_VERSION_LABEL = "Versiunea 1";
export const TEMPLATE_VERSION_NOTE = "";

/** The row's own text columns, ready to be bound: the book is JSON text the statement casts to `jsonb`. */
export interface TemplatePriceBookVersion {
  readonly versionId: string;
  readonly label: string;
  readonly note: string;
  readonly bookJson: string;
}

/**
 * @throws RangeError for an id that is not the 21 characters a version is given.
 */
export function requireVersionIdShape(versionId: string): void {
  if (isMintedId(versionId)) return;
  throw new RangeError(
    "A price book version id must be the 21 URL-safe characters a version is given.",
  );
}

/**
 * The template with its `version` replaced by the new row's id, as every stored version satisfies
 * `book.version === id`. The template itself is not changed.
 * @throws RangeError for an id that is not the 21 characters a version is given.
 */
export function templatePriceBookVersion(
  versionId: string,
): TemplatePriceBookVersion {
  requireVersionIdShape(versionId);
  return {
    versionId,
    label: TEMPLATE_VERSION_LABEL,
    note: TEMPLATE_VERSION_NOTE,
    bookJson: JSON.stringify(
      stampedWithVersion(versionId, { ...SAMPLE_PRICE_BOOK }),
    ),
  };
}
