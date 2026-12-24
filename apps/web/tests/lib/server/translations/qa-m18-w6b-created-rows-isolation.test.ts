import type { OrganizationId } from "@lemnaria/persistence";
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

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

// M18 W6b-13 as a model over random histories: three organizations whose books are numbered alike (a version id collides
// across them by construction) are read in a random order, some reads failing. Whatever the order, a read answers its own
// organization's rows for the version it named, and the book is parsed exactly as often as per-organization memos of
// two books each would parse it: a memo or a cap shared across organizations changes that count.

const ORGANIZATIONS = [3, 4, 5] as unknown as readonly OrganizationId[];
const MEMOISED_BOOK_COUNT = 2;

interface Step {
  readonly organization: OrganizationId;
  readonly version: 0 | 1 | 2 | 3;
  readonly isFailing: boolean;
}

const anyStep: fc.Arbitrary<Step> = fc.record({
  organization: fc.constantFrom(...ORGANIZATIONS),
  version: fc.constantFrom(0 as const, 1 as const, 2 as const, 3 as const),
  isFailing: fc.constantFrom(false, false, false, true),
});

let historiesRun = 0;

function readerOf(
  organization: OrganizationId,
  versionId: string,
  isFailing: boolean,
) {
  return () => {
    if (isFailing) return Promise.reject(new Error("the price store is down"));
    const rows = [
      {
        id: "ClassTierX",
        kind: "hardware",
        name: `${String(organization)}/${versionId}`,
        description: "",
      },
    ];
    return Promise.resolve({
      priceBook: {
        readActive: () =>
          Promise.resolve({
            kind: "found" as const,
            version: { versionId, book: { version: versionId, rows } },
          }),
      },
    }) as never;
  };
}

describe("the created rows of each organization over a random history of three", () => {
  it("answers each read its own organization's rows, and parses a book exactly as per-organization memos would", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(anyStep, { maxLength: 40 }), async (steps) => {
        historiesRun += 1;
        const idOf = (version: number) =>
          `book-qa-${String(historiesRun)}-${String(version)}`;
        const memos = new Map<OrganizationId, string[]>();
        let expectedParses = 0;
        parseStoredBook.mockClear();

        for (const { organization, version, isFailing } of steps) {
          const versionId = idOf(version);
          const read = readActiveCreatedRows(
            organization,
            readerOf(organization, versionId, isFailing),
          );
          if (isFailing) {
            await expect(read).rejects.toThrow("the price store is down");
            continue;
          }
          const answered = await read;

          expect(answered.bookVersionId).toBe(versionId);
          expect(answered.rows).toEqual([
            expect.objectContaining({
              name: `${String(organization)}/${versionId}`,
            }),
          ]);
          const memo = memos.get(organization) ?? [];
          if (!memo.includes(versionId)) {
            expectedParses += 1;
            memo.push(versionId);
            while (memo.length > MEMOISED_BOOK_COUNT) memo.shift();
          }
          memos.set(organization, memo);
          expect(parseStoredBook).toHaveBeenCalledTimes(expectedParses);
        }
      }),
      { seed: 20261217, numRuns: 150 },
    );
  });

  it("never reaches the process's price stores when it is handed a reader, whatever organization it is asked for", async () => {
    getPriceStores.mockImplementation(() => {
      throw new Error("the process's price stores must not be reached");
    });

    for (const organization of ORGANIZATIONS) {
      await readActiveCreatedRows(
        organization,
        readerOf(organization, `book-qa-reader-${String(organization)}`, false),
      );
    }

    expect(getPriceStores).not.toHaveBeenCalled();
  });
});
