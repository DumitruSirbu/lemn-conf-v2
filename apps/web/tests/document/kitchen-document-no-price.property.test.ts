// The consumer's PDF names no price, no offer and no figure the price book computes for the same kitchen (C-4).
//
// Swept over every kitchen the generators compose for each room shape and corner (boundary rooms and a seeded sample,
// each priced under a rotating tier pair), in both languages and with every, some and none of the pictures made. The
// forbidden amounts are the ones the app itself would print for the kitchen's priced total and lines: the app's own
// formatters and its own currency join, so a figure the document leaked would be spelled as the app spells it.
import { describe, expect, it } from "vitest";

import { documentFileName } from "@/document/document-file-name";
import {
  describeKitchenDocument,
  type DocumentViewId,
} from "@/document/kitchen-document-model";
import type { Content } from "@/i18n/content";
import {
  describeLineAmount,
  describeTotalAmount,
} from "@/price/starting-price";

import { contentIn, type ContentLocale } from "../support/content-in-locale";
import { AN_AMOUNT } from "../support/figures-in-text";
import type { PricedKitchen } from "../support/generated-kitchens";
import { everyStringIn, ALL_VIEWS } from "../support/kitchen-document-of";
import { priceWordsIn } from "../support/price-words";
import { VARIED_ARMS, variedKitchensOf } from "../support/varied-kitchens";
import { describeKitchenSpecification } from "@/review/kitchen-specification";
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
} from "@lemnaria/configurator-domain";

const LOCALES: readonly ContentLocale[] = ["ro", "ru"];
const KITCHENS_PER_ARM_FLOOR = 60;

/** The offer words the price sweep leaves to this wave, matched at a word start so *"profertă"* is not one. */
const OFFER_WORD = /(^|[^\p{L}])(ofert|предложени|коммерческ)/iu;
const CURRENCY_SYMBOL = /[₽€$]/u;

/** The space a figure is grouped with, and the two a locale or a font may swap for it. */
function withPlainSpaces(text: string): string {
  return text.replace(/[\u00a0\u202f]/gu, " ");
}

function amountsPricedFor(
  kitchen: PricedKitchen,
  content: Content,
): readonly string[] {
  if (!kitchen.pricing.ok) return [];
  const { priced } = kitchen.pricing;
  const figures = [
    describeTotalAmount(priced.totalMinor),
    ...priced.lines.map((line) => describeLineAmount(line.amountMinor)),
  ];
  return [...new Set(figures)].map((figure) =>
    withPlainSpaces(content.price.amountWithCurrency(figure)),
  );
}

/** Every string the document holds, for each of the three ways the pictures can have gone. */
function documentStringsOf(
  kitchen: PricedKitchen,
  locale: ContentLocale,
): readonly string[] {
  const content = contentIn(locale);
  const catalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(kitchen.design));
  const specification = describeKitchenSpecification({
    content,
    design: kitchen.design,
    groups: kitchen.groups,
    catalog,
    catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  });
  const captures: readonly (readonly DocumentViewId[])[] = [
    ALL_VIEWS,
    [],
    ALL_VIEWS.slice(0, 2),
  ];
  return [
    documentFileName(locale, new Date(2026, 11, 27)),
    ...captures.flatMap((capturedViews) =>
      everyStringIn(
        describeKitchenDocument({
          content,
          specification,
          expectedViews: ALL_VIEWS,
          capturedViews,
          organizationName: "Lemnaria",
        }),
      ),
    ),
  ];
}

/** What is wrong with one sentence of the document, each finding named so a red run says which rule it broke. */
function findingsIn(
  sentence: string,
  locale: ContentLocale,
  forbiddenAmounts: readonly string[],
): readonly string[] {
  const plain = withPlainSpaces(sentence);
  return [
    ...priceWordsIn(plain, locale).map((word) => `price word "${word}"`),
    ...(OFFER_WORD.test(plain) ? ["an offer word"] : []),
    ...(CURRENCY_SYMBOL.test(plain) ? ["a currency symbol"] : []),
    ...(AN_AMOUNT.test(plain) ? ["an amount with a currency"] : []),
    ...forbiddenAmounts
      .filter((amount) => plain.includes(amount))
      .map((amount) => `the priced amount "${amount}"`),
  ].map((finding) => `${finding} in "${plain}"`);
}

describe.each(VARIED_ARMS)("a $name kitchen's document", (arm) => {
  const kitchens = variedKitchensOf(arm);

  it("is swept over enough kitchens that a missing sweep would show", () => {
    expect(kitchens.length).toBeGreaterThanOrEqual(KITCHENS_PER_ARM_FLOOR);
  });

  it.each(LOCALES)(
    "holds no price word, no offer word, no currency and no priced amount, in %s",
    (locale) => {
      const content = contentIn(locale);
      let amountsChecked = 0;
      const findings: string[] = [];
      for (const kitchen of kitchens) {
        const forbidden = amountsPricedFor(kitchen, content);
        amountsChecked += forbidden.length;
        for (const sentence of documentStringsOf(kitchen, locale))
          findings.push(...findingsIn(sentence, locale, forbidden));
      }

      expect(amountsChecked).toBeGreaterThan(kitchens.length);
      expect([...new Set(findings)]).toEqual([]);
    },
  );
});
