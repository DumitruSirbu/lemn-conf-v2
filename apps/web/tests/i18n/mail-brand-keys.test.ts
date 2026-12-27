import { createHash } from "node:crypto";

import type { OrganizationId } from "@lemnaria/persistence";
import { fc, test as propertyTest } from "@fast-check/vitest";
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

import { resolveAccountMailCopy, resolveContent } from "@/i18n/content";
import {
  buildAccountMail,
  type AccountMailRequest,
} from "@/lib/server/mail/account-mail-messages";
import { escapeHtml } from "@/lib/server/mail/lead-notification-html";
import { composeLeadNotice } from "@/lib/server/mail/lead-notification";
import { readPublicOrigin } from "@/lib/server/public-origin";
import {
  loadEffectiveMessages,
  withOrganizationBrand,
  type DeployedMessages,
} from "@/lib/server/translations/effective-messages";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

import { LEAD_NOTICE_FIXTURES } from "../lib/server/mail/lead-notice-fixtures";

// M23 W2b S7a (D9): the 18 mail keys that spelled the shop's name out take `{brand}`. For the shop itself nothing may
// move: every one renders the very bytes it did. For another organization none says the shop's name, whatever the
// organization's name holds, in the text part as written and in the html part escaped; and a name never reaches a mail
// as the placeholder it replaces.

const LEMNARIA = "Lemnaria";
const FILES = { ro: roMessages, ru: ruMessages as DeployedMessages };
const LOCALES = ["ro", "ru"] as const;
const ADDRESS = "a.person@example.test";
const ORGANIZATION = 7 as OrganizationId;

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

/**
 * SHA-256 of each of the 18 sentences as `HEAD` rendered it for the shop, with the name written into the file (and
 * `{address}` filled with `ADDRESS`), read off the files before this slice and not off the code under test.
 */
