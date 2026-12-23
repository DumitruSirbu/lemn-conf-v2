import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";

/**
 * M23 W2 S7, adversarial QA (part A): a census of every place the shop's telephone is shown, linked or spoken of, so that
 * a new one cannot arrive unguarded. It reads the two message files and the source; it renders nothing.
 */

const SOURCE_ROOT = join(import.meta.dirname, "../../src");

function flatten(node: unknown, prefix = ""): [string, string][] {
  if (typeof node !== "object" || node === null)
    return [[prefix, String(node)]];
  return Object.entries(node).flatMap(([key, value]) =>
    flatten(value, prefix === "" ? key : `${prefix}.${key}`),
  );
}

const RO = new Map(flatten(roMessages));
const RU = new Map(flatten(ruMessages));

/** Words that speak of a telephone, a call or the number, in either language: a negative claim about the wording. */
/* eslint-disable no-restricted-syntax -- a negative claim about the wording: the words of a telephone, which no sentence without a number may hold. */
const TELEPHONY =
  /telefon|sun[ăa]|apel|whatsapp|телефон|звон|позвон|звонк|номер/i;
/* eslint-enable no-restricted-syntax */

/** The keys, in either language, whose text speaks of a telephone. */
const KEYS_THAT_SPEAK_OF_A_TELEPHONE = [...RO.keys()].filter(
  (key) =>
    TELEPHONY.test(RO.get(key) ?? "") || TELEPHONY.test(RU.get(key) ?? ""),
);

/** Where each such key is accounted for, by the prefix it falls under and the reason it needs no guard. */
const ACCOUNTED_FOR: readonly (readonly [RegExp, string])[] = [
  [
    /^accountFieldErrors\./,
    "the customer's own number, in a form they fill in",
  ],
  [/^accountProfile\./, "the customer's own number, in their profile"],
  [
    /^accountRegister\./,
    "the customer's own number, and the shop ringing them",
  ],
  [
    /^contact\.(phoneLabel|channels\.|fieldErrors\.)/,
    "the customer's own number, in the contact form",
  ],
  [/^leadNotice\./, "the e-mail to the shop's staff about a request: W2b's"],
  [/^staffKitchens?\./, "the staff's screens, which show a customer's number"],
  [
    /^submissionResult\.(channelLine|referenceLabel)$/,
    "the shop ringing the customer at the number they gave, and the word number in a reference",
  ],
  [
    /^webglUnavailable\./,
    "another phone to open the configurator on, not the shop's",
  ],
  [
    /^submissionResult\.(callShop|alreadySentAdvice|sendOnWhatsapp|openWhatsapp|whatsappMessageToShop)$/,
    "the shop's number: drawn only by the three components that read the flag",
  ],
  [
    /^sentKitchenNote\.body$/,
    "tells the customer to phone the shop, on the design page: drawn only by the note, which reads the flag and says `bodyWithoutPhone` (a sentence with no telephone in it) where the phone is not shown",
  ],
];

function readSourceTree(directory: string): [string, string][] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "messages" ? [] : readSourceTree(path);
    }
    return /\.(ts|tsx)$/.test(entry.name)
      ? [
          [relative(SOURCE_ROOT, path), readFileSync(path, "utf8")] as [
            string,
            string,
          ],
        ]
      : [];
  });
}

const SOURCES = readSourceTree(SOURCE_ROOT);

function filesMatching(pattern: RegExp): string[] {
  return SOURCES.filter(([, text]) => pattern.test(text))
    .map(([path]) => path)
    .sort();
}

describe("every message that speaks of a telephone is accounted for", () => {
  it("finds the keys it found when this census was written, so a pattern that stopped matching is noticed", () => {
    expect(KEYS_THAT_SPEAK_OF_A_TELEPHONE.length).toBeGreaterThanOrEqual(30);
    expect(KEYS_THAT_SPEAK_OF_A_TELEPHONE).toContain("sentKitchenNote.body");
    expect(KEYS_THAT_SPEAK_OF_A_TELEPHONE).toContain(
      "submissionResult.alreadySentAdvice",
    );
  });

  it("puts each of them under a reason, so a new key that rings the shop has to be decided", () => {
    const unaccounted = KEYS_THAT_SPEAK_OF_A_TELEPHONE.filter(
      (key) => !ACCOUNTED_FOR.some(([prefix]) => prefix.test(key)),
    );

    expect(unaccounted).toEqual([]);
  });

  it("holds no reason that no key uses any longer", () => {
    for (const [prefix, reason] of ACCOUNTED_FOR) {
      expect(
        KEYS_THAT_SPEAK_OF_A_TELEPHONE.some((key) => prefix.test(key)),
        reason,
      ).toBe(true);
    }
  });
});

