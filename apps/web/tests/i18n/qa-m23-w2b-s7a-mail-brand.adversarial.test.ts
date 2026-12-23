import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { OrganizationId } from "@lemnaria/persistence";
import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getTranslationStore, readActiveCreatedRows } = vi.hoisted(() => ({
  getTranslationStore: vi.fn(),
  readActiveCreatedRows: vi.fn(),
}));

vi.mock("@/lib/server/translations/translation-stores", () => ({
  getTranslationStore,
}));
vi.mock("@/lib/server/translations/translation-created-rows", () => ({
  readActiveCreatedRows,
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));

import { resolveAccountMailCopy, resolveContent } from "@/i18n/content";
import {
  buildAccountMail,
  type AccountMailRequest,
} from "@/lib/server/mail/account-mail-messages";
import {
  composeLeadNotice,
  NoticeLineError,
} from "@/lib/server/mail/lead-notification";
import { escapeHtml } from "@/lib/server/mail/lead-notification-html";
import { isSendableMailMessage } from "@/lib/server/mail/mail-sender";
import { readPublicOrigin } from "@/lib/server/public-origin";
import {
  loadEffectiveMessages,
  loadEffectiveMessagesForRequest,
  type DeployedMessages,
} from "@/lib/server/translations/effective-messages";
import { previewAccountMail } from "@/lib/server/translations/translation-mail-preview";
import {
  DEPLOYED_ONLY_CATALOGUE,
  deployedCatalogueOf,
  deployedTextOf,
} from "@/lib/server/translations/translation-deployed";
import { planDraftChange } from "@/lib/server/translations/translation-draft-plan";
import { rowStatusInputOf } from "@/lib/server/translations/translation-key-state";
import type { SnapshotStore } from "@/lib/server/translations/translation-snapshot";
import {
  emptyDraftState,
  publishedStateOf,
} from "@/lib/server/translations/translation-state";
import roMessages from "@/messages/ro.json";
import { usableNameForTest } from "../support/mail-display-name";
import ruMessages from "@/messages/ru.json";
import { mergeTexts } from "@/translations/text-overlay";
import { checkFields } from "@/staff/translations/field-check";
import { fieldedTextOf } from "@/staff/translations/field-model";
import { deriveRowStatus, entryStatesOf } from "@/translations/text-status";

import { LEAD_NOTICE_FIXTURES } from "../lib/server/mail/lead-notice-fixtures";

/**
 * M23 W2b S7a, adversarial. The 18 mail sentences that spelled the shop's name out take `{brand}`.
 *  1. The shop's own mail, every account mail and the lead notice in `ro` and `ru`, is byte for byte what the parent
 *     commit (da5dc216^) made: subject, text and html, pinned by hashes read off the parent's files and content module.
 *  2. The generated mirror of the Romanian file says what the file says.
 *  3. A name, however awkward, is written whole by the real request loader into every sentence, and a name that breaks
 *     a line is stopped by the guards that already exist.
 *  4. A published override of each of the 18 keys, of each kind, and what the panel does with one that drops `{brand}`;
 *     the three keys W2 changed behave the same.
 *  5. The preview, and a published override of `brand` itself.
 */
const LEMNARIA = "Lemnaria";
const FILES = { ro: roMessages, ru: ruMessages as DeployedMessages };
const LOCALES = ["ro", "ru"] as const;
type Locale = (typeof LOCALES)[number];
const ADDRESS = "a.person@example.test";
const ORGANIZATION = 41 as OrganizationId;

const KEYS = [
  "leadNotice.noReply",
  "accountMail.noReply",
  "accountMail.confirmEmail.subject",
  "accountMail.confirmEmail.intro",
  "accountMail.alreadyRegistered.subject",
  "accountMail.alreadyRegistered.intro",
  "accountMail.resetPassword.subject",
  "accountMail.passwordChanged.subject",
  "accountMail.emailChange.subject",
  "accountMail.emailChange.intro",
  "accountMail.emailChangeAddressInUse.subject",
  "accountMail.emailChangeAddressInUse.intro",
  "accountMail.emailChanged.subject",
  "accountMail.emailChanged.intro",
  "accountMail.emailChangeReverted.subject",
  "accountMail.emailChangeReverted.intro",
  "accountMail.emailChangeRequested.subject",
  "accountMail.emailChangeRequested.intro",
] as const;

/** The three keys W2 S6 changed. */
const W2_KEYS = [
  "submissionResult.whatsappMessageToShop",
  "accountKitchens.hideBody",
  "accountRegister.legal",
] as const;

/** One counter for the whole file: the loader keeps what it merged by version, and two blocks that reuse a number would
 *  read each other's catalogue. */
let lastVersionNumber = 8_000;
function nextVersionNumber(): number {
  lastVersionNumber += 1;
  return lastVersionNumber;
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function leafOf(messages: unknown, path: string): string {
  return path
    .split(".")
    .reduce<unknown>(
      (node, step) => (node as Record<string, unknown>)[step],
      messages,
    ) as string;
}

/** What the file says for a key, with the name written in the place of `{brand}` and the address in `{address}`. */
function oracleSentence(locale: Locale, key: string, name: string): string {
  return leafOf(FILES[locale], key).replace(
    /\{(brand|address)\}/g,
    (_placeholder, argument: string) => (argument === "brand" ? name : ADDRESS),
  );
}

/** Each of the 18 keys as the application's own resolvers render it from a catalogue. */
function renderedKeys(
  messages: DeployedMessages,
  locale: Locale,
): Record<(typeof KEYS)[number], string> {
  const translate = createTranslator({ locale, messages });
  const copy = resolveAccountMailCopy(translate);
  const requested = copy.emailChangeRequested(ADDRESS);
  return {
    "leadNotice.noReply": resolveContent(translate).leadNotice.noReply,
    "accountMail.noReply": copy.noReply,
    "accountMail.confirmEmail.subject": copy.confirmEmail.subject,
    "accountMail.confirmEmail.intro": copy.confirmEmail.intro,
    "accountMail.alreadyRegistered.subject": copy.alreadyRegistered.subject,
    "accountMail.alreadyRegistered.intro": copy.alreadyRegistered.intro,
    "accountMail.resetPassword.subject": copy.resetPassword.subject,
    "accountMail.passwordChanged.subject": copy.passwordChanged.subject,
    "accountMail.emailChange.subject": copy.emailChange.subject,
    "accountMail.emailChange.intro": copy.emailChange.intro,
    "accountMail.emailChangeAddressInUse.subject":
      copy.emailChangeAddressInUse.subject,
    "accountMail.emailChangeAddressInUse.intro":
      copy.emailChangeAddressInUse.intro,
    "accountMail.emailChanged.subject": copy.emailChanged.subject,
    "accountMail.emailChanged.intro": copy.emailChanged.intro,
    "accountMail.emailChangeReverted.subject": copy.emailChangeReverted.subject,
    "accountMail.emailChangeReverted.intro": copy.emailChangeReverted.intro,
    "accountMail.emailChangeRequested.subject": requested.subject,
    "accountMail.emailChangeRequested.intro": requested.intro,
  };
}

const ORIGIN_OUTCOME = readPublicOrigin({
  LEMNARIA_PUBLIC_ORIGIN: "https://mail.example",
});
if (ORIGIN_OUTCOME.status !== "configured") throw new Error("origin refused");
const ORIGIN = ORIGIN_OUTCOME.origin;
const TOKEN = "Zx9_-".repeat(8) + "abc";

function everyAccountMail(
  locale: string,
  samples: { readonly token: string; readonly address: string } = {
    token: TOKEN,
    address: ADDRESS,
  },
): readonly AccountMailRequest[] {
  const token = { origin: ORIGIN, token: samples.token };
  const plain = { origin: ORIGIN };
  return [
    { kind: "confirm-email", locale, link: token },
    { kind: "reset-password", locale, link: token },
    { kind: "email-change", locale, link: token },
    { kind: "email-changed", locale, link: token },
    { kind: "already-registered", locale, link: plain },
    { kind: "email-change-address-in-use", locale, link: plain },
    {
      kind: "email-change-requested",
      locale,
      link: plain,
      requestedAddress: samples.address,
    },
    { kind: "password-changed", locale },
    { kind: "email-change-reverted", locale },
  ];
}

/** The mail kind's family and the keys it writes its subject, introduction and footer from. */
const FAMILY_OF_KIND = {
  "confirm-email": "confirmEmail",
  "reset-password": "resetPassword",
  "email-change": "emailChange",
  "email-changed": "emailChanged",
  "already-registered": "alreadyRegistered",
  "email-change-address-in-use": "emailChangeAddressInUse",
  "email-change-requested": "emailChangeRequested",
  "password-changed": "passwordChanged",
  "email-change-reverted": "emailChangeReverted",
} as const;

/** Read off the parent commit's files and content module, as the sha-256 of `[subject, text, html]` of each mail. */
const ACCOUNT_MAILS_OF_THE_PARENT = {
  ro: {
    "confirm-email":
      "c3c69c35a8b6f84e44d8b438d611f6c2957251d80062b3c291289ebe9273bff7",
    "reset-password":
      "02b1776e63e219061bb5a3f696c51f111d9d3aea23704b69cb866b2cbdd37800",
    "email-change":
      "b232ec0c8a5479b7fa9ae40bf55343365a6550bd9afd6ff23d18033c7dc33694",
    "email-changed":
      "815b16e9479760f513969d17fd00d840f94ff16969516fed5883859a98c4c539",
    "already-registered":
      "a486a845293473bfdddd18b19b900fcb07b6d530369c44b075293ceeacc3a685",
    "email-change-address-in-use":
      "5b82339b33d1ea65d201f5ed5a882430eb34c5a3c060f22e8278a73906a986df",
    "email-change-requested":
      "e552f74710a70586841e914e50174d3f3f3196068efb3f37be0d158ad87953c4",
    "password-changed":
      "721b1f58c3374e327148549e999462e390b998e95e51a043740416e378908a16",
    "email-change-reverted":
      "492d61a7965bc2485d6c052a638e2e57459ce7ffecddbef588563f73b18fad83",
  },
  ru: {
    "confirm-email":
      "5d82360f009f669b6309bc456bee7f38e7ab9b592b8061516cc4dd1f7e0138e6",
    "reset-password":
      "2d5ab6bc80a5168268c5067c880f5ee503bb3951df2bf2de3755058f113bd196",
    "email-change":
      "464f8267e340847bb2cedc588ab50d13646cf14f3770f562ae35b9efa86d5c4a",
    "email-changed":
      "f06c6d80776418bb222958a4ec42a8a065c5e4a83452ffaba11cd3bd03b1bddc",
    "already-registered":
      "036ec8d7cf9690d0c5c54037379ccca644e4c4dced0edd976b7440ae13316ec5",
    "email-change-address-in-use":
      "db9ea423509a967a8c7050f521bdbc21b1fcf5015e3cb4503896d30d59e4068d",
    "email-change-requested":
      "5160119f4998ce4836b2ba71dd453cbff016cba1bb85288fbd55c5b8ff00c317",
    "password-changed":
      "ebcb630f1b2155bed21d62bf0fc9f66d84f3445f07c648d695ae89ae37db3ee1",
    "email-change-reverted":
      "9a35815cc41bd11502e1fc367123107997d18aa89f4ff2e780a3dd1950bc18b6",
  },
} as const;

/** The same, of the lead notice of each fixture: `[subject, text, html or null]`. */
const NOTICES_OF_THE_PARENT = {
  ro: {
    "design-with-link":
      "1841d592762a8e99cae28ec199d0cba828d101f48a5a175e16aa765429ad77a1",
    "design-link-unavailable":
      "711cb5e40081d8086ca6eb8df16eb1684c9c6a5179369610ecbfd53ac443c737",
    "special-characters":
      "c55341da7da7de1d1ac345f68f001f09d9dc3b517498b0d8586236182ac42063",
    "russian-client":
      "20d7a26db97f9460ce852e54b55b83d0303f7c7ddbe2f90e46925455e99d7d82",
    "email-channel-u-kitchen":
      "ea05dce6590abe5193df1147e25bf2eb631b4995fddba5eee9afd9a9d0e38f5e",
    callback:
      "5f9a72fa5f81e8767a2b90e19f91fe0d5d0e1ef554de62ebbf60cb8e384841a5",
  },
  ru: {
    "design-with-link":
      "2b876e452411a4ba9dec63e4c0a702c7882ab8142fa97f09d980fa0824557b8d",
    "design-link-unavailable":
      "47b8715eab4a33a7baf4154c7b9bd36c4c18685b53a716e068e69afb74c5331c",
    "special-characters":
      "9bb402c89015e2de5816520052060562e8a247880a26e6a15d8723f29714edac",
    "russian-client":
      "f7b21130e4ec3569bfc04fb8945c4356b04c444958765c2169ce76b3f70df808",
    "email-channel-u-kitchen":
      "a7002f67ce3351c54e1e2e69e94f04c49f7ba78998c78be08c82fb3ac4aa2498",
    callback:
      "b95fde1953aff4ec12f99ac1d44357520de6f0c532e3fa1781707f851493312d",
  },
} as const;

describe.each(LOCALES)(
  "the shop's own mail in %s, against the parent commit",
  (locale) => {
    it.each(everyAccountMail(locale))(
      "is byte for byte what it was: $kind, subject, text and html",
      (request) => {
        const mail = buildAccountMail(request, FILES[locale]);

        expect(
          sha256(JSON.stringify([mail.subject, mail.text, mail.html])),
        ).toBe(ACCOUNT_MAILS_OF_THE_PARENT[locale][request.kind]);
      },
    );

    it.each(LEAD_NOTICE_FIXTURES.map(({ name }) => [name]))(
      "is byte for byte what it was: the lead notice of %s, subject, text and html",
      (name) => {
        const fixture = LEAD_NOTICE_FIXTURES.find((each) => each.name === name);
        if (fixture === undefined) throw new Error(`no fixture ${name}`);
        const content = resolveContent(
          createTranslator({ locale, messages: FILES[locale] }),
        );

        const notice = composeLeadNotice({ ...fixture.input, content });

        expect(
          sha256(
            JSON.stringify([notice.subject, notice.text, notice.html ?? null]),
          ),
        ).toBe(
          NOTICES_OF_THE_PARENT[locale][
            name as keyof (typeof NOTICES_OF_THE_PARENT)[Locale]
          ],
        );
      },
    );

    it("is pinned for every fixture and every kind: no table here is shorter than what it pins", () => {
      expect(Object.keys(NOTICES_OF_THE_PARENT[locale]).sort()).toEqual(
        LEAD_NOTICE_FIXTURES.map(({ name }) => name).sort(),
      );
      expect(Object.keys(ACCOUNT_MAILS_OF_THE_PARENT[locale]).sort()).toEqual(
        everyAccountMail(locale)
          .map(({ kind }) => kind)
          .sort(),
      );
    });
  },
);

describe("the files, the mirror and what else names the shop", () => {
  it.each(LOCALES)(
    "%s: `brand` is the one leaf that holds the shop's name in any case or in Cyrillic",
    (locale) => {
      const holders: string[] = [];
      const walk = (node: unknown, path: string): void => {
        if (typeof node === "string") {
          if (/lemnar|лемнар/iu.test(node)) holders.push(path);
          return;
        }
        for (const [name, value] of Object.entries(node as object)) {
          walk(value, path === "" ? name : `${path}.${name}`);
        }
      };
      walk(FILES[locale], "");

      expect(holders).toEqual(["brand"]);
    },
  );

  it.each(LOCALES)("%s: each of the 18 keys reads `{brand}` once", (locale) => {
    for (const key of KEYS) {
      const occurrences =
        leafOf(FILES[locale], key).split("{brand}").length - 1;
      expect(occurrences, key).toBe(1);
    }
  });

  it("the generated mirror of the Romanian file holds each of the 18 leaves as the file does, and no shop name beside `brand`", () => {
    const mirror = readFileSync(
      resolve(import.meta.dirname, "../../src/messages/ro.d.json.ts"),
      "utf8",
    );

    for (const key of KEYS) {
      const leaf = key.split(".").at(-1) ?? "";
      expect(mirror, key).toContain(
        `"${leaf}": ${JSON.stringify(leafOf(roMessages, key))},`,
      );
    }
    const namingLines = mirror
      .split("\n")
      .filter((line) => /lemnar/iu.test(line) && !/^\s*"brand":/u.test(line));
    expect(namingLines).toEqual([]);
  });

  it("nothing that writes a mail's words puts the shop's name into one as a literal of its own", () => {
    const sources = [
      "src/i18n/content.ts",
      "src/lib/server/mail/account-mail-messages.ts",
      "src/lib/server/mail/lead-notification.ts",
      "src/lib/server/mail/lead-notification-html.ts",
      "src/lib/server/mail/staff-change-digest.ts",
      "src/lib/server/mail/staff-change-digest-html.ts",
      "src/lib/server/translations/translation-mail-preview.ts",
    ];
    for (const source of sources) {
      const code = readFileSync(
        resolve(import.meta.dirname, "../..", source),
        "utf8",
      )
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "")
        .replace(/@lemnaria\/[a-z-]+/g, "")
        .replace(/LEMNARIA_[A-Z0-9_]+/g, "");

      expect(code.match(/lemnar|лемнар/giu) ?? [], source).toEqual([]);
    }
  });
});

describe.each(LOCALES)(
  "an awkward name, through the request loader, in %s",
  (locale) => {
    const NAMES: readonly (readonly [string, string])[] = [
      ["an apostrophe", "O'Brien's"],
      ["a quote before a brace", "A'{b}c"],
      ["doubled quotes", "O''Neil"],
      ["a trailing quote", "Rock'"],
      ["braces", "{}"],
      ["a lone brace", "x}y{"],
      ["an angle bracket", "A > B"],
      ["a tag", "<b>x</b>"],
      ["an unclosed tag", "<i>x"],
      ["a plural", "{n, plural, one {#} other {# x}}"],
      ["a select", "{g, select, other {x}}"],
      ["an argument that the sentence has", "{address} {brand}"],
      ["a hash and a bar", "#1 | 2"],
      ["a quote, a hash and a bar", "'#' '|'"],
      ["a backslash", String.raw`C:\Kitchens\Pro`],
      ["quotes and an ampersand", '"Q" & Sons'],
      ["right-to-left letters", "مطبخ الأحلام"],
      ["an emoji", "Кухня 🍳🪵"],
      ["120 letters", "Я".repeat(120)],
      ["120 emoji", "🍳".repeat(120)],
      ["spaces around", "  Acme  "],
      ["a lone surrogate", "a\ud800b"],
      ["a name that begins like the shop's", "Lemnaria™ Pro"],
    ];

    beforeEach(() => {
      vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "");
      getTranslationStore.mockImplementation(() => ({
        readNewestVersionId: vi.fn(() =>
          Promise.resolve({
            versionId: "translationVersion8000",
            sequenceNumber: 8000,
          }),
        ),
        readTexts: vi.fn(() => Promise.resolve({ kind: "found", texts: {} })),
      }));
      readActiveCreatedRows.mockResolvedValue({ bookVersionId: "b", rows: [] });
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      getTranslationStore.mockReset();
      readActiveCreatedRows.mockReset();
    });

    it.each(NAMES)(
      "writes %s whole into each of the 18 sentences, as the file's sentence with the name written in",
      async (_what, name) => {
        const messages = await loadEffectiveMessagesForRequest(
          ORGANIZATION,
          locale,
          name,
        );
        const rendered = renderedKeys(messages, locale);

        for (const key of KEYS) {
          expect(rendered[key], key).toBe(oracleSentence(locale, key, name));
        }
      },
    );

    it.each(NAMES)(
      "writes %s whole into every account mail: subject as it is, text as it is, html escaped",
      async (_what, name) => {
        const messages = await loadEffectiveMessagesForRequest(
          ORGANIZATION,
          locale,
          name,
        );

        for (const request of everyAccountMail(locale)) {
          const family = FAMILY_OF_KIND[request.kind];
          const mail = buildAccountMail(request, messages);
          const subject = oracleSentence(
            locale,
            `accountMail.${family}.subject`,
            name,
          );
          const intro = oracleSentence(
            locale,
            `accountMail.${family}.intro`,
            name,
          );
          const footer = oracleSentence(locale, "accountMail.noReply", name);

          expect(mail.subject, request.kind).toBe(subject);
          expect(mail.text.startsWith(`${intro}\n`), request.kind).toBe(true);
          expect(mail.text.endsWith(`\n${footer}`), request.kind).toBe(true);
          expect(mail.html, request.kind).toContain(
            `<p>${escapeHtml(intro)}</p>`,
          );
          expect(mail.html, request.kind).toContain(
            `<p>${escapeHtml(footer)}</p>`,
          );
          expect(mail.html, request.kind).toContain(
            `<title>${escapeHtml(subject)}</title>`,
          );
          expect(mail.html, request.kind).not.toMatch(
            /\{brand\}|Lemnaria/u.test(name) ? /^$/u : /\{brand\}|Lemnaria/u,
          );
        }
      },
    );

    it.each(NAMES)(
      "writes %s into the lead notice's footer as one line, escaped in its html",
      async (_what, name) => {
        const messages = await loadEffectiveMessagesForRequest(
          ORGANIZATION,
          locale,
          name,
        );
        const content = resolveContent(createTranslator({ locale, messages }));

        for (const fixture of LEAD_NOTICE_FIXTURES) {
          const notice = composeLeadNotice({ ...fixture.input, content });

          expect(content.leadNotice.noReply, fixture.name).toBe(
            oracleSentence(locale, "leadNotice.noReply", name),
          );
          expect(notice.html ?? "", fixture.name).toContain(
            escapeHtml(content.leadNotice.noReply),
          );
        }
      },
    );

    const LINE_BREAKING_NAMES = [
      ["a line feed", "Acme\nBcc: x@y.z"],
      ["a carriage return and a line feed", "Acme\r\nBcc: x@y.z"],
      ["a next line", "Acme\u0085x"],
      ["a line separator", "Acme\u2028x"],
      ["a paragraph separator", "Acme\u2029x"],
      ["a tab", "Acme\tx"],
      ["a NUL", "Acme\u0000x"],
    ] as const;

    it.each(LINE_BREAKING_NAMES)(
      "%s in a name reaches every account mail's subject as it is, and the sender's own guard then refuses each of the nine",
      async (_what, name) => {
        const messages = await loadEffectiveMessagesForRequest(
          ORGANIZATION,
          locale,
          name,
        );

        for (const request of everyAccountMail(locale)) {
          const mail = buildAccountMail(request, messages);

          expect(mail.subject, request.kind).toContain(name);
          expect(
            isSendableMailMessage({ key: "account-mail/x/abc", ...mail }),
            request.kind,
          ).toBe(false);
        }
      },
    );

    it.each(LINE_BREAKING_NAMES)(
      "%s in a name stops the lead notice with a line error, whatever the kitchen",
      async (_what, name) => {
        const messages = await loadEffectiveMessagesForRequest(
          ORGANIZATION,
          locale,
          name,
        );
        const content = resolveContent(createTranslator({ locale, messages }));

        for (const fixture of LEAD_NOTICE_FIXTURES) {
          expect(
            () => composeLeadNotice({ ...fixture.input, content }),
            fixture.name,
          ).toThrow(NoticeLineError);
        }
      },
    );
  },
);

