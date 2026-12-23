import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  composeLeadNotice,
  type NoticeKitchenLink,
} from "@/lib/server/mail/lead-notification";
import type { PublicOriginOutcome } from "@/lib/server/public-origin";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

import { contentFor, type Catalogue } from "../../../support/catalogues";
import { designSubmission, FIXTURE_REFERENCE } from "./lead-notice-fixtures";
import { parseNotice } from "./notice-html-dom-support";

/**
 * M23 W2b S6: the notice's allow check accepts one link and nothing else: the configured origin, the notice's own language
 * and a twelve-character share token. The oracle is the shape written out here; the property edits a good link by
 * insertion, deletion, replacement, case change, prefix and suffix, and the link is shown if and only if it is still
 * exactly that shape. A refused link appears nowhere: no href, no printed line.
 */
const CONTENT = {
  ro: contentFor("ro", roMessages),
  ru: contentFor("ru", ruMessages as Catalogue),
} as const;
const ORIGIN = "https://shop.acme.example";
const TOKEN = "Tok3nTok3nAb";
type Locale = "ro" | "ru";

function publicOrigin(origin: string): PublicOriginOutcome {
  return { status: "configured", origin } as PublicOriginOutcome;
}

function noticeFor(locale: Locale, link: string, origin: string = ORIGIN) {
  const kitchenLink: NoticeKitchenLink = { kind: "link", url: link };
  return composeLeadNotice({
    reference: FIXTURE_REFERENCE,
    submission: designSubmission(),
    content: CONTENT[locale],
    locale,
    kitchenLink,
    publicOrigin: publicOrigin(origin),
  });
}

function isTheOneShape(link: string, locale: Locale, origin = ORIGIN): boolean {
  const prefix = `${origin}/${locale}/s/`;
  return (
    link.startsWith(prefix) &&
    /^[0-9A-Za-z]{12}$/u.test(link.slice(prefix.length))
  );
}

function isShown(
  message: { readonly text: string; readonly html?: string },
  link: string,
): boolean {
  const hrefs = [
    ...parseNotice(message.html ?? "").document.querySelectorAll("a"),
  ].map((anchor) => anchor.getAttribute("href") ?? "");
  const isInHtml = hrefs.includes(link);
  const isPrinted =
    link !== "" && message.text.split("\n").some((line) => line.includes(link));
  expect(
    isInHtml,
    `href and printed line agree for ${JSON.stringify(link)}`,
  ).toBe(isPrinted);
  return isInHtml;
}

const GOOD = (locale: Locale): string => `${ORIGIN}/${locale}/s/${TOKEN}`;

