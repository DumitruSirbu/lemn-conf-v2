// The sweep's own instrument: the price words it searches for are found in the sentences that name a price, in both
// catalogues, and not in the words the next wave will replace or in prose that speaks of no price.
import { describe, expect, it } from "vitest";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { priceWordsIn } from "../support/price-words";

describe("priceWordsIn", () => {
  it.each([
    ["ro", roMessages.priceBreakdown.disclaimer],
    ["ro", roMessages.review.refusalReasons.PRICING_FAILED],
    ["ro", roMessages.globalSettings.materialWarning],
    ["ro", roMessages.price.amountWithCurrency],
    ["ru", ruMessages.priceBreakdown.disclaimer],
    ["ru", ruMessages.review.refusalReasons.PRICING_FAILED],
    ["ru", ruMessages.globalSettings.materialWarning],
    ["ru", ruMessages.globalSettings.depthWarning],
    ["ru", ruMessages.priceBreakdown.notIncluded],
  ] as const)(
    "finds a price word in the %s sentence %j",
    (locale, sentence) => {
      expect(priceWordsIn(sentence, locale)).not.toEqual([]);
    },
  );

  it.each([
    ["ro", "Cere oferta"],
    // eslint-disable-next-line no-restricted-syntax -- a negative claim about wording: these near-misses are the self-test
    ["ro", "Unde îți trimitem oferta?"],
    // eslint-disable-next-line no-restricted-syntax -- a negative claim about wording: "centrul" must not match "cent"
    ["ro", "Presetul a fost aplicat în centrul camerei."],
    ["ru", "Запросить предложение"],
    ["ru", "Центр комнаты и шкаф у стены."],
    ["ru", "Цвет шкафа"],
  ] as const)("finds none in the %s sentence %j", (locale, sentence) => {
    expect(priceWordsIn(sentence, locale)).toEqual([]);
  });
});
