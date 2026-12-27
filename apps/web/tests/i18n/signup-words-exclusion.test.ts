import {
  FakeOrganizationDirectory,
  OrganizationDirectoryError,
  type OrganizationDirectory,
} from "@lemnaria/persistence";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import LocaleLayout from "../../src/app/[locale]/layout";
import { resolveContent } from "../../src/i18n/content";
import { pseudoLocalizeCatalogue } from "../../src/i18n/pseudo-locale";
import { createI18nRequestConfig } from "../../src/i18n/request";
import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { PLATFORM_NAME } from "../../src/signup/platform-name";
import { SIGN_UP_NAMESPACE } from "../../src/translations/text-admission";
import {
  ACME,
  ACME_HOST,
  LEMNARIA,
} from "../lib/server/organization/directory-for-tests";
import {
  catalogueLeaves,
  shopCatalogueOf,
  SIGN_UP_NAMESPACE_NAME,
  type Catalogue,
  type CatalogueLocale,
} from "../support/catalogues";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";

// M23 W5-S4a, SU-11: the sign-up words are in the files and in no catalogue a request on a shop's host is handed. The
// request config is what the root layout's provider falls back to when it is given no `messages`, so what the config
// returns is what a rendered page's provider carries.

const getTranslations = vi.hoisted(() => vi.fn());

vi.mock("next-intl/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-intl/server")>()),
  getTranslations,
}));
vi.mock("next/root-params", () => ({ locale: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));

const translationStore = vi.hoisted(() => ({
  texts: {} as unknown,
  versionNumber: 900,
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

const LOCALES: readonly (readonly [CatalogueLocale, Catalogue])[] = [
  ["ro", roMessages],
  ["ru", ruMessages as Catalogue],
];

const LEMNARIA_AS_SEEDED = { ...LEMNARIA, displayName: "Lemnaria" };
const OVERRIDE_MARKER = "OVERRIDE-MARKER-9f3a";

function useShopWorld(): void {
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [LEMNARIA_AS_SEEDED, ACME],
      domains: [{ host: ACME_HOST, organizationId: ACME.id }],
    }),
  );
}

function useUnreachableDirectory(): void {
  useOrganizationDirectory({
    resolveHost: () =>
      Promise.reject(new OrganizationDirectoryError("database")),
  } as unknown as OrganizationDirectory);
}

async function catalogueOfRequest(
  locale: CatalogueLocale,
): Promise<Readonly<Record<string, unknown>>> {
  const config = await createI18nRequestConfig(locale);
  return config.messages as Readonly<Record<string, unknown>>;
}

/** Every other name and value, in the files' own order; `brand` is the organization's name for a request that has one. */
function withoutBrand(messages: Readonly<Record<string, unknown>>) {
  return Object.entries(messages).filter(([name]) => name !== "brand");
}

/** The sentences of the namespace that no other leaf of the catalogue says as well, so finding one proves the words. */
function sentencesOnlyTheSignUpNamespaceSays(
  catalogue: Catalogue,
): readonly string[] {
  const elsewhere = new Set(
    catalogueLeaves(shopCatalogueOf(catalogue)).map(([, text]) => text),
  );
  return catalogueLeaves(catalogue)
    .filter(([key]) => key.startsWith(`${SIGN_UP_NAMESPACE_NAME}.`))
    .map(([, text]) => text)
    .filter((text) => !elsewhere.has(text));
}

beforeEach(() => {
  vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "");
  translationStore.texts = {};
  translationStore.versionNumber += 1;
  useShopWorld();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the namespace", () => {
  it("is named once, `signUp`, and both files hold it with the same keys", () => {
    expect(SIGN_UP_NAMESPACE).toBe(SIGN_UP_NAMESPACE_NAME);
    const keysOf = (messages: Catalogue) =>
      catalogueLeaves(messages)
        .map(([key]) => key)
        .filter((key) => key.startsWith(`${SIGN_UP_NAMESPACE}.`));

    expect(keysOf(roMessages)).toHaveLength(53);
    expect(keysOf(ruMessages as Catalogue)).toEqual(keysOf(roMessages));
  });

  it.each(LOCALES)(
    "has sentences of its own in %s, so the searches below look for something that is there",
    (_locale, catalogue) => {
      expect(
        sentencesOnlyTheSignUpNamespaceSays(catalogue).length,
      ).toBeGreaterThan(30);
    },
  );
});

