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
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));

import {
  loadEffectiveMessages,
  loadEffectiveMessagesForRequest,
  withOrganizationBrand,
  type DeployedMessages,
} from "@/lib/server/translations/effective-messages";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

// M23 W2 S6 (D8): `brand` names the organization of the request, whatever its name holds (W2-8), and it is the one message
// that does so: a published override of `brand` still wins, the files' own object is never changed, and the path mail and
// jobs read is not the request's.

const LEMNARIA = "Lemnaria";
const FILES = { ro: roMessages, ru: ruMessages as DeployedMessages };
const LOCALES = ["ro", "ru"] as const;

/** Names a customer's organization could plausibly hold and the ones that break a naive message: the plan's §9 list. */
const NAMES_THE_PLAN_TRIES: readonly string[] = [
  "Acme",
  "A{b}c",
  "It's",
  "<b>x</b>",
  "#1 {n, plural, other {#}}",
  "Я".repeat(120),
];

/** Characters that mean something to the message reader, among ordinary ones. */
const SYNTAX_HEAVY_ALPHABET = [
  "'",
  "'",
  "{",
  "}",
  "<",
  ">",
  "#",
  "|",
  "/",
  ",",
  " ",
  "a",
  "B",
  "é",
  "я",
];

const SYNTAX_HEAVY_NAME = fc
  .array(fc.constantFrom(...SYNTAX_HEAVY_ALPHABET), {
    minLength: 1,
    maxLength: 120,
  })
  .map((characters) => characters.join(""));

const ANY_NAME = fc.oneof(
  SYNTAX_HEAVY_NAME,
  fc.string({ unit: "binary", minLength: 1, maxLength: 120 }),
);

