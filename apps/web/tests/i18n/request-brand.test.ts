import {
  FakeOrganizationDirectory,
  OrganizationDirectoryError,
  type OrganizationDirectory,
} from "@lemnaria/persistence";
import { createTranslator } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { shopCatalogueOf } from "../support/catalogues";

import {
  resolveAccountKitchensCopy,
  resolveAccountRegisterCopy,
  resolveContent,
} from "../../src/i18n/content";
import { createI18nRequestConfig } from "../../src/i18n/request";
import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { PLATFORM_NAME } from "../../src/signup/platform-name";
import {
  ACME,
  ACME_HOST,
  LEMNARIA,
} from "../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";

// M23 W2 S6 (D8): the request config's `brand` is the name of the organization the request's host names, Lemnaria's own
// for Lemnaria, and the platform's (`PLATFORM_NAME`) for a request whose organization could not be told, an outage of the
// directory (owner's answer to Q14 and Q-S6-1, 2026-12-26): nothing else of the files' text changes.

const translationStore = vi.hoisted(() => ({
  texts: {} as unknown,
  versionNumber: 700,
}));

vi.mock("next/root-params", () => ({ locale: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));
vi.mock("@/lib/server/translations/translation-stores", () => ({
  getTranslationStore: () => ({
    readNewestVersionId: () =>
      Promise.resolve({
        versionId: `translationVersion${String(translationStore.versionNumber)}`,
        sequenceNumber: translationStore.versionNumber,
      }),
    readTexts: () =>
      Promise.resolve({ kind: "found", texts: translationStore.texts }),
  }),
}));
vi.mock("@/lib/server/translations/translation-created-rows", () => ({
  readActiveCreatedRows: () =>
    Promise.resolve({ bookVersionId: "book", rows: [] }),
}));

/** What organization 2 is in the database (migration `0036`): the test world's own `lemnaria` is only its slug. */
const LEMNARIA_AS_SEEDED = { ...LEMNARIA, displayName: "Lemnaria" };

function worldWhereLemnariaIsTheFallback(): void {
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [LEMNARIA_AS_SEEDED, ACME],
      domains: [{ host: ACME_HOST, organizationId: ACME.id }],
    }),
  );
}

function publish(texts: unknown): void {
  translationStore.versionNumber += 1;
  translationStore.texts = texts;
}

/** A tag renderer that keeps the words and drops the tag. */
const keepText = (chunks: ReactNode) => chunks;

/** The words of a rendered sentence: a plain string, or the pieces a tagged one is made of. */
function textOf(sentence: ReactNode): string {
  return typeof sentence === "string"
    ? sentence
    : (sentence as readonly string[]).join("");
}

async function messagesOf(locale: "ro" | "ru") {
  const config = await createI18nRequestConfig(locale);
  return config.messages as typeof roMessages;
}

describe("the request config's brand", () => {
  beforeEach(() => {
    vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "");
    translationStore.texts = {};
    worldWhereLemnariaIsTheFallback();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is Lemnaria's own, word for word, with no host source", async () => {
    const messages = await messagesOf("ro");

    expect(messages.brand).toBe("Lemnaria");
    expect(messages).toEqual(shopCatalogueOf(roMessages));
  });

  it.each([
    ["ro", roMessages],
    ["ru", ruMessages],
  ] as const)(
    "is the name of the organization the host names, in %s, and nothing of Lemnaria's is left in the three keys",
    async (locale, files) => {
      serveRequestsFrom(ACME_HOST);

      const messages = await messagesOf(locale);

      expect(messages.brand).toBe(ACME.displayName);
      const translate = createTranslator({ locale, messages });
      const sentences = [
        resolveContent(translate).submissionResult.whatsappMessageToShop({
          reference: "R",
          link: "L",
        }),
        resolveAccountKitchensCopy(translate).remove.hideBody(keepText),
        resolveAccountRegisterCopy(translate).legal(keepText),
      ].map(textOf);
      for (const sentence of sentences) {
        expect(sentence).toContain(ACME.displayName);
        expect(sentence).not.toContain("Lemnaria");
      }
      expect(messages.meta).toEqual(files.meta);
    },
  );

  it("is a published override of `brand` and not the name, for Lemnaria", async () => {
    publish({ ro: { brand: { text: "Lemnaria Plus", base: "Lemnaria" } } });

    const messages = await messagesOf("ro");

    expect(messages.brand).toBe("Lemnaria Plus");
  });

  it("is a published override of `brand`, which the panel writes over the files' text, for another organization", async () => {
    serveRequestsFrom(ACME_HOST);
    publish({ ro: { brand: { text: "Acme Plus", base: "Lemnaria" } } });

    const messages = await messagesOf("ro");

    expect(messages.brand).toBe("Acme Plus");
  });

  it("is the platform's name and the files' text for all else, for a request whose organization the directory could not tell", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    useOrganizationDirectory({
      resolveHost: () =>
        Promise.reject(new OrganizationDirectoryError("database")),
    } as unknown as OrganizationDirectory);
    serveRequestsFrom(ACME_HOST);

    const messages = await messagesOf("ro");

    expect(messages.brand).toBe(PLATFORM_NAME);
    expect(messages).toEqual({
      ...shopCatalogueOf(roMessages),
      brand: PLATFORM_NAME,
    });
    consoleError.mockRestore();
  });

  it("renders the new file text, with the name, for a stale override of `accountRegister.legal`", async () => {
    serveRequestsFrom(ACME_HOST);
    const textBeforeBrand = roMessages.accountRegister.legal.replace(
      "{brand}",
      "Lemnaria",
    );
    publish({
      ro: {
        "accountRegister.legal": {
          text: `${textBeforeBrand} Mai mult.`,
          base: textBeforeBrand,
        },
      },
    });

    const messages = await messagesOf("ro");

    expect(messages.accountRegister.legal).toBe(
      roMessages.accountRegister.legal,
    );
    expect(
      createTranslator({ locale: "ro", messages }).markup(
        "accountRegister.legal",
        { brand: "Acme", notice: (chunks) => chunks },
      ),
    ).not.toContain("Mai mult");
  });
});