describe.each(LOCALES)("a published override, in %s", (locale) => {
  let versionNumber = nextVersionNumber();
  let texts: unknown = {};

  function publishing(published: unknown): void {
    texts = published;
    versionNumber = nextVersionNumber();
  }

  beforeEach(() => {
    vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "");
    texts = {};
    getTranslationStore.mockImplementation(() => ({
      readNewestVersionId: vi.fn(() =>
        Promise.resolve({
          versionId: `translationVersion${String(versionNumber)}`,
          sequenceNumber: versionNumber,
        }),
      ),
      readTexts: vi.fn(() => Promise.resolve({ kind: "found", texts })),
    }));
    readActiveCreatedRows.mockResolvedValue({ bookVersionId: "b", rows: [] });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    getTranslationStore.mockReset();
    readActiveCreatedRows.mockReset();
  });

  const NAME = "Acme Kuhni";

  async function rendered(key: (typeof KEYS)[number]): Promise<string> {
    const messages = await loadEffectiveMessagesForRequest(
      ORGANIZATION,
      locale,
      NAME,
    );
    return renderedKeys(messages, locale)[key];
  }

  it.each(KEYS)(
    "%s: one written over the old text (the shop's name spelled out) is stale and shows the file's sentence with the name",
    async (key) => {
      const base = leafOf(FILES[locale], key).replace("{brand}", LEMNARIA);
      publishing({ [locale]: { [key]: { text: `${base} ZZZ`, base } } });

      const shown = await rendered(key);

      expect(shown).toBe(oracleSentence(locale, key, NAME));
      expect(shown).not.toContain("ZZZ");
    },
  );

  it.each(KEYS)(
    "%s: one written over the new text, with `{brand}` kept, applies and says the name",
    async (key) => {
      const base = leafOf(FILES[locale], key);
      publishing({ [locale]: { [key]: { text: `${base} ZZZ`, base } } });

      const shown = await rendered(key);

      expect(shown).toBe(`${oracleSentence(locale, key, NAME)} ZZZ`);
    },
  );

  it.each(KEYS)(
    "%s: one written over the new text that drops `{brand}` is stale, and shows the file's sentence with the name, never the shop's",
    async (key) => {
      const base = leafOf(FILES[locale], key);
      const dropped = `${base.replace("{brand}", LEMNARIA)} ZZZ`;
      publishing({ [locale]: { [key]: { text: dropped, base } } });

      const shown = await rendered(key);

      expect(shown).toBe(oracleSentence(locale, key, NAME));
      expect(shown).not.toMatch(/ZZZ|Lemnaria/u);
    },
  );

  it.each(KEYS)(
    "%s: one that is the file's own text is inert and shows the name",
    async (key) => {
      const base = leafOf(FILES[locale], key);
      publishing({ [locale]: { [key]: { text: base, base } } });

      expect(await rendered(key)).toBe(oracleSentence(locale, key, NAME));
    },
  );

  it("is read for its own language only, over the same key of the other", async () => {
    const other = locale === "ro" ? "ru" : "ro";
    const key = "accountMail.noReply";
    const base = leafOf(FILES[other], key);
    publishing({ [other]: { [key]: { text: `${base} ZZZ`, base } } });

    expect(await rendered(key)).toBe(oracleSentence(locale, key, NAME));
  });
});