function brandRead(messages: DeployedMessages, locale: "ro" | "ru"): string {
  return createTranslator({ locale, messages })("brand");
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

describe("withOrganizationBrand", () => {
  describe.each(LOCALES)("in %s", (locale) => {
    it.each(NAMES_THE_PLAN_TRIES)(
      'makes `translate("brand")` return %j exactly',
      (name) => {
        expect(brandRead(branded(locale, name), locale)).toBe(name);
      },
    );

    propertyTest.prop([ANY_NAME], { numRuns: 1_000 })(
      'makes `translate("brand")` return any name of 1 to 120 characters exactly, parsed as nothing',
      (name) => {
        expect(brandRead(branded(locale, name), locale)).toBe(name);
      },
    );

    propertyTest.prop([ANY_NAME], { numRuns: 500 })(
      "hands any name to a message that takes `{brand}` as the argument, whole",
      (name) => {
        const translate = createTranslator({
          locale,
          messages: branded(locale, name),
        });

        expect(
          translate("meta.title", { brand: translate("brand") }),
        ).toContain(name);
      },
    );

    it("leaves the files' own catalogue as the very object it was for the file's own name", () => {
      expect(branded(locale, LEMNARIA)).toBe(FILES[locale]);
    });

    it("changes the `brand` of a copy and nothing in the files", () => {
      const filesBrand = FILES[locale].brand;

      const result = branded(locale, "Acme");

      expect(result).not.toBe(FILES[locale]);
      expect(result.brand).toBe("Acme");
      expect({ ...result, brand: filesBrand }).toEqual(FILES[locale]);
      expect(FILES[locale].brand).toBe(filesBrand);
    });

    it("keeps a published override of `brand`, whoever's name is asked for", () => {
      const overridden = {
        ...FILES[locale],
        brand: "Published brand" as string,
      } as DeployedMessages;

      expect(branded(locale, "Acme", overridden)).toBe(overridden);
    });
  });
});

describe("the three keys that take `{brand}`", () => {
  const THREE_KEYS = [
    "submissionResult.whatsappMessageToShop",
    "accountKitchens.hideBody",
    "accountRegister.legal",
  ] as const;

  /**
   * SHA-256 of each sentence as `HEAD` rendered it with the word written into the file (tags dropped, `{reference}` and
   * `{link}` filled with `REFERENCE` and `LINK`), read off the files before this slice and not off the code under test.
   * The golden manifest holds only the Romanian message to the shop; these pin the other five.
   */
  const SENTENCES_BEFORE_THE_BRAND_ARGUMENT = {
    ro: {
      "submissionResult.whatsappMessageToShop":
        "d53bfd6444363e2be42338fa1c4294bc33f1d4776c402b3c25a7e583f9b1fdb3",
      "accountKitchens.hideBody":
        "45e9eeee54cbde11c702cc4ba03ee5ea4656efe03091568e16d2e81ab67b3781",
      "accountRegister.legal":
        "693a03b4b96c8d144e385a866c4efe99ae99e8337a8a1fd456bbb3c750114348",
    },
    ru: {
      "submissionResult.whatsappMessageToShop":
        "f017a3ca0ffe40bd31180770ee79bc1b60bcfc3d47f2a4ab8a8bcd2a001f6da4",
      "accountKitchens.hideBody":
        "7d19cd52f5b5565d92e2215917b554bea34db8d0bab7feed758faefecc0ea9ce",
      "accountRegister.legal":
        "41aebc156c9fa7587df4de3dfda2381633f04c8cfeb0eb1088acb94f91e053e1",
    },
  } as const;

  function textOf(
    locale: "ro" | "ru",
    key: (typeof THREE_KEYS)[number],
    name: string,
  ): string {
    const translate = createTranslator({
      locale,
      messages: branded(locale, name),
    });
    const values = { brand: translate("brand") };
    return translate.markup(key, {
      ...values,
      reference: "REFERENCE",
      link: "LINK",
      notice: (chunks) => chunks,
      strong: (chunks) => chunks,
    });
  }

  describe.each(LOCALES)("in %s", (locale) => {
    it.each(
      NAMES_THE_PLAN_TRIES.flatMap((name) =>
        THREE_KEYS.map((key) => [key, name] as const),
      ),
    )("%s names %j and no other organization", (key, name) => {
      const text = textOf(locale, key, name);

      expect(text).toContain(name);
      expect(text).not.toContain(LEMNARIA);
    });

    it.each(THREE_KEYS)(
      "%s reads exactly as the file's sentence did before it took {brand}, for Lemnaria's own name (M-1)",
      (key) => {
        const digest = createHash("sha256")
          .update(textOf(locale, key, LEMNARIA), "utf8")
          .digest("hex");

        expect(digest).toBe(SENTENCES_BEFORE_THE_BRAND_ARGUMENT[locale][key]);
      },
    );
  });
});

describe("the request's catalogue and the one mail and jobs read", () => {
  const ORGANIZATION_ACME = 7 as OrganizationId;
  const ORGANIZATION_BETA = 8 as OrganizationId;
  let versionNumber = 500;
  let texts: unknown = {};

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

  it("names the organization of the request, and `loadEffectiveMessages` still says the files' brand", async () => {
    const ofRequest = await loadEffectiveMessagesForRequest(
      ORGANIZATION_ACME,
      "ro",
      "Acme",
    );
    const ofMail = await loadEffectiveMessages(ORGANIZATION_ACME, "ro");

    expect(ofRequest.brand).toBe("Acme");
    expect(ofMail.brand).toBe(LEMNARIA);
  });

  it("is not changed by an earlier read of the other path, in either order", async () => {
    const mailFirst = await loadEffectiveMessages(ORGANIZATION_BETA, "ro");
    const requestAfter = await loadEffectiveMessagesForRequest(
      ORGANIZATION_BETA,
      "ro",
      "Beta",
    );
    const mailAfterRequest = await loadEffectiveMessages(
      ORGANIZATION_BETA,
      "ro",
    );

    expect(mailFirst.brand).toBe(LEMNARIA);
    expect(requestAfter.brand).toBe("Beta");
    expect(mailAfterRequest.brand).toBe(LEMNARIA);
    expect(roMessages.brand).toBe(LEMNARIA);
  });

  it("shows a changed name on the next request, with no new version published", async () => {
    publishing({ ro: {} });

    const before = await loadEffectiveMessagesForRequest(
      ORGANIZATION_ACME,
      "ro",
      "Acme",
    );
    const after = await loadEffectiveMessagesForRequest(
      ORGANIZATION_ACME,
      "ro",
      "Acme Kitchens",
    );

    expect([before.brand, after.brand]).toEqual(["Acme", "Acme Kitchens"]);
  });

  it("serves each language the name, in the files' words around it", async () => {
    const ru = await loadEffectiveMessagesForRequest(
      ORGANIZATION_ACME,
      "ru",
      "Acme",
    );

    expect(ru.brand).toBe("Acme");
    expect(ru.meta).toEqual(ruMessages.meta);
  });

  it("keeps a published override of `brand` over the name, for an organization whose name is not the files'", async () => {
    publishing({ ro: { brand: { text: "Published", base: LEMNARIA } } });

    const messages = await loadEffectiveMessagesForRequest(
      ORGANIZATION_ACME,
      "ro",
      "Acme",
    );

    expect(messages.brand).toBe("Published");
  });

  it("names the organization when the store cannot be read, and in files-only mode", async () => {
    getTranslationStore.mockImplementation(() => {
      throw new Error("no store");
    });
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const unreadable = await loadEffectiveMessagesForRequest(
      ORGANIZATION_BETA,
      "ro",
      "Beta",
    );
    vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "1");
    const filesOnly = await loadEffectiveMessagesForRequest(
      ORGANIZATION_BETA,
      "ro",
      "Beta",
    );

    expect([unreadable.brand, filesOnly.brand]).toEqual(["Beta", "Beta"]);
    consoleError.mockRestore();
  });

  it("renders the new file text, with the name, for a stale override of `accountRegister.legal`", async () => {
    const OLD_TEXT = roMessages.accountRegister.legal.replace(
      "{brand}",
      LEMNARIA,
    );
    publishing({
      ro: {
        "accountRegister.legal": {
          text: `${OLD_TEXT} Mai mult.`,
          base: OLD_TEXT,
        },
      },
    });

    const messages = await loadEffectiveMessagesForRequest(
      ORGANIZATION_ACME,
      "ro",
      "Acme",
    );

    expect(messages.accountRegister.legal).toBe(
      roMessages.accountRegister.legal,
    );
    expect(
      createTranslator({ locale: "ro", messages }).markup(
        "accountRegister.legal",
        { brand: "Acme", notice: (chunks) => chunks },
      ),
    ).toContain("Personalul Acme");
  });
});
