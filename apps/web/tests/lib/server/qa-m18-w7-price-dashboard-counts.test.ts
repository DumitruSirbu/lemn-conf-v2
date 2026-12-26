import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  OrganizationDirectory,
  OrganizationId,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AVAILABILITY_CHANGE_BACKUP_PAGE_SIZE,
  VERSION_BACKUP_PAGE_SIZE,
  backupPriceDashboardOfEveryManufacturer,
} from "../../../src/lib/server/backup-price-dashboard";
import type {
  BackupBlobClient,
  BackupBlobInfo,
  PriceDashboardBackupRun,
  PriceDashboardRowSource,
  PriceDashboardTable,
  RowCountByTable,
} from "../../../src/lib/server/backup-price-dashboard";
import { ACME, BETA } from "./organization/directory-for-tests";

/**
 * M18 W7 C1.4 on the fakes (slice A2): each manufacturer's `rowCountByTable` equals the number of rows planted in each of
 * its seven tables, for every shape of table around the two page sizes, and a per-table count is what catches a source
 * that drops one table and doubles another while the total stays right (D2). The oracle is the planted world and,
 * apart from it, the file's own lines counted by their `table` key. The rows hold a table's key and the owner's marker
 * and no other column of the export, so the test pins no field list. The neon half (D2's six owner counts) is deferred
 * to W8a after `0049`, §9.2.
 */
const NOW = new Date("2026-12-14T03:45:00.000Z");
const FIXED_SEED = 18_070_001;
const RUNS = 60;
const TABLES: readonly PriceDashboardTable[] = [
  "price_book_versions",
  "catalogue_availability_changes",
  "catalogue_availability_head",
  "kitchen_defaults",
  "translation_draft",
  "translation_versions",
  "organization_settings",
];
const SINGLETON_TABLES: readonly PriceDashboardTable[] = [
  "catalogue_availability_head",
  "kitchen_defaults",
  "translation_draft",
  "organization_settings",
];

/** How many rows each paged table of one organization holds; the four singletons hold one each. */
interface PagedTableSizes {
  readonly versions: number;
  readonly changes: number;
  readonly translationVersions: number;
}

type World = ReadonlyMap<OrganizationId, PagedTableSizes>;

function oracleOf(sizes: PagedTableSizes): RowCountByTable {
  return {
    price_book_versions: sizes.versions,
    catalogue_availability_changes: sizes.changes,
    catalogue_availability_head: 1,
    kitchen_defaults: 1,
    translation_draft: 1,
    translation_versions: sizes.translationVersions,
    organization_settings: 1,
  };
}

function sizesOf(world: World, organization: OrganizationId): PagedTableSizes {
  const sizes = world.get(organization);
  if (sizes === undefined) throw new Error("no such planted organization");
  return sizes;
}

function totalOf(counts: RowCountByTable): number {
  return TABLES.reduce((total, table) => total + counts[table], 0);
}

function markerOf(organization: OrganizationId): string {
  return `rows-of-${String(organization)}`;
}

/** Keyed rows `1..count`, each holding the key and the owner's marker, served after the keyset bound a page names. */
function keyedPage(
  organization: OrganizationId,
  count: number,
  keyName: "sequence_number" | "revision",
  after: string | undefined,
  pageSize: number,
): Record<string, string>[] {
  const keys = Array.from({ length: count }, (_, index) => index + 1);
  return keys
    .filter((key) => after === undefined || key > Number(after))
    .slice(0, pageSize)
    .map((key) => ({ [keyName]: String(key), marker: markerOf(organization) }));
}

