// What a price leaves in a text node whatever the amount: the currency the catalogue appends to it, read by key from the
// catalogue of the locale a page is drawn in, so a sweep for "no price" is not a sweep for one hardcoded word.
import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;

/** The rendered suffix of `price.amountWithCurrency` (" MDL"): the message with its amount taken out. */
export function currencySuffixOf(locale: keyof typeof CATALOGUES): string {
  return CATALOGUES[locale].price.amountWithCurrency.replace("{amount}", "");
}
