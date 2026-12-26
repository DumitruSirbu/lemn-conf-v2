// @vitest-environment happy-dom
//
// The note above the price of a kitchen already sent asks the customer to phone the shop, so it says so only where the
// organization's settings show the shop's phone; elsewhere it asks them to say so when the shop makes contact, in the
// same words except for the telephone clause. Neither sentence is a number or a link. What this cannot see: the layout's
// reading of the settings (the layout's tests) and the note as painted.
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { SentKitchenNote } from "@/price/sent-kitchen-note";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import {
  mountInCatalogue,
  requireIn,
  type TestLocale,
} from "../support/render-with-intl";
import {
  SHOP_PHONE_HIDDEN,
  SHOP_PHONE_SHOWN,
  underPresentation,
} from "../support/shop-phone-presentation";

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const LOCALES: readonly TestLocale[] = ["ro", "ru"];
const TELEPHONY = /telefon|телефон/i;
const NOTE = '[data-testid="sent-kitchen-note"]';
const CLOSE = '[data-testid="sent-kitchen-note-close"]';

let unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts) unmount();
  unmounts = [];
});

function noteUnder(
  presentation: typeof SHOP_PHONE_SHOWN | undefined,
  locale: TestLocale,
): HTMLElement {
  const note = createElement(SentKitchenNote, { isSent: true });
  const screen = mountInCatalogue(
    presentation === undefined ? note : underPresentation(presentation, note),
    locale,
  );
  unmounts.push(screen.unmount);
  return requireIn(screen.container, NOTE);
}

describe("the sent-kitchen note's sentence", () => {
  it.each(LOCALES)(
    "is Lemnaria's own sentence, byte for byte, where the shop's phone is shown, in %s",
    (locale) => {
      const body = requireIn(noteUnder(SHOP_PHONE_SHOWN, locale), "p");

      expect(body.textContent).toBe(CATALOGUES[locale].sentKitchenNote.body);
      expect(body.textContent).toMatch(TELEPHONY);
    },
  );

  it.each([
    ["settings that say it is not shown", SHOP_PHONE_HIDDEN],
    ["settings that could not be read, or no provider", undefined],
  ] as const)(
    "is the sentence without a telephone under %s, in both languages",
    (_name, presentation) => {
      for (const locale of LOCALES) {
        const body = requireIn(noteUnder(presentation, locale), "p");

        expect(body.textContent).toBe(
          CATALOGUES[locale].sentKitchenNote.bodyWithoutPhone,
        );
        expect(body.textContent).not.toMatch(TELEPHONY);
        expect(body.textContent).not.toContain("tel:");
      }
    },
  );

  it.each(LOCALES)(
    "keeps its close control and its role where the phone is hidden, in %s",
    (locale) => {
      const note = noteUnder(SHOP_PHONE_HIDDEN, locale);

      expect(note.getAttribute("role")).toBe("note");
      expect(requireIn(note, CLOSE).getAttribute("aria-label")).toBe(
        CATALOGUES[locale].sentKitchenNote.close,
      );
    },
  );
});

/** The two sentences begin with the same words, enough of them to be the note and not a stub that happens to agree. */
const LEAST_WORDS_BEFORE_THE_CLAUSE = 40;

describe("the two sentences in the catalogues", () => {
  it.each(LOCALES)(
    "differ only where the telephone clause was, and the one without it names no telephone, in %s",
    (locale) => {
      const { body, bodyWithoutPhone } = CATALOGUES[locale].sentKitchenNote;
      let sharedLength = 0;
      while (body[sharedLength] === bodyWithoutPhone[sharedLength]) {
        sharedLength += 1;
      }
      const sharedStart = body.slice(0, sharedLength);

      expect(bodyWithoutPhone).not.toBe(body);
      expect(bodyWithoutPhone).not.toMatch(TELEPHONY);
      expect(sharedStart.length).toBeGreaterThan(LEAST_WORDS_BEFORE_THE_CLAUSE);
      expect(bodyWithoutPhone.startsWith(sharedStart)).toBe(true);
      expect(bodyWithoutPhone).not.toMatch(/[{}<>]/);
    },
  );
});