const SENTENCES_BEFORE_THE_BRAND_ARGUMENT = {
  ro: {
    "leadNotice.noReply":
      "d14b6def2e480aab2e2c91ede501c848b1b0cbaa692cb32ccddca8db11cb1db6",
    "accountMail.noReply":
      "fd3a03973fb45931611cb0f05fdeba3d30a221bf61a55202ff10cc5a7d561b2b",
    "accountMail.confirmEmail.subject":
      "fe2ad620005a6c96ed63ca44c81bfdcd4354a5f970761fd902003fe7457c35aa",
    "accountMail.confirmEmail.intro":
      "a3bf8d1f5e008e60de53660aac782476452664cded442431aa4ad2062d3c10a6",
    "accountMail.alreadyRegistered.subject":
      "71a14c1d35dd1a4d511c1e55e662e47b5f631ee148ec25baa1fcecf913945c52",
    "accountMail.alreadyRegistered.intro":
      "c66422db062be5238db638cae773b48a4bc984ea9abbe84561797bb3adc846b9",
    "accountMail.resetPassword.subject":
      "c7c99b42a8f72f6214b06272b0dbc2cf33df518d9bf2ecedf1628622dfdb0811",
    "accountMail.passwordChanged.subject":
      "2fae956a3c37a428c932cab0983bb4303831110838aadd181a4c0d06ef020467",
    "accountMail.emailChange.subject":
      "4266bdb4588929356ad293af17fde6664fc15fc0a127a8c8506e6813bf3de545",
    "accountMail.emailChange.intro":
      "9449bfcc4e3960972d94f943f6c170416741e9a9bb7c054be45fb44a1b0fff0c",
    "accountMail.emailChangeAddressInUse.subject":
      "05aba46398476a776d45bae7e40a0cdb2403848ea5f39f6430462e60a9b8879b",
    "accountMail.emailChangeAddressInUse.intro":
      "e4267b3b9f84e50aa88153027c2ef6dfd3e082ea87f62b530295ebe3515b48ad",
    "accountMail.emailChanged.subject":
      "704a03eabac9e461ba11b0ee81c684ba15f42e75af3ba77027aaba3a732a4729",
    "accountMail.emailChanged.intro":
      "ad37484a76c1f88cba8439f50185ba43bdcb3d31dbc479a80bfd0690c7232916",
    "accountMail.emailChangeReverted.subject":
      "e25c7e61d0172e27b94edd7835eea19ac9c6113bf49ffc0e0af704d1b0f23c38",
    "accountMail.emailChangeReverted.intro":
      "1daecd988d45b96767ca739b10ddcc3db4536784f2c3596a991c8da7f2ee75e5",
    "accountMail.emailChangeRequested.subject":
      "7434c7b7d0f33d912fdeb13ea4c4a774ff39739c2a7dcfc305c9b7e543c062b4",
    "accountMail.emailChangeRequested.intro":
      "a914d6a734522f7e1cc206c85b4c33c7fa7382a1dc1aa09b0a83e47a24f685a7",
  },
  ru: {
    "leadNotice.noReply":
      "73ad1a4a057927a171950117e78febbc5ea2869be9929c9dfc50516ead98ef65",
    "accountMail.noReply":
      "2106cd8714e0b2d864e4f1c1a58fb3fd9b58f98894e4b63be068eea925f51e5a",
    "accountMail.confirmEmail.subject":
      "cc3ad69ea6b9bdaf794c7ddd5a811450f8370f5f0ab3cb2ad97ffeeb8fbc1208",
    "accountMail.confirmEmail.intro":
      "5d223e11fa8df7f52e29cd08f353ab83adc5e1f1bcd19570764bf31132a2d9e0",
    "accountMail.alreadyRegistered.subject":
      "78fc4583056abff8c777dbe8d57ec50faba3ff12006eb0db7ec8cb9a4eaefc7c",
    "accountMail.alreadyRegistered.intro":
      "0b985225e33f666d6cbdf1aaf60abb6ef56a5e54e16ff183f66bc97327a4e5a8",
    "accountMail.resetPassword.subject":
      "aa959de62b905f693728e8e6d5a71bf58da32e3c1bc7b3809102910309e0456f",
    "accountMail.passwordChanged.subject":
      "f0ee83d054167f9eb379ca95f35a680d48b9f74568cfe75dae432e29c0d25f43",
    "accountMail.emailChange.subject":
      "72b28bf781ee8fa3cc7a320d1934c732cc59fc7bea1d150e7f1415701f935f58",
    "accountMail.emailChange.intro":
      "5713cf850bc7b74d821a56b7bc045cc99ea3ea3d4bcdfce33ffbc5c27e37c91a",
    "accountMail.emailChangeAddressInUse.subject":
      "6c0124b238991c1f7cf2ef6eff9c9ca64e6c1f1d32a43f5850654d357852758a",
    "accountMail.emailChangeAddressInUse.intro":
      "ae133c0be07db36c9ad2149cc4f440adc31d39c5121fe0a9e5633ab9ff5b142f",
    "accountMail.emailChanged.subject":
      "053975e1466b4ce290fbf62198fc32df103e1f2c95f762461618f459cf1f9995",
    "accountMail.emailChanged.intro":
      "36f31975aef280d2dfc9a3cfc21ce71a99c3721fef15eb6d25b9419f54e046c8",
    "accountMail.emailChangeReverted.subject":
      "cfe882072931d7d29318a08a60500063eca737911b4089267b05a28cc57eb3af",
    "accountMail.emailChangeReverted.intro":
      "43700076a86f1c006171d9cdcf3b191cee84c8fcc656aa58fe02c9704967a03a",
    "accountMail.emailChangeRequested.subject":
      "f45f0992452074206bb7746f542b6e9c6424abd8869e68dc1d55bf463d059432",
    "accountMail.emailChangeRequested.intro":
      "520e84d9bedf3a876eb99fc4fa1e3e62175fffde0f383040fa999992cb0c7106",
  },
} as const;

