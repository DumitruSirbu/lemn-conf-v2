import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import { createTranslator } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as contentModule from "../../src/i18n/content";
import { createI18nRequestConfig } from "../../src/i18n/request";
import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import {
  ACME,
  ACME_HOST,
  LEMNARIA,
} from "../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";

// M23 W2 S6, M-3 (no "Lemnaria" for another organization on a request path), asked of what a request for another
// organization's host is handed and of every string the application's own resolvers turn it into. What the author's two
// files lack: they ask only the three keys. This one asks every leaf of the catalogue, and every string of every
// resolver, and PINS what still says the word, so a new key that spells it out cannot arrive unnoticed.

vi.mock("next/root-params", () => ({ locale: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));
vi.mock("@/lib/server/translations/translation-stores", () => ({
  getTranslationStore: () => ({
    readNewestVersionId: () =>
      Promise.resolve({ versionId: "translationVersion1", sequenceNumber: 1 }),
    readTexts: () => Promise.resolve({ kind: "found", texts: {} }),
  }),
}));
vi.mock("@/lib/server/translations/translation-created-rows", () => ({
  readActiveCreatedRows: () =>
    Promise.resolve({ bookVersionId: "book", rows: [] }),
}));

const THE_WORD = /lemnaria|лемнария/i;
const OTHERS_NAME = "Acme Kuhni";
const LOCALES = ["ro", "ru"] as const;

/** The 18 mail keys (W2b's, plan §2 and §15): each spells the word out. No page renders them, but they are in the
 *  catalogue every page's provider hands the browser, and request handlers compose mail from them through
 *  `loadEffectiveMessages`. The leaf `brand` is not among them: it is the one the request replaces. */
const KEYS_THAT_STILL_SPELL_THE_WORD_OUT: readonly string[] = [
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
];

/** The words of a rendered sentence: a plain string, or the pieces a tagged one is made of. */
function textOf(sentence: ReactNode): string {
  return typeof sentence === "string"
    ? sentence
    : (sentence as readonly string[]).join("");
}

function leavesOf(
  node: unknown,
  prefix = "",
): readonly (readonly [string, string])[] {
  if (typeof node === "string") return [[prefix, node]];
  if (typeof node !== "object" || node === null) return [];
  return Object.entries(node).flatMap(([name, value]) =>
    leavesOf(value, prefix === "" ? name : `${prefix}.${name}`),
  );
}

async function catalogueFor(locale: "ro" | "ru"): Promise<typeof roMessages> {
  return (await createI18nRequestConfig(locale)).messages as typeof roMessages;
}

describe("another organization's request catalogue says its own name and spells `Lemnaria` out only where mail is made", () => {
  beforeEach(() => {
    vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "");
    useOrganizationDirectory(
      new FakeOrganizationDirectory({
        organizations: [
          { ...LEMNARIA, displayName: "Lemnaria" },
          { ...ACME, displayName: OTHERS_NAME },
        ],
        domains: [{ host: ACME_HOST, organizationId: ACME.id }],
      }),
    );
    serveRequestsFrom(ACME_HOST);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe.each(LOCALES)("in %s", (locale) => {
    it("holds the word in exactly the 18 mail keys and nowhere else (the leaf `brand` is the name)", async () => {
      const messages = await catalogueFor(locale);

      const spelling = leavesOf(messages)
        .filter(([, text]) => THE_WORD.test(text))
        .map(([path]) => path);

      expect(messages.brand).toBe(OTHERS_NAME);
      expect(spelling).toEqual(KEYS_THAT_STILL_SPELL_THE_WORD_OUT);
    });

    it("has the same 18 keys in the other language's file, so a gap in one cannot hide a key", () => {
      const spelledIn = (file: unknown) =>
        leavesOf(file)
          .filter(([, text]) => THE_WORD.test(text))
          .map(([path]) => path)
          .filter((path) => path !== "brand");

      expect(spelledIn(roMessages)).toEqual(spelledIn(ruMessages));
      expect(spelledIn(roMessages)).toEqual(KEYS_THAT_STILL_SPELL_THE_WORD_OUT);
    });

    it("renders every sentence that takes {brand}, the metadata titles among them, naming the organization and never Lemnaria", async () => {
      const messages = await catalogueFor(locale);
      const translate = createTranslator({ locale, messages });
      const takingBrand = leavesOf(roMessages)
        .filter(([, text]) => text.includes("{brand}"))
        .map(([path]) => path);

      expect(takingBrand).toHaveLength(16);
      for (const key of takingBrand) {
        const sentence = (
          translate as unknown as {
            markup: (key: string, values: Record<string, unknown>) => string;
          }
        ).markup(key, {
          brand: translate("brand"),
          reference: "REF",
          link: "LINK",
          notice: textOf,
          strong: textOf,
        });

        expect(sentence, key).toContain(OTHERS_NAME);
        expect(sentence, key).not.toMatch(THE_WORD);
      }
    });

    it("gives every string of every resolver of the application's copy no `Lemnaria` outside the mail copy", async () => {
      const messages = await catalogueFor(locale);
      const translate = createTranslator({ locale, messages });
      const resolvers = Object.entries(contentModule).filter(
        ([name, value]) =>
          /^resolve[A-Za-z]+Copy$/.test(name) &&
          typeof value === "function" &&
          name !== "resolveAccountMailCopy",
      ) as readonly [string, (translate: unknown) => unknown][];

      const sayingIt = [
        ...resolvers.map(
          ([name, resolver]) => [name, resolver(translate)] as const,
        ),
        ["resolveContent", contentModule.resolveContent(translate)] as const,
      ].flatMap(([name, copy]) =>
        leavesOf(copy)
          .filter(([, text]) => THE_WORD.test(text))
          .map(([path]) => `${name}.${path}`),
      );
      // `resolveContent` also resolves the shop's lead notice, which is composed on the mail path (W2b), not rendered.
      const onARequestPath = sayingIt.filter(
        (path) => !path.startsWith("resolveContent.leadNotice."),
      );

      expect(resolvers.length).toBeGreaterThan(25);
      expect(onARequestPath).toEqual([]);
    });
  });

  it.each(LOCALES)(
    "reads the name in the three function-valued sentences the resolvers hand out, in %s, with a name the reader would have taken for syntax",
    async (locale) => {
      useOrganizationDirectory(
        new FakeOrganizationDirectory({
          organizations: [
            { ...LEMNARIA, displayName: "Lemnaria" },
            { ...ACME, displayName: "Acme's {kitchens} <b>" },
          ],
          domains: [{ host: ACME_HOST, organizationId: ACME.id }],
        }),
      );
      const messages = await catalogueFor(locale);
      const translate = createTranslator({ locale, messages });
      const keepText = textOf;

      const sentences = [
        contentModule
          .resolveContent(translate)
          .submissionResult.whatsappMessageToShop({
            reference: "R",
            link: "L",
          }),
        textOf(
          contentModule.resolveAccountRegisterCopy(translate).legal(keepText),
        ),
        textOf(
          contentModule
            .resolveAccountKitchensCopy(translate)
            .remove.hideBody(keepText),
        ),
      ];

      for (const sentence of sentences) {
        expect(sentence).toContain("Acme's {kitchens} <b>");
        expect(sentence).not.toMatch(THE_WORD);
      }
    },
  );
});