describe.each(LOCALES)(
  "the catalogue a shop's request is handed in %s",
  (locale, files) => {
    it("is the whole file less the sign-up namespace, with Lemnaria's own request as it is", async () => {
      const messages = await catalogueOfRequest(locale);

      expect(messages).toEqual(shopCatalogueOf(files));
      expect(Object.keys(messages)).toEqual(
        Object.keys(files).filter((name) => name !== SIGN_UP_NAMESPACE_NAME),
      );
      expect(SIGN_UP_NAMESPACE_NAME in messages).toBe(false);
    });

    it("is the same for another organization's host, whose name is the only leaf that differs", async () => {
      serveRequestsFrom(ACME_HOST);

      const messages = await catalogueOfRequest(locale);

      expect(SIGN_UP_NAMESPACE_NAME in messages).toBe(false);
      expect(withoutBrand(messages)).toEqual(
        withoutBrand(shopCatalogueOf(files)),
      );
      expect(messages.brand).toBe(ACME.displayName);
    });

    it("is the files alone, under the platform's own name for `brand`, when the directory cannot answer", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      useUnreachableDirectory();
      serveRequestsFrom(ACME_HOST);

      const messages = await catalogueOfRequest(locale);

      expect(messages).toEqual({
        ...shopCatalogueOf(files),
        brand: PLATFORM_NAME,
      });
      expect(SIGN_UP_NAMESPACE_NAME in messages).toBe(false);
      consoleError.mockRestore();
    });

    it("is the same in the files-only mode that skips the overlay", async () => {
      vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "1");

      expect(await catalogueOfRequest(locale)).toEqual(shopCatalogueOf(files));
    });

    it("is the length-stress catalogue of the same less the namespace, under the pseudo-locale", async () => {
      vi.stubEnv("LEMNARIA_ENABLE_PSEUDO_LOCALE", "1");

      const messages = await catalogueOfRequest(locale);

      expect(SIGN_UP_NAMESPACE_NAME in messages).toBe(false);
      expect(messages).toEqual(pseudoLocalizeCatalogue(shopCatalogueOf(files)));
    });

    it("holds none of the namespace's own sentences, in any of those ways", async () => {
      const sentences = sentencesOnlyTheSignUpNamespaceSays(files);
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const served: unknown[] = [await catalogueOfRequest(locale)];
      serveRequestsFrom(ACME_HOST);
      served.push(await catalogueOfRequest(locale));
      useUnreachableDirectory();
      served.push(await catalogueOfRequest(locale));
      consoleError.mockRestore();

      for (const catalogue of served) {
        const text = JSON.stringify(catalogue);
        expect(
          sentences.filter((sentence) =>
            text.includes(JSON.stringify(sentence)),
          ),
        ).toEqual([]);
      }
    });

    it("does not carry a published override stored for a sign-up key, though the merge reads every file leaf", async () => {
      const key = "notFound.body";
      const base = files.signUp.notFound.body;
      translationStore.texts = {
        [locale]: {
          [`${SIGN_UP_NAMESPACE_NAME}.${key}`]: {
            text: `${base} ${OVERRIDE_MARKER}`,
            base,
          },
        },
      };

      const messages = await catalogueOfRequest(locale);

      expect(JSON.stringify(messages)).not.toContain(OVERRIDE_MARKER);
      expect(SIGN_UP_NAMESPACE_NAME in messages).toBe(false);
    });

    it("leaves the shared file object as it was: the sign-up words are still in it for the sign-up host", async () => {
      await catalogueOfRequest(locale);

      expect(SIGN_UP_NAMESPACE_NAME in files).toBe(true);
      expect(Object.keys(files).at(-1)).toBe(SIGN_UP_NAMESPACE_NAME);
    });

    it("is a catalogue every resolver of the shop's copy can be made from without asking for a missing message", async () => {
      const failures: unknown[] = [];
      const messages = (await catalogueOfRequest(locale)) as Catalogue;
      const translate = createTranslator({
        locale,
        messages,
        onError: (failure) => failures.push(failure),
      });

      resolveContent(translate);

      expect(failures).toEqual([]);
    });
  },
);

describe("the root layout's provider", () => {
  it.each(LOCALES)(
    "is given no messages of its own in %s, so it carries what the request config returns",
    async (locale, files) => {
      getTranslations.mockResolvedValue(
        createTranslator({ locale, messages: files }),
      );

      const layout = await LocaleLayout({
        children: "child",
        params: Promise.resolve({ locale }),
      });

      const provider = providerOf(layout);
      expect(provider.props).not.toHaveProperty("messages");
    },
  );
});

interface ElementLike {
  readonly type: unknown;
  readonly props: Readonly<Record<string, unknown>>;
}

function providerOf(root: unknown): ElementLike {
  const found = walk(root);
  if (found === undefined) throw new Error("no NextIntlClientProvider found");
  return found;
}

function walk(node: unknown): ElementLike | undefined {
  if (typeof node !== "object" || node === null) return undefined;
  const element = node as ElementLike;
  if (element.type === NextIntlClientProvider) return element;
  const children = (element.props as { children?: unknown } | undefined)
    ?.children;
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    const inner = walk(child);
    if (inner !== undefined) return inner;
  }
  return undefined;
}
