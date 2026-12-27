import { neon } from "@neondatabase/serverless";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { FakeOrganizationDirectory } from "../src/fake-organization-directory.js";
import {
  jobFailureCauseOf,
  openJobScopedExecutor,
  withContextEcho,
} from "../src/job-scoped-executor.js";
import { runMigrations } from "../src/migrate.js";
import { EVERY } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { createNeonPriceDashboardRowSource } from "../src/price-dashboard-row-source.js";
import type { PriceDashboardRowSource } from "../src/price-dashboard-row-source.js";
import { ScopedExecutor } from "../src/scoped-executor.js";
import type { NeonStatement, ScopedDriver } from "../src/scoped-executor.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  FIRST_TEST_ORGANIZATION_ID,
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";
import { PRICE_DASHBOARD_JOB_COUNTS_MARKER } from "./support/w6a-planting-markers.js";
import {
  W6A_PLANTED_TABLES,
  removeEveryW6aVersionPlant,
} from "./support/w6a-version-plants.js";

// Shared: this file writes only price-book, availability, defaults and translation rows under ids it mints for organizations it creates, asserts no whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "the price-dashboard backup's read path over the job executor, two manufacturers (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * M18 W8a S5, the price-dashboard backup's Neon arm that W7 deferred to `0049` (W7 plan 9.2; W6a-16; W8a-23). The job's
 * export reads seven tables of one organization through a row source built over `openJobScopedExecutor`, three of them paged
 * and four of them singletons that the job throws on unless exactly one row answers (`organization_settings`, `0057`, being
 * the fourth). Before `0049` no test organization
 * could hold a singleton; here both test manufacturers (ids from 3, never organization 2) hold all four, and this file
 * walks exactly that read path against the test database, at the page sizes that give several pages and a short one. For
 * each organization and each of the seven tables, the walk's count is compared with the owner's count of that organization's
 * rows, read inside a transaction that sets that organization's context and asserted greater than 0 first (D2: a per-table
 * comparison is what names a source that drops one table and doubles another while the total stays right).
 *
 * **What this does not run:** `backupPriceDashboardOfEveryManufacturer`, its ndjson stream and the cron route. They are
 * `apps/web` code, which persistence cannot import, and `apps/web` has no live harness. The run-level answer when one
 * organization fails (its export fails, the other's is done, the run answers failure) is pinned on fakes by
 * `backup-price-dashboard-per-manufacturer.test.ts` ("one organization failing") and by `qa-m18-w7-price-dashboard-counts.test.ts`.
 * What is shown here, against the real database, is the layer under that verdict: an organization whose job context is
 * refused reads nothing and fails with the job cause, while the other organization's walk equals its owner counts.
 *
 * The directory handed to the jobs is a fake listing the test pair only: no `NeonOrganizationDirectory` is constructed here,
 * which a test below checks in this file's text. `afterAll` removes the rows and the organizations of this file's marker,
 * one the W6a shared sweep covers (`w6a-planting-markers.ts`), and nothing else (ADR 0151).
 */
/** Short pages, so the first organization's walks take three pages (the last one short) and the second's two. */
const PAGE_SIZE = 2;
const ACCOUNT_ID_LENGTH = 21;

type Which = keyof TestOrganizationPair;

const TABLES = [
  "price_book_versions",
  "catalogue_availability_changes",
  "catalogue_availability_head",
  "kitchen_defaults",
  "translation_draft",
  "translation_versions",
  "organization_settings",
] as const;
type DashboardTable = (typeof TABLES)[number];
type CountByTable = Readonly<Record<DashboardTable, number>>;

/** Different for each organization, so a store wired to the other changes every paged count. */
const PLANTED: Record<Which, CountByTable> = {
  a: {
    price_book_versions: 5,
    catalogue_availability_changes: 4,
    catalogue_availability_head: 1,
    kitchen_defaults: 1,
    translation_draft: 1,
    translation_versions: 3,
    organization_settings: 1,
  },
  b: {
    price_book_versions: 3,
    catalogue_availability_changes: 2,
    catalogue_availability_head: 1,
    kitchen_defaults: 1,
    translation_draft: 1,
    translation_versions: 2,
    organization_settings: 1,
  },
};

/** The rows one walk read, by table, so a count and the stamp on every row come from the same read. */
type RowsByTable = Readonly<
  Record<DashboardTable, readonly { readonly organization_id: string }[]>
>;

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const sql = () => neon(liveTestDatabaseUrl);
  let organizations: TestOrganizationPair;

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    await removeEveryW6aVersionPlant(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      PRICE_DASHBOARD_JOB_COUNTS_MARKER,
    );
    await plantDashboardRows(organizations.a, PLANTED.a);
    await plantDashboardRows(organizations.b, PLANTED.b);
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(
      liveTestDatabaseUrl,
      PRICE_DASHBOARD_JOB_COUNTS_MARKER,
      W6A_PLANTED_TABLES,
    );
  });

  const jobSourceOf = (which: Which): PriceDashboardRowSource =>
    createNeonPriceDashboardRowSource(
      openJobScopedExecutor(organizations[which], liveTestDatabaseUrl),
    );

  /** A source whose job context is not the organization's: the guard refuses its first transaction. */
  function sourceLosingContext(which: Which): PriceDashboardRowSource {
    const query = sql();
    const organization = organizations[which];
    const driver: ScopedDriver<NeonStatement> = {
      sql: (strings, ...values) => query(strings, ...values),
      transaction: (statements, mode) =>
        query.transaction([query`select 1`, ...statements.slice(1)], mode),
    };
    return createNeonPriceDashboardRowSource(
      new ScopedExecutor(organization, withContextEcho(organization, driver)),
    );
  }

  async function plantDashboardRows(
    organization: OrganizationId,
    counts: CountByTable,
  ): Promise<void> {
    await plantVersions(organization, counts.price_book_versions);
    await plantChanges(organization, counts.catalogue_availability_changes);
    await plantSingletons(organization, counts.catalogue_availability_changes);
    await plantTranslationVersions(organization, counts.translation_versions);
  }

  async function plantVersions(
    organization: OrganizationId,
    count: number,
  ): Promise<void> {
    for (let sequence = 1; sequence <= count; sequence += 1) {
      await sql()`
        insert into price_book_versions (organization_id, id, sequence_number, label, note, book, change_summary,
          change_count, published_by_account_id)
        values (${organization}::bigint, ${nanoid()}, ${sequence}, ${`planted ${String(sequence)}`}, '',
          '{"planted": true}'::jsonb, '[]'::jsonb, 0, ${nanoid(ACCOUNT_ID_LENGTH)})
      `;
    }
  }

  async function plantChanges(
    organization: OrganizationId,
    count: number,
  ): Promise<void> {
    for (let revision = 1; revision <= count; revision += 1) {
      await sql()`
        insert into catalogue_availability_changes (organization_id, revision, item_kind, item_id, active,
          changed_by_account_id)
        values (${organization}::bigint, ${revision}, 'material', ${`item-${String(revision)}`}, false,
          ${nanoid(ACCOUNT_ID_LENGTH)})
      `;
    }
  }

  /** The three singletons `0049` and `0050` let a second organization hold, and the settings row `0057` gives each. */
  async function plantSingletons(
    organization: OrganizationId,
    headRevision: number,
  ): Promise<void> {
    await sql()`
      insert into catalogue_availability_head (organization_id, revision)
      values (${organization}::bigint, ${headRevision})
    `;
    await sql()`
      insert into kitchen_defaults (organization_id, revision, defaults)
      values (${organization}::bigint, 0, '{}'::jsonb)
    `;
    await sql()`
      insert into translation_draft (organization_id, revision, changes)
      values (${organization}::bigint, 0, '{}'::jsonb)
    `;
    await sql()`
      insert into organization_settings (organization_id, locales, default_locale, display_name)
      values (${organization}::bigint, array['ro', 'ru'], 'ro', 'Dashboard job plant')
    `;
  }

  /** Version 1 has no publisher, as the seeded one has not; every later version names one. */
  async function plantTranslationVersions(
    organization: OrganizationId,
    count: number,
  ): Promise<void> {
    for (let sequence = 1; sequence <= count; sequence += 1) {
      const publisher = sequence === 1 ? null : nanoid(ACCOUNT_ID_LENGTH);
      await sql()`
        insert into translation_versions (organization_id, id, sequence_number, texts, reviews, change_count,
          published_by_account_id)
        values (${organization}::bigint, ${nanoid()}, ${sequence}, '{}'::jsonb, '{}'::jsonb, 0, ${publisher})
      `;
    }
  }

  /** The owner's count of an organization's rows, read inside a transaction that sets that organization's context. */
  async function ownerCountOf(
    organization: OrganizationId,
    table: DashboardTable,
  ): Promise<number> {
    const [, counted] = (await sql().transaction((transaction) => [
      transaction.query("select set_config('app.org_id', $1::text, true)", [
        String(organization),
      ]),
      transaction.query(
        `select count(organization_id)::int as total from ${table} where organization_id = $1::bigint`,
        [organization],
      ),
    ])) as [unknown, { total: number }[]];
    return counted[0]?.total ?? 0;
  }

  /** The walk the job's export makes of one organization's seven tables, page by page. */
  async function walkOf(source: PriceDashboardRowSource): Promise<RowsByTable> {
    return {
      price_book_versions: await pagesOf(
        (after) =>
          source.fetchVersionPage({
            pageSize: PAGE_SIZE,
            ...(after === undefined ? {} : { afterSequenceNumber: after }),
          }),
        (row) => row.sequence_number,
      ),
      catalogue_availability_changes: await pagesOf(
        (after) =>
          source.fetchAvailabilityChangePage({
            pageSize: PAGE_SIZE,
            ...(after === undefined ? {} : { afterRevision: after }),
          }),
        (row) => row.revision,
      ),
      catalogue_availability_head: [await source.fetchAvailabilityHead()],
      kitchen_defaults: [await source.fetchKitchenDefaults()],
      translation_draft: [await source.fetchTranslationDraft()],
      organization_settings: [await source.fetchOrganizationSettings()],
      translation_versions: await pagesOf(
        (after) =>
          source.fetchTranslationVersionPage({
            pageSize: PAGE_SIZE,
            ...(after === undefined ? {} : { afterSequenceNumber: after }),
          }),
        (row) => row.sequence_number,
      ),
    };
  }

  const countsOf = (rows: RowsByTable): CountByTable =>
    Object.fromEntries(
      TABLES.map((table) => [table, rows[table].length]),
    ) as CountByTable;

  /**
   * The comparison of W7-2, per table: each owner count is asserted greater than 0, and the tables whose reported count
   * differs from it are returned, so a sabotaged walk can be shown to name them.
   */
  async function tablesDifferingFromOwner(
    organization: OrganizationId,
    counts: CountByTable,
  ): Promise<DashboardTable[]> {
    const differing: DashboardTable[] = [];
    for (const table of TABLES) {
      const owner = await ownerCountOf(organization, table);
      expect(owner).toBeGreaterThan(0);
      if (owner !== counts[table]) differing.push(table);
    }
    return differing;
  }

  function directoryOf(pair: TestOrganizationPair): FakeOrganizationDirectory {
    const organizationOf = (id: OrganizationId, slug: string) => ({
      id,
      slug,
      kind: "manufacturer" as const,
      displayName: slug,
      status: "active",
      isFallbackForUnmappedHosts: false,
    });
    return new FakeOrganizationDirectory({
      organizations: [
        organizationOf(pair.a, "dashboard-job-a"),
        organizationOf(pair.b, "dashboard-job-b"),
      ],
      domains: [],
    });
  }

  it("holds each singleton once for each test manufacturer, and a different number of rows in each paged table, which the owner reads back in its own context", async () => {
    for (const which of ["a", "b"] as const) {
      for (const table of TABLES) {
        expect(await ownerCountOf(organizations[which], table)).toBe(
          PLANTED[which][table],
        );
      }
    }
  });

  it("is handed a directory that lists the test pair and never organization 2", async () => {
    const listed = await directoryOf(organizations).listOrganizations({
      kinds: ["manufacturer"],
      statuses: EVERY,
    });

    const ascending = [organizations.a, organizations.b].sort(
      (left, right) => left - right,
    );
    expect(listed.map(({ id }) => id)).toEqual(ascending);
    for (const { id } of listed) {
      expect(id).toBeGreaterThanOrEqual(FIRST_TEST_ORGANIZATION_ID);
    }
  });

  it("never constructs the Neon directory: this file's text holds no such construction", () => {
    const text = readFileSync(fileURLToPath(import.meta.url), "utf8");
    const construction = new RegExp(`new NeonOrganizationDirectory\\(`);

    expect(text).not.toMatch(construction);
  });

  it.each(["a", "b"] as const)(
    "walks each of manufacturer %s's seven tables over its job executor, and every table's count equals the owner's non-zero count",
    async (which) => {
      const rows = await walkOf(jobSourceOf(which));

      expect(
        await tablesDifferingFromOwner(organizations[which], countsOf(rows)),
      ).toEqual([]);
      for (const table of TABLES) {
        for (const row of rows[table]) {
          expect(row.organization_id).toBe(String(organizations[which]));
        }
      }
    },
  );

  it("finds the translation versions after the first that no audit row accounts for, each manufacturer's own", async () => {
    expect(await jobSourceOf("a").findUnauditedTranslationVersions()).toEqual([
      "3",
      "2",
    ]);
    expect(await jobSourceOf("b").findUnauditedTranslationVersions()).toEqual([
      "2",
    ]);
  });

  it("reads two manufacturers' jobs side by side, each its own counts, whichever runs first", async () => {
    const [second, first] = await Promise.all([
      walkOf(jobSourceOf("b")),
      walkOf(jobSourceOf("a")),
    ]);

    expect(countsOf(first)).toEqual(PLANTED.a);
    expect(countsOf(second)).toEqual(PLANTED.b);
  });

  describe("the comparison turns red for a read path that is wrong", () => {
    it("drops the last page of the versions' walk, and names that table alone", async () => {
      const honest = jobSourceOf("a");
      const skipsLastPage: PriceDashboardRowSource = {
        ...honest,
        async fetchVersionPage(query) {
          const page = await honest.fetchVersionPage(query);
          return page.length < query.pageSize ? [] : page;
        },
      };

      const counts = countsOf(await walkOf(skipsLastPage));

      expect(await tablesDifferingFromOwner(organizations.a, counts)).toEqual([
        "price_book_versions",
      ]);
    });

    it("reads the other manufacturer's rows: a source wired to the wrong organization names every paged table", async () => {
      const counts = countsOf(await walkOf(jobSourceOf("b")));

      expect(await tablesDifferingFromOwner(organizations.a, counts)).toEqual([
        "price_book_versions",
        "catalogue_availability_changes",
        "translation_versions",
      ]);
    });

    it("drops the versions and counts the defaults twice, so the total stays right and two tables are named", async () => {
      const honest = countsOf(await walkOf(jobSourceOf("a")));
      const skewed = {
        ...honest,
        price_book_versions: 0,
        kitchen_defaults: honest.kitchen_defaults + honest.price_book_versions,
      };

      expect(await tablesDifferingFromOwner(organizations.a, skewed)).toEqual([
        "price_book_versions",
        "kitchen_defaults",
      ]);
    });
  });

  describe("one manufacturer's job context refused, the other's walk is done", () => {
    it("fails the first with the job cause, reads nothing for it, and the second still equals its owner counts", async () => {
      const listed = await directoryOf(organizations).listOrganizations({
        kinds: ["manufacturer"],
        statuses: EVERY,
      });
      const sourceOf = (id: OrganizationId): PriceDashboardRowSource =>
        id === organizations.a ? sourceLosingContext("a") : jobSourceOf("b");

      const answers = await Promise.allSettled(
        listed.map(({ id }) => walkOf(sourceOf(id))),
      );

      const answerOf = (id: OrganizationId) =>
        answers[listed.findIndex((organization) => organization.id === id)];
      const first = answerOf(organizations.a);
      const second = answerOf(organizations.b);
      expect(first?.status).toBe("rejected");
      expect(
        first?.status === "rejected"
          ? jobFailureCauseOf(first.reason)
          : undefined,
      ).toBe("context-mismatch");
      expect(second?.status).toBe("fulfilled");
      if (second?.status !== "fulfilled") return;
      expect(
        await tablesDifferingFromOwner(organizations.b, countsOf(second.value)),
      ).toEqual([]);
    });
  });
});

/** A keyset walk: pages until a short one, each starting after the last key of the one before. */
async function pagesOf<Row extends { readonly organization_id: string }>(
  fetchPage: (after: string | undefined) => Promise<Row[]>,
  keyOf: (row: Row) => string,
): Promise<Row[]> {
  const rows: Row[] = [];
  let after: string | undefined;
  for (;;) {
    const page = await fetchPage(after);
    rows.push(...page);
    const last = page.at(-1);
    if (page.length < PAGE_SIZE || last === undefined) return rows;
    after = keyOf(last);
  }
}