describe.each(LOCALES)(
  "what the panel does with an override that drops `{brand}`, in %s",
  (locale) => {
    const AUTHORSHIP = {
      by: "account",
      at: "2026-12-23T10:00:00.000Z",
    } as never;

    function planned(
      published: ReturnType<typeof publishedStateOf>,
      command: object,
    ) {
      return planDraftChange(
        {
          published,
          draft: emptyDraftState(),
          authorship: AUTHORSHIP,
          catalogue: DEPLOYED_ONLY_CATALOGUE,
        },
        command as never,
      );
    }

    it.each([...KEYS, ...W2_KEYS])(
      "%s: typing a text with no `{brand}` is refused as a different shape, and so is keeping an old edit",
      (key) => {
        const file = deployedTextOf(locale, key) ?? "";
        const dropped = file.replace("{brand}", LEMNARIA);
        const oldEdit = publishedStateOf(
          { [locale]: { [key]: { text: `${dropped} ZZZ`, base: dropped } } },
          {},
        );

        expect(
          planned(publishedStateOf({}, {}), {
            kind: "set",
            locale,
            key,
            text: dropped,
          }),
        ).toEqual({ kind: "refused", code: "shape-differs" });
        expect(planned(oldEdit, { kind: "keep", locale, key })).toEqual({
          kind: "refused",
          code: "shape-differs",
        });
      },
    );

    it.each([...KEYS, ...W2_KEYS])(
      "%s: an entry stored with no `{brand}` is stale in the panel, flagged for review against the file, and stays stored",
      (key) => {
        const file = deployedTextOf(locale, key) ?? "";
        const stored = { text: file.replace("{brand}", LEMNARIA), base: file };
        const published = publishedStateOf({ [locale]: { [key]: stored } }, {});

        const input = rowStatusInputOf(
          key,
          published,
          emptyDraftState(),
          DEPLOYED_ONLY_CATALOGUE,
        );

        expect(entryStatesOf(input)[locale]).toBe("stale");
        expect(deriveRowStatus(input, locale).reviewReasons).toContain("file");
        expect(input.entries[locale]).toEqual(stored);
        expect(
          mergeTexts(
            deployedCatalogueOf(locale),
            { [locale]: { [key]: stored } },
            locale,
          ).stateByKey.get(key),
        ).toBe("stale");
      },
    );

    it.each([...KEYS, ...W2_KEYS])(
      "%s: the editor names the missing `{brand}` chip before anything is sent, and lets words change around it",
      (key) => {
        const file = deployedTextOf(locale, key) ?? "";
        const fielded = fieldedTextOf(file, locale);
        const check = (edited: readonly { kind: "words"; text: string }[]) =>
          checkFields({
            fielded,
            edited: new Map([["root", edited]]),
            locale,
            key,
            shownText: file,
            deployedText: file,
          });

        const withoutChip = check([
          { kind: "words", text: file.replace("{brand}", LEMNARIA) },
        ]);

        expect(withoutChip.problem).toMatchObject({ kind: "missing-chip" });
      },
    );

    it.each([...KEYS, ...W2_KEYS])(
      "%s: a text typed with its `{brand}` kept is admitted, and is the only way to edit it",
      (key) => {
        const file = deployedTextOf(locale, key) ?? "";

        expect(
          planned(publishedStateOf({}, {}), {
            kind: "set",
            locale,
            key,
            text: `${file} ZZZ`,
          }).kind,
        ).toBe("planned");
      },
    );
  },
);

