import type { Row } from "./neon-row-guards.js";
import {
  UNAUDITED_TRANSLATION_VERSIONS_LIMIT,
  availabilityHeadStatement,
  changePageStatement,
  kitchenDefaultsExportStatement,
  organizationSettingsExportStatement,
  translationDraftStatement,
  translationVersionPageStatement,
  unauditedTranslationVersionsStatement,
  versionPageStatement,
} from "./price-dashboard-row-statements.js";
import type {
  ChangePageStatementInput,
  VersionPageStatementInput,
} from "./price-dashboard-row-statements.js";
import { unexpectedAnswer } from "./neon-dashboard-store-support.js";
import { readScoped } from "./scoped-dashboard-rows.js";
import type {
  NeonStatement,
  ScopedExecutor,
  StatementBuilder,
} from "./scoped-executor.js";

export { UNAUDITED_TRANSLATION_VERSIONS_LIMIT };

// Every export row below carries `organization_id`, the owning organization's id as text, so a file says whose rows it
// holds (ADR 0012 amendment).

/**
 * Raw `price_book_versions` rows, every column of `migrations/0023_create_price_book_versions.sql`. `sequence_number` is
 * read as text (`::text`), the way every price-book statement reads a `bigint`, so a restore gets the exact digits back;
 * `published_at` and `published_by_account_id` are history, and a restore that re-defaulted them would rewrite who
 * published what and when. `book` and `change_summary` are the stored documents as the database holds them.
 */
export interface PriceBookVersionBackupRow {
  readonly id: string;
  readonly organization_id: string;
  readonly sequence_number: string;
  readonly label: string;
  readonly note: string;
  readonly book: unknown;
  readonly change_summary: unknown;
  readonly change_count: number;
  readonly published_at: string;
  readonly published_by_account_id: string;
}

/** Raw `catalogue_availability_changes` rows, every column of `0025`; `revision` is text, as above. */
export interface AvailabilityChangeBackupRow {
  readonly organization_id: string;
  readonly revision: string;
  readonly item_kind: string;
  readonly item_id: string;
  readonly active: boolean;
  readonly changed_at: string;
  readonly changed_by_account_id: string;
}

/**
 * The one `catalogue_availability_head` row. It is exported beside the log because the two can diverge: a publish moves
 * the head by `greatest(k, 1)` and writes `k` log rows, so a publish that creates nothing moves the head with no log
 * row. A restore that brought the log back without the head could not derive it, and the next write would collide on the
 * log's primary key.
 */
export interface AvailabilityHeadBackupRow {
  readonly organization_id: string;
  readonly revision: string;
}

/** The one `kitchen_defaults` row, every column of `0029`. `saved_by_account_id` is `null` until the first save. */
export interface KitchenDefaultsBackupRow {
  readonly organization_id: string;
  readonly revision: string;
  readonly defaults: unknown;
  readonly saved_at: string;
  readonly saved_by_account_id: string | null;
}

/**
 * Raw `translation_versions` rows, every column of `migrations/0034_create_translation_versions.sql`. As above,
 * `sequence_number` is text and `published_at` and the publisher are history a restore must not re-default; the publisher
 * is `null` for the seeded version 1 alone.
 */
export interface TranslationVersionBackupRow {
  readonly id: string;
  readonly organization_id: string;
  readonly sequence_number: string;
  readonly texts: unknown;
  readonly reviews: unknown;
  readonly change_count: number;
  readonly published_at: string;
  readonly published_by_account_id: string | null;
}

/**
 * The one `translation_draft` row, every column of `0035`. Unlike `price_book_draft` it **is** exported: the draft holds
 * the administrators' unpublished wording and its authors, which are costlier to lose than a price edit. A restore updates
 * the seeded singleton; it never inserts one.
 */
export interface TranslationDraftBackupRow {
  readonly organization_id: string;
  readonly revision: string;
  readonly changes: unknown;
  readonly base_sequence_number: string | null;
  readonly updated_at: string;
  readonly updated_by_account_id: string | null;
}

/**
 * The one `organization_settings` row, every column of `0057`. `locales` is the parsed list; the three flags are
 * booleans and `notification_address` is `null` until one is set. The address is an e-mail that may name a person, so a
 * file holding it is handled as the rest of the export is.
 */
export interface OrganizationSettingsBackupRow {
  readonly organization_id: string;
  readonly locales: readonly string[];
  readonly default_locale: string;
  readonly display_name: string;
  readonly notification_address: string | null;
  readonly uses_deployment_notification_address: boolean;
  readonly uses_deployment_shop_phone: boolean;
  readonly uses_deployment_origin: boolean;
}

/** One page of a keyset walk over `translation_versions`, ordered by `sequence_number`. */
export type TranslationVersionPageQuery = VersionPageStatementInput;

/** One page of a keyset walk over `price_book_versions`, ordered by `sequence_number`. */
export type PriceBookVersionPageQuery = VersionPageStatementInput;

/** One page of a keyset walk over `catalogue_availability_changes`, ordered by `revision`. */
export type AvailabilityChangePageQuery = ChangePageStatementInput;

