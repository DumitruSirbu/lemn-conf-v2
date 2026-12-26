import {
  FakeOrganizationDirectory,
  OrganizationDirectoryError,
  type OrganizationDirectory,
} from "@lemnaria/persistence";
import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { shopCatalogueOf } from "../support/catalogues";

import { resolveContent } from "../../src/i18n/content";
import { createI18nRequestConfig } from "../../src/i18n/request";
import {
  PSEUDO_LOCALE_CLOSING_MARK,
  PSEUDO_LOCALE_FLAG,
  PSEUDO_LOCALE_OPENING_MARK,
} from "../../src/i18n/pseudo-locale";
import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { PLATFORM_NAME } from "../../src/signup/platform-name";
import { OrganizationSuspendedError } from "../../src/lib/server/organization/request-organization";
import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
  LEMNARIA,
  SUSPENDED_HOST,
  SUSPENDED,
} from "../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";

// M23 W2 S6, adversarial, on the request config (`i18n/request.ts`). What `request-brand.test.ts` lacks: every outage
// failure kind and every non-outage one, an outage that does not poison the request after it, organization 2 with a
// changed display name, the pseudo-locale transform on a name that was written for the reader (`'{`), and the two
// languages for each of them.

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

const LEMNARIA_AS_SEEDED = { ...LEMNARIA, displayName: "Lemnaria" };
const LOCALES = ["ro", "ru"] as const;
const FILES = { ro: roMessages, ru: ruMessages };

function worldOf(
  names: Partial<Record<"lemnaria" | "acme" | "beta", string>>,
): OrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [
      { ...LEMNARIA_AS_SEEDED, displayName: names.lemnaria ?? "Lemnaria" },
      { ...ACME, displayName: names.acme ?? "Acme" },
      { ...BETA, displayName: names.beta ?? "Beta" },
      SUSPENDED,
    ],
    domains: [
      { host: ACME_HOST, organizationId: ACME.id },
      { host: BETA_HOST, organizationId: BETA.id },
      { host: SUSPENDED_HOST, organizationId: SUSPENDED.id },
    ],
  });
}

function directoryThatFailsWith(
  failure: ConstructorParameters<typeof OrganizationDirectoryError>[0],
): OrganizationDirectory {
  return {
    resolveHost: () => Promise.reject(new OrganizationDirectoryError(failure)),
  } as unknown as OrganizationDirectory;
}

async function configOf(locale: "ro" | "ru") {
  const config = await createI18nRequestConfig(locale);
  return config.messages as typeof roMessages;
}