const NAMED_ATTACKS: readonly (readonly [
  string,
  (locale: Locale) => string,
])[] = [
  [
    "the other language",
    (locale) => `${ORIGIN}/${locale === "ro" ? "ru" : "ro"}/s/${TOKEN}`,
  ],
  ["a language the platform does not serve", () => `${ORIGIN}/en/s/${TOKEN}`],
  ["no language", () => `${ORIGIN}/s/${TOKEN}`],
  [
    "another origin",
    (locale) => `https://shop.beta.example/${locale}/s/${TOKEN}`,
  ],
  [
    "the origin as a prefix of a longer host",
    (locale) => `${ORIGIN}.evil.example/${locale}/s/${TOKEN}`,
  ],
  [
    "the origin as a userinfo",
    (locale) => `${ORIGIN}@evil.example/${locale}/s/${TOKEN}`,
  ],
  [
    "the origin as a prefix with a port",
    (locale) => `${ORIGIN}:8443/${locale}/s/${TOKEN}`,
  ],
  [
    "http for https",
    (locale) => `http://shop.acme.example/${locale}/s/${TOKEN}`,
  ],
  [
    "the host in capitals",
    (locale) => `https://SHOP.ACME.EXAMPLE/${locale}/s/${TOKEN}`,
  ],
  [
    "the scheme in capitals",
    (locale) => `HTTPS://shop.acme.example/${locale}/s/${TOKEN}`,
  ],
  [
    "the language in capitals",
    (locale) => `${ORIGIN}/${locale.toUpperCase()}/s/${TOKEN}`,
  ],
  ["the path letter in capitals", (locale) => `${ORIGIN}/${locale}/S/${TOKEN}`],
  ["a percent-encoded slash", (locale) => `${ORIGIN}%2F${locale}/s/${TOKEN}`],
  [
    "a percent-encoded language",
    (locale) =>
      `${ORIGIN}/%${locale.charCodeAt(0).toString(16)}${locale.slice(1)}/s/${TOKEN}`,
  ],
  [
    "a percent-encoded token character",
    (locale) => `${ORIGIN}/${locale}/s/Tok3nTok3n%41b`,
  ],
  ["an extra path segment", (locale) => `${ORIGIN}/${locale}/s/${TOKEN}/extra`],
  ["a trailing slash", (locale) => `${ORIGIN}/${locale}/s/${TOKEN}/`],
  ["a query", (locale) => `${ORIGIN}/${locale}/s/${TOKEN}?x=1`],
  ["a fragment", (locale) => `${ORIGIN}/${locale}/s/${TOKEN}#top`],
  [
    "a path before the language",
    (locale) => `${ORIGIN}/x/../${locale}/s/${TOKEN}`,
  ],
  ["a doubled slash", (locale) => `${ORIGIN}//${locale}/s/${TOKEN}`],
  ["a backslash", (locale) => `${ORIGIN}\\${locale}/s/${TOKEN}`],
  [
    "a token of eleven characters",
    (locale) => `${ORIGIN}/${locale}/s/${TOKEN.slice(1)}`,
  ],
  [
    "a token of thirteen characters",
    (locale) => `${ORIGIN}/${locale}/s/${TOKEN}x`,
  ],
  ["a token with a hyphen", (locale) => `${ORIGIN}/${locale}/s/Tok3nTok3n-b`],
  [
    "a token ending in a newline",
    (locale) => `${ORIGIN}/${locale}/s/${TOKEN.slice(1)}\n`,
  ],
  ["a token with a space", (locale) => `${ORIGIN}/${locale}/s/Tok3nTok3n b`],
  [
    "an attribute breaking out",
    (locale) => `${ORIGIN}/${locale}/s/${TOKEN}"><script>x</script>`,
  ],
  ["a javascript link", () => `javascript:alert(1)//${ORIGIN}/ro/s/${TOKEN}`],
  ["a leading space", (locale) => ` ${ORIGIN}/${locale}/s/${TOKEN}`],
  ["an empty string", () => ""],
];

describe("the notice's allow check, by named attack", () => {
  it.each(["ro", "ru"] as const)(
    "shows the one good link of a %s notice, in the href and in the first printed line",
    (locale) => {
      const message = noticeFor(locale, GOOD(locale));

      expect(isShown(message, GOOD(locale))).toBe(true);
      expect(message.text.split("\n")[0]).toContain(GOOD(locale));
    },
  );

  it.each(
    (["ro", "ru"] as const).flatMap((locale) =>
      NAMED_ATTACKS.map(([name, attack]) => [locale, name, attack] as const),
    ),
  )(
    "a %s notice shows no link for %s, and says the kitchen is unavailable",
    (locale, _name, attack) => {
      const link = attack(locale);
      expect(isTheOneShape(link, locale)).toBe(false);

      const message = noticeFor(locale, link);

      expect(isShown(message, link)).toBe(false);
      expect(message.text).not.toContain("javascript:");
      expect(message.html ?? "").not.toContain("<script>");
      expect(message.html).toContain(
        (locale === "ro" ? roMessages : ruMessages).leadNotice.kitchen
          .unavailable,
      );
    },
  );

  it("refuses a link that is good under the origin the notice was not given, however well formed", () => {
    const message = noticeFor(
      "ru",
      `${ORIGIN}/ru/s/${TOKEN}`,
      "https://shop.beta.example",
    );

    expect(isShown(message, `${ORIGIN}/ru/s/${TOKEN}`)).toBe(false);
  });

  it("refuses every link when the origin is not configured", () => {
    const message = composeLeadNotice({
      reference: FIXTURE_REFERENCE,
      submission: designSubmission(),
      content: CONTENT.ru,
      locale: "ru",
      kitchenLink: { kind: "link", url: GOOD("ru") },
      publicOrigin: {
        status: "unavailable",
        variable: "LEMNARIA_PUBLIC_ORIGIN",
      } as PublicOriginOutcome,
    });

    expect(isShown(message, GOOD("ru"))).toBe(false);
  });
});

