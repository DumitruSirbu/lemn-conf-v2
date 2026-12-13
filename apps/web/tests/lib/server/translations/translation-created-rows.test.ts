import { beforeEach, describe, expect, it, vi } from "vitest";

const { parseStoredBook, getPriceStores } = vi.hoisted(() => ({
  parseStoredBook: vi.fn((stored: { version: string }) => ({
    version: stored.version,
  })),
  getPriceStores: vi.fn(),
}));

vi.mock("@/lib/server/stored-price-book", () => ({ parseStoredBook }));
vi.mock("@/lib/server/price-stores", () => ({ getPriceStores }));
vi.mock("@/translations/created-row-keys", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/translations/created-row-keys")>()),
  createdRowsOf: () => [],
}));

import { readActiveCreatedRows } from "@/lib/server/translations/translation-created-rows";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

// A price version's book is immutable, so the rows parsed out of it are kept per version id (the active one and the one a
// request that read its id just before a price publish still needs) and the whole book is not parsed on every page.

const ORGANIZATION = LEMNARIA_ORGANIZATION_ID;

function storeActive(versionId: string) {
  return {
    readActive: () =>
      Promise.resolve({
        kind: "found" as const,
        version: { versionId, book: { version: versionId } },
      }),
  } as never;
}

describe("the created rows of the active book", () => {
  beforeEach(() => {
    parseStoredBook.mockClear();
    getPriceStores.mockReset();
  });

  it("reads the stores of the organization it is asked for when it is handed none", async () => {
    getPriceStores.mockResolvedValue({ priceBook: storeActive("book-memo-f") });

    await readActiveCreatedRows(ORGANIZATION);

    expect(getPriceStores).toHaveBeenCalledExactlyOnceWith(ORGANIZATION);
  });

  it("parses a book once per version, however many requests read it", async () => {
    const store = storeActive("book-memo-a");

    const first = await readActiveCreatedRows(ORGANIZATION, store);
    const second = await readActiveCreatedRows(ORGANIZATION, store);

    expect(second).toBe(first);
    expect(parseStoredBook).toHaveBeenCalledTimes(1);
  });

  it("parses a new version when a price publish makes one active, and keeps at most two versions", async () => {
    await readActiveCreatedRows(ORGANIZATION, storeActive("book-memo-b"));
    await readActiveCreatedRows(ORGANIZATION, storeActive("book-memo-c"));
    await readActiveCreatedRows(ORGANIZATION, storeActive("book-memo-d"));
    parseStoredBook.mockClear();

    await readActiveCreatedRows(ORGANIZATION, storeActive("book-memo-d"));
    await readActiveCreatedRows(ORGANIZATION, storeActive("book-memo-c"));
    expect(parseStoredBook).not.toHaveBeenCalled();

    await readActiveCreatedRows(ORGANIZATION, storeActive("book-memo-b"));
    expect(parseStoredBook).toHaveBeenCalledTimes(1);
  });

  it("does not keep a book that is not readable: it throws again on the next read", async () => {
    parseStoredBook.mockReturnValueOnce({ version: "another-version" });
    const store = storeActive("book-memo-e");

    await expect(readActiveCreatedRows(ORGANIZATION, store)).rejects.toThrow(
      "not readable",
    );
    await expect(
      readActiveCreatedRows(ORGANIZATION, store),
    ).resolves.toMatchObject({
      bookVersionId: "book-memo-e",
    });
  });
});