describe("the preview and a published override of `brand`", () => {
  function storeOf(texts: unknown): SnapshotStore {
    return {
      readNewestVersionId: () =>
        Promise.resolve({
          versionId: "translationVersion1",
          sequenceNumber: 1,
        }),
      readTexts: () => Promise.resolve({ kind: "found", texts }),
      readReviews: () => Promise.resolve({ kind: "found", reviews: {} }),
      readDraft: () =>
        Promise.resolve({
          draftRevision: "R",
          changes: {},
          baseSequenceNumber: 1,
        }),
    } as unknown as SnapshotStore;
  }

  const FAMILIES = Object.values(FAMILY_OF_KIND);

  it.each(
    LOCALES.flatMap((locale) =>
      FAMILIES.map((family) => [locale, family] as const),
    ),
  )(
    "%s %s: previews the shop's mail, with the file's `brand` where `{brand}` stands, no placeholder left",
    async (locale, family) => {
      const kind = (Object.entries(FAMILY_OF_KIND).find(
        ([, name]) => name === family,
      ) ?? [])[0];
      const request = everyAccountMail(locale, {
        token: "preview_".repeat(5) + "abc",
        address: "person@example.com",
      }).find((each) => each.kind === kind);
      if (request === undefined) throw new Error(`no kind ${String(kind)}`);

      const preview = await previewAccountMail(storeOf({}), {
        mail: family,
        locale,
        fields: {},
        origin: ORIGIN,
        displayName: usableNameForTest("Lemnaria"),
      });

      expect(preview.kind).toBe("previewed");
      if (preview.kind !== "previewed") return;
      const real = buildAccountMail(request, FILES[locale]);
      expect(preview.content).toEqual(real);
      expect(`${preview.content.subject}${preview.content.text}`).not.toMatch(
        /[{}]/u,
      );
      expect(preview.content.subject).toContain(LEMNARIA);
    },
  );

  it.each(LOCALES)(
    "%s: a typed, unsaved edit of a sentence that takes `{brand}` previews with the file's `brand`, and one that drops it is refused",
    async (locale) => {
      const key = "accountMail.confirmEmail.subject";
      const file = leafOf(FILES[locale], key);

      const kept = await previewAccountMail(storeOf({}), {
        mail: "confirmEmail",
        locale,
        fields: { subject: `${file} ZZZ` },
        origin: ORIGIN,
        displayName: usableNameForTest("Lemnaria"),
      });
      const dropped = await previewAccountMail(storeOf({}), {
        mail: "confirmEmail",
        locale,
        fields: { subject: file.replace("{brand}", LEMNARIA) },
        origin: ORIGIN,
        displayName: usableNameForTest("Lemnaria"),
      });

      expect(kept).toMatchObject({
        kind: "previewed",
        content: { subject: `${file.replace("{brand}", LEMNARIA)} ZZZ` },
      });
      expect(dropped).toEqual({ kind: "refused", code: "shape-differs" });
    },
  );
});