describe("the sentence said where there is no number", () => {
  it.each([
    ["ro", RO],
    ["ru", RU],
  ] as const)(
    "has no argument to fill and names no telephone, in %s",
    (locale, catalogue) => {
      const text = catalogue.get(
        "submissionResult.alreadySentAdviceWithoutPhone",
      );

      expect(text, locale).toEqual(expect.any(String));
      expect(text).not.toMatch(TELEPHONY);
      expect(text).not.toMatch(/[{}]/);
      const translate = createTranslator({
        locale,
        messages: { sentence: text ?? "" },
      });
      expect(translate("sentence", { phone: "SHOP-NUMBER" })).toBe(text);
    },
  );

  it("is not the sentence with the number cut out: the two differ by more than the number", () => {
    for (const catalogue of [RO, RU]) {
      const withNumber =
        catalogue.get("submissionResult.alreadySentAdvice") ?? "";
      const without =
        catalogue.get("submissionResult.alreadySentAdviceWithoutPhone") ?? "";

      expect(without).not.toBe("");
      expect(without).not.toBe(withNumber.replace("{phone}", ""));
    }
  });
});

describe("the shop's number in the source", () => {
  it("is built in `shop-phone.ts` and read by three components and no others, each of which reads the flag", () => {
    const readers = filesMatching(
      /shopTelAddress|shopWhatsAppDigits|shopPhoneDisplay|SHOP_PHONE_E164/,
    ).filter((path) => path !== "shop/shop-phone.ts");

    expect(readers).toEqual([
      "contact/already-sent-view.tsx",
      "done/send-on-whatsapp.tsx",
      "shop/call-shop-link.tsx",
    ]);
    for (const path of readers) {
      expect(SOURCES.find(([file]) => file === path)?.[1], path).toMatch(
        /useOrganizationPresentation\(\)/,
      );
    }
  });

  it("is dialled or messaged only by those components and by the pages that show a customer's own number", () => {
    const places = filesMatching(/["'`]tel:|wa\.me\//);

    expect(places).toEqual([
      "done/send-on-whatsapp.tsx",
      "lib/server/mail/lead-notification.ts",
      "shop/shop-phone.ts",
      "staff/contact-links.ts",
    ]);
  });

  it("is drawn by the call link in the three screens that draw it and by no screen of its own", () => {
    expect(filesMatching(/<CallShopLink\s*\/>/)).toEqual([
      "contact/already-sent-view.tsx",
      "contact/contact-screen.tsx",
      "contact/submission-failure.tsx",
    ]);
  });

  it("finds Lemnaria by nothing: no name, slug, id or fallback flag in a component that reads the flag", () => {
    const readers = SOURCES.filter(([, text]) =>
      text.includes("useOrganizationPresentation()"),
    );
    const named = readers.filter(([, text]) =>
      /===?\s*["'`]lemnaria|LEMNARIA_ORGANIZATION|isFallbackForUnmappedHosts|\.slug\b|organizationId\s*===?|displayName\s*===?/i.test(
        text,
      ),
    );

    expect(readers.map(([path]) => path).sort()).toEqual([
      "account/account-shell.tsx",
      "contact/already-sent-view.tsx",
      "done/send-on-whatsapp.tsx",
      "i18n/use-locale-menu.ts",
      "organization/organization-presentation.tsx",
      "price/sent-kitchen-note.tsx",
      "shop/call-shop-link.tsx",
      "staff/staff-shell.tsx",
    ]);
    expect(named.map(([path]) => path)).toEqual([]);
  });

  it("is hidden by the one flag the layout provides, spelled in one place on the server", () => {
    const writers = filesMatching(/isShopPhoneShown\s*:/);

    expect(writers).toEqual([
      "lib/server/organization/organization-presentation-of-request.ts",
      "organization/organization-presentation.tsx",
    ]);
    expect(
      SOURCES.find(
        ([file]) =>
          file ===
          "lib/server/organization/organization-presentation-of-request.ts",
      )?.[1],
    ).toMatch(/isShopPhoneShown:\s*settings\.usesDeploymentShopPhone/);
  });
});