const ALPHABET = [
  "/",
  ".",
  "?",
  "#",
  "%",
  " ",
  "\n",
  "\\",
  "@",
  ":",
  "A",
  "z",
  "9",
  "é",
  "\u0000",
  "\u202E",
  "<",
  '"',
  "-",
  "_",
];
const SUFFIXES = [
  "/",
  "/x",
  "?q",
  "#f",
  "%2F",
  ".evil.example",
  "..",
  "\n",
  " ",
  "\u0000",
];
const PREFIXES = [
  " ",
  "\n",
  "x",
  "/",
  "//",
  "https://evil.example/",
  "javascript:",
];

type Edit =
  | { readonly kind: "insert"; readonly at: number; readonly text: string }
  | { readonly kind: "delete"; readonly at: number }
  | { readonly kind: "replace"; readonly at: number; readonly text: string }
  | { readonly kind: "flip-case"; readonly at: number }
  | { readonly kind: "append"; readonly text: string }
  | { readonly kind: "prepend"; readonly text: string };

const editArbitrary: fc.Arbitrary<Edit> = fc.oneof(
  fc.record({
    kind: fc.constant("insert" as const),
    at: fc.nat(80),
    text: fc.constantFrom(...ALPHABET),
  }),
  fc.record({ kind: fc.constant("delete" as const), at: fc.nat(80) }),
  fc.record({
    kind: fc.constant("replace" as const),
    at: fc.nat(80),
    text: fc.constantFrom(...ALPHABET),
  }),
  fc.record({ kind: fc.constant("flip-case" as const), at: fc.nat(80) }),
  fc.record({
    kind: fc.constant("append" as const),
    text: fc.constantFrom(...SUFFIXES),
  }),
  fc.record({
    kind: fc.constant("prepend" as const),
    text: fc.constantFrom(...PREFIXES),
  }),
);

function edited(link: string, edit: Edit): string {
  const at = "at" in edit ? edit.at % (link.length + 1) : 0;
  switch (edit.kind) {
    case "insert":
      return link.slice(0, at) + edit.text + link.slice(at);
    case "delete":
      return link.slice(0, at) + link.slice(at + 1);
    case "replace":
      return link.slice(0, at) + edit.text + link.slice(at + 1);
    case "flip-case": {
      const character = link.charAt(at);
      const flipped =
        character === character.toUpperCase()
          ? character.toLowerCase()
          : character.toUpperCase();
      return link.slice(0, at) + flipped + link.slice(at + 1);
    }
    case "append":
      return link + edit.text;
    case "prepend":
      return edit.text + link;
  }
}

describe("the notice's allow check, over edited links", () => {
  it("shows a link if and only if it is still the origin, the notice's language and a twelve-character token", () => {
    fc.assert(
      fc.property(
        fc.constantFrom<Locale>("ro", "ru"),
        fc.constantFrom<Locale>("ro", "ru"),
        fc.array(editArbitrary, { maxLength: 3 }),
        (noticeLocale, linkLocale, edits) => {
          const link = edits.reduce(edited, GOOD(linkLocale));

          const message = noticeFor(noticeLocale, link);

          expect(isShown(message, link), JSON.stringify(link)).toBe(
            isTheOneShape(link, noticeLocale),
          );
        },
      ),
      { numRuns: 600 },
    );
  });
});