describe.each(LOCALES)(
  "a published override of `brand` itself, in %s",
  (locale) => {
    let versionNumber = nextVersionNumber();
    let texts: unknown = {};

    function publishing(published: unknown): void {
      texts = published;
      versionNumber = nextVersionNumber();
    }

    beforeEach(() => {
      vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "");
      texts = {};
      getTranslationStore.mockImplementation(() => ({
        readNewestVersionId: vi.fn(() =>
          Promise.resolve({
            versionId: `translationVersion${String(versionNumber)}`,
            sequenceNumber: versionNumber,
          }),
        ),
        readTexts: vi.fn(() => Promise.resolve({ kind: "found", texts })),
      }));
      readActiveCreatedRows.mockResolvedValue({ bookVersionId: "b", rows: [] });
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      getTranslationStore.mockReset();
      readActiveCreatedRows.mockReset();
    });

    it("is what every one of the 18 sentences names, on the mail path's own loader, with an apostrophe written once", async () => {
      publishing({
        [locale]: { brand: { text: "Acme's Pro", base: LEMNARIA } },
      });

      const messages = await loadEffectiveMessages(ORGANIZATION, locale);
      const shown = renderedKeys(messages, locale);

      for (const key of KEYS) {
        expect(shown[key], key).toBe(oracleSentence(locale, key, "Acme's Pro"));
      }
    });

    it("is what the request's loader gives as well, over the organization's own name", async () => {
      publishing({ [locale]: { brand: { text: "Acme Pro", base: LEMNARIA } } });

      const messages = await loadEffectiveMessagesForRequest(
        ORGANIZATION,
        locale,
        "Acme",
      );

      for (const [key, sentence] of Object.entries(
        renderedKeys(messages, locale),
      )) {
        expect(sentence, key).toBe(
          oracleSentence(locale, key as (typeof KEYS)[number], "Acme Pro"),
        );
      }
    });

    it("that types an escape the file's does not have is stale, and the mail says the file's `brand`", async () => {
      publishing({ [locale]: { brand: { text: "Ac''me", base: LEMNARIA } } });

      const messages = await loadEffectiveMessages(ORGANIZATION, locale);

      expect(renderedKeys(messages, locale)["accountMail.noReply"]).toBe(
        oracleSentence(locale, "accountMail.noReply", LEMNARIA),
      );
    });

    it("that was written over another text is stale, and the mail says the file's `brand`", async () => {
      publishing({
        [locale]: { brand: { text: "Acme Pro", base: "Another" } },
      });

      const messages = await loadEffectiveMessages(ORGANIZATION, locale);

      expect(renderedKeys(messages, locale)["leadNotice.noReply"]).toBe(
        oracleSentence(locale, "leadNotice.noReply", LEMNARIA),
      );
    });
  },
);
