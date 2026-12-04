// Step 1's words as the page renders them, resolved from the message catalogues so a copy change in either locale
// never needs a spec edit. The spec asserts that the sentence is shown, not what it says.
import { readFileSync } from "node:fs";

import { createTranslator, type Messages } from "next-intl";

export type RoomLocale = "ro" | "ru";

/** The wall or height whose name the status line lists, in the order the shape asks for them. */
export type StatusField = "wallA" | "wallB" | "wallC" | "height";

function messagesOf(locale: RoomLocale): Messages {
  return JSON.parse(
    readFileSync(
      new URL(`../../../src/messages/${locale}.json`, import.meta.url),
      "utf8",
    ),
  ) as Messages;
}

/** The separator `room-status-line.tsx` joins the field names with. */
const FIELD_NAME_SEPARATOR = ", ";

/** Written out in full, as the app does, so the catalogue's typed keys check each one. */
const FIELD_NAME_KEY = {
  wallA: "room.status.field.wallA",
  wallB: "room.status.field.wallB",
  wallC: "room.status.field.wallC",
  height: "room.status.field.height",
} as const satisfies Readonly<Record<StatusField, string>>;

/** The status line after *Continuă* was pressed over those empty fields: *Completează …*. */
export function requiredSentence(
  locale: RoomLocale,
  fields: readonly StatusField[],
): string {
  const translate = translatorFor(locale);
  return translate("room.status.required", {
    fields: namesOf(translate, fields),
  });
}

function translatorFor(locale: RoomLocale) {
  return createTranslator({ locale, messages: messagesOf(locale) });
}

function namesOf(
  translate: ReturnType<typeof translatorFor>,
  fields: readonly StatusField[],
): string {
  return fields
    .map((field) => translate(FIELD_NAME_KEY[field]))
    .join(FIELD_NAME_SEPARATOR);
}
