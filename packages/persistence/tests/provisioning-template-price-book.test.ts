import {
  SAMPLE_PRICE_BOOK,
  parsePriceBook,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  requireVersionIdShape,
  templatePriceBookVersion,
} from "../src/provisioning-template-price-book.js";

/**
 * The template book, stamped (plan Q5's working answer, owner not yet ruled): the platform template with its `version`
 * replaced by the new row's own id, the template itself untouched.
 */
const VERSION_ID = "templateVersionId0001";

describe("templatePriceBookVersion", () => {
  it("stamps the row's own id into the book, so the book's version is the row's id", () => {
    const { bookJson, versionId } = templatePriceBookVersion(VERSION_ID);

    const book = JSON.parse(bookJson) as { version: unknown };
    expect(versionId).toBe(VERSION_ID);
    expect(book.version).toBe(VERSION_ID);
  });

  it("is the template and nothing else: every member but the version is the template's, and the template is not changed", () => {
    const before = JSON.stringify(SAMPLE_PRICE_BOOK);

    const { bookJson } = templatePriceBookVersion(VERSION_ID);

    expect(JSON.stringify(SAMPLE_PRICE_BOOK)).toBe(before);
    expect(JSON.parse(bookJson)).toEqual({
      ...SAMPLE_PRICE_BOOK,
      version: VERSION_ID,
    });
    expect(SAMPLE_PRICE_BOOK.version).not.toBe(VERSION_ID);
  });

  it("is a book the domain reads back as a price book", () => {
    const { bookJson } = templatePriceBookVersion(VERSION_ID);

    expect(parsePriceBook(JSON.parse(bookJson)).ok).toBe(true);
  });

  it("refuses an id that is not the 21 characters a version is given", () => {
    for (const id of ["", "short", `${VERSION_ID}x`, "has a space inside!!"]) {
      expect(() => templatePriceBookVersion(id)).toThrow(RangeError);
      expect(() => {
        requireVersionIdShape(id);
      }).toThrow(RangeError);
    }
  });
});