/** The honest source of a world: pages that resume after the bound, and one row for each singleton. */
function honestSourceOf(
  organization: OrganizationId,
  sizes: PagedTableSizes,
): PriceDashboardRowSource {
  const singleton = () =>
    Promise.resolve({ revision: "1", marker: markerOf(organization) });
  const source = {
    fetchVersionPage: ({
      afterSequenceNumber,
      pageSize,
    }: {
      afterSequenceNumber?: string;
      pageSize: number;
    }) =>
      Promise.resolve(
        keyedPage(
          organization,
          sizes.versions,
          "sequence_number",
          afterSequenceNumber,
          pageSize,
        ),
      ),
    fetchAvailabilityChangePage: ({
      afterRevision,
      pageSize,
    }: {
      afterRevision?: string;
      pageSize: number;
    }) =>
      Promise.resolve(
        keyedPage(
          organization,
          sizes.changes,
          "revision",
          afterRevision,
          pageSize,
        ),
      ),
    fetchAvailabilityHead: singleton,
    fetchKitchenDefaults: singleton,
    fetchTranslationDraft: singleton,
    fetchTranslationVersionPage: ({
      afterSequenceNumber,
      pageSize,
    }: {
      afterSequenceNumber?: string;
      pageSize: number;
    }) =>
      Promise.resolve(
        keyedPage(
          organization,
          sizes.translationVersions,
          "sequence_number",
          afterSequenceNumber,
          pageSize,
        ),
      ),
    fetchOrganizationSettings: singleton,
    findUnauditedTranslationVersions: () => Promise.resolve([] as string[]),
  };
  // The export serialises a row as it is given, so a fixture holds a key and a marker and none of the table's columns.
  return source as unknown as PriceDashboardRowSource;
}

/** A blob store that keeps each uploaded file's text under its pathname. */
class UploadsKept implements BackupBlobClient {
  readonly files = new Map<string, string>();

  async upload(
    pathname: string,
    body: ReadableStream<Uint8Array>,
  ): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value);
    }
    this.files.set(pathname, text);
  }

  list(): Promise<BackupBlobInfo[]> {
    return Promise.resolve([]);
  }

  delete(): Promise<void> {
    return Promise.resolve();
  }

  /** The records of the file one organization's run wrote, parsed. */
  recordsOf(
    organization: OrganizationId,
  ): { table: PriceDashboardTable; row: { marker?: string } }[] {
    const prefix = `backups/organizations/${String(organization)}/price-dashboard/`;
    const written = [...this.files].filter(([pathname]) =>
      pathname.startsWith(prefix),
    );
    expect(written).toHaveLength(1);
    return (written[0]?.[1] ?? "")
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => JSON.parse(line) as never);
  }
}

function directoryOf(
  organizations: readonly OrganizationId[],
): OrganizationDirectory {
  const known = [ACME, BETA].filter(({ id }) => organizations.includes(id));
  return new FakeOrganizationDirectory({ organizations: known, domains: [] });
}

interface RunOfWorld {
  readonly run: PriceDashboardBackupRun;
  readonly blobs: UploadsKept;
}

async function runOver(
  world: World,
  sourceOf: (
    organization: OrganizationId,
    sizes: PagedTableSizes,
  ) => PriceDashboardRowSource = honestSourceOf,
): Promise<RunOfWorld> {
  const blobs = new UploadsKept();
  const run = await backupPriceDashboardOfEveryManufacturer({
    directory: directoryOf([...world.keys()]),
    rowSourceOf: (organization) => {
      const sizes = world.get(organization);
      if (sizes === undefined) throw new Error("no such planted organization");
      return sourceOf(organization, sizes);
    },
    blobClient: blobs,
    now: NOW,
  });
  return { run, blobs };
}

function countsByTableOf(
  records: readonly { table: PriceDashboardTable }[],
): RowCountByTable {
  const counts = {
    price_book_versions: 0,
    catalogue_availability_changes: 0,
    catalogue_availability_head: 0,
    kitchen_defaults: 0,
    translation_draft: 0,
    translation_versions: 0,
    organization_settings: 0,
  };
  for (const { table } of records) counts[table] += 1;
  return counts;
}

/** The comparison D2 asks for: the job's per-table count against the oracle's, table by table. */
function matchesOracle(
  reported: RowCountByTable | undefined,
  oracle: RowCountByTable,
): boolean {
  return (
    reported !== undefined &&
    TABLES.every((table) => reported[table] === oracle[table])
  );
}

