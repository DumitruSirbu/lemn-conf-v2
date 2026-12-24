import "server-only";

import { parsePriceBook, type PriceBook } from "@lemnaria/configurator-domain";

import { projectPriceBook } from "@/lib/server/project-price-book";

/**
 * A stored book, parsed and projected onto the declared members; `undefined` when it does not parse. This is the one place
 * in the application that parses a book (ADR 0062 seam 1), for the version that prices customers and for an archived one a
 * staff screen reads. It asks for no organization and no request, so a job may import it.
 */
export function parseStoredBook(stored: unknown): PriceBook | undefined {
  const parsed = parsePriceBook(stored);
  return parsed.ok ? projectPriceBook(parsed.book) : undefined;
}
