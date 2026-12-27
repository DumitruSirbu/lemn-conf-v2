import { describe, expect, it } from "vitest";

import { isKitchenLinkHref } from "@/lib/server/mail/lead-notification-html";

/**
 * M23 W2b mutation sweep: the allow check accepts a kitchen link only for a language that is a two-letter tag, whatever
 * the caller hands it. The route hands it a served language, so the guard only matters if a value that is no tag ever
 * reaches it; then the prefix `<origin>/<lang>/s/` must not be bent by what the value holds.
 */
const ORIGIN = "https://shop.acme.example";
const TOKEN = "AbCdEfGhIjKl";

describe("isKitchenLinkHref with a language that is no two-letter tag", () => {
  it.each([
    ["an empty string", "", `${ORIGIN}//s/${TOKEN}`],
    ["a tag with a slash", "ro/", `${ORIGIN}/ro//s/${TOKEN}`],
    ["a path", "ro/s/x", `${ORIGIN}/ro/s/x/s/${TOKEN}`],
    ["a dot segment", "..", `${ORIGIN}/../s/${TOKEN}`],
    ["a capital tag", "RO", `${ORIGIN}/RO/s/${TOKEN}`],
    ["three letters", "rom", `${ORIGIN}/rom/s/${TOKEN}`],
    ["one letter", "r", `${ORIGIN}/r/s/${TOKEN}`],
    ["a tag with a region", "ro-md", `${ORIGIN}/ro-md/s/${TOKEN}`],
  ])(
    "refuses %s, though the link begins with exactly that prefix",
    (_name, lang, href) => {
      expect(isKitchenLinkHref(href, { origin: ORIGIN, lang })).toBe(false);
    },
  );

  it("accepts the same link under a real tag, so the refusals above are the tag's", () => {
    expect(
      isKitchenLinkHref(`${ORIGIN}/ro/s/${TOKEN}`, {
        origin: ORIGIN,
        lang: "ro",
      }),
    ).toBe(true);
    expect(
      isKitchenLinkHref(`${ORIGIN}/ru/s/${TOKEN}`, {
        origin: ORIGIN,
        lang: "ru",
      }),
    ).toBe(true);
  });
});