describe("the request config's brand, asked of every kind of directory answer", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "");
    consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    useOrganizationDirectory(worldOf({}));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    consoleError.mockRestore();
  });

  describe.each(LOCALES)("in %s", (locale) => {
    it.each(["database", "unavailable", "misconfigured"] as const)(
      "falls back to the files' own catalogue under the platform's name for `brand`, never `Lemnaria`, on an outage of kind `%s`, whatever host asked (Q-S6-1)",
      async (failure) => {
        useOrganizationDirectory(directoryThatFailsWith(failure));
        serveRequestsFrom(ACME_HOST);

        const messages = await configOf(locale);

        expect(messages).toEqual({
          ...shopCatalogueOf(FILES[locale]),
          brand: PLATFORM_NAME,
        });
        expect(messages.brand).not.toBe("Lemnaria");
      },
    );

    it("ends the request for a row the directory cannot read (`unexpected-answer`), so no name and no `Lemnaria` is shown for it", async () => {
      useOrganizationDirectory(directoryThatFailsWith("unexpected-answer"));
      serveRequestsFrom(ACME_HOST);

      await expect(configOf(locale)).rejects.toBeInstanceOf(
        OrganizationDirectoryError,
      );
    });

    it("ends the request for a suspended organization's host, never serving the files' brand or the fallback's", async () => {
      serveRequestsFrom(SUSPENDED_HOST);

      await expect(configOf(locale)).rejects.toBeInstanceOf(
        OrganizationSuspendedError,
      );
    });

    it("does not carry an outage over to the next request: the organization's name is back when the directory is", async () => {
      serveRequestsFrom(ACME_HOST);
      useOrganizationDirectory(directoryThatFailsWith("database"));
      const during = await configOf(locale);
      useOrganizationDirectory(worldOf({}));

      const after = await configOf(locale);

      expect([during.brand, after.brand]).toEqual([PLATFORM_NAME, "Acme"]);
    });

    it("answers two organizations one after the other each their own name, and the first again after the second", async () => {
      const brands: string[] = [];
      for (const host of [ACME_HOST, BETA_HOST, ACME_HOST]) {
        serveRequestsFrom(host);
        brands.push((await configOf(locale)).brand);
      }

      expect(brands).toEqual(["Acme", "Beta", "Acme"]);
    });

    it("says what the directory says of organization 2 itself: Lemnaria's words change with its display name, and come back with it", async () => {
      const sentenceOf = async () => {
        const messages = await configOf(locale);
        const translate = createTranslator({ locale, messages });
        return resolveContent(translate).submissionResult.whatsappMessageToShop(
          { reference: "R", link: "L" },
        );
      };
      const asSeeded = await sentenceOf();

      useOrganizationDirectory(worldOf({ lemnaria: "Lemnaria Mobila" }));
      const renamed = await sentenceOf();
      useOrganizationDirectory(worldOf({}));
      const restored = await sentenceOf();

      expect(renamed).toBe(asSeeded.replace("Lemnaria", "Lemnaria Mobila"));
      expect(restored).toBe(asSeeded);
    });

    it("serves an organization whose name is a quote before a brace as that name in the sentence and in the title", async () => {
      useOrganizationDirectory(worldOf({ acme: "Acme's {kitchens}" }));
      serveRequestsFrom(ACME_HOST);

      const messages = await configOf(locale);
      const translate = createTranslator({ locale, messages });

      expect(translate("brand")).toBe("Acme's {kitchens}");
      expect(translate("meta.title", { brand: translate("brand") })).toContain(
        "Acme's {kitchens}",
      );
    });
  });
});

describe("the pseudo-locale transform on a name written for the message reader", () => {
  const ACCENTED_LOOKALIKES = "äçéïñöšüÿÄÇÉÏÑÖŠÜŸ";
  const ASCII_ORIGINALS = "aceinosuyACEINOSUY";

  beforeEach(() => {
    vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "");
    vi.stubEnv(PSEUDO_LOCALE_FLAG, "1");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  /** What the customer's words were before the transform: marks, padding and look-alike letters taken back out. */
  function untransformed(shown: string): string {
    const unmarked = shown
      .replace(PSEUDO_LOCALE_OPENING_MARK, "")
      .replace(PSEUDO_LOCALE_CLOSING_MARK, "")
      .replaceAll("·", "");
    return Array.from(unmarked, (letter) => {
      const at = ACCENTED_LOOKALIKES.indexOf(letter);
      return ASCII_ORIGINALS[at] ?? letter;
    }).join("");
  }

  it.each(["Acme", "Beta kitchens", "Я рада", "It's"])(
    "stresses the name %j like any other text: marks around it, its letters accented, nothing else changed",
    async (name) => {
      useOrganizationDirectory(worldOf({ acme: name }));
      serveRequestsFrom(ACME_HOST);
      const errors: unknown[] = [];

      const messages = await configOf("ro");
      const shown = createTranslator({
        locale: "ro",
        messages,
        onError: (error) => errors.push(error),
      })("brand");

      expect(errors).toEqual([]);
      expect(shown.startsWith(PSEUDO_LOCALE_OPENING_MARK)).toBe(true);
      expect(shown.endsWith(PSEUDO_LOCALE_CLOSING_MARK)).toBe(true);
      expect(untransformed(shown)).toBe(name);
    },
  );

  // A name with a letter before its first brace is a known limit of this development-only transform (backlog 414).
  it.each(["<b>x</b>", "#1 {n, plural, other {#}}"])(
    "keeps the name %j readable when the transform runs over it: the dev-only flag must not turn a name into an argument or a message error",
    async (name) => {
      useOrganizationDirectory(worldOf({ acme: name }));
      serveRequestsFrom(ACME_HOST);
      const errors: unknown[] = [];

      const messages = await configOf("ro");
      const shown = createTranslator({
        locale: "ro",
        messages,
        onError: (error) => errors.push(error),
      })("brand");

      expect(errors).toEqual([]);
      expect(untransformed(shown)).toBe(name);
    },
  );
});
