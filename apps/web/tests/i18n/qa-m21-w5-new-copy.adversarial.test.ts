// M21 W5 QA (W5-5, §1 "copy that promises a way to buy or carries a number of kitchens"; engineering-conventions, Localised
// copy). The sentences this wave added to the catalogues, by key, in both languages: present in each, the same ICU
// placeholders in each, no digit (a figure of kitchens, an hour, a price), no word of money or of buying, and the Russian
// is Russian, not the Romanian copied over. The key list is the plan's §3.e table, written out here, so a sentence added
// without being listed is outside this sweep and a key removed or renamed fails it.
import { describe, expect, it } from "vitest";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";

const KEYS = [
  "panel.offerLocked",
  "panel.lockedBodyNote",
  "panel.premiumLockedNotice",
  "rejection.CABINET_TYPE_LOCKED",
  "presetChooser.lockedCard",
  "presetChooser.selectLocked",
  "presetChooser.selectAllowanceReached",
  "presetChooser.selectSignInRequired",
  "presetChooser.selectClientAccountRequired",
  "room.compose.allowanceReached",
  "room.compose.signInRequired",
  "room.compose.signInLink",
  "room.compose.clientAccountRequired",
  "room.compose.premiumLocked",
  "globalSettings.optionsUnavailable",
  "replacementSheet.bodyOneUnpriced",
  "replacementSheet.bodyManyUnpriced",
  "review.pricingFailedWithoutPrice",
  "globalSettings.materialWarningWithoutPrice",
  "globalSettings.depthWarningWithoutPrice",
  "globalSettings.colourNoteWithoutPrice",
  "webglUnavailable.noFakePreviewWithoutPrice",
  "contact.subheadingWithoutPrice",
];

/** Money, buying and subscribing, in either language: this wave sells nothing. */
const A_WORD_OF_MONEY_OR_BUYING =
  /MDL|lei\b|pre\u021b|cump[a\u0103]r|achizi|abonam|pl\u0103t|plati|credit|pachet|купи|покуп|оплат|подпис|цен[аыу]|рубл|кредит/iu;
/** Any digit but the one in "3D", which names the model the sentence is about and promises no figure. */
const A_DIGIT = /\d(?!D\b)/u;
const CYRILLIC = /\p{Script=Cyrillic}/u;

function valueAt(catalogue: unknown, key: string): string | undefined {
  let cursor: unknown = catalogue;
  for (const part of key.split(".")) {
    if (typeof cursor !== "object" || cursor === null) return undefined;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return typeof cursor === "string" ? cursor : undefined;
}

function placeholdersOf(sentence: string): string[] {
  return [...sentence.matchAll(/\{(\w+)/gu)]
    .map((match) => match[1] ?? "")
    .sort();
}

describe.each(KEYS)("%s", (key) => {
  const ro = valueAt(roMessages, key);
  const ru = valueAt(ruMessages, key);

  it("is in both catalogues, and says something", () => {
    expect(ro?.trim().length ?? 0).toBeGreaterThan(0);
    expect(ru?.trim().length ?? 0).toBeGreaterThan(0);
  });

  it("carries the same placeholders in both languages", () => {
    expect(placeholdersOf(ru ?? "")).toEqual(placeholdersOf(ro ?? ""));
  });

  it("holds no digit, so it can promise no number of kitchens and name no price", () => {
    expect(ro).not.toMatch(A_DIGIT);
    expect(ru).not.toMatch(A_DIGIT);
  });

  it("names no money and offers no way to buy", () => {
    expect(ro).not.toMatch(A_WORD_OF_MONEY_OR_BUYING);
    expect(ru).not.toMatch(A_WORD_OF_MONEY_OR_BUYING);
  });

  it("is written in Russian in the Russian catalogue, and not in Romanian's script", () => {
    expect(ru).toMatch(CYRILLIC);
    expect(ro).not.toMatch(CYRILLIC);
  });
});