function resultOf(run: PriceDashboardBackupRun, organization: OrganizationId) {
  const result = run.organizations.find(
    ({ organizationId }) => organizationId === organization,
  );
  if (result === undefined) throw new Error("the run has no result for it");
  return result;
}

afterEach(() => {
  vi.restoreAllMocks();
});

const VERSION_EDGES = [
  0,
  1,
  VERSION_BACKUP_PAGE_SIZE - 1,
  VERSION_BACKUP_PAGE_SIZE,
  VERSION_BACKUP_PAGE_SIZE + 1,
  3 * VERSION_BACKUP_PAGE_SIZE,
  3 * VERSION_BACKUP_PAGE_SIZE + 1,
];
const CHANGE_EDGES = [
  0,
  1,
  AVAILABILITY_CHANGE_BACKUP_PAGE_SIZE - 1,
  AVAILABILITY_CHANGE_BACKUP_PAGE_SIZE,
  AVAILABILITY_CHANGE_BACKUP_PAGE_SIZE + 1,
  2 * AVAILABILITY_CHANGE_BACKUP_PAGE_SIZE,
];

const sizesArbitrary: fc.Arbitrary<PagedTableSizes> = fc.record({
  versions: fc.oneof(fc.constantFrom(...VERSION_EDGES), fc.nat(9)),
  changes: fc.oneof(fc.constantFrom(...CHANGE_EDGES), fc.nat(12)),
  translationVersions: fc.oneof(fc.constantFrom(...VERSION_EDGES), fc.nat(9)),
});

