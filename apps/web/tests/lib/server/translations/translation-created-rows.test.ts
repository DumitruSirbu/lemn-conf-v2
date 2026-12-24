import type { OrganizationId } from "@lemnaria/persistence";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { parseStoredBook, getPriceStores } = vi.hoisted(() => ({
  parseStoredBook: vi.fn((stored: { version: string; rows?: unknown[] }) => ({
    version: stored.version,
    rows: stored.rows ?? [],
  })),
  getPriceStores: vi.fn(),
}));

vi.mock("@/lib/server/stored-price-book", () => ({ parseStoredBook }));
vi.mock("@/lib/server/price-stores", () => ({ getPriceStores }));
vi.mock("@/translations/created-row-keys", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/translations/created-row-keys")>()),
  createdRowsOf: (book: { rows: unknown[] }) => book.rows,
}));

import { readActiveCreatedRows } from "@/lib/server/translations/translation-created-rows";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

// A price version's book is immutable, so the rows parsed out of it are kept per version id (the active one and the one a
// request that read its id just before a price publish still needs) and the whole book is not parsed on every page.
// The memo is each organization's own (M18 D4 c): another organization's book of the same version id is another book.

const ORGANIZATION = LEMNARIA_ORGANIZATION_ID;
const ORGANIZATION_A = ORGANIZATION;
const ORGANIZATION_B = 3 as OrganizationId;

function rowNamed(name: string) {
  return { id: `ClassTier${name}`, kind: "hardware", name, description: "" };
}

/** The price stores of an organization whose active book is `versionId`, holding `rows`. */
function pricedWith(versionId: string, rows: readonly unknown[] = []) {
  return () =>
    Promise.resolve({
      priceBook: {
        readActive: () =>
          Promise.resolve({
            kind: "found" as const,
            version: { versionId, book: { version: versionId, rows } },
          }),
      },
    }) as never;
}

describe("the created rows of the active book", () => {
  beforeEach(() => {
    parseStoredBook.mockClear();
    getPriceStores.mockReset();
  });

  it("reads the stores of the organization it is asked for when it is handed no reader", async () => {
    getPriceStores.mockImplementation(pricedWith("book-memo-f"));

    await readActiveCreatedRows(ORGANIZATION);

    expect(getPriceStores).toHaveBeenCalledExactlyOnceWith(ORGANIZATION);
  });

  it("never touches the price stores of the process when it is handed a reader", async () => {
    getPriceStores.mockImplementation(() => {
      throw new Error("the process's price stores must not be reached");
    });

    await expect(
      readActiveCreatedRows(ORGANIZATION, pricedWith("book-memo-g")),
    ).resolves.toMatchObject({ bookVersionId: "book-memo-g" });

    expect(getPriceStores).not.toHaveBeenCalled();
  });

  it("asks the reader for the organization it was asked for", async () => {
    const reader = vi.fn(pricedWith("book-memo-h"));

    await readActiveCreatedRows(ORGANIZATION_B, reader);

    expect(reader).toHaveBeenCalledExactlyOnceWith(ORGANIZATION_B);
  });

  it("parses a book once per version, however many requests read it", async () => {
    const reader = pricedWith("book-memo-a");

    const first = await readActiveCreatedRows(ORGANIZATION, reader);
    const second = await readActiveCreatedRows(ORGANIZATION, reader);

    expect(second).toBe(first);
    expect(parseStoredBook).toHaveBeenCalledTimes(1);
  });

  it("parses a new version when a price publish makes one active, and keeps at most two versions", async () => {
    await readActiveCreatedRows(ORGANIZATION, pricedWith("book-memo-b"));
    await readActiveCreatedRows(ORGANIZATION, pricedWith("book-memo-c"));
    await readActiveCreatedRows(ORGANIZATION, pricedWith("book-memo-d"));
    parseStoredBook.mockClear();

    await readActiveCreatedRows(ORGANIZATION, pricedWith("book-memo-d"));
    await readActiveCreatedRows(ORGANIZATION, pricedWith("book-memo-c"));
    expect(parseStoredBook).not.toHaveBeenCalled();

    await readActiveCreatedRows(ORGANIZATION, pricedWith("book-memo-b"));
    expect(parseStoredBook).toHaveBeenCalledTimes(1);
  });

  it("does not keep a book that is not readable: it throws again on the next read", async () => {
    parseStoredBook.mockReturnValueOnce({
      version: "another-version",
      rows: [],
    });
    const reader = pricedWith("book-memo-e");

    await expect(readActiveCreatedRows(ORGANIZATION, reader)).rejects.toThrow(
      "not readable",
    );
    await expect(
      readActiveCreatedRows(ORGANIZATION, reader),
    ).resolves.toMatchObject({
      bookVersionId: "book-memo-e",
    });
  });
});

