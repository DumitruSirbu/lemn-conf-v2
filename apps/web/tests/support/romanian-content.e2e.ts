import { readFileSync } from "node:fs";

import { createTranslator, type Messages } from "next-intl";

import {
  resolveAccountControlCopy,
  resolveContent,
} from "../../src/i18n/content";

import type RomanianCatalogue from "../../src/messages/ro.json";

/** The Romanian catalogue, read from the file by key. Playwright's Node ESM process cannot `import` JSON without an
 *  attribute, so it is read and parsed; the type is the file's own, so a key that does not exist fails the compiler. */
export const roMessages = JSON.parse(
  readFileSync(new URL("../../src/messages/ro.json", import.meta.url), "utf8"),
) as typeof RomanianCatalogue;

const translate = createTranslator({
  locale: "ro",
  messages: roMessages as unknown as Messages,
});

/** Romanian resolution fixture for Playwright's Node ESM process. */
export const ro = resolveContent(translate);

/** The account control's own words, which `resolveContent` does not carry. */
export const roAccountControl = resolveAccountControlCopy(translate);
