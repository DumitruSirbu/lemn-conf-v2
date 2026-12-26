import type { OrganizationId } from "@lemnaria/persistence";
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
} from "@/lib/server/translations/effective-messages";
import roMessages from "@/messages/ro.json";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

// The loader the application calls (M18 D4, D5): `overlayOrganization` reaches the store getter, the created rows' reader
// and the fallback line, and two organizations that publish under one version id are each served their own texts. The
// loaders' own state is exercised in `effective-messages.test.ts`; this file proves the wiring of the process's map.

const ORGANIZATION_A = LEMNARIA_ORGANIZATION_ID;
const ORGANIZATION_B = 4 as OrganizationId;
const ORGANIZATION_WITH_CREATED_ROW = 5 as OrganizationId;
const ORGANIZATION_UNREACHABLE = 6 as OrganizationId;
const SHARED_VERSION = {
  versionId: "translationVersion777",
  sequenceNumber: 7,
};

function textsPublishing(brand: string) {
  return { ro: { brand: { text: brand, base: roMessages.brand } } };
}

function storeHolding(texts: unknown) {
  return {
    readNewestVersionId: vi.fn(() => Promise.resolve(SHARED_VERSION)),
    readTexts: vi.fn(() => Promise.resolve({ kind: "found" as const, texts })),
  };
}

describe("the process's loader, per overlay organization", () => {
  const storeOfA = storeHolding(textsPublishing("brand of A"));
  const storeOfB = storeHolding(textsPublishing("brand of B"));
  const consoleError = vi.spyOn(console, "error");

  beforeEach(() => {
    vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "");
    consoleError.mockImplementation(() => undefined);
    getTranslationStore.mockImplementation((organization: OrganizationId) => {
      if (organization === ORGANIZATION_A) return storeOfA;
      if (organization === ORGANIZATION_B) return storeOfB;
      throw new Error("no store for this organization");
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    consoleError.mockReset();
    getTranslationStore.mockReset();
    readActiveCreatedRows.mockReset();
  });

  it("serves each organization the texts of its own store, though both newest versions share one id", async () => {
    const ofA = await loadEffectiveMessages(ORGANIZATION_A, "ro");
    const ofB = await loadEffectiveMessages(ORGANIZATION_B, "ro");

    expect(ofA.brand).toBe("brand of A");
    expect(ofB.brand).toBe("brand of B");
    expect(getTranslationStore).toHaveBeenCalledWith(ORGANIZATION_A);
    expect(getTranslationStore).toHaveBeenCalledWith(ORGANIZATION_B);
  });

  it("reads the created rows under the overlay organization", async () => {
    const createdRowKey = "createdRow.ClassTier000000000001.name";
    const storeWithCreatedRow = storeHolding({
      ro: { [createdRowKey]: { text: "Clasa", base: null } },
    });
    getTranslationStore.mockReturnValue(storeWithCreatedRow);
    readActiveCreatedRows.mockResolvedValue({ bookVersionId: "b", rows: [] });

    await loadEffectiveMessages(ORGANIZATION_WITH_CREATED_ROW, "ro");

    expect(readActiveCreatedRows).toHaveBeenCalledExactlyOnceWith(
      ORGANIZATION_WITH_CREATED_ROW,
    );
  });

  it("writes the fallback line with the organization whose store could not be made", async () => {
    getTranslationStore.mockImplementation(() => {
      throw new Error("no store for this organization");
    });

    const messages = await loadEffectiveMessages(
      ORGANIZATION_UNREACHABLE,
      "ro",
    );

    expect(messages).toBe(roMessages);
    expect(consoleError).toHaveBeenCalledExactlyOnceWith("[translations]", {
      event: "translations-fell-back-to-files",
      cause: "unreachable",
      organizationId: ORGANIZATION_UNREACHABLE,
    });
  });

  it("hands the request's entry the same organization", async () => {
    const ofB = await loadEffectiveMessagesForRequest(
      ORGANIZATION_B,
      "ro",
      "Name of B",
    );

    expect(ofB.brand).toBe("brand of B");
  });
});
