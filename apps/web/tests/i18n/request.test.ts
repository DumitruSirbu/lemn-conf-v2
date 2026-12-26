import { readFileSync } from "node:fs";

import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import { createTranslator, useTranslations } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { shopCatalogueOf } from "../support/catalogues";

import { createI18nRequestConfig } from "../../src/i18n/request";
import { pseudoLocalizeMessage } from "../../src/i18n/pseudo-locale";
import { routing } from "../../src/i18n/routing";
import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { LEMNARIA } from "../lib/server/organization/directory-for-tests";
import { useOrganizationDirectory } from "../support/request-world";

const getRootLocale = vi.hoisted(() => vi.fn());
const connection = vi.hoisted(() => vi.fn(() => Promise.resolve()));
const translationStore = vi.hoisted(() => ({
  readNewestVersionId: vi.fn(),
  readTexts: vi.fn(),
  readReviews: vi.fn(),
}));

vi.mock("next/root-params", () => ({ locale: getRootLocale }));
// `connection()` throws outside a request (`next/dist/server/request/connection.js:101`), which is what a unit test is.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection,
}));
vi.mock("@/lib/server/translations/translation-stores", () => ({
  getTranslationStore: () => translationStore,
}));

const translator = createTranslator({ locale: "ro", messages: roMessages });

/**
 * Organization 2 as the database holds it (migration `0036` names it "Lemnaria"; the test world's own fixture is only its
 * slug). `brand` is the name of the request's organization (M23 W2 D8), so these tests, which read Lemnaria's catalogue
 * word for word, are asked as Lemnaria is.
 */
function serveAsLemnariaIsSeeded(): void {
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [{ ...LEMNARIA, displayName: "Lemnaria" }],
      domains: [],
    }),
  );
}

// This function is intentionally never called: `tsc` checks both assertions, and the
// `@ts-expect-error` becomes an error itself if next-intl stops requiring the ICU arguments.
function assertTypedIcuArguments(): void {
  translator("configure.step", { step: 2, totalSteps: 4 });
  translator("priceBreakdown.wholeKitchenCategories.accessory");
  // @ts-expect-error configure.step requires both ICU number arguments.
  translator("configure.step");
}
void assertTypedIcuArguments;

// This function is intentionally never called: it checks the application-wide declaration used by
// component APIs, rather than relying only on createTranslator's locally inferred message type.
function assertGeneratedApplicationKeys(): void {
  const translate = useTranslations("webglUnavailable");
  translate("titleMobile");
  // @ts-expect-error the generated Romanian declaration must reject an unknown namespace leaf.
  translate("noSuchKey");
}
void assertGeneratedApplicationKeys;

describe("i18n routing", () => {
  it("declares only the two supported locales with an always-on prefix", () => {
    expect(routing.locales).toEqual(["ro", "ru"]);
    expect(routing.defaultLocale).toBe("ro");
    expect(routing.localePrefix).toBe("always");
    expect(routing.localeCookie).toEqual({
      name: "NEXT_LOCALE",
      sameSite: "lax",
    });
  });
});

describe("generated message declaration", () => {
  it("is byte-for-byte structurally fresh against the Romanian source catalogue", () => {
    const declaration = readFileSync(
      new URL("../../src/messages/ro.d.json.ts", import.meta.url),
      "utf8",
    );
    const prefix = "declare const messages: ";
    const suffix = ";\nexport default messages;";
    const generatedStart = declaration.indexOf(prefix);
    expect(generatedStart).toBeGreaterThanOrEqual(0);
    expect(declaration.endsWith(suffix)).toBe(true);

    const generatedMessages: unknown = JSON.parse(
      declaration.slice(generatedStart + prefix.length, -suffix.length),
    );
    expect(generatedMessages).toEqual(roMessages);
  });
});