/** Paged and single-row reads of the price dashboard's tables; an interface so tests can substitute a fake. */
export interface PriceDashboardRowSource {
  fetchVersionPage(
    query: PriceBookVersionPageQuery,
  ): Promise<PriceBookVersionBackupRow[]>;
  fetchAvailabilityChangePage(
    query: AvailabilityChangePageQuery,
  ): Promise<AvailabilityChangeBackupRow[]>;
  fetchAvailabilityHead(): Promise<AvailabilityHeadBackupRow>;
  fetchKitchenDefaults(): Promise<KitchenDefaultsBackupRow>;
  fetchTranslationVersionPage(
    query: TranslationVersionPageQuery,
  ): Promise<TranslationVersionBackupRow[]>;
  fetchTranslationDraft(): Promise<TranslationDraftBackupRow>;
  /**
   * The organization's settings row. Exactly one: no row, or a second, is a plain `Error` naming the table, and a
   * database without `0057` or its `select` grant fails as the store error of any other read of this source. Neither
   * is skipped: the export fails with them.
   */
  fetchOrganizationSettings(): Promise<OrganizationSettingsBackupRow>;
  /**
   * The cross-check of the translation versions (a cross-check), **the one statement of this source that is not a
   * plain one-table read**: it joins the versions to the staff audit log, because what it finds is a version that no
   * `translation-published` row accounts for, and the export file never carries it. It answers the sequence numbers (text,
   * newest first, at most `UNAUDITED_TRANSLATION_VERSIONS_LIMIT`, so the version that went live last is always named) of
   * every version **after the first** that has no audit
   * row with its own `sequenceNumber` and an equal `changeCount`; version 1 is never among them.
   */
  findUnauditedTranslationVersions(): Promise<string[]>;
}

const READ_EXPORT = "read the price dashboard export";

/**
 * Reads the price dashboard's tables of **one organization** for a scheduled backup (ADR 0012; ADR 0197
 * decisions 7 and 11): its price-book versions, its availability log with its head, its kitchen defaults, its
 * translations and its settings row. Each statement names the organization's rows of one table (`price-dashboard-row-statements.ts`), and none names
 * `designs` or a contact table: those are exported, or deliberately not, by their own scoped exports
 * (`docs/decisions/0012-scheduled-export-is-a-scoped-sql-select.md`). `price_book_draft` is not here: it is working
 * state, and a lost draft costs a re-edit, not history.
 *
 * **The settings add a seventh table**, `organization_settings` (M23 W2 S8), read last. A singleton like the head, the
 * defaults and the draft: a missing row is a failure, never an empty export.
 *
 * **The translations add two tables to the same export**, `translation_versions` and `translation_draft`. The draft
 * is exported (unlike `price_book_draft`), and one method, `findUnauditedTranslationVersions`, is the named exception
 * to "one table": it is the cross-check of security note S5 and its answer never enters the file.
 *
 * The files these rows make are personal data: five of the seven tables carry the account id of the staff member who
 * published, switched an item or saved the defaults, and `organization_settings` carries the notification address, an
 * e-mail that may name a person (M23: provisioning sets it to the administrator's own). They are
 * handled as the designs export is.
 *
 * **Page size.** A version's `book` can be 4 MiB, so a caller must not reuse the designs export's page size of 200; it
 * would hold hundreds of megabytes of one page in memory.
 *
 * The executor is the organization's: a source cannot be asked for another's rows. A read is repeated on a transient
 * failure (ADR 0145) and fails as the dashboard stores' own `DashboardStoreError`, whose cause is the reduced
 * SQLSTATE and constraint name and never driver text (ADR 0146). A singleton table that does not hold exactly one row
 * is a plain `Error` naming the table. It lives here because this package is the only place allowed to import a
 * Postgres driver.
 */
export function createNeonPriceDashboardRowSource(
  executor: ScopedExecutor<NeonStatement>,
): PriceDashboardRowSource {
  const read = (build: StatementBuilder<NeonStatement>) =>
    readScoped(READ_EXPORT, executor, build);
  return {
    async fetchVersionPage(query) {
      const rows = await read((scope) => versionPageStatement(scope, query));
      return rows as unknown as PriceBookVersionBackupRow[];
    },

    async fetchAvailabilityChangePage(query) {
      const rows = await read((scope) => changePageStatement(scope, query));
      return rows as unknown as AvailabilityChangeBackupRow[];
    },

    async fetchAvailabilityHead() {
      const rows = await read(availabilityHeadStatement);
      return onlyRowOf(
        rows as unknown as AvailabilityHeadBackupRow[],
        "catalogue_availability_head",
      );
    },

    async fetchKitchenDefaults() {
      const rows = await read(kitchenDefaultsExportStatement);
      return onlyRowOf(
        rows as unknown as KitchenDefaultsBackupRow[],
        "kitchen_defaults",
      );
    },

    async fetchTranslationVersionPage(query) {
      const rows = await read((scope) =>
        translationVersionPageStatement(scope, query),
      );
      return rows as unknown as TranslationVersionBackupRow[];
    },

    async fetchTranslationDraft() {
      const rows = await read(translationDraftStatement);
      return onlyRowOf(
        rows as unknown as TranslationDraftBackupRow[],
        "translation_draft",
      );
    },

    async fetchOrganizationSettings() {
      const rows = await read(organizationSettingsExportStatement);
      return onlyRowOf(
        rows as unknown as OrganizationSettingsBackupRow[],
        "organization_settings",
      );
    },

    async findUnauditedTranslationVersions() {
      const rows = await read(unauditedTranslationVersionsStatement);
      return rows.map(sequenceNumberTextOf);
    },
  };
}

/** A singleton table is seeded by its migration: no row means the migration was not applied, which a backup must report,
 *  not skip. */
function onlyRowOf<Found>(rows: readonly Found[], tableName: string): Found {
  const [row] = rows;
  if (rows.length !== 1 || row === undefined) {
    throw new Error(
      `Backup read of ${tableName} found ${String(rows.length)} rows, expected exactly one`,
    );
  }
  return row;
}

/** The cross-check's answer is the text of a bigint; a value of any other kind is not what the statement selects. */
function sequenceNumberTextOf(row: Row): string {
  const value = row["sequence_number"];
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  throw unexpectedAnswer(READ_EXPORT);
}
