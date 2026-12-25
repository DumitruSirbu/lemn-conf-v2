import { FakeTranslationStore } from "@lemnaria/persistence";
import { usableNameForTest } from "../support/mail-display-name";
import { TRANSLATION_AUDIT_LOCALES } from "@lemnaria/configurator-domain";
import { beforeEach, describe, expect, it } from "vitest";

import { routing } from "@/i18n/routing";
import {
  isMailFamilyName,
  previewAccountMail,
  PREVIEW_TOKEN,
} from "@/lib/server/translations/translation-mail-preview";
import {
  PUBLIC_ORIGIN_VARIABLE,
  readPublicOrigin,
} from "@/lib/server/public-origin";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";
import {
  ACCOUNT_MAIL_FAMILIES,
  GROUP_IDS,
  GROUPED_NAMESPACES,
} from "@/translations/catalogue-groups";
import { ADMISSION_REFUSALS } from "@/translations/text-admission";

import {
  currentAccountWorld,
  freshAccountWorld,
} from "../support/account-world";
import { shopCatalogueOf } from "../support/catalogues";
import { LEMNARIA_ORGANIZATION_ID } from "../support/lemnaria-organization";

// M14 W4 copy coverage: the panel's own words exist, in both languages, for everything the server can say. A word the
// server can answer with and the catalogue lacks would reach the page as a bare key, so each closed list the routes answer
// from is checked against the catalogue's leaves here.

const COPY = { ro: roMessages, ru: ruMessages } as const;
const LANGUAGES = ["ro", "ru"] as const;

/** `too-long` is `tooLong`: the catalogue spells a closed code in camel case. */
function camelCaseOf(code: string): string {
  return code.replace(/-([a-z])/g, (_match, letter: string) =>
    letter.toUpperCase(),
  );
}

describe.each(LANGUAGES)("the panel's copy in %s", (language) => {
  const copy = COPY[language].staffTranslations;

  it("has a place word for every namespace of the catalogue, and for nothing else", () => {
    const namespaces = Object.keys(
      shopCatalogueOf(COPY[language] as typeof roMessages),
    ).sort();

    expect(Object.keys(copy.where).sort()).toEqual(namespaces);
    expect([...GROUPED_NAMESPACES].sort()).toEqual(namespaces);
  });

  it("names each of the eight groups, with words of its own", () => {
    const names = Object.entries(copy.groups);

    expect(Object.keys(copy.groups).sort()).toEqual([...GROUP_IDS].sort());
    expect(new Set(names.map(([, name]) => name)).size).toBe(GROUP_IDS.length);
    expect(names.every(([, name]) => name.trim() !== "")).toBe(true);
  });

  it("words every refusal admission can answer with", () => {
    const refusals = Object.keys(copy.refusals).sort();

    expect(refusals).toEqual(ADMISSION_REFUSALS.map(camelCaseOf).sort());
  });

  it.each([
    "changed-meanwhile",
    "nothing-to-publish",
    "nothing-to-keep",
    "nothing-to-confirm",
    "version-not-found",
    "too-large",
  ])("words the answer %s", (code) => {
    const word = (copy.answers as Record<string, string>)[camelCaseOf(code)];

    expect(word?.trim()).toBeTruthy();
  });

  it("words the refusal that asks for the number of dropped changes, and the store being unreachable", () => {
    expect(copy.answers.confirmDroppedRequired.trim()).not.toBe("");
    expect(copy.answers.unavailable.trim()).not.toBe("");
  });

  it("names version 1 as the files' own", () => {
    expect(copy.versions.initialWho.trim()).not.toBe("");
  });

  it("words the three audit kinds' two languages and four change kinds", () => {
    const words = COPY[language].staffAuditDetail;

    expect(Object.keys(words.translationLocales).sort()).toEqual(
      [...TRANSLATION_AUDIT_LOCALES].sort(),
    );
    expect(Object.keys(words.translationKinds).sort()).toEqual([
      "confirm",
      "keep",
      "reset",
      "set",
    ]);
  });
});

describe("the languages the panel names", () => {
  it("are the application's own: the audit's two, the panel's two and the routing's", () => {
    expect([...TRANSLATION_AUDIT_LOCALES]).toEqual([...routing.locales]);
    expect(
      Object.keys(roMessages.staffTranslations.panel.mailFields),
    ).toHaveLength(4);
  });
});

describe("the e-mail preview covers every account e-mail the catalogue holds", () => {
  beforeEach(() => {
    freshAccountWorld();
  });

  it("knows each family by name", () => {
    expect(ACCOUNT_MAIL_FAMILIES).toHaveLength(9);
    for (const family of ACCOUNT_MAIL_FAMILIES) {
      expect(isMailFamilyName(family.replace("accountMail.", ""))).toBe(true);
    }
  });

  it.each(LANGUAGES)(
    "renders each of the nine in %s with its own subject and no real token",
    async (language) => {
      const { sessions, now } = currentAccountWorld();
      const store = new FakeTranslationStore(LEMNARIA_ORGANIZATION_ID, {
        sessions,
        now,
      });
      store.seedLemnariaLikeOrganization();
      const origin = readPublicOrigin({
        [PUBLIC_ORIGIN_VARIABLE]: "https://example.com",
      });
      if (origin.status !== "configured")
        throw new Error("the example origin is not a public origin");

      for (const family of ACCOUNT_MAIL_FAMILIES) {
        const name = family.replace("accountMail.", "");
        if (!isMailFamilyName(name))
          throw new Error(`${name} is not a previewable e-mail`);

        const previewed = await previewAccountMail(store, {
          mail: name,
          locale: language,
          fields: {},
          origin: origin.origin,
          displayName: usableNameForTest("Lemnaria"),
        });

        expect(previewed.kind).toBe("previewed");
        if (previewed.kind !== "previewed") continue;
        const catalogueFamily = COPY[language].accountMail[name] as {
          subject: string;
        };
        expect(previewed.content.subject).toBe(
          catalogueFamily.subject.replace("{brand}", COPY[language].brand),
        );
        expect(previewed.content.text).not.toMatch(/\{|\}/);
        if (previewed.content.text.includes("token=")) {
          expect(previewed.content.text).toContain(PREVIEW_TOKEN);
        }
      }
    },
  );
});