describe("request-scoped messages", () => {
  beforeEach(() => {
    getRootLocale.mockReset();
    getRootLocale.mockResolvedValue("ro");
    serveAsLemnariaIsSeeded();
  });

  it("loads the root locale when no explicit server override exists", async () => {
    const config = await createI18nRequestConfig(undefined);

    expect(config.locale).toBe("ro");
    expect(config.messages).toEqual(shopCatalogueOf(roMessages));
    expect(getRootLocale).toHaveBeenCalledOnce();
  });

  it("prefers a validated explicit locale without consulting root params", async () => {
    const config = await createI18nRequestConfig("ru");

    expect(config.locale).toBe("ru");
    expect(config.messages).toEqual(shopCatalogueOf(ruMessages));
    expect(getRootLocale).not.toHaveBeenCalled();
  });

  it("rejects an unsupported explicit locale instead of silently serving Romanian", async () => {
    await expect(createI18nRequestConfig("en")).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
    expect(getRootLocale).not.toHaveBeenCalled();
  });

  it("rejects an unsupported root locale instead of silently serving Romanian", async () => {
    getRootLocale.mockResolvedValue("en");

    await expect(createI18nRequestConfig(undefined)).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
  });

  it("rejects a missing root locale rather than inventing a locale", async () => {
    getRootLocale.mockResolvedValue(undefined);

    await expect(createI18nRequestConfig(undefined)).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
  });
});

describe("the request config over the published texts (M14 W3)", () => {
  const PUBLISHED = `${roMessages.brand} (published)`;
  let versionNumber = 100;

  function publishOverRomanianBrand(): void {
    versionNumber += 1;
    translationStore.readNewestVersionId.mockResolvedValue({
      versionId: `translationVersion${String(versionNumber)}`,
      sequenceNumber: versionNumber,
    });
    translationStore.readTexts.mockResolvedValue({
      kind: "found",
      texts: { ro: { brand: { text: PUBLISHED, base: roMessages.brand } } },
    });
  }

  beforeEach(() => {
    getRootLocale.mockReset();
    getRootLocale.mockResolvedValue("ro");
    serveAsLemnariaIsSeeded();
    connection.mockClear();
    translationStore.readNewestVersionId.mockReset();
    translationStore.readTexts.mockReset();
    translationStore.readReviews.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("opts the request out of prerendering before it reads anything, in file-only mode too", async () => {
    await createI18nRequestConfig("ro");

    expect(connection).toHaveBeenCalledOnce();
    expect(translationStore.readNewestVersionId).not.toHaveBeenCalled();
  });

  it("calls connection() before the store is asked for the newest version", async () => {
    vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", undefined);
    publishOverRomanianBrand();

    await createI18nRequestConfig("ro");

    const [connectionOrder] = connection.mock.invocationCallOrder;
    const [storeOrder = Number.NEGATIVE_INFINITY] =
      translationStore.readNewestVersionId.mock.invocationCallOrder;
    expect(connectionOrder).toBeLessThan(storeOrder);
  });

  it("serves an applying published text, and the file text of every other leaf", async () => {
    vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", undefined);
    publishOverRomanianBrand();

    const config = await createI18nRequestConfig("ro");
    const messages = config.messages as typeof roMessages;

    expect(messages.brand).toBe(PUBLISHED);
    expect(messages.meta).toEqual(roMessages.meta);
  });

  it("makes the length-stress catalogue from the merged text, not from the file's", async () => {
    vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", undefined);
    vi.stubEnv("LEMNARIA_ENABLE_PSEUDO_LOCALE", "1");
    publishOverRomanianBrand();

    const config = await createI18nRequestConfig("ro");
    const messages = config.messages as typeof roMessages;

    expect(messages.brand).toBe(pseudoLocalizeMessage(PUBLISHED));
    expect(messages.brand).not.toBe(pseudoLocalizeMessage(roMessages.brand));
  });

  it("never asks the store in file-only mode, and serves the files themselves", async () => {
    vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "1");
    publishOverRomanianBrand();

    const config = await createI18nRequestConfig("ro");

    expect(config.messages).toEqual(shopCatalogueOf(roMessages));
    expect(translationStore.readNewestVersionId).not.toHaveBeenCalled();
  });
});