describe("the created rows of each organization's own book (M18 W6b-13, I4)", () => {
  const ROWS_OF_A = [rowNamed("OfA")];
  const ROWS_OF_B = [rowNamed("OfB")];

  beforeEach(() => {
    parseStoredBook.mockClear();
    getPriceStores.mockReset();
  });

  it("answers each organization its own rows, and never B's for A, when both books carry one version id", async () => {
    const collidingId = "book-org-collision";
    const readerOfA = pricedWith(collidingId, ROWS_OF_A);
    const readerOfB = pricedWith(collidingId, ROWS_OF_B);

    const ofA = await readActiveCreatedRows(ORGANIZATION_A, readerOfA);
    const ofB = await readActiveCreatedRows(ORGANIZATION_B, readerOfB);
    const ofAAgain = await readActiveCreatedRows(ORGANIZATION_A, readerOfA);
    const ofBAgain = await readActiveCreatedRows(ORGANIZATION_B, readerOfB);

    expect(ofA.rows).toEqual(ROWS_OF_A);
    expect(ofB.rows).toEqual(ROWS_OF_B);
    expect(ofAAgain).toBe(ofA);
    expect(ofBAgain).toBe(ofB);
    expect(
      parseStoredBook,
      "one parse per organization's book",
    ).toHaveBeenCalledTimes(2);
  });

  it("leaves B's memo untouched when A's book read fails", async () => {
    const readerOfB = pricedWith("book-org-b-kept", ROWS_OF_B);
    await readActiveCreatedRows(ORGANIZATION_B, readerOfB);
    parseStoredBook.mockClear();
    const failingReaderOfA = () =>
      Promise.reject(new Error("A's price store is down"));

    await expect(
      readActiveCreatedRows(ORGANIZATION_A, failingReaderOfA),
    ).rejects.toThrow("A's price store is down");
    parseStoredBook.mockReturnValueOnce({ version: "unrelated", rows: [] });
    await expect(
      readActiveCreatedRows(ORGANIZATION_A, pricedWith("book-org-a-bad")),
    ).rejects.toThrow("not readable");
    const ofB = await readActiveCreatedRows(ORGANIZATION_B, readerOfB);

    expect(ofB.rows).toEqual(ROWS_OF_B);
    expect(parseStoredBook, "B's memo answered").toHaveBeenCalledTimes(1);
  });

  it("evicts none of B's books when A's memo is filled past its cap", async () => {
    const readerOfB = pricedWith("book-org-b-live", ROWS_OF_B);
    await readActiveCreatedRows(ORGANIZATION_B, readerOfB);
    for (const versionId of ["book-fill-1", "book-fill-2", "book-fill-3"]) {
      await readActiveCreatedRows(ORGANIZATION_A, pricedWith(versionId));
    }
    parseStoredBook.mockClear();

    const ofB = await readActiveCreatedRows(ORGANIZATION_B, readerOfB);
    await readActiveCreatedRows(ORGANIZATION_A, pricedWith("book-fill-1"));

    expect(ofB.rows).toEqual(ROWS_OF_B);
    expect(
      parseStoredBook,
      "only A's own evicted book was parsed again",
    ).toHaveBeenCalledTimes(1);
  });
});
