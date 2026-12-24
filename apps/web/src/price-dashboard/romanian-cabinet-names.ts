import "server-only";

import { createTranslator } from "next-intl";

import type { PriceBook } from "@lemnaria/configurator-domain";
import type { OrganizationId } from "@lemnaria/persistence";

import type { ContentTranslator } from "@/i18n/content";
import { loadEffectiveMessages } from "@/lib/server/translations/effective-messages";

import { cabinetNamesOf } from "./cabinet-names";

// The cabinets' names are the catalogue's Romanian ones, as the screens show them in both languages until the official
// translation. "The catalogue's" is the effective one, the published texts over the files, so a name an administrator
// changed reads the same on the dashboard as on the customer's page. The translator is built for each read, never held:
// a module-level one would freeze the words of the process's first request.

/**
 * A translator over the effective Romanian catalogue of `organization`, the dashboard request's own, as the name sources
 * of the price dashboard read it.
 */
export async function readRomanianTranslator(
  organization: OrganizationId,
): Promise<ContentTranslator> {
  return createTranslator({
    locale: "ro",
    messages: await loadEffectiveMessages(organization, "ro"),
  }) as ContentTranslator;
}

export async function romanianCabinetNamesOf(
  organization: OrganizationId,
  book: PriceBook,
): Promise<Readonly<Record<string, string>>> {
  return cabinetNamesOf(book, await readRomanianTranslator(organization));
}
