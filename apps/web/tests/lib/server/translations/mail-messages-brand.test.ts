import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getTranslationStore, readActiveCreatedRows, connection, jobStores } =
  vi.hoisted(() => ({
    getTranslationStore: vi.fn(),
    readActiveCreatedRows: vi.fn(),
    connection: vi.fn(),
    jobStores: [] as unknown[],
  }));

vi.mock("@/lib/server/translations/translation-stores", () => ({
  getTranslationStore,
}));
vi.mock("@/lib/server/translations/translation-created-rows", () => ({
  readActiveCreatedRows,
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection,
}));
vi.mock("@lemnaria/persistence", async (original) => ({
  ...(await original<typeof import("@lemnaria/persistence")>()),
  NeonTranslationStore: class {
    constructor(readonly executor: unknown) {
      jobStores.push(executor);
    }
    readNewestVersionId() {
      return Promise.resolve({
        versionId: "translationVersion900",
        sequenceNumber: 900,
      });
    }
    readTexts() {
      return Promise.resolve({ kind: "found", texts: {} });
    }
  },
}));

import {
  loadEffectiveMessages,
  loadEffectiveMessagesForRequest,
  loadJobMailMessages,
  loadMailMessages,
} from "@/lib/server/translations/effective-messages";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

import { usableNameForTest } from "../../../support/mail-display-name";

// W2b D9: the mail loader and the job's mail wrapper put the organization's name in `brand` as the request's loader does,
// and nothing else about the words changes. A request's own catalogue is unchanged by either.

const ACME = 7 as OrganizationId;
const FILES = { ro: roMessages, ru: ruMessages };
const LOCALES = ["ro", "ru"] as const;
const AN_EXECUTOR = { name: "the job's one executor" } as never;

let texts: unknown;
/** The loader keeps what it read under the newest version's id, so each test publishes under a version of its own. */
let versionNumber = 800;

beforeEach(() => {
  versionNumber += 1;
  vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "");
  texts = {};
  jobStores.length = 0;
  connection.mockResolvedValue(undefined);
  getTranslationStore.mockImplementation(() => ({
    readNewestVersionId: () =>
      Promise.resolve({
        versionId: `translationVersion${String(versionNumber)}`,
        sequenceNumber: versionNumber,
      }),
    readTexts: () => Promise.resolve({ kind: "found", texts }),
  }));
  readActiveCreatedRows.mockResolvedValue({ bookVersionId: "b", rows: [] });
});

afterEach(() => {
  vi.unstubAllEnvs();
  getTranslationStore.mockReset();
  readActiveCreatedRows.mockReset();
  connection.mockReset();
});

describe.each(LOCALES)("loadMailMessages, in %s", (locale) => {
  it("names the organization in `brand`, and leaves every other message as the files have it", async () => {
    const messages = await loadMailMessages(
      ACME,
      locale,
      usableNameForTest("Acme Kitchens"),
    );

    expect(messages.brand).toBe("Acme Kitchens");
    expect({ ...messages, brand: FILES[locale].brand }).toEqual(FILES[locale]);
  });

  it("says the files' own `brand` for the name of the files, so Lemnaria's words are unchanged", async () => {
    const messages = await loadMailMessages(
      ACME,
      locale,
      usableNameForTest(FILES[locale].brand),
    );

    expect(messages).toEqual(FILES[locale]);
  });

  it("keeps a published override of `brand` over the name", async () => {
    texts = {
      [locale]: { brand: { text: "Published", base: FILES[locale].brand } },
    };

    const messages = await loadMailMessages(
      ACME,
      locale,
      usableNameForTest("Acme"),
    );

    expect(messages.brand).toBe("Published");
  });

  it("does not wait for a request: it never calls `connection()`, which throws inside `after()`", async () => {
    await loadMailMessages(ACME, locale, usableNameForTest("Acme"));

    expect(connection).not.toHaveBeenCalled();
  });

  it("leaves `loadEffectiveMessages` and the request's own loader as they were, in either order", async () => {
    const mail = await loadMailMessages(
      ACME,
      locale,
      usableNameForTest("Acme"),
    );
    const files = await loadEffectiveMessages(ACME, locale);
    const request = await loadEffectiveMessagesForRequest(ACME, locale, "Beta");

    expect([mail.brand, files.brand, request.brand]).toEqual([
      "Acme",
      FILES[locale].brand,
      "Beta",
    ]);
    expect(connection).toHaveBeenCalledTimes(1);
  });
});

describe.each(LOCALES)("loadJobMailMessages, in %s", (locale) => {
  it("names the organization in `brand`, over the words the job's own executor read", async () => {
    const messages = await loadJobMailMessages({
      overlayOrganization: ACME,
      locale,
      displayName: usableNameForTest("Acme Kitchens"),
      executor: AN_EXECUTOR,
    });

    expect(messages.brand).toBe("Acme Kitchens");
    expect({ ...messages, brand: FILES[locale].brand }).toEqual(FILES[locale]);
    expect(jobStores).toEqual([AN_EXECUTOR]);
    expect(getTranslationStore).not.toHaveBeenCalled();
  });

  it("says the files' own `brand` for the name of the files", async () => {
    const messages = await loadJobMailMessages({
      overlayOrganization: ACME,
      locale,
      displayName: usableNameForTest(FILES[locale].brand),
      executor: AN_EXECUTOR,
    });

    expect(messages).toEqual(FILES[locale]);
  });

  it("never calls `connection()`, and never changes the files' own object", async () => {
    const before = JSON.stringify(FILES[locale]);

    await loadJobMailMessages({
      overlayOrganization: ACME,
      locale,
      displayName: usableNameForTest("Acme"),
      executor: AN_EXECUTOR,
    });

    expect(connection).not.toHaveBeenCalled();
    expect(JSON.stringify(FILES[locale])).toBe(before);
  });
});
