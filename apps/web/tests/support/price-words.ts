// The words that speak of a price, in each catalogue, for a sweep over what a consumer organization's customer is told.
// Not "ofertă" / "предложение": the next wave replaces them, and they name the request, not a figure. A word is searched as
// a stem, so a sentence that names a price in any inflection is found.
export type PriceWordLocale = "ro" | "ru";

const PRICE_WORDS: Readonly<Record<PriceWordLocale, RegExp>> = {
  // The stems are the Romanian words the sweep exists to find, so they cannot be reached through the catalogue.
  // eslint-disable-next-line no-restricted-syntax -- the regex's subject is Romanian wording (diacritic stems)
  ro: /pre[tț]|estimat|estimar|\bcost|MDL|\blei\b|tarif|scump|ieftin/giu,
  ru: /(?<![а-яё])цен(?:а|ы|е|у|ой|ам|ами|ах|ник\w*|ну)?(?![а-яё])|стоимост|оценк|смет[аыуе]|MDL|(?<![а-яё])лей(?![а-яё])|тариф|дорог|дешев|удорожа/giu,
};

/** Every price word in `said`, in order of appearance. */
export function priceWordsIn(said: string, locale: PriceWordLocale): string[] {
  return [...said.matchAll(PRICE_WORDS[locale])].map(([word]) => word);
}