const NAMES = [
  "Acme",
  "Acme Kuhni",
  "O'Brien's",
  "A{b}c",
  "<b>x</b>",
  '"Q" & Sons',
  "#1 {n, plural, other {#}}",
  "Я".repeat(120),
] as const;

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function leafOf(messages: unknown, path: string): string {
  let node: unknown = messages;
  for (const step of path.split(".")) {
    node = (node as Record<string, unknown>)[step];
  }
  return node as string;
}

/** What each of the 18 keys renders as, through the application's own resolvers, in one catalogue. */
function renderedKeys(
  messages: DeployedMessages,
  locale: "ro" | "ru",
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

function branded(
  locale: "ro" | "ru",
  displayName: string,
  messages: DeployedMessages = FILES[locale],
): DeployedMessages {
  return withOrganizationBrand({
    messages,
    fileBrand: FILES[locale].brand,
    displayName,
  });
}

describe.each(LOCALES)("the 18 keys in the %s file", (locale) => {
  it.each(KEYS)(
    "%s takes `{brand}` and spells the shop's name out nowhere",
    (key) => {
      const text = leafOf(FILES[locale], key);

      expect(text).toContain("{brand}");
      expect(text).not.toContain(LEMNARIA);
    },
  );

  it("leaves `brand` itself as the shop's name, and no other leaf holds it", () => {
    const holders: string[] = [];
    const walk = (node: unknown, path: string): void => {
      if (typeof node === "string") {
        if (node.includes(LEMNARIA)) holders.push(path);
        return;
      }
      for (const [name, value] of Object.entries(node as object)) {
        walk(value, path === "" ? name : `${path}.${name}`);
      }
    };
    walk(FILES[locale], "");

    expect(FILES[locale].brand).toBe(LEMNARIA);
    expect(holders).toEqual(["brand"]);
  });
});

describe.each(LOCALES)("for the shop itself, in %s", (locale) => {
  it.each(KEYS)("%s renders byte for byte what it rendered", (key) => {
    const rendered = renderedKeys(FILES[locale], locale)[key];

    expect(sha256(rendered)).toBe(
      SENTENCES_BEFORE_THE_BRAND_ARGUMENT[locale][key],
    );
  });

  it("renders every key with the shop's name and no placeholder left", () => {
    for (const rendered of Object.values(renderedKeys(FILES[locale], locale))) {
      expect(rendered).toContain(LEMNARIA);
      expect(rendered).not.toMatch(/[{}]/);
    }
  });
});

describe.each(LOCALES)("for another organization, in %s", (locale) => {
  it.each(NAMES)(
    "renders %j in every key and the shop's name in none",
    (name) => {
      const rendered = renderedKeys(branded(locale, name), locale);

      for (const [key, sentence] of Object.entries(rendered)) {
        expect(sentence, key).toContain(name);
        expect(sentence, key).not.toMatch(/lemnaria|\{brand\}/i);
      }
    },
  );

  propertyTest.prop(
    [
      fc.oneof(
        fc
          .array(
            fc.constantFrom("'", "{", "}", "<", ">", "#", "|", " ", "a", "Я"),
            { minLength: 1, maxLength: 60 },
          )
          .map((characters) => characters.join("")),
        fc.string({ unit: "binary", minLength: 1, maxLength: 60 }),
      ),
    ],
    { numRuns: 300 },
  )("renders any name, whole, in the key the mail's footer is", (name) => {
    const rendered = renderedKeys(branded(locale, name), locale);

    expect(rendered["accountMail.noReply"]).toContain(name);
    expect(rendered["leadNotice.noReply"]).toContain(name);
  });
});

describe("the mails, through the loader the mail path reads", () => {
  const ORIGIN_OUTCOME = readPublicOrigin({
    LEMNARIA_PUBLIC_ORIGIN: "https://mail.example",
  });
  if (ORIGIN_OUTCOME.status !== "configured") throw new Error("origin refused");
  const ORIGIN = ORIGIN_OUTCOME.origin;
  const TOKEN = "Zx9_-".repeat(8) + "abc";

  function requestsIn(locale: string): readonly AccountMailRequest[] {
    const token = { origin: ORIGIN, token: TOKEN };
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
        requestedAddress: ADDRESS,
      },
      { kind: "password-changed", locale },
      { kind: "email-change-reverted", locale },
    ];
  }

  function confirmRequestIn(locale: string): AccountMailRequest {
    return {
      kind: "confirm-email",
      locale,
      link: { origin: ORIGIN, token: TOKEN },
    };
  }

  let texts: unknown = {};
  let versionNumber = 700;

  function publishing(published: unknown): void {
    texts = published;
    versionNumber += 1;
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

  describe.each(LOCALES)("in %s", (locale) => {
    it.each(NAMES)(
      "writes %j as it is in the text part and escaped in the html part of every account mail, and the shop's name nowhere",
      async (name) => {
        const loaded = await loadEffectiveMessages(ORGANIZATION, locale);
        const messages = branded(locale, name, loaded);

        for (const request of requestsIn(locale)) {
          const mail = buildAccountMail(request, messages);

          expect(mail.subject, request.kind).toContain(name);
          expect(mail.text, request.kind).toContain(name);
          expect(mail.html, request.kind).toContain(escapeHtml(name));
          expect(
            `${mail.subject}${mail.text}${mail.html}`,
            request.kind,
          ).not.toMatch(/lemnaria\b(?!\.example)|\{brand\}/i);
          if (name !== escapeHtml(name)) {
            expect(mail.html, request.kind).not.toContain(name);
          }
        }
      },
    );

    it.each(NAMES)(
      "writes %j in the lead notice's footer, whole in the sentence and escaped in the html part",
      async (name) => {
        const loaded = await loadEffectiveMessages(ORGANIZATION, locale);
        const content = resolveContent(
          createTranslator({ locale, messages: branded(locale, name, loaded) }),
        );

        for (const fixture of LEAD_NOTICE_FIXTURES) {
          const notice = composeLeadNotice({ ...fixture.input, content });

          expect(content.leadNotice.noReply, fixture.name).toContain(name);
          expect(notice.html, fixture.name).toContain(
            escapeHtml(content.leadNotice.noReply),
          );
          expect(notice.html, fixture.name).not.toMatch(
            /lemnaria\b(?!\.example)|\{brand\}/i,
          );
        }
      },
    );

    it("renders the shop's mail as before when no organization name is applied (the files' own brand)", async () => {
      const loaded = await loadEffectiveMessages(ORGANIZATION, locale);

      for (const request of requestsIn(locale)) {
        const mail = buildAccountMail(request, loaded);

        expect(mail.subject + mail.text, request.kind).toContain(LEMNARIA);
        expect(mail.subject + mail.text, request.kind).not.toContain("{brand}");
      }
    });

    it("shows the new file text, with the name, for a published override whose base is the old text (stale, intended)", async () => {
      const oldText = leafOf(FILES[locale], "accountMail.noReply").replace(
        "{brand}",
        LEMNARIA,
      );
      publishing({
        [locale]: {
          "accountMail.noReply": { text: `${oldText} Extra.`, base: oldText },
        },
      });

      const loaded = await loadEffectiveMessages(ORGANIZATION, locale);
      const mail = buildAccountMail(
        confirmRequestIn(locale),
        branded(locale, "Acme", loaded),
      );

      expect(loaded.accountMail.noReply).toBe(
        FILES[locale].accountMail.noReply,
      );
      expect(mail.text).toContain("Acme");
      expect(mail.text).not.toContain("Extra.");
    });

    it("keeps a published override that is made over the new text, and fills its `{brand}`", async () => {
      const base = leafOf(FILES[locale], "accountMail.noReply");
      publishing({
        [locale]: {
          "accountMail.noReply": { text: `${base} Extra.`, base },
        },
      });

      const loaded = await loadEffectiveMessages(ORGANIZATION, locale);
      const mail = buildAccountMail(
        confirmRequestIn(locale),
        branded(locale, "Acme", loaded),
      );

      expect(mail.text).toContain("Extra.");
      expect(mail.text).toContain("Acme");
      expect(mail.text).not.toContain(LEMNARIA);
    });
  });
});