describe("each manufacturer's per-table count against the planted rows (C1.4, fakes)", () => {
  it("counts every table's planted rows, for each manufacturer, across the page-size boundaries of every table", async () => {
    await fc.assert(
      fc.asyncProperty(sizesArbitrary, sizesArbitrary, async (acme, beta) => {
        const world: World = new Map([
          [ACME.id, acme],
          [BETA.id, beta],
        ]);

        const { run, blobs } = await runOver(world);

        expect(run.status).toBe("ok");
        for (const [organization, sizes] of world) {
          const oracle = oracleOf(sizes);
          const result = resultOf(run, organization);
          expect(result.rowCountByTable).toEqual(oracle);
          expect(result.rowCount).toBe(totalOf(oracle));
          expect(countsByTableOf(blobs.recordsOf(organization))).toEqual(
            oracle,
          );
        }
      }),
      { seed: FIXED_SEED, numRuns: RUNS },
    );
  });

  it("holds each organization's own rows in its own file, the singletons once each", async () => {
    const world: World = new Map([
      [ACME.id, { versions: 5, changes: 3, translationVersions: 2 }],
      [BETA.id, { versions: 1, changes: 7, translationVersions: 4 }],
    ]);

    const { blobs } = await runOver(world);

    for (const organization of world.keys()) {
      const records = blobs.recordsOf(organization);
      expect(records.map(({ row }) => row.marker)).toEqual(
        records.map(() => markerOf(organization)),
      );
      for (const table of SINGLETON_TABLES) {
        expect(records.filter((record) => record.table === table)).toHaveLength(
          1,
        );
      }
    }
  });

  describe("with every table holding rows (the oracle is non-zero before any comparison)", () => {
    const world: World = new Map([
      [ACME.id, { versions: 5, changes: 3, translationVersions: 2 }],
      [BETA.id, { versions: 1, changes: 7, translationVersions: 4 }],
    ]);

    it("plants a non-zero count in every table of each organization, and different ones in the two", () => {
      for (const sizes of world.values()) {
        for (const table of TABLES) {
          expect(oracleOf(sizes)[table]).toBeGreaterThan(0);
        }
      }
      expect(oracleOf(sizesOf(world, ACME.id))).not.toEqual(
        oracleOf(sizesOf(world, BETA.id)),
      );
    });

    it("equals the oracle table by table for the honest source", async () => {
      const { run } = await runOver(world);

      for (const [organization, sizes] of world) {
        expect(
          matchesOracle(
            resultOf(run, organization).rowCountByTable,
            oracleOf(sizes),
          ),
        ).toBe(true);
      }
    });

    it("turns red for a source that drops one table and doubles another, though the total is unchanged (D2)", async () => {
      // Translation versions are dropped and price-book versions take their number on top of their own, so the total
      // is the planted one while two tables are wrong.
      const sabotaged = (
        organization: OrganizationId,
        sizes: PagedTableSizes,
      ): PriceDashboardRowSource => {
        const honest = honestSourceOf(organization, sizes);
        const inflated = honestSourceOf(organization, {
          ...sizes,
          versions: sizes.versions + sizes.translationVersions,
        });
        return {
          ...honest,
          fetchVersionPage: (query) => inflated.fetchVersionPage(query),
          fetchTranslationVersionPage: () => Promise.resolve([]),
        };
      };

      const { run } = await runOver(world, sabotaged);

      for (const [organization, sizes] of world) {
        const result = resultOf(run, organization);
        const oracle = oracleOf(sizes);
        expect(result.rowCount).toBe(totalOf(oracle));
        expect(matchesOracle(result.rowCountByTable, oracle)).toBe(false);
      }
    });

    it.each(TABLES.filter((table) => !SINGLETON_TABLES.includes(table)))(
      "turns red for a source that skips the last page of %s",
      async (skipped) => {
        const skipsLastPage = (
          organization: OrganizationId,
          sizes: PagedTableSizes,
        ): PriceDashboardRowSource => {
          const honest = honestSourceOf(organization, sizes);
          const hasSkipped = (table: PriceDashboardTable) => skipped === table;
          return {
            ...honest,
            fetchVersionPage: (query) =>
              honest
                .fetchVersionPage(query)
                .then(hasSkipped("price_book_versions") ? dropLastRow : keep),
            fetchAvailabilityChangePage: (query) =>
              honest
                .fetchAvailabilityChangePage(query)
                .then(
                  hasSkipped("catalogue_availability_changes")
                    ? dropLastRow
                    : keep,
                ),
            fetchTranslationVersionPage: (query) =>
              honest
                .fetchTranslationVersionPage(query)
                .then(hasSkipped("translation_versions") ? dropLastRow : keep),
          };
        };

        const { run } = await runOver(world, skipsLastPage);

        for (const [organization, sizes] of world) {
          const result = resultOf(run, organization);
          expect(matchesOracle(result.rowCountByTable, oracleOf(sizes))).toBe(
            false,
          );
        }
      },
    );

    it("moves both counts, and stays equal to the oracle, when one planted version moves from one organization to the other", async () => {
      const before = await runOver(world);
      const moved: World = new Map([
        [ACME.id, { ...sizesOf(world, ACME.id), versions: 4 }],
        [BETA.id, { ...sizesOf(world, BETA.id), versions: 2 }],
      ]);

      const after = await runOver(moved);

      const acmeBefore = resultOf(before.run, ACME.id).rowCountByTable;
      const betaBefore = resultOf(before.run, BETA.id).rowCountByTable;
      const acmeAfter = resultOf(after.run, ACME.id).rowCountByTable;
      const betaAfter = resultOf(after.run, BETA.id).rowCountByTable;
      expect(acmeAfter?.price_book_versions).toBe(
        (acmeBefore?.price_book_versions ?? 0) - 1,
      );
      expect(betaAfter?.price_book_versions).toBe(
        (betaBefore?.price_book_versions ?? 0) + 1,
      );
      expect(matchesOracle(acmeAfter, oracleOf(sizesOf(moved, ACME.id)))).toBe(
        true,
      );
      expect(matchesOracle(betaAfter, oracleOf(sizesOf(moved, BETA.id)))).toBe(
        true,
      );
    });
  });
});

function keep<Row>(rows: Row[]): Row[] {
  return rows;
}

function dropLastRow<Row>(rows: Row[]): Row[] {
  return rows.slice(0, Math.max(0, rows.length - 1));
}
