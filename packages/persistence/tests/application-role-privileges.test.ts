import {
  CURRENT_SCHEMA_VERSION,
  DIGEST_STOPPING_STATUSES,
  DIGEST_WINDOW_MS,
  KITCHEN_L_DESIGN,
  grantKeyOf,
  reversalKeyOf,
  spendKeyOf,
} from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import type { NeonQueryFunction } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";
import type { TestContext } from "vitest";

import {
  countListedStatement,
  deleteKitchenStatement,
  duplicateStatement,
  exportAllStatement,
  hideKitchenStatement,
  listFirstPageStatement,
  listPageAfterStatement,
  lockKitchenStatement,
  markSentStatement,
  measureExportStatement,
  renameStatement,
} from "../src/account-kitchen-statements.js";
import { exportedKitchenNotesStatement } from "../src/account-kitchen-notes-statement.js";
import {
  pruneDaysBeforeStatement,
  spendOneStatement,
  usedOnStatement,
} from "../src/daily-allowance-statements.js";
import { expiryOfStatement } from "../src/premium-pass-statements.js";
import {
  creditBalanceStatement,
  creditEntryStatement,
  creditLedgerStatement,
  reversalStandingStatement,
  reverseGrantStatement,
  spendCreditsStatement,
} from "../src/credit-ledger-statements.js";
import {
  attachPaymentIdStatement,
  createIntentStatement,
  grantFromIntentStatement,
  intentStatement,
  moveIntentStatement,
  recordEventStatement,
  reverseGrantOfIntentStatement,
  settleTransitionStatement,
  settlementStandingStatement,
} from "../src/payment-intent-statements.js";
import {
  changePasswordStatements,
  completeResetStatements,
  confirmEmailStatement,
  createUnverifiedStatement,
  fillProfileBlanksStatement,
  findByIdStatement,
  findByLiveTokenStatement,
  findByNormalFormStatement,
  findProfileStatement,
  issueTokenStatement,
  replacePasswordHashStatement,
  replaceUnverifiedRegistrationStatement,
  updateProfileStatement,
} from "../src/account-statements.js";
import {
  confirmEmailChangeStatement,
  findRevertAddressStatement,
  isAddressReservedStatement,
  issueEmailChangeTokenStatement,
  lockTokenAccountStatement,
  retireEmailChangeTokensStatement,
  revertEmailChangeStatement,
  revokeSessionsOfUsedTokenStatement,
} from "../src/account-email-change-statements.js";
import {
  createSessionStatement,
  findLiveStatement,
  revokeAllSessionsOfAccountStatement,
  revokeSessionStatement,
  touchSessionStatement,
} from "../src/session-statements.js";
import type {
  StatementListBuilder,
  StatementScope,
} from "../src/scoped-executor.js";
import {
  readAvailabilityAtStatement,
  readCurrentAvailabilityStatement,
  setItemActiveStatement,
} from "../src/catalogue-availability-statements.js";
import {
  loadOwnThumbnailStatement,
  storeThumbnailStatement,
} from "../src/design-thumbnail-statements.js";
import {
  readKitchenDefaultsStatement,
  saveKitchenDefaultsStatement,
} from "../src/kitchen-defaults-statements.js";
import {
  countDesignsChoosingTierStatement,
  countDesignsPlacingBodiesStatement,
  readDesignPageStatement,
} from "../src/kitchen-usage-statements.js";
import {
  contactSubmissionByClientRequestIdStatement,
  latestSentReferenceStatement,
  markNotifiedStatement,
  upsertContactSubmissionStatement,
} from "../src/contact-submission-statements.js";
import {
  claimDigestDayStatement,
  claimedDayStatement,
  listDigestEligibleStatement,
  markSeenStatement,
  recordDigestedStatement,
} from "../src/kitchen-change-statements.js";
import {
  deletedItemsJsonOf,
  listVersionsStatement,
  publishStatement,
  readActiveVersionStatement,
  readDraftStatement,
  readVersionStatement,
  seedPriceBookStatement,
  writeDraftStatement,
} from "../src/price-book-statements.js";
import {
  isMarkerHeldStatement,
  readAcknowledgedStatement,
  recordAcknowledgedStatement,
  recordIfAbsentStatement,
} from "../src/price-notice-statements.js";
import { NeonOrganizationDirectory } from "../src/neon-organization-directory.js";
import {
  holdNameStatements,
  isNameHeldStatement,
  pruneExpiredSignUpsStatement,
} from "../src/provisioning-sign-up-store-statements.js";
import {
  prunePlatformExpiredStatement,
  totalsOfPlatformWindowStatement,
  upsertPlatformHitsStatement,
} from "../src/platform-rate-limit-statements.js";
import { appendPriceVersionStatement } from "../src/append-price-version-for-tests.js";
import { createNeonPriceDashboardRowSource } from "../src/price-dashboard-row-source.js";
import {
  availabilityHeadStatement,
  changePageStatement,
  kitchenDefaultsExportStatement,
  translationDraftStatement,
  translationVersionPageStatement,
  unauditedTranslationVersionsStatement,
  versionPageStatement,
} from "../src/price-dashboard-row-statements.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  PREPARED_RECORD,
  prepareStaffAuditRecord,
} from "../src/staff-audit-store.js";
import { staffAuditInsertStatement } from "../src/neon-staff-audit-store.js";
import { staffAuditPageStatement } from "../src/staff-audit-statements.js";
import {
  addNoteStatement,
  saveStatusStatement,
  sessionStatementInputOf,
  statusFactsStatement,
  unhideStatement,
} from "../src/staff-kitchen-actions-statements.js";
import * as translationStatements from "../src/translation-statements.js";
import {
  insertUnlessHeldStatement,
  selectPublishedNearStatement,
} from "../src/preset-statements.js";
import {
  requireValidPresetToRecord,
  storedFinishJsonOf,
} from "../src/preset-validation.js";
import {
  bindWorkingCopyStatement,
  bindingOfStatement,
  deleteAndClearStatement,
  listLiveStatement,
  loadLiveContentStatement,
  loadLiveImageStatement,
  lockLivePresetsStatement,
  moveSettleStatement,
  moveShiftStatement,
  recordFromKitchenStatement,
  replaceContentStatement,
  setVisibilityStatement,
} from "../src/staff-preset-statements.js";
import {
  madeFromKitchenEntryOf,
  planReplacement,
} from "../src/staff-preset-store.js";
import type { PresetToRecord } from "../src/preset-repository.js";
import {
  RECORD_REPORT_WRITE_POSITION,
  recordReportStatements,
} from "../src/csp-report-statements.js";
import {
  pruneExpiredStatement,
  totalsOfWindowStatement,
  upsertHitsStatement,
} from "../src/rate-limit-statements.js";
import {
  claimVisitorDesignsStatement,
  countClaimableStatement,
  loadAuthorizedStatement,
  loadDesignStatement,
  loadEditableByAccountStatement,
  loadEditableByWriteTokenStatement,
  loadOwnedStatement,
  mintStatements,
  resumeStatement,
  saveByAccountStatement,
  saveByWriteTokenStatement,
} from "../src/configuration-statements.js";
import { designPageStatement } from "../src/design-row-statements.js";
import { openDatabase } from "../src/open-database.js";
import { readDatabaseUrl } from "../src/read-database-url.js";
import {
  issueStatementsByAccount,
  issueStatementsByWriteToken,
  loadSharedStatement,
  revokeByAccountStatement,
  revokeByWriteTokenStatement,
  statusByAccountStatement,
  statusByWriteTokenStatement,
} from "../src/share-link-statements.js";
import {
  loadViewStatement,
  recordViewStatement,
} from "../src/sent-kitchen-view-statements.js";
import {
  parseOrganizationId,
  UNMAPPED_HOST,
} from "../src/organization-directory.js";
import {
  staffChangedCountStatement,
  staffKitchenListStatement,
  staffKitchenNotesStatement,
  staffKitchenStatement,
} from "../src/staff-kitchen-statements.js";
import {
  ROW_SECURITY_MESSAGE,
  refusalUnderContext,
} from "./support/application-role-transactions.js";
import { builtOnAttempt } from "./support/built-statements.js";
import { columnsHolding, columnsOf } from "./support/column-privileges.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import { recordedStatement } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
import {
  PERSONAL_COLUMNS,
  READABLE_COLUMNS_GRANTED,
  UPDATABLE_COLUMNS,
} from "./support/contact-submission-columns.js";
import {
  describeWhereTheRunIs,
  readConnectionFacts,
  reasonsTheConnectionIsNotTheApplicationRole,
} from "./support/connection-facts.js";
import type { ConnectionFacts } from "./support/connection-facts.js";
import {
  DIGEST_A,
  aCallbackSubmission,
  aDesignSubmission,
} from "./support/contact-submission-fixtures.js";
import { aFullRow, markOf } from "./support/csp-report-fixtures.js";
import {
  DELETE_NOT_GRANTED_SKIP_REASON,
  presetsDeleteGrantStateOf,
} from "./support/presets-delete-grant.js";
import type { PresetsDeleteGrantState } from "./support/presets-delete-grant.js";
import {
  TABLE_PRIVILEGES_EVERY_SERVER_KNOWS,
  privilegesHeldOn,
  privilegesHeldWithGrantOption,
  tablePrivilegesTheServerKnows,
} from "./support/table-privileges.js";

/**
 * M2 work item 8: the application connects with a least-privilege role, not the database owner.
 *
 * These assertions run against whatever `DATABASE_URL` actually points at, which on a developer's machine can be
 * production, so they fail if the application is ever repointed at an owner-level connection, or if someone grants
 * the application role more than it needs.
 *
 * Safe on any credential (criterion 13). Everything is asked of the catalog with `select`. Before any test, the
 * connection is shown to be no superuser, to inherit no role and not to own `designs`; if that cannot be shown, every
 * test fails with what was found and nothing more is sent. A statement that would destroy or create something if it
 * were allowed (`truncate`, `drop table`, `create table`) is never sent: what it proved is read from the catalog. The
 * only statements sent besides reads are deletes of a row that does not exist, only after the catalog has said the
 * role may not delete from that table, and one insert into `contact_submission_views` naming a request id that
 * `contact_submissions`' own check forbids, so the reference refuses it and it can store nothing. Against `presets`
 * only `explain` is sent, which plans a statement and never runs it.
 */
const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);
if (!hasLiveDatabase) {
  console.warn(
    "[live-suite skipped] the application's database role, the csp_reports and csp_report_cursor grant checks " +
      "(8Q2 criterion 7), the contact_submission_views grant checks (8V criterion 13) and the presets grant check " +
      "(M8C wave P1, ADR 0168 exception 1) included: DATABASE_URL, " +
      "which these checks need to be the application role's connection, is not set. Nothing here was asserted.",
  );
}

let establishedConnection: Promise<ConnectionFacts> | undefined;

/** Memoised, so the run says once where it is and every test sees the same refusal. */
function requireTheApplicationRole(): Promise<ConnectionFacts> {
  establishedConnection ??= establishTheApplicationRole();
  return establishedConnection;
}

async function establishTheApplicationRole(): Promise<ConnectionFacts> {
  const facts = await readConnectionFacts(neon(readDatabaseUrl()));
  const whereTheRunIs = describeWhereTheRunIs(facts);
  console.info(`[application-role-privileges] ${whereTheRunIs}`);
  const reasons = reasonsTheConnectionIsNotTheApplicationRole(facts);
  if (reasons.length > 0) {
    throw new Error(
      `Refusing to run the privilege tests: the connection ${whereTheRunIs} is not the application role, because ` +
        `${reasons.join("; ")}. Nothing more was sent.`,
    );
  }
  return facts;
}

/** A test that first establishes the connection, so a failed guard fails the test and never skips it. */
function guardedTest(
  name: string,
  body: (context: TestContext, facts: ConnectionFacts) => void | Promise<void>,
): void {
  it(name, async (context) => {
    await body(context, await requireTheApplicationRole());
  });
}

async function expectRefused(statement: string): Promise<void> {
  const sql = neon(readDatabaseUrl());
  await expect(sql.query(statement)).rejects.toThrow(
    /permission denied|must be owner/i,
  );
}

/** Sends a delete of a row that does not exist only once the catalog has said it will be refused. */
async function expectDeleteRefusedByCatalogThenByServer(
  tableName: string,
  statement: string,
): Promise<void> {
  const held = await privilegesHeldOn(neon(readDatabaseUrl()), tableName, [
    "DELETE",
  ]);
  expect(
    held,
    `the server says this role may delete from ${tableName}, so the probe was not sent`,
  ).toEqual([]);
  await expectRefused(statement);
}

const CONTACT_SUBMISSIONS = "public.contact_submissions";
const ORGANIZATION_SETTINGS = "public.organization_settings";
/** D2 of the M20 W4 plan: the columns the settings editor writes, written out here and not read from the repository.
 *  `organization_id` and the three `uses_deployment_` flags are not among them. */
const ORGANIZATION_SETTINGS_UPDATABLE_COLUMNS = [
  "locales",
  "default_locale",
  "display_name",
  "notification_address",
  "shop_phone_e164",
  "revision",
];
const PLATFORM_RATE_LIMIT_COUNTERS = "public.platform_rate_limit_counters";
const ORGANIZATION_SIGN_UPS = "public.organization_signups";
const DAILY_ALLOWANCE_USAGE = "public.daily_allowance_usage";
const ACCOUNT_PREMIUM_PASSES = "public.account_premium_passes";
/** The role that creates new organizations (M23). It exists on some databases only, and holds nothing on M21's tables. */
const PROVISIONING_ROLE = "app_provisioning";
/** D7 of the M21 W3 plan: the columns the spend's upsert names, written out here and not read from the repository.
 *  `used` is the only one an update may touch, so no key column moves. */
const DAILY_ALLOWANCE_INSERTABLE_COLUMNS = [
  "organization_id",
  "account_id",
  "day",
  "used",
];
const DAILY_ALLOWANCE_UPDATABLE_COLUMNS = ["used"];
const CREDIT_LEDGER_ENTRIES = "public.credit_ledger_entries";
const CREDIT_BALANCES = "public.credit_balances";
/** D15 of the M22 plan, written out here and not read from the repository. The ledger takes no `UPDATE`, so it is
 *  append-only by privilege; `created_at` is the database's; no key column of a balance may move. */
const CREDIT_LEDGER_INSERTABLE_COLUMNS = [
  "organization_id",
  "account_id",
  "idempotency_key",
  "kind",
  "credits",
  "reverses_key",
  "effect_ref",
];
const CREDIT_BALANCE_INSERTABLE_COLUMNS = [
  "organization_id",
  "account_id",
  "balance",
];
const CREDIT_BALANCE_UPDATABLE_COLUMNS = ["balance", "updated_at"];
const PAYMENT_INTENTS = "public.payment_intents";
const PROVIDER_EVENTS = "public.provider_events";
/** D15 of the M22 plan. `provider_payment_id` is set by an update once the provider names the payment, never by the
 *  insert; no column of a primary key may move, and no event row changes at all. */
const PAYMENT_INTENT_INSERTABLE_COLUMNS = [
  "organization_id",
  "account_id",
  "order_ref",
  "provider",
  "pack_id",
  "credits",
  "amount_minor",
  "currency",
  "status",
];
const PAYMENT_INTENT_UPDATABLE_COLUMNS = [
  "status",
  "provider_payment_id",
  "updated_at",
];
const PROVIDER_EVENT_INSERTABLE_COLUMNS = [
  "organization_id",
  "provider",
  "dedupe_key",
  "event_status",
];
/** ADR 0201 decision 6, with the notes that remove `password_hash` and `consent_version`: what a sign-up form may write, written out here and
 *  not read from the repository. `consumed_at`, `organization_id` and `created_at` are not among them. */
const SIGN_UP_INSERTABLE_COLUMNS = [
  "id",
  "token_hash",
  "slug",
  "display_name",
  "email",
  "email_normal_form",
  "locales",
  "default_locale",
  "expires_at",
];
/** Enough for availability, take-over and prune, and not an address, a hash of a token or an id. */
const SIGN_UP_READABLE_COLUMNS = ["slug", "expires_at", "consumed_at"];

/** The form's four statements, built by the store's own builders for a row that keeps the process's rules. */
function signUpFormStatements(): RecordedStatement[] {
  const signUp = {
    id: "signUpPlanProbe000001",
    tokenHash: "0123456789abcdef".repeat(4),
    slug: "plan-probe",
    displayName: "A probe",
    email: "probe@example.test",
    emailNormalForm: "probe@example.test",
    locales: ["ro"],
    defaultLocale: "ro",
  };
  return [
    ...holdNameStatements(recordedStatement, signUp),
    isNameHeldStatement(recordedStatement, signUp.slug),
    pruneExpiredSignUpsStatement(recordedStatement),
  ];
}
/** The privileges a column can carry. */
const COLUMN_PRIVILEGES = ["SELECT", "INSERT", "UPDATE", "REFERENCES"];
/** An id the column's check cannot hold (it has spaces and a colon), so no row can carry it and a probe that were
 *  allowed would still touch nothing. */
const NO_SUCH_REQUEST_ID = "no such request: a probe";

function quoted(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

/** Not `WITH GRANT OPTION`. A role that could pass on what it holds would make the grant wider than the owner's
 *  statement, and `has_table_privilege` and `has_column_privilege` both take the privilege with the suffix. */
async function expectNothingHeldWithGrantOption(
  sql: NeonQueryFunction<false, false>,
  tableName: string,
  knownTablePrivileges: readonly string[],
): Promise<void> {
  expect(
    await privilegesHeldWithGrantOption(sql, tableName, knownTablePrivileges),
  ).toEqual([]);
  for (const privilege of COLUMN_PRIVILEGES) {
    expect(
      await columnsHolding(sql, tableName, `${privilege} WITH GRANT OPTION`),
    ).toEqual([]);
  }
}

/** Sends, for each column the catalog says is not held, the one statement that would touch and show nothing if it were
 *  allowed. The delete's privilege was shown absent by the caller. */
async function expectEveryColumnProbeRefused(
  columns: readonly string[],
  held: {
    readonly readable: readonly string[];
    readonly updatable: readonly string[];
  },
): Promise<void> {
  for (const column of columns.filter(
    (name) => !held.readable.includes(name),
  )) {
    await expectRefused(
      `select ${quoted(column)} from ${CONTACT_SUBMISSIONS} where false`,
    );
  }
  for (const column of columns.filter(
    (name) => !held.updatable.includes(name),
  )) {
    await expectRefused(
      `update ${CONTACT_SUBMISSIONS} set ${quoted(column)} = ${quoted(column)} ` +
        `where client_request_id = '${NO_SUCH_REQUEST_ID}'`,
    );
  }
  await expectRefused(
    `delete from ${CONTACT_SUBMISSIONS} where client_request_id = '${NO_SUCH_REQUEST_ID}'`,
  );
}

const CSP_REPORTS = "public.csp_reports";
const CSP_REPORT_CURSOR = "public.csp_report_cursor";
/** The grant of ADR 0162, held exactly: `ON CONFLICT DO UPDATE` and the cursor's `UPDATE ... RETURNING` need these and
 *  nothing more, and a row leaves only by being overwritten. */
const CSP_REPORTS_PRIVILEGES = ["INSERT", "SELECT", "UPDATE"];
const CSP_REPORT_CURSOR_PRIVILEGES = ["SELECT", "UPDATE"];
/** The server's code for "permission denied", which a message regular expression could mistake for another refusal. */
const INSUFFICIENT_PRIVILEGE = "42501";

/** Skips, with the reason criterion 7 names, until the owner has applied `0009`: never a failure, never a pass. */
async function skipUnlessTheCspTablesExist(
  context: TestContext,
): Promise<void> {
  const [probe] = (await neon(readDatabaseUrl())`
    select to_regclass(${CSP_REPORTS}::text) is not null as reports_exist,
      to_regclass(${CSP_REPORT_CURSOR}::text) is not null as cursor_exists
  `) as { reports_exist: boolean; cursor_exists: boolean }[];
  context.skip(
    probe?.reports_exist !== true,
    `${CSP_REPORTS} does not exist yet on this database`,
  );
  context.skip(
    probe?.cursor_exists !== true,
    `${CSP_REPORT_CURSOR} does not exist yet on this database`,
  );
}

const CONTACT_SUBMISSION_VIEWS = "public.contact_submission_views";
/** The grant of the 8V plan's D3: `record` inserts and reads back, `load` reads, and nothing revokes or deletes. */
const CONTACT_SUBMISSION_VIEWS_PRIVILEGES = ["INSERT", "SELECT"];
/** The server's code for a row whose reference names no row of the referenced table. */
const FOREIGN_KEY_VIOLATION = "23503";

/** Skips, with the reason criterion 13 names, until the owner has applied `0010`: never a failure, never a pass. */
async function skipUnlessTheViewsTableExists(
  context: TestContext,
): Promise<void> {
  const [probe] = (await neon(readDatabaseUrl())`
    select to_regclass(${CONTACT_SUBMISSION_VIEWS}::text) is not null as exists
  `) as { exists: boolean }[];
  context.skip(
    probe?.exists !== true,
    `${CONTACT_SUBMISSION_VIEWS} does not exist yet on this database`,
  );
}

const PRESETS = "public.presets";
/** The table-level grant is `SELECT` (ADR 0112 decision 1), plus `DELETE` once the owner's runbook-only grant is issued
 *  (ADR 0186 decision 11); `presetsDeleteGrantStateOf` reads which. Column updates are asserted separately. */
const PRESETS_DELETE_PROBE = `explain delete from ${PRESETS} where id = '${"0".repeat(21)}'`;
/** Added to every tenant table by `0037` to `0042`. It is readable wherever `SELECT` is granted on the whole table and
 *  writable wherever `INSERT` or `UPDATE` is, until the family waves narrow the grants; a table granted by column does
 *  not expose it. */
const ORGANIZATION_ID = "organization_id";
/** The twelve columns the grant names for `INSERT` (`0011`'s eleven, and `organization_id` once the W6b grant is issued),
 *  written out here and not read from the repository, so a column added to the table or to the grant is unnoticed until
 *  someone names it. Sorted in the test, as `READABLE_COLUMNS` is, because the catalog's order depends on the collation. */
const PRESETS_INSERTABLE_COLUMNS = [
  ORGANIZATION_ID,
  "id",
  "shape",
  "wall_a_mm",
  "wall_b_mm",
  "wall_c_mm",
  "height_mm",
  "schema_version",
  "design_document",
  "typed_name",
  "thumbnail",
  "thumbnail_type",
];

/** The organization the planned statements are built under: a plan reads the catalogue, never a row. */
const PROBE_ORGANIZATION = parseOrganizationId(3);
/** Left out of the grant on purpose: with `INSERT` on `created_at` a leaked credential could stamp a row with a
 *  far-future time and keep it first in every listing, and with it on `status` it could insert a row already hidden. */
const PRESETS_COLUMNS_THE_ROLE_CANNOT_INSERT = ["created_at", "status"];

/** The column migration `0031` adds. Written out here, not read from the repository, as the lists above are. A
 *  preset is born unplaced, so `INSERT (sort_position)` is never granted: with it a leaked credential could insert a row
 *  already first in every listing. */
const PRESETS_SORT_POSITION = "sort_position";

/** The exact column `UPDATE` grant once `0031` and its grant are in (ADR 0186 decision 2): hide and show, and the order.
 *  `0032` widens it, and later waves widen it again in their own migrations; until `0032`'s columns exist, this is the
 *  whole set. */
const PRESETS_UPDATABLE_COLUMNS_AFTER_0031 = ["sort_position", "status"];

/** The two columns migration `0032` adds. Written out here, not read from the repository. */
const PRESETS_CONTENT_REVISION = "content_revision";
const PRESETS_FINISH = "finish";

/** What `0032`'s grant adds to the `UPDATE` set: the content a preset update replaces, and its revision. */
const PRESETS_CONTENT_COLUMNS_UPDATABLE_AFTER_0032 = [
  "design_document",
  "schema_version",
  "typed_name",
  "thumbnail",
  "thumbnail_type",
  PRESETS_CONTENT_REVISION,
  PRESETS_FINISH,
];

/** The exact column `UPDATE` grant once `0032` and its grant are in: nine columns, sorted. */
const PRESETS_UPDATABLE_COLUMNS_AFTER_0032 = [
  ...PRESETS_UPDATABLE_COLUMNS_AFTER_0031,
  ...PRESETS_CONTENT_COLUMNS_UPDATABLE_AFTER_0032,
].sort();

/** Columns no grant of any migration of M13 ever reaches (ADR 0186 decision 2, "never granted"): a preset is defined by
 *  its room, and by when it was made. */
const PRESETS_COLUMNS_NEVER_UPDATABLE = [
  "id",
  "created_at",
  "shape",
  "wall_a_mm",
  "wall_b_mm",
  "wall_c_mm",
  "height_mm",
];

/** The exact `UPDATE` set of the migrations applied to the database reached: none before `0031`, two after it, nine after
 *  `0032`. Only the state that matches the schema is green, so a grant ahead of or behind a migration fails. */
function updatableColumnsExpected(applied: {
  readonly hasSortPosition: boolean;
  readonly hasContentColumns: boolean;
}): string[] {
  if (applied.hasContentColumns) return PRESETS_UPDATABLE_COLUMNS_AFTER_0032;
  return applied.hasSortPosition ? PRESETS_UPDATABLE_COLUMNS_AFTER_0031 : [];
}

/** Skips, with the reason the M8C plan (section 4) names, until the owner has applied `0011`: never a failure, never a
 *  pass. */
async function skipUnlessThePresetsTableExists(
  context: TestContext,
): Promise<void> {
  const [probe] = (await neon(readDatabaseUrl())`
    select to_regclass(${PRESETS}::text) is not null as exists
  `) as { exists: boolean }[];
  context.skip(
    probe?.exists !== true,
    `${PRESETS} does not exist yet on this database`,
  );
}

/** Whether `0031` has been applied to the database reached: the column is the only thing that says so. */
async function presetsHaveSortPosition(): Promise<boolean> {
  const columns = await columnsOf(neon(readDatabaseUrl()), PRESETS);
  return columns.includes(PRESETS_SORT_POSITION);
}

/** Skips only for the column's absence, so on a database that has `0031` its arms are red until
 *  the owner's grant is issued and are never skipped for another reason. */
async function skipUnlessPresetsHaveSortPosition(
  context: TestContext,
): Promise<void> {
  await skipUnlessThePresetsTableExists(context);
  context.skip(
    !(await presetsHaveSortPosition()),
    `${PRESETS}.${PRESETS_SORT_POSITION} does not exist yet on this database (migration 0031)`,
  );
}

/** Whether `0032` has been applied to the database reached: both of its columns are there. */
async function presetsHaveContentColumns(): Promise<boolean> {
  const columns = await columnsOf(neon(readDatabaseUrl()), PRESETS);
  return (
    columns.includes(PRESETS_CONTENT_REVISION) &&
    columns.includes(PRESETS_FINISH)
  );
}

/** As for `0031`: skips only for the columns' absence, so on a database that has `0032` its arms are red until the
 *  owner's grants are issued and are never skipped for another reason. */
async function skipUnlessPresetsHaveContentColumns(
  context: TestContext,
): Promise<void> {
  await skipUnlessThePresetsTableExists(context);
  context.skip(
    !(await presetsHaveContentColumns()),
    `${PRESETS}.${PRESETS_CONTENT_REVISION} does not exist yet on this database (migration 0032)`,
  );
}

/** Which of the two states the role's table privileges on `presets` are in. Throws, naming them, for any other set. */
async function presetsDeleteGrantStateNow(): Promise<PresetsDeleteGrantState> {
  const sql = neon(readDatabaseUrl());
  const known = await tablePrivilegesTheServerKnows(sql);
  expect(known).toEqual(
    expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
  );
  return presetsDeleteGrantStateOf(await privilegesHeldOn(sql, PRESETS, known));
}

/**
 * The catalog and the server must agree: `explain delete` plans where the catalog says the role may delete and is refused
 * with 42501 where it says it may not. `explain` never runs, so no row is touched.
 */
async function expectTheServerToAgreeWithTheCatalogOnDeletingPresets(
  state: PresetsDeleteGrantState,
): Promise<void> {
  const failure = await failureOf(PRESETS_DELETE_PROBE);
  if (state === "granted") {
    expect(
      failure,
      "the catalog says the role may delete from presets, and the server refused to plan a delete",
    ).toBeUndefined();
    return;
  }
  expect(
    failure,
    "the catalog says the role may not delete from presets, and the server planned a delete",
  ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
}

/** Skips, with the reason the runbook's section names, while `DELETE` on `presets` is not granted. Never a failure. */
async function skipUnlessDeleteOnPresetsIsGranted(
  context: TestContext,
): Promise<void> {
  await skipUnlessPresetsHaveSortPosition(context);
  context.skip(
    (await presetsDeleteGrantStateNow()) === "not-granted",
    DELETE_NOT_GRANTED_SKIP_REASON,
  );
}

const STAFF_AUDIT_EVENTS = "public.staff_audit_events";

/** Skips, with the reason named, while the role cannot name `organization_id` in an insert of an audit row (W5's grant):
 *  the statements that write one are refused with 42501 until then. Never a pass without the plan, never a failure. */
async function skipUnlessAuditRowsMayNameTheOrganization(
  context: TestContext,
): Promise<void> {
  await skipUnlessTheTableExists(context, STAFF_AUDIT_EVENTS);
  const insertable = await columnsHolding(
    neon(readDatabaseUrl()),
    STAFF_AUDIT_EVENTS,
    "INSERT",
  );
  context.skip(
    !insertable.includes(ORGANIZATION_ID),
    `${STAFF_AUDIT_EVENTS}.${ORGANIZATION_ID} has no INSERT grant for this role yet (the W5 grant), so an audit row cannot be planned`,
  );
}

/** One statement of a builder that takes the executor's scope, built under the probe organization. A builder is given its
 *  scope only by an executor, so this goes through a recording one. */
async function statementBuiltUnderProbe(
  build: (scope: StatementScope<RecordedStatement>) => RecordedStatement,
): Promise<RecordedStatement> {
  const [statement] = await statementsBuiltUnder(
    PROBE_ORGANIZATION,
    (scope) => [build(scope)],
  );
  if (statement === undefined) throw new Error("the builder made no statement");
  return statement;
}

/** The staff preset store's delete, built by the function the store sends it from, for two presets. */
function deleteStatementUnderProbe(): Promise<RecordedStatement> {
  const presetId = "0".repeat(21);
  const ids = [presetId, "1".repeat(21)];
  return statementBuiltUnderProbe((scope) =>
    deleteAndClearStatement(scope, {
      session: {
        sessionTokenHash: "a".repeat(64),
        idleLifetimeSeconds: { client: 1, operator: 1, administrator: 1 },
      },
      presetId,
      expectedOrder: ids,
      remaining: ids.slice(1),
      audit: {
        eventId: "2".repeat(21),
        entry: { action: "preset-deleted", detail: { presetId, from: 1 } },
      },
    }),
  );
}

/** How many grants to `PUBLIC` (grantee 0) the table's access list holds. A null list holds none. */
async function grantsToPublicOn(
  sql: NeonQueryFunction<false, false>,
  tableName: string,
): Promise<number> {
  const [row] = (await sql`
    select count(a.grantee)::int as granted
    from pg_class c
    left join lateral aclexplode(c.relacl) a on a.grantee = 0
    where c.oid = ${tableName}::regclass
  `) as { granted: number }[];
  return row?.granted ?? -1;
}

/** The columns of `tableName` on which `PUBLIC` holds a privilege of its own, as a column-level ACL entry. The table's
 *  ACL, read by `grantsToPublicOn`, does not hold these. Sorted. */
async function columnsGrantedToPublic(
  sql: NeonQueryFunction<false, false>,
  tableName: string,
): Promise<string[]> {
  const rows = (await sql`
    select distinct a.attname::text as column_name
    from pg_attribute a
    cross join lateral aclexplode(a.attacl) as entry
    where a.attrelid = ${tableName}::regclass and a.attnum > 0 and not a.attisdropped and entry.grantee = 0
    order by column_name
  `) as { column_name: string }[];
  return rows.map((row) => row.column_name);
}

/** A kitchen of the shape the repository's `record` takes, with the room of its own design. */
function aPresetToRecord(): PresetToRecord {
  const { room } = KITCHEN_L_DESIGN;
  return {
    shape: "L",
    walls: { aMm: room.widthMm, bMm: room.depthMm },
    heightMm: room.heightMm,
    design: KITCHEN_L_DESIGN,
    thumbnail: Uint8Array.of(1, 2, 3),
    thumbnailType: "image/png",
  };
}

/** The staff statements that name a `0032` column (`finish`, `content_revision`), so the ones planned only where that
 *  column is. */
const LIST_LIVE_PROBE_NAME = "list of live presets";
const LOAD_CONTENT_PROBE_NAME = "content of a live preset";
const PROBES_NEEDING_CONTENT_COLUMNS: readonly string[] = [
  LIST_LIVE_PROBE_NAME,
  LOAD_CONTENT_PROBE_NAME,
];
/** The staff statements that write an audit row, so that name `organization_id` in an insert into the audit table. */
const PROBES_WRITING_AN_AUDIT_ROW: readonly string[] = [
  "visibility change with its audit row",
  "first pass of a move with its audit row",
  "second pass of a move",
];

/** The staff preset store's statements, each built by the function the store sends it from, with values of the shape it
 *  sends. Named by what each does, so a statement the store gains is a name added here. Each is a builder of the
 *  executor's scope, so the statement is made under the probe organization, as the store makes it. */
function staffPresetStatementsUnderProbe(): Readonly<
  Record<
    string,
    (scope: StatementScope<RecordedStatement>) => RecordedStatement
  >
> {
  const session = {
    sessionTokenHash: "a".repeat(64),
    idleLifetimeSeconds: { client: 1, operator: 1, administrator: 1 },
  };
  const presetId = "0".repeat(21);
  const ids = [presetId, "1".repeat(21)];
  const eventId = "2".repeat(21);
  return {
    [LIST_LIVE_PROBE_NAME]: (scope) => listLiveStatement(scope),
    "image of a live preset": (scope) =>
      loadLiveImageStatement(scope, presetId),
    [LOAD_CONTENT_PROBE_NAME]: (scope) =>
      loadLiveContentStatement(scope, presetId),
    "lock on every live preset": (scope) => lockLivePresetsStatement(scope),
    "visibility change with its audit row": (scope) =>
      setVisibilityStatement(scope, {
        session,
        presetId,
        status: "hidden",
        audit: {
          eventId,
          entry: { action: "preset-hidden", detail: { presetId } },
        },
      }),
    "first pass of a move with its audit row": (scope) =>
      moveShiftStatement(scope, {
        session,
        expectedOrder: ids,
        nextOrder: [...ids].reverse(),
        audit: {
          eventId,
          entry: {
            action: "preset-moved",
            detail: { presetId, from: 1, to: 2 },
          },
        },
      }),
    "second pass of a move": (scope) =>
      moveSettleStatement(scope, {
        session,
        nextOrder: [...ids].reverse(),
        eventId,
      }),
  };
}

/** The staff preset store's content replacement, built by the function the store sends it from, for the reference
 *  kitchen's own room and no typed name (so the cleared-name value is planned too). */
function contentReplacementStatementUnderProbe(): Promise<RecordedStatement> {
  const presetId = "0".repeat(21);
  return statementBuiltUnderProbe((scope) =>
    replaceContentStatement(scope, {
      plan: planReplacement({
        session: {
          sessionTokenHash: "a".repeat(64),
          idleLifetimeSeconds: { client: 1, operator: 1, administrator: 1 },
        },
        presetId,
        expectedRevision: 1,
        design: KITCHEN_L_DESIGN,
        thumbnail: Uint8Array.of(1, 2, 3),
        thumbnailType: "image/png",
      }),
      audit: {
        eventId: "2".repeat(21),
        entry: { action: "preset-edited", detail: { presetId } },
      },
    }),
  );
}

/** The staff preset store's preset-from-a-kitchen insert with its audit row, built by the function the store sends it
 *  from, for the reference kitchen. */
function recordFromKitchenStatementUnderProbe(
  scope: StatementScope<RecordedStatement>,
): RecordedStatement {
  const preset = aPresetToRecord();
  return recordFromKitchenStatement(scope, {
    session: {
      sessionTokenHash: "a".repeat(64),
      idleLifetimeSeconds: { client: 1, operator: 1, administrator: 1 },
    },
    presetId: "0".repeat(21),
    preset,
    documentJson: requireValidPresetToRecord(preset),
    finishJson: storedFinishJsonOf(preset.design),
    kitchen: { designId: A_PROBE_ID, subjectAccountId: A_PROBE_ID },
    audit: {
      eventId: "2".repeat(21),
      entry: madeFromKitchenEntryOf("0".repeat(21)),
    },
  });
}

/** The staff preset store's working-copy binding and the read of it, built by the functions the store sends them from. */
function bindingStatementsUnderProbe(
  scope: StatementScope<RecordedStatement>,
): readonly RecordedStatement[] {
  return [
    bindWorkingCopyStatement(scope, {
      session: {
        sessionTokenHash: "a".repeat(64),
        idleLifetimeSeconds: { client: 1, operator: 1, administrator: 1 },
      },
      designId: A_PROBE_ID,
      presetId: A_PROBE_ID,
    }),
    bindingOfStatement(scope, A_PROBE_ID),
  ];
}

/** A repository statement, planned and never run, with the values it sends. */
function explainOfThePresetStatement(
  statement: RecordedStatement,
): Promise<unknown> {
  return neon(readDatabaseUrl()).query(`explain ${statement.numberedText}`, [
    ...statement.values,
  ]);
}

/** What the server answered a repository statement's plan with: the failure it raised, or `undefined` when it planned. */
function failureOfPlanning(statement: RecordedStatement): Promise<unknown> {
  return explainOfThePresetStatement(statement).then(
    () => undefined,
    (failure: unknown) => failure,
  );
}

type StatementBuilder = (
  scope: StatementScope<RecordedStatement>,
) => RecordedStatement;

/**
 * Builds each named statement under the probe organization, with its own builder, and plans it as the application role.
 * Every refusal is listed under the statement's name, with its SQLSTATE, so a grant that is missing names each
 * statement that needs it.
 */
async function expectPlannedUnderProbeOrganization(
  builders: Readonly<Record<string, StatementBuilder>>,
): Promise<void> {
  const entries = Object.entries(builders);
  const statements = await statementsBuiltUnder(PROBE_ORGANIZATION, (scope) =>
    entries.map(([, build]) => build(scope)),
  );
  const refusals: string[] = [];
  for (const [index, statement] of statements.entries()) {
    const failure = await failureOfPlanning(statement);
    if (failure !== undefined) {
      refusals.push(`${entries[index]?.[0] ?? "?"}: ${refusalOf(failure)}`);
    }
  }
  expect(refusals).toEqual([]);
}

function refusalOf(failure: unknown): string {
  const { code, message } = failure as { code?: string; message?: string };
  return `refused ${code ?? "without a SQLSTATE"}: ${message ?? ""}`;
}

/** Whether the database reached holds the table. A read of the catalog; it sends nothing to the table. */
async function tableExists(tableName: string): Promise<boolean> {
  const [probe] = (await neon(readDatabaseUrl())`
    select to_regclass(${tableName}::text) is not null as exists
  `) as { exists: boolean }[];
  return probe?.exists === true;
}

/** What the server answered a statement with, as the failure it raised or `undefined` when it raised none. */
function failureOf(statement: string): Promise<unknown> {
  return neon(readDatabaseUrl())
    .query(statement)
    .then(
      () => undefined,
      (failure: unknown) => failure,
    );
}

/** The store's own write, built by the store's own builder under the probe organization, planned and never run. */
async function explainOfTheStoresStatement(): Promise<unknown> {
  const statements = await statementsBuiltUnder(PROBE_ORGANIZATION, (scope) =>
    recordReportStatements(scope, aFullRow(markOf("a"))),
  );
  const write = statements[RECORD_REPORT_WRITE_POSITION];
  if (write === undefined) throw new Error("the round trip held no write");
  return explainOfThePresetStatement(write);
}

/** The three statements of the rate-limit store, built by its own builders under the probe organization. */
function rateLimitStatementsUnderProbe(): Promise<RecordedStatement[]> {
  const window = {
    startsAt: "2001-01-01T00:00:00.000Z",
    endsAt: "2001-01-01T01:00:00.000Z",
  };
  return statementsBuiltUnder(PROBE_ORGANIZATION, (scope) => [
    upsertHitsStatement(scope, {
      keys: ["a".repeat(64)],
      starts: [window.startsAt],
      ends: [window.endsAt],
    }),
    pruneExpiredStatement(scope, window.endsAt),
    totalsOfWindowStatement(scope, { ...window, figure: 3 }),
  ]);
}

/** The three statements of the platform counter's store, built by its own builders and numbered for `explain`. */
function platformCounterStatementsUnderProbe(): RecordedStatement[] {
  const window = {
    startsAt: "2001-01-01T00:00:00.000Z",
    endsAt: "2001-01-01T01:00:00.000Z",
  };
  return [
    upsertPlatformHitsStatement(recordedStatement, {
      keys: ["a".repeat(64)],
      starts: [window.startsAt],
      ends: [window.endsAt],
    }),
    prunePlatformExpiredStatement(recordedStatement, window.endsAt),
    totalsOfPlatformWindowStatement(recordedStatement, {
      ...window,
      figure: 3,
    }),
  ];
}

/**
 * What the application role is granted on one of the staff tables of migrations `0020` to `0022` (M8B Lot 3 wave L3-S1),
 * written out here and not read from a migration or a repository, so a column added to a table or to a grant is
 * unnoticed until someone names it. The lists are sorted in the test, because the catalog's order depends on the
 * collation.
 */
interface StaffTableGrant {
  readonly table: string;
  /** Every column the table has. */
  readonly columns: readonly string[];
  /** The columns of the `INSERT` grant. */
  readonly insertable: readonly string[];
  /** The columns of the `UPDATE` grant. */
  readonly updatable: readonly string[];
  /** The tail of an insert that names a column left out of the grant on purpose (a stamped column, or any column of a
   *  seeded singleton), so that a leaked credential cannot write it: type-correct, so the refusal is for privilege.
   *  `null` when every column of the table is in the `INSERT` grant, so no insert can be refused for a column. */
  readonly refusedInsertTail: string | null;
  /** A column left out of the `UPDATE` grant. */
  readonly notUpdatable: string;
  /** The tail of an insert of the shape the store will send, naming only granted columns; `null` for a table the
   *  application role never inserts into (a seeded singleton). */
  readonly insertTail: string | null;
  /** The tail of an update of the shape the store will send, naming only granted columns; `null` for a table the store
   *  updates through the insert above, or never. */
  readonly updateTail: string | null;
}

const A_PROBE_ID = "0".repeat(21);

const DESIGN_THUMBNAILS = "public.design_thumbnails";
/** The table-level grant of ADR 0181 d3: the picture is written, read and deleted with its kitchen. `UPDATE` is by column. */
const DESIGN_THUMBNAILS_TABLE_PRIVILEGES = ["DELETE", "INSERT", "SELECT"];
const DESIGN_THUMBNAILS_COLUMNS = [
  "captured_at",
  "design_id",
  "image",
  "image_type",
  "organization_id",
  "revision",
];
/** The columns of the `UPDATE` grant. `design_id` is left out so a picture can never be moved to another design. */
const DESIGN_THUMBNAILS_UPDATABLE_COLUMNS = [
  "captured_at",
  "image",
  "image_type",
  "revision",
];

const PRESET_WORKING_COPIES = "public.preset_working_copies";
const TRANSLATION_VERSIONS = "public.translation_versions";
/** The `INSERT` grant of `0033`, sorted, written out here and not read from the migration or the statement. */
const PRESET_WORKING_COPIES_INSERTABLE_COLUMNS = [
  "created_by_account_id",
  "design_id",
  ORGANIZATION_ID,
  "preset_id",
];

/** The two platform tables of `0036` and the columns the grant names, sorted, written out here and not read from the
 *  migration: a column added to a table is unreadable until someone names it in a grant and here. */
const ORGANIZATION_TABLES: readonly {
  readonly table: string;
  readonly columns: readonly string[];
  readonly refusedWrites: readonly string[];
}[] = [
  {
    table: "public.organizations",
    columns: [
      "created_at",
      "display_name",
      "id",
      "is_fallback_for_unmapped_hosts",
      "kind",
      "slug",
      "status",
    ],
    refusedWrites: [
      "explain insert into public.organizations (slug, kind, display_name) values ('probe', 'consumer', 'probe')",
      "explain update public.organizations set slug = slug",
      "explain delete from public.organizations where id = 0",
    ],
  },
  {
    table: "public.organization_domains",
    columns: ["host", "is_canonical", "kind", "organization_id", "verified_at"],
    refusedWrites: [
      "explain insert into public.organization_domains (host, organization_id, kind) values ('probe', 0, 'probe')",
      "explain update public.organization_domains set kind = kind",
      "explain delete from public.organization_domains where host = 'probe'",
    ],
  },
];

const STAFF_TABLE_GRANTS: readonly StaffTableGrant[] = [
  {
    table: "public.staff_audit_events",
    columns: [
      "organization_id",
      "id",
      "occurred_at",
      "actor_account_id",
      "action",
      "design_id",
      "subject_account_id",
      "detail",
    ],
    insertable: [
      "id",
      "actor_account_id",
      "action",
      "design_id",
      "subject_account_id",
      "detail",
      ORGANIZATION_ID,
    ],
    updatable: [],
    refusedInsertTail: "(occurred_at) values (now())",
    notUpdatable: "action",
    updateTail: null,
    insertTail: `(id, actor_account_id, action) values ('${A_PROBE_ID}', '${A_PROBE_ID}', 'kitchen-opened')`,
  },
  {
    table: "public.design_notes",
    columns: [
      "organization_id",
      "id",
      "design_id",
      "author_account_id",
      "body",
      "created_at",
    ],
    insertable: [
      "id",
      "design_id",
      "author_account_id",
      "body",
      ORGANIZATION_ID,
    ],
    updatable: [],
    refusedInsertTail: "(created_at) values (now())",
    notUpdatable: "body",
    updateTail: null,
    insertTail: `(id, design_id, author_account_id, body) values ('${A_PROBE_ID}', '${A_PROBE_ID}', '${A_PROBE_ID}', 'a probe')`,
  },
  {
    table: "public.design_request_states",
    columns: [
      "organization_id",
      "design_id",
      "status",
      "changed_by_account_id",
      "changed_at",
    ],
    insertable: [
      "design_id",
      "status",
      "changed_by_account_id",
      ORGANIZATION_ID,
    ],
    updatable: ["status", "changed_by_account_id", "changed_at"],
    refusedInsertTail: "(changed_at) values (now())",
    notUpdatable: "design_id",
    updateTail: null,
    insertTail:
      `(design_id, status, changed_by_account_id) values ('${A_PROBE_ID}', 'new', '${A_PROBE_ID}') ` +
      "on conflict (design_id) do update set status = excluded.status, " +
      "changed_by_account_id = excluded.changed_by_account_id, changed_at = now()",
  },
  {
    table: "public.price_book_versions",
    columns: [
      "organization_id",
      "id",
      "sequence_number",
      "label",
      "note",
      "book",
      "change_summary",
      "change_count",
      "published_at",
      "published_by_account_id",
    ],
    insertable: [
      "organization_id",
      "id",
      "sequence_number",
      "label",
      "note",
      "book",
      "change_summary",
      "change_count",
      "published_by_account_id",
    ],
    updatable: [],
    refusedInsertTail: "(published_at) values (now())",
    notUpdatable: "label",
    updateTail: null,
    insertTail: `(id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id) values ('${A_PROBE_ID}', 1, 'a probe', '', '{}'::jsonb, '[]'::jsonb, 0, '${A_PROBE_ID}')`,
  },
  {
    table: "public.price_book_draft",
    columns: [
      "organization_id",
      "singleton",
      "revision",
      "changes",
      "base_version_id",
      "updated_at",
      "updated_by_account_id",
    ],
    insertable: [],
    updatable: [
      "revision",
      "changes",
      "base_version_id",
      "updated_at",
      "updated_by_account_id",
    ],
    refusedInsertTail: "(revision) values (1)",
    notUpdatable: "singleton",
    updateTail:
      "set revision = revision + 1, changes = '[]'::jsonb, updated_at = now(), updated_by_account_id = null where revision = 0",
    insertTail: null,
  },
  {
    // M14 `0034`: the translations' published versions, append-only (the version is never edited and `published_at` is
    // the table's own).
    table: "public.translation_versions",
    columns: [
      "organization_id",
      "id",
      "sequence_number",
      "texts",
      "reviews",
      "change_count",
      "published_at",
      "published_by_account_id",
    ],
    insertable: [
      "organization_id",
      "id",
      "sequence_number",
      "texts",
      "reviews",
      "change_count",
      "published_by_account_id",
    ],
    updatable: [],
    refusedInsertTail: "(published_at) values (now())",
    notUpdatable: "texts",
    updateTail: null,
    insertTail: `(id, sequence_number, texts, reviews, change_count, published_by_account_id) values ('${A_PROBE_ID}', 1, '{}'::jsonb, '{}'::jsonb, 0, '${A_PROBE_ID}')`,
  },
  {
    // M14 `0035`: the translation draft, a seeded singleton the application updates and never inserts into.
    table: "public.translation_draft",
    columns: [
      "organization_id",
      "singleton",
      "revision",
      "changes",
      "base_sequence_number",
      "updated_at",
      "updated_by_account_id",
    ],
    insertable: [],
    updatable: [
      "revision",
      "changes",
      "base_sequence_number",
      "updated_at",
      "updated_by_account_id",
    ],
    refusedInsertTail: "(revision) values (1)",
    notUpdatable: "singleton",
    updateTail:
      "set revision = revision + 1, changes = '{}'::jsonb, base_sequence_number = 1, updated_at = now(), updated_by_account_id = null where revision = 0",
    insertTail: null,
  },
  {
    table: "public.kitchen_defaults",
    columns: [
      "organization_id",
      "singleton",
      "revision",
      "defaults",
      "saved_at",
      "saved_by_account_id",
    ],
    insertable: [],
    updatable: ["revision", "defaults", "saved_at", "saved_by_account_id"],
    refusedInsertTail: "(revision) values (1)",
    notUpdatable: "singleton",
    updateTail:
      "set revision = revision + 1, defaults = '{}'::jsonb, saved_at = now(), saved_by_account_id = null where revision = 0",
    insertTail: null,
  },
  {
    table: "public.catalogue_availability_head",
    columns: ["organization_id", "singleton", "revision"],
    insertable: [],
    updatable: ["revision"],
    refusedInsertTail: "(revision) values (1)",
    notUpdatable: "singleton",
    updateTail: "set revision = revision + 1 where revision = 0",
    insertTail: null,
  },
  {
    table: "public.catalogue_availability_changes",
    columns: [
      "organization_id",
      "revision",
      "item_kind",
      "item_id",
      "active",
      "changed_at",
      "changed_by_account_id",
    ],
    insertable: [
      "organization_id",
      "revision",
      "item_kind",
      "item_id",
      "active",
      "changed_by_account_id",
    ],
    updatable: [],
    refusedInsertTail: "(changed_at) values (now())",
    notUpdatable: "active",
    updateTail: null,
    insertTail: `(revision, item_kind, item_id, active, changed_by_account_id) values (1, 'material', 'a-probe', false, '${A_PROBE_ID}')`,
  },
  {
    table: "public.design_staff_seen",
    columns: [
      "organization_id",
      "design_id",
      "seen_revision",
      "seen_by_account_id",
      "seen_at",
    ],
    insertable: [
      "design_id",
      "seen_revision",
      "seen_by_account_id",
      ORGANIZATION_ID,
    ],
    updatable: ["seen_revision", "seen_by_account_id", "seen_at"],
    refusedInsertTail: "(seen_at) values (now())",
    notUpdatable: "design_id",
    updateTail: null,
    insertTail:
      `(design_id, seen_revision, seen_by_account_id) values ('${A_PROBE_ID}', 1, '${A_PROBE_ID}') ` +
      "on conflict (design_id) do update set seen_revision = greatest(design_staff_seen.seen_revision, excluded.seen_revision), " +
      "seen_by_account_id = excluded.seen_by_account_id, seen_at = now()",
  },
  {
    table: "public.staff_change_digest_rounds",
    columns: ["organization_id", "day_key", "claimed_at", "sent_count"],
    insertable: ["day_key", ORGANIZATION_ID],
    updatable: ["sent_count"],
    refusedInsertTail: "(day_key, claimed_at) values ('2000-01-01', now())",
    notUpdatable: "day_key",
    updateTail: "set sent_count = 1 where day_key = '2000-01-01'",
    insertTail: `(day_key, organization_id) values ('2000-01-01', ${String(LEMNARIA_ORGANIZATION)}) on conflict (organization_id, day_key) do nothing`,
  },
  {
    table: "public.staff_change_digest_entries",
    columns: ["organization_id", "day_key", "design_id", "revision"],
    insertable: ["day_key", "design_id", "revision", ORGANIZATION_ID],
    updatable: [],
    // Every column is insertable and the table stamps none, so no insert names a column the grant leaves out; the
    // entries are held only by the absence of UPDATE and DELETE, which the two refusals below prove.
    refusedInsertTail: null,
    notUpdatable: "revision",
    updateTail: null,
    insertTail: `(day_key, design_id, revision, organization_id) values ('2000-01-01', '${A_PROBE_ID}', 1, ${String(LEMNARIA_ORGANIZATION)}) on conflict (organization_id, day_key, design_id) do nothing`,
  },
  {
    table: "public.design_price_notices",
    columns: [
      "organization_id",
      "design_id",
      "acknowledged_version_id",
      "acknowledged_availability_revision",
      "acknowledged_at",
    ],
    insertable: [
      "organization_id",
      "design_id",
      "acknowledged_version_id",
      "acknowledged_availability_revision",
    ],
    updatable: [
      "acknowledged_version_id",
      "acknowledged_availability_revision",
      "acknowledged_at",
    ],
    refusedInsertTail: "(acknowledged_at) values (now())",
    notUpdatable: "design_id",
    updateTail: null,
    insertTail:
      `(design_id, acknowledged_version_id, acknowledged_availability_revision) values ('${A_PROBE_ID}', '${A_PROBE_ID}', 0) ` +
      "on conflict (design_id) do update set acknowledged_version_id = excluded.acknowledged_version_id, " +
      "acknowledged_availability_revision = excluded.acknowledged_availability_revision, acknowledged_at = now()",
  },
  {
    table: "public.preset_working_copies",
    columns: [
      "organization_id",
      "design_id",
      "preset_id",
      "created_by_account_id",
      "created_at",
    ],
    insertable: [
      "organization_id",
      "design_id",
      "preset_id",
      "created_by_account_id",
    ],
    updatable: [],
    refusedInsertTail: "(created_at) values (now())",
    notUpdatable: "preset_id",
    updateTail: null,
    insertTail:
      `(organization_id, design_id, preset_id, created_by_account_id) values (1, '${A_PROBE_ID}', '${A_PROBE_ID}', '${A_PROBE_ID}') ` +
      "on conflict do nothing",
  },
];

/** The tables the staff kitchen reader's statements read. */
const STAFF_READER_TABLES = [
  "public.designs",
  "public.accounts",
  "public.contact_submissions",
  "public.contact_submission_views",
  "public.design_request_states",
  "public.design_staff_seen",
  "public.design_notes",
];

/** Skips, with the reason the Lot 3 plan (section 2.3) names, until the owner has applied the table's migration: never a
 *  failure, never a pass. */
async function skipUnlessTheTableExists(
  context: TestContext,
  tableName: string,
): Promise<void> {
  const [probe] = (await neon(readDatabaseUrl())`
    select to_regclass(${tableName}::text) is not null as exists
  `) as { exists: boolean }[];
  context.skip(
    probe?.exists !== true,
    `${tableName} does not exist yet on this database`,
  );
}

function sorted(columns: readonly string[]): string[] {
  return [...columns].sort();
}

/** Skips, with the reason named, unless the database reached holds the role. A read of `pg_roles`, which answers no row
 *  for a missing role where `has_table_privilege` would raise. */
async function skipUnlessTheRoleExists(
  context: TestContext,
  roleName: string,
): Promise<void> {
  const [probe] = (await neon(readDatabaseUrl())`
    select count(*)::int as present from pg_roles where rolname = ${roleName}
  `) as { present: number }[];
  context.skip(
    probe?.present !== 1,
    `the role ${roleName} does not exist on this database`,
  );
}

/** Which of `privileges` the named role holds on `tableName`, whole table or any column, `PUBLIC` included. */
async function privilegesHeldByRoleOn(
  sql: NeonQueryFunction<false, false>,
  roleName: string,
  tableName: string,
  privileges: readonly string[],
): Promise<string[]> {
  const rows = (await sql`
    select privilege
    from unnest(${[...privileges]}::text[]) as asked (privilege)
    where has_table_privilege(${roleName}::name, ${tableName}::text, privilege)
      or case when privilege in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
        then has_any_column_privilege(${roleName}::name, ${tableName}::text, privilege)
        else false end
    order by privilege
  `) as { privilege: string }[];
  return rows.map((row) => row.privilege);
}

describe.skipIf(!hasLiveDatabase)("the application's database role", () => {
  guardedTest(
    "is not the database owner and inherits no other role",
    async () => {
      const sql = neon(readDatabaseUrl());

      const memberships = (await sql`
      select r.rolname
      from pg_auth_members m
      join pg_roles r on r.oid = m.roleid
      join pg_roles member on member.oid = m.member
      where member.rolname = current_user
    `) as { rolname: string }[];

      // Roles created through the Neon Console/CLI/API are auto-granted `neon_superuser`; only
      // SQL-created roles avoid it. An inherited role here means the least-privilege role is
      // least-privilege in name only.
      expect(memberships.map((row) => row.rolname)).toEqual([]);
    },
  );

  // `rolbypassrls` is the attribute that decides whether the row-security policies of 0054 bind this role at all (W8b-7):
  // a role that held it would pass every isolation proof while being bound by none.
  guardedTest(
    "holds no superuser, createdb, createrole or bypassrls attribute",
    async () => {
      const sql = neon(readDatabaseUrl());

      const [attributes] = (await sql`
      select rolsuper, rolcreatedb, rolcreaterole, rolbypassrls from pg_roles where rolname = current_user
    `) as {
        rolsuper: boolean;
        rolcreatedb: boolean;
        rolcreaterole: boolean;
        rolbypassrls: boolean;
      }[];

      expect(attributes).toEqual({
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolbypassrls: false,
      });
    },
  );

  // `FORCE ROW LEVEL SECURITY` binds a table's owner, but an owner can still disable it or drop the policy (W8b-7).
  guardedTest("owns no relation in any schema", async () => {
    const sql = openDatabase(readDatabaseUrl(), "DATABASE_URL");

    const owned = (await sql`
      select n.nspname || '.' || c.relname as relation
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where c.relowner = (select oid from pg_roles where rolname = current_user)
      order by 1
    `) as { relation: string }[];

    expect(owned.map((row) => row.relation)).toEqual([]);
  });

  // The schemas the catalogue lists besides `public`, system ones excluded by their reserved names, are printed in the
  // failure, so a schema the host manages shows up named and not as an unexplained count (W8b-7).
  guardedTest(
    "holds no privilege on any schema other than public, nor on a table or column in one",
    async () => {
      const sql = openDatabase(readDatabaseUrl(), "DATABASE_URL");

      const schemas = (await sql`
        select nspname,
          has_schema_privilege(current_user, oid, 'USAGE') as can_use,
          has_schema_privilege(current_user, oid, 'CREATE') as can_create
        from pg_namespace
        where nspname <> 'public' and nspname <> 'information_schema' and nspname !~ '^pg_'
        order by nspname
      `) as { nspname: string; can_use: boolean; can_create: boolean }[];
      const tables = (await sql`
        select n.nspname || '.' || c.relname as relation
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname <> 'public' and n.nspname <> 'information_schema' and n.nspname !~ '^pg_'
          and c.relkind in ('r', 'p', 'v', 'm', 'f')
          and (has_table_privilege(current_user, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            or has_any_column_privilege(current_user, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))
        order by 1
      `) as { relation: string }[];

      expect(
        schemas
          .filter((schema) => schema.can_use || schema.can_create)
          .map((schema) => schema.nspname),
        `schemas other than public: ${schemas.map((schema) => schema.nspname).join(", ") || "none"}`,
      ).toEqual([]);
      expect(tables.map((table) => table.relation)).toEqual([]);
    },
  );

  guardedTest(
    "holds exactly select, insert and update on designs — no delete",
    async () => {
      const sql = neon(readDatabaseUrl());

      const grants = (await sql`
      select privilege_type
      from information_schema.role_table_grants
      where grantee = current_user and table_name = 'designs'
      order by privilege_type
    `) as { privilege_type: string }[];

      expect(grants.map((row) => row.privilege_type)).toEqual([
        "INSERT",
        "SELECT",
        "UPDATE",
      ]);
    },
  );

  guardedTest("holds no privilege at all on the migration ledger", async () => {
    // Wave S10 adds `schema_migrations` to every database this project owns. The application never
    // reads or writes it — only the migration runner does, under the separate owner credential of
    // ADR 0008 — so the correct grant set is the empty one, and a table nothing asserts about is a
    // table whose privileges quietly decay. True whether or not the ledger exists yet in this
    // database: a table with no grants and a table that is absent both produce no rows here, and
    // the first production run is where ADR 0020's schema read-back confirms which it was.
    const sql = neon(readDatabaseUrl());

    const grants = (await sql`
      select privilege_type
      from information_schema.role_table_grants
      where grantee = current_user and table_name = 'schema_migrations'
    `) as { privilege_type: string }[];

    expect(grants).toEqual([]);
  });

  guardedTest("cannot delete a design", async () => {
    await expectDeleteRefusedByCatalogThenByServer(
      "public.designs",
      "delete from public.designs where id = 'no-such-design'",
    );
  });

  guardedTest(
    "cannot truncate the designs table, as the catalog says: the statement is not sent",
    async () => {
      const sql = neon(readDatabaseUrl());

      expect(
        await privilegesHeldOn(sql, "public.designs", ["TRUNCATE"]),
      ).toEqual([]);
    },
  );

  // Who may drop a table is its owner, a member of its owner, a superuser and the owner of its schema.
  guardedTest(
    "cannot drop the designs table, as the catalog says: the statement is not sent",
    (_context, facts) => {
      expect({
        isSuperuser: facts.isSuperuser,
        isDesignsOwnerOrMemberOfIt: facts.isDesignsOwnerOrMemberOfIt,
        isSchemaOwnerOrMemberOfIt: facts.isSchemaOwnerOrMemberOfIt,
      }).toEqual({
        isSuperuser: false,
        isDesignsOwnerOrMemberOfIt: false,
        isSchemaOwnerOrMemberOfIt: false,
      });
    },
  );

  guardedTest(
    "cannot create a table, as the catalog says: the statement is not sent",
    (_context, facts) => {
      expect(facts.canCreateInSchema).toBe(false);
    },
  );

  guardedTest(
    "can still read designs, so the restrictions have not broken the application",
    async () => {
      const sql = neon(readDatabaseUrl());

      const rows = (await sql`select count(*)::int as count from designs`) as {
        count: number;
      }[];

      expect(typeof rows[0]?.count).toBe("number");
    },
  );

  // M7 wave 7E3c, D9: migration `0006` creates `design_share_links`, but the grant on it is a
  // separate, owner-run step (ADR 0008's 2026-09-23 note; ADR 0114 Amendment G3). Conditional on the
  // table's existence rather than skipped outright, so local gates stay green before the owner acts
  // and go red the moment the table exists without its grant — the same "a property nothing checks
  // quietly decays" argument the file's own header makes.
  guardedTest(
    "holds exactly select, insert and update on design_share_links, once it exists — no delete",
    async (context) => {
      const sql = neon(readDatabaseUrl());

      const [tableProbe] = (await sql`
      select to_regclass('public.design_share_links') is not null as exists
    `) as { exists: boolean }[];
      context.skip(
        tableProbe?.exists !== true,
        "design_share_links does not exist yet on this database",
      );

      const grants = (await sql`
      select privilege_type
      from information_schema.role_table_grants
      where grantee = current_user and table_name = 'design_share_links'
      order by privilege_type
    `) as { privilege_type: string }[];

      expect(grants.map((row) => row.privilege_type)).toEqual([
        "INSERT",
        "SELECT",
        "UPDATE",
      ]);

      await expectDeleteRefusedByCatalogThenByServer(
        "public.design_share_links",
        "delete from public.design_share_links where token_hash = 'no-such-token'",
      );
    },
  );

  // Asks the database what the role effectively holds, so a grant to `PUBLIC` or to an inherited role counts, on the
  // table named with its schema. The privileges come from the server, so one it adds later (`MAINTAIN` on 17) is
  // asserted not held too. `DELETE` is held here alone, because the prune deletes expired windows.
  guardedTest(
    "effectively holds select, insert, update and delete on public.rate_limit_counters, and no other privilege, once it exists",
    async (context) => {
      const sql = neon(readDatabaseUrl());

      const [tableProbe] = (await sql`
      select to_regclass('public.rate_limit_counters') is not null as exists
    `) as { exists: boolean }[];
      context.skip(
        tableProbe?.exists !== true,
        "public.rate_limit_counters does not exist yet on this database",
      );

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );
      const held = await privilegesHeldOn(
        sql,
        "public.rate_limit_counters",
        known,
      );

      expect(held).toEqual(["DELETE", "INSERT", "SELECT", "UPDATE"]);
    },
  );

  // `0057`'s table: read by the application, updated by it column by column (below), inserted into by the provisioning
  // role alone. A table-level grant would reach the flags. Asked of the catalog, so `PUBLIC` or an inherited role counts.
  guardedTest(
    "effectively holds no table privilege but select on public.organization_settings, and no insert or references column, column privilege to PUBLIC or grant option, once it exists",
    async (context) => {
      await skipUnlessTheTableExists(context, ORGANIZATION_SETTINGS);
      const sql = neon(readDatabaseUrl());

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );

      expect(await privilegesHeldOn(sql, ORGANIZATION_SETTINGS, known)).toEqual(
        ["SELECT"],
      );
      // Before `0063` there is no grant to hold, so no column is updatable either; the next case skips there.
      const hasEditorColumns = (
        await columnsOf(sql, ORGANIZATION_SETTINGS)
      ).includes("revision");
      const unheldColumnPrivileges = hasEditorColumns
        ? ["INSERT", "REFERENCES"]
        : ["INSERT", "UPDATE", "REFERENCES"];
      for (const privilege of unheldColumnPrivileges) {
        expect(
          await columnsHolding(sql, ORGANIZATION_SETTINGS, privilege),
          privilege,
        ).toEqual([]);
      }
      await expectNothingHeldWithGrantOption(sql, ORGANIZATION_SETTINGS, known);
      expect(await grantsToPublicOn(sql, ORGANIZATION_SETTINGS)).toBe(0);
      expect(await columnsGrantedToPublic(sql, ORGANIZATION_SETTINGS)).toEqual(
        [],
      );
    },
  );

  guardedTest(
    "may update exactly the six columns of public.organization_settings that the settings editor writes, once 0063 has added them",
    async (context) => {
      await skipUnlessTheTableExists(context, ORGANIZATION_SETTINGS);
      const sql = neon(readDatabaseUrl());
      context.skip(
        !(await columnsOf(sql, ORGANIZATION_SETTINGS)).includes("revision"),
        `0063 is not applied: ${ORGANIZATION_SETTINGS} has no revision column on this database`,
      );

      expect(
        sorted(await columnsHolding(sql, ORGANIZATION_SETTINGS, "UPDATE")),
      ).toEqual(sorted(ORGANIZATION_SETTINGS_UPDATABLE_COLUMNS));
    },
  );

  guardedTest(
    "leaves app_provisioning no update on public.organization_settings, whole table or column",
    async (context) => {
      await skipUnlessTheRoleExists(context, PROVISIONING_ROLE);
      await skipUnlessTheTableExists(context, ORGANIZATION_SETTINGS);

      expect(
        await privilegesHeldByRoleOn(
          neon(readDatabaseUrl()),
          PROVISIONING_ROLE,
          ORGANIZATION_SETTINGS,
          ["UPDATE"],
        ),
      ).toEqual([]);
    },
  );

  // `0058`'s table is the platform's counter: written by every mail send and deleted from by the prune, so the four table
  // privileges of `rate_limit_counters` and nothing beyond them.
  guardedTest(
    "effectively holds exactly select, insert, update and delete on public.platform_rate_limit_counters, and no truncate, column privilege to PUBLIC or grant option, once it exists",
    async (context) => {
      await skipUnlessTheTableExists(context, PLATFORM_RATE_LIMIT_COUNTERS);
      const sql = neon(readDatabaseUrl());

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );

      expect(
        await privilegesHeldOn(sql, PLATFORM_RATE_LIMIT_COUNTERS, known),
      ).toEqual(["DELETE", "INSERT", "SELECT", "UPDATE"]);
      expect(
        await columnsHolding(sql, PLATFORM_RATE_LIMIT_COUNTERS, "REFERENCES"),
      ).toEqual([]);
      await expectNothingHeldWithGrantOption(
        sql,
        PLATFORM_RATE_LIMIT_COUNTERS,
        known,
      );
      expect(await grantsToPublicOn(sql, PLATFORM_RATE_LIMIT_COUNTERS)).toBe(0);
      expect(
        await columnsGrantedToPublic(sql, PLATFORM_RATE_LIMIT_COUNTERS),
      ).toEqual([]);
    },
  );

  // `0059`'s table is the sign-up form's: it inserts a row, reads three columns of it and deletes. ADR 0201 decision 6,
  // read with its note on the password: no update, no read of an address, a token hash or an id, no column that holds a
  // password, and nothing for the provisioning role, which does not exist yet.
  guardedTest(
    "effectively holds exactly delete, insert of the nine sign-up columns and select of slug, expires_at and consumed_at on public.organization_signups, and no update, truncate, references, column privilege to PUBLIC or grant option, once it exists",
    async (context) => {
      await skipUnlessTheTableExists(context, ORGANIZATION_SIGN_UPS);
      const sql = neon(readDatabaseUrl());

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );

      expect(await privilegesHeldOn(sql, ORGANIZATION_SIGN_UPS, known)).toEqual(
        ["DELETE"],
      );
      expect(
        sorted(await columnsHolding(sql, ORGANIZATION_SIGN_UPS, "SELECT")),
      ).toEqual(sorted(SIGN_UP_READABLE_COLUMNS));
      expect(
        sorted(await columnsHolding(sql, ORGANIZATION_SIGN_UPS, "INSERT")),
      ).toEqual(sorted(SIGN_UP_INSERTABLE_COLUMNS));
      for (const privilege of ["UPDATE", "REFERENCES"]) {
        expect(
          await columnsHolding(sql, ORGANIZATION_SIGN_UPS, privilege),
          privilege,
        ).toEqual([]);
      }
      await expectNothingHeldWithGrantOption(sql, ORGANIZATION_SIGN_UPS, known);
      expect(await grantsToPublicOn(sql, ORGANIZATION_SIGN_UPS)).toBe(0);
      expect(await columnsGrantedToPublic(sql, ORGANIZATION_SIGN_UPS)).toEqual(
        [],
      );
      const passwordColumns = (await sql`
        select attname::text as column_name from pg_attribute
        where attrelid = ${ORGANIZATION_SIGN_UPS}::regclass and attnum > 0 and not attisdropped
          and attname ~ 'password'
      `) as { column_name: string }[];
      expect(passwordColumns).toEqual([]);
      for (const refused of [
        `explain select email from ${ORGANIZATION_SIGN_UPS} where false`,
        `explain select email_normal_form from ${ORGANIZATION_SIGN_UPS} where false`,
        `explain select token_hash from ${ORGANIZATION_SIGN_UPS} where false`,
        `explain select id from ${ORGANIZATION_SIGN_UPS} where false`,
        `explain select organization_id from ${ORGANIZATION_SIGN_UPS} where false`,
        `explain update ${ORGANIZATION_SIGN_UPS} set consumed_at = now() where false`,
        `explain update ${ORGANIZATION_SIGN_UPS} set email = null where false`,
        `explain insert into ${ORGANIZATION_SIGN_UPS} (consumed_at) values (now())`,
        `explain insert into ${ORGANIZATION_SIGN_UPS} (organization_id) values (3)`,
        `explain insert into ${ORGANIZATION_SIGN_UPS} (created_at) values (now())`,
      ]) {
        expect(await failureOf(refused), refused).toMatchObject({
          code: INSUFFICIENT_PRIVILEGE,
        });
      }
    },
  );

  // The sign-up form's own statements, built by its builders and planned as the role: `explain` checks the privileges each
  // needs (the hold's delete and insert, which also reads three columns, the name's check and the prune), which a catalog
  // read of the grant does not name per statement. Plain `explain`: nothing is written or deleted.
  guardedTest(
    "can have the sign-up form's statements planned, once the table exists",
    async (context) => {
      await skipUnlessTheTableExists(context, ORGANIZATION_SIGN_UPS);

      for (const statement of signUpFormStatements()) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }
    },
  );

  // Built as the rate-limit table's test is: the catalog is asked first and a statement is sent only for
  // what the catalog said is refused, and only one that touches and shows nothing if it were allowed: a column read
  // `where false`, a delete and an update of an id that does not exist. The expected sets are named and the columns come
  // from the catalog, so a column added later is unread until someone names it here.
  guardedTest(
    "holds insert on public.contact_submissions, select on exactly its seven readable columns, priced (the 0026 grant) and organization_id (M18 W5's grant) and update on notified_at alone, once it exists",
    async (context) => {
      const sql = neon(readDatabaseUrl());
      const [tableProbe] = (await sql`
      select to_regclass('public.contact_submissions') is not null as exists
    `) as { exists: boolean }[];
      context.skip(
        tableProbe?.exists !== true,
        "public.contact_submissions does not exist yet on this database",
      );

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );
      expect(await privilegesHeldOn(sql, CONTACT_SUBMISSIONS, known)).toEqual([
        "INSERT",
      ]);
      const columns = await columnsOf(sql, CONTACT_SUBMISSIONS);
      const readable = await columnsHolding(sql, CONTACT_SUBMISSIONS, "SELECT");
      const updatable = await columnsHolding(
        sql,
        CONTACT_SUBMISSIONS,
        "UPDATE",
      );
      expect(readable).toEqual([...READABLE_COLUMNS_GRANTED].sort());
      expect(updatable).toEqual([...UPDATABLE_COLUMNS].sort());
      expect(
        await columnsHolding(sql, CONTACT_SUBMISSIONS, "REFERENCES"),
      ).toEqual([]);
      await expectNothingHeldWithGrantOption(sql, CONTACT_SUBMISSIONS, known);

      await expectEveryColumnProbeRefused(columns, { readable, updatable });
    },
  );
  // 8Q2 criterion 7. The tables come from migration `0009`; the grant is the owner's (ADR 0162), so this skips with the
  // reason until both exist. Asked of the catalog, `PUBLIC` and inherited roles included.
  guardedTest(
    "effectively holds select, insert and update on public.csp_reports and select and update on public.csp_report_cursor, and no other privilege, once they exist",
    async (context) => {
      await skipUnlessTheCspTablesExist(context);
      const sql = neon(readDatabaseUrl());

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );
      expect(await privilegesHeldOn(sql, CSP_REPORTS, known)).toEqual(
        CSP_REPORTS_PRIVILEGES,
      );
      expect(await privilegesHeldOn(sql, CSP_REPORT_CURSOR, known)).toEqual(
        CSP_REPORT_CURSOR_PRIVILEGES,
      );
      for (const tableName of [CSP_REPORTS, CSP_REPORT_CURSOR]) {
        expect(await columnsHolding(sql, tableName, "REFERENCES")).toEqual([]);
        await expectNothingHeldWithGrantOption(sql, tableName, known);
      }
    },
  );

  guardedTest(
    "is granted nothing on public.csp_reports or public.csp_report_cursor through PUBLIC, once they exist",
    async (context) => {
      await skipUnlessTheCspTablesExist(context);
      const sql = neon(readDatabaseUrl());

      expect(await grantsToPublicOn(sql, CSP_REPORTS)).toBe(0);
      expect(await grantsToPublicOn(sql, CSP_REPORT_CURSOR)).toBe(0);
    },
  );

  guardedTest(
    "cannot delete from or truncate the csp tables: the catalog says so, and the server refuses the delete",
    async (context) => {
      await skipUnlessTheCspTablesExist(context);
      const sql = neon(readDatabaseUrl());

      await expectDeleteRefusedByCatalogThenByServer(
        CSP_REPORTS,
        `delete from ${CSP_REPORTS} where slot = -1`,
      );
      await expectDeleteRefusedByCatalogThenByServer(
        CSP_REPORT_CURSOR,
        `delete from ${CSP_REPORT_CURSOR} where not singleton`,
      );
      for (const tableName of [CSP_REPORTS, CSP_REPORT_CURSOR]) {
        expect(await privilegesHeldOn(sql, tableName, ["TRUNCATE"])).toEqual(
          [],
        );
      }
    },
  );

  // The grant is the least that works only if the statement the store sends is planned under it: the catalog shows
  // what is held, and `explain` shows that the server finds it enough. Plain `explain`, never `explain analyze`, which
  // would run the statement and advance the cursor. The negative control shows `explain` checks privileges at all: a
  // delete the role may not make must be refused with 42501, or a success of the first proves nothing.
  guardedTest(
    "can have the store's statement planned, and cannot have a delete planned, once the csp tables exist",
    async (context) => {
      await skipUnlessTheCspTablesExist(context);
      const sql = neon(readDatabaseUrl());
      expect(await privilegesHeldOn(sql, CSP_REPORTS, ["DELETE"])).toEqual([]);

      await expect(explainOfTheStoresStatement()).resolves.toBeDefined();

      expect(
        await failureOf(`explain delete from ${CSP_REPORTS}`),
      ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      expect(
        await failureOf(`explain delete from ${CSP_REPORT_CURSOR}`),
      ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    },
  );

  // The rate-limit store's three statements, built by its own builders and planned as the role: the organization column
  // the upsert inserts and the prune and the totals filter on is covered by the table-level grant, and a column grant
  // added later would answer 42501 here and not at the first hit. Plain `explain`, which writes and deletes nothing.
  guardedTest(
    "can have the rate-limit store's upsert, prune and totals planned, once the table exists",
    async (context) => {
      await skipUnlessTheTableExists(context, "public.rate_limit_counters");

      for (const statement of await rateLimitStatementsUnderProbe()) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }
    },
  );

  // `0061`'s table is the daily allowance's: the spend's upsert inserts and raises `used`, the read selects, and the
  // nightly prune deletes. Table-level `SELECT` and `DELETE`, then `INSERT` of four columns and `UPDATE` of `used` alone
  // (ADR 0197 W0 note, S0.4: a conflict target naming `organization_id` needs `SELECT` on it). Asked of the catalog, so
  // a grant to `PUBLIC` or an inherited role counts. Table-level `INSERT` and `UPDATE` stay false: a column grant does
  // not hold them.
  guardedTest(
    "effectively holds exactly delete and select, insert of four columns and update of used on public.daily_allowance_usage, and no truncate, references, column privilege to PUBLIC or grant option, once it exists",
    async (context) => {
      await skipUnlessTheTableExists(context, DAILY_ALLOWANCE_USAGE);
      const sql = neon(readDatabaseUrl());

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );

      expect(await privilegesHeldOn(sql, DAILY_ALLOWANCE_USAGE, known)).toEqual(
        ["DELETE", "SELECT"],
      );
      expect(
        sorted(await columnsHolding(sql, DAILY_ALLOWANCE_USAGE, "INSERT")),
      ).toEqual(sorted(DAILY_ALLOWANCE_INSERTABLE_COLUMNS));
      expect(
        sorted(await columnsHolding(sql, DAILY_ALLOWANCE_USAGE, "UPDATE")),
      ).toEqual(sorted(DAILY_ALLOWANCE_UPDATABLE_COLUMNS));
      expect(
        await columnsHolding(sql, DAILY_ALLOWANCE_USAGE, "REFERENCES"),
      ).toEqual([]);
      await expectNothingHeldWithGrantOption(sql, DAILY_ALLOWANCE_USAGE, known);
      expect(await grantsToPublicOn(sql, DAILY_ALLOWANCE_USAGE)).toBe(0);
      expect(await columnsGrantedToPublic(sql, DAILY_ALLOWANCE_USAGE)).toEqual(
        [],
      );
    },
  );

  // `0062`'s table is read by the application and written by nobody it can name until M22 W5 brings its own grant.
  guardedTest(
    "effectively holds exactly select on public.account_premium_passes, and no insert, update, delete, truncate, references, column privilege to PUBLIC or grant option, once it exists",
    async (context) => {
      await skipUnlessTheTableExists(context, ACCOUNT_PREMIUM_PASSES);
      const sql = neon(readDatabaseUrl());

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );

      expect(
        await privilegesHeldOn(sql, ACCOUNT_PREMIUM_PASSES, known),
      ).toEqual(["SELECT"]);
      for (const privilege of ["INSERT", "UPDATE", "REFERENCES"]) {
        expect(
          await columnsHolding(sql, ACCOUNT_PREMIUM_PASSES, privilege),
          privilege,
        ).toEqual([]);
      }
      await expectNothingHeldWithGrantOption(
        sql,
        ACCOUNT_PREMIUM_PASSES,
        known,
      );
      expect(await grantsToPublicOn(sql, ACCOUNT_PREMIUM_PASSES)).toBe(0);
      expect(await columnsGrantedToPublic(sql, ACCOUNT_PREMIUM_PASSES)).toEqual(
        [],
      );
    },
  );

  // The two M21 tables' four statements, each built by its own builder under the probe organization and planned as the
  // role with plain `explain`, which writes and deletes nothing. A grant missing or narrowed answers 42501 here, naming
  // the statement, and not at the first spend.
  guardedTest(
    "can have the daily allowance's spend, read and prune and the premium pass's read planned, once both tables exist",
    async (context) => {
      await skipUnlessTheTableExists(context, DAILY_ALLOWANCE_USAGE);
      await skipUnlessTheTableExists(context, ACCOUNT_PREMIUM_PASSES);
      const accountId = "a".repeat(21);
      const day = "2001-01-01";

      await expectPlannedUnderProbeOrganization({
        spendOneStatement: (scope) =>
          spendOneStatement(scope, { accountId, day, figure: 3 }),
        usedOnStatement: (scope) => usedOnStatement(scope, { accountId, day }),
        pruneDaysBeforeStatement: (scope) =>
          pruneDaysBeforeStatement(scope, day),
        expiryOfStatement: (scope) => expiryOfStatement(scope, accountId),
      });
    },
  );

  // W3-7: the role that creates organizations needs nothing of either table, because a new organization holds no usage
  // row and no pass. A separate case, so the role's absence (preview and production) skips this and never the exact
  // grants above.
  guardedTest(
    "gives the provisioning role no privilege, table or column, on public.daily_allowance_usage or public.account_premium_passes, where the role exists",
    async (context) => {
      await skipUnlessTheRoleExists(context, PROVISIONING_ROLE);
      await skipUnlessTheTableExists(context, DAILY_ALLOWANCE_USAGE);
      await skipUnlessTheTableExists(context, ACCOUNT_PREMIUM_PASSES);
      const sql = neon(readDatabaseUrl());
      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );

      for (const table of [DAILY_ALLOWANCE_USAGE, ACCOUNT_PREMIUM_PASSES]) {
        expect(
          await privilegesHeldByRoleOn(sql, PROVISIONING_ROLE, table, known),
          table,
        ).toEqual([]);
      }
    },
  );

  // `0064`'s ledger is read and appended to, and never changed: no table-level `INSERT`, no `UPDATE` of any column and
  // no `DELETE` (D15). A table-level `INSERT` stays false, because a column grant does not hold it.
  guardedTest(
    "effectively holds exactly select and insert of seven columns on public.credit_ledger_entries, and no update, delete, truncate, references, column privilege to PUBLIC or grant option, once it exists",
    async (context) => {
      await skipUnlessTheTableExists(context, CREDIT_LEDGER_ENTRIES);
      const sql = neon(readDatabaseUrl());

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );

      expect(await privilegesHeldOn(sql, CREDIT_LEDGER_ENTRIES, known)).toEqual(
        ["SELECT"],
      );
      expect(
        sorted(await columnsHolding(sql, CREDIT_LEDGER_ENTRIES, "INSERT")),
      ).toEqual(sorted(CREDIT_LEDGER_INSERTABLE_COLUMNS));
      for (const privilege of ["UPDATE", "REFERENCES"]) {
        expect(
          await columnsHolding(sql, CREDIT_LEDGER_ENTRIES, privilege),
          privilege,
        ).toEqual([]);
      }
      await expectNothingHeldWithGrantOption(sql, CREDIT_LEDGER_ENTRIES, known);
      expect(await grantsToPublicOn(sql, CREDIT_LEDGER_ENTRIES)).toBe(0);
      expect(await columnsGrantedToPublic(sql, CREDIT_LEDGER_ENTRIES)).toEqual(
        [],
      );
    },
  );

  // `0065`'s balances: inserted once per account, then only `balance` and `updated_at` move (D15).
  guardedTest(
    "effectively holds exactly select, insert of three columns and update of balance and updated_at on public.credit_balances, and no delete, truncate, references, column privilege to PUBLIC or grant option, once it exists",
    async (context) => {
      await skipUnlessTheTableExists(context, CREDIT_BALANCES);
      const sql = neon(readDatabaseUrl());

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );

      expect(await privilegesHeldOn(sql, CREDIT_BALANCES, known)).toEqual([
        "SELECT",
      ]);
      expect(
        sorted(await columnsHolding(sql, CREDIT_BALANCES, "INSERT")),
      ).toEqual(sorted(CREDIT_BALANCE_INSERTABLE_COLUMNS));
      expect(
        sorted(await columnsHolding(sql, CREDIT_BALANCES, "UPDATE")),
      ).toEqual(sorted(CREDIT_BALANCE_UPDATABLE_COLUMNS));
      expect(await columnsHolding(sql, CREDIT_BALANCES, "REFERENCES")).toEqual(
        [],
      );
      await expectNothingHeldWithGrantOption(sql, CREDIT_BALANCES, known);
      expect(await grantsToPublicOn(sql, CREDIT_BALANCES)).toBe(0);
      expect(await columnsGrantedToPublic(sql, CREDIT_BALANCES)).toEqual([]);
    },
  );

  // `0066`'s intents: written once per checkout, then only the status, the payment id and `updated_at` move (D15).
  guardedTest(
    "effectively holds exactly select, insert of nine columns and update of status, provider_payment_id and updated_at on public.payment_intents, and no delete, truncate, references, column privilege to PUBLIC or grant option, once it exists",
    async (context) => {
      await skipUnlessTheTableExists(context, PAYMENT_INTENTS);
      const sql = neon(readDatabaseUrl());

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );

      expect(await privilegesHeldOn(sql, PAYMENT_INTENTS, known)).toEqual([
        "SELECT",
      ]);
      expect(
        sorted(await columnsHolding(sql, PAYMENT_INTENTS, "INSERT")),
      ).toEqual(sorted(PAYMENT_INTENT_INSERTABLE_COLUMNS));
      expect(
        sorted(await columnsHolding(sql, PAYMENT_INTENTS, "UPDATE")),
      ).toEqual(sorted(PAYMENT_INTENT_UPDATABLE_COLUMNS));
      expect(await columnsHolding(sql, PAYMENT_INTENTS, "REFERENCES")).toEqual(
        [],
      );
      await expectNothingHeldWithGrantOption(sql, PAYMENT_INTENTS, known);
      expect(await grantsToPublicOn(sql, PAYMENT_INTENTS)).toBe(0);
      expect(await columnsGrantedToPublic(sql, PAYMENT_INTENTS)).toEqual([]);
    },
  );

  // `0067`'s events are added and read, never changed or pruned (D15, D19).
  guardedTest(
    "effectively holds exactly select and insert of four columns on public.provider_events, and no update, delete, truncate, references, column privilege to PUBLIC or grant option, once it exists",
    async (context) => {
      await skipUnlessTheTableExists(context, PROVIDER_EVENTS);
      const sql = neon(readDatabaseUrl());

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );

      expect(await privilegesHeldOn(sql, PROVIDER_EVENTS, known)).toEqual([
        "SELECT",
      ]);
      expect(
        sorted(await columnsHolding(sql, PROVIDER_EVENTS, "INSERT")),
      ).toEqual(sorted(PROVIDER_EVENT_INSERTABLE_COLUMNS));
      for (const privilege of ["UPDATE", "REFERENCES"]) {
        expect(
          await columnsHolding(sql, PROVIDER_EVENTS, privilege),
          privilege,
        ).toEqual([]);
      }
      await expectNothingHeldWithGrantOption(sql, PROVIDER_EVENTS, known);
      expect(await grantsToPublicOn(sql, PROVIDER_EVENTS)).toBe(0);
      expect(await columnsGrantedToPublic(sql, PROVIDER_EVENTS)).toEqual([]);
    },
  );

  // A new organization has no checkout and has received no event, so the role that creates one needs neither table.
  guardedTest(
    "gives the provisioning role no privilege, table or column, on public.payment_intents or public.provider_events, where the role exists",
    async (context) => {
      await skipUnlessTheRoleExists(context, PROVISIONING_ROLE);
      await skipUnlessTheTableExists(context, PAYMENT_INTENTS);
      await skipUnlessTheTableExists(context, PROVIDER_EVENTS);
      const sql = neon(readDatabaseUrl());
      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );

      for (const table of [PAYMENT_INTENTS, PROVIDER_EVENTS]) {
        expect(
          await privilegesHeldByRoleOn(sql, PROVISIONING_ROLE, table, known),
          table,
        ).toEqual([]);
      }
    },
  );

  // The credit ledger's statements, each built by its own builder and planned as the role with plain `explain`, which
  // writes nothing. The two writes lock the balance row, which needs an `UPDATE` privilege on a column of it.
  guardedTest(
    "can have the credit ledger's spend, reversal and four reads planned, once both tables exist",
    async (context) => {
      await skipUnlessTheTableExists(context, CREDIT_LEDGER_ENTRIES);
      await skipUnlessTheTableExists(context, CREDIT_BALANCES);
      const accountId = "a".repeat(21);
      const spend = {
        accountId,
        idempotencyKey: spendKeyOf("mint", "plan-probe"),
        credits: 1,
      };
      const reversal = {
        accountId,
        idempotencyKey: reversalKeyOf("mock", "plan-probe"),
        credits: 1,
        reversesKey: grantKeyOf("mock", "plan-probe"),
      };

      await expectPlannedUnderProbeOrganization({
        spendCreditsStatement: (scope) => spendCreditsStatement(scope, spend),
        reverseGrantStatement: (scope) =>
          reverseGrantStatement(scope, reversal),
        creditBalanceStatement: (scope) =>
          creditBalanceStatement(scope, accountId),
        creditLedgerStatement: (scope) =>
          creditLedgerStatement(scope, accountId),
        creditEntryStatement: (scope) => creditEntryStatement(scope, spend),
        reversalStandingStatement: (scope) =>
          reversalStandingStatement(scope, reversal),
      });
    },
  );

  // The intent and event statements, as above. A settlement writes all four tables.
  guardedTest(
    "can have the payment intent's, the event's and a settlement's statements planned, once the four billing tables exist",
    async (context) => {
      for (const table of [
        CREDIT_LEDGER_ENTRIES,
        CREDIT_BALANCES,
        PAYMENT_INTENTS,
        PROVIDER_EVENTS,
      ]) {
        await skipUnlessTheTableExists(context, table);
      }
      const orderRef = "a".repeat(21);
      const event = {
        provider: "mock",
        dedupeKey: "plan-probe:succeeded",
        providerPaymentId: "plan-probe",
        orderRef,
        status: "succeeded" as const,
        money: { amountMinor: 1, currency: "MDL" },
      };
      const request = {
        accountId: "a".repeat(21),
        orderRef,
        provider: "mock",
        packId: "plan-probe",
        credits: 1,
        money: event.money,
      };
      const attachment = { orderRef, providerPaymentId: "plan-probe" };

      await expectPlannedUnderProbeOrganization({
        createIntentStatement: (scope) => createIntentStatement(scope, request),
        intentStatement: (scope) => intentStatement(scope, orderRef),
        attachPaymentIdStatement: (scope) =>
          attachPaymentIdStatement(scope, attachment),
        moveIntentStatement: (scope) =>
          moveIntentStatement(scope, { orderRef, to: "declined" }),
        recordEventStatement: (scope) => recordEventStatement(scope, event),
        settleTransitionStatement: (scope) =>
          settleTransitionStatement(scope, event),
        grantFromIntentStatement: (scope) =>
          grantFromIntentStatement(scope, event),
        reverseGrantOfIntentStatement: (scope) =>
          reverseGrantOfIntentStatement(scope, event),
        settlementStandingStatement: (scope) =>
          settlementStandingStatement(scope, event),
      });
    },
  );

  // A new organization holds no ledger entry and no balance, so the role that creates one needs nothing of either.
  guardedTest(
    "gives the provisioning role no privilege, table or column, on public.credit_ledger_entries or public.credit_balances, where the role exists",
    async (context) => {
      await skipUnlessTheRoleExists(context, PROVISIONING_ROLE);
      await skipUnlessTheTableExists(context, CREDIT_LEDGER_ENTRIES);
      await skipUnlessTheTableExists(context, CREDIT_BALANCES);
      const sql = neon(readDatabaseUrl());
      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );

      for (const table of [CREDIT_LEDGER_ENTRIES, CREDIT_BALANCES]) {
        expect(
          await privilegesHeldByRoleOn(sql, PROVISIONING_ROLE, table, known),
          table,
        ).toEqual([]);
      }
    },
  );

  // M23 W3. The platform counter's three statements, built by their own builders, with no organization anywhere in them,
  // planned as the role. `explain` checks the privileges the statement needs (insert, update, select and delete on the
  // table), which a catalog read of the grant would not name per statement. Plain `explain`: nothing is written or deleted.
  guardedTest(
    "can have the platform counter's upsert, prune and totals planned, once the table exists",
    async (context) => {
      await skipUnlessTheTableExists(context, PLATFORM_RATE_LIMIT_COUNTERS);

      for (const statement of platformCounterStatementsUnderProbe()) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }
    },
  );

  // M23 W2b S1. The host directory's whole-directory read selects `organization_domains.is_canonical`, which `0036` grants
  // by column. Run as the role, so a column a statement reads and the grant lacks fails here as `unavailable`, which the
  // grant's catalog read would not show. Read-only. Lemnaria is mapped with no canonical host, so its entry answers `none`;
  // any canonical host another organization has must be one of that organization's own hosts.
  guardedTest(
    "reads the whole host directory with is_canonical, as the application role, and every entry's canonical host is one of its own hosts",
    async (context) => {
      for (const { table } of ORGANIZATION_TABLES) {
        await skipUnlessTheTableExists(context, table);
      }
      const directory = new NeonOrganizationDirectory(readDatabaseUrl());

      const entries = await directory.readHostDirectory();

      expect(entries.length).toBeGreaterThanOrEqual(2);
      const lemnaria = entries.find(
        ({ organization }) =>
          organization !== "unreadable" && organization.slug === "lemnaria",
      );
      expect(lemnaria?.canonical).toBeDefined();
      for (const { canonical, hosts } of entries) {
        expect(["host", "none"]).toContain(canonical.kind);
        if (canonical.kind === "host") expect(hosts).toContain(canonical.host);
      }
    },
  );

  // M23 W5. The read of one host the snapshot does not hold, by its own statement, which joins what the whole read joins.
  guardedTest(
    "reads one host's entry as the application role: a mapped host gives its organization, and one nobody took is unmapped",
    async (context) => {
      for (const { table } of ORGANIZATION_TABLES) {
        await skipUnlessTheTableExists(context, table);
      }
      const directory = new NeonOrganizationDirectory(readDatabaseUrl());
      const mapped = (await directory.readHostDirectory()).filter(
        ({ hosts }) => hosts.length > 0,
      );

      for (const entry of mapped) {
        await expect(
          directory.readHostEntry(entry.hosts[0] ?? ""),
        ).resolves.toMatchObject({ organization: entry.organization });
      }
      await expect(
        directory.readHostEntry("nobody-took-this.lemnaria-privileges.test"),
      ).resolves.toBe(UNMAPPED_HOST);
    },
  );

  // 8V criterion 13. The table comes from migration `0010`; the grant is the owner's, so these skip with the reason
  // until both exist. Asked of the catalog, `PUBLIC` and inherited roles included.
  guardedTest(
    "effectively holds select and insert on public.contact_submission_views, and no other privilege, once it exists",
    async (context) => {
      await skipUnlessTheViewsTableExists(context);
      const sql = neon(readDatabaseUrl());

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );
      expect(
        await privilegesHeldOn(sql, CONTACT_SUBMISSION_VIEWS, known),
      ).toEqual(CONTACT_SUBMISSION_VIEWS_PRIVILEGES);
      expect(
        await columnsHolding(sql, CONTACT_SUBMISSION_VIEWS, "UPDATE"),
      ).toEqual([]);
      expect(
        await columnsHolding(sql, CONTACT_SUBMISSION_VIEWS, "REFERENCES"),
      ).toEqual([]);
      await expectNothingHeldWithGrantOption(
        sql,
        CONTACT_SUBMISSION_VIEWS,
        known,
      );
    },
  );

  guardedTest(
    "is granted nothing on public.contact_submission_views through PUBLIC, once it exists",
    async (context) => {
      await skipUnlessTheViewsTableExists(context);

      expect(
        await grantsToPublicOn(
          neon(readDatabaseUrl()),
          CONTACT_SUBMISSION_VIEWS,
        ),
      ).toBe(0);
    },
  );

  // As for the csp tables: `explain` shows the server finds the grant enough for the statements the repository sends,
  // and a delete and an update refused with 42501 show `explain` checks privileges at all.
  guardedTest(
    "can have the repository's two statements planned, and cannot have a delete or an update planned, once the table exists",
    async (context) => {
      await skipUnlessTheViewsTableExists(context);
      const tokenHash = "0".repeat(64);

      const statements = await statementsBuiltUnder(
        PROBE_ORGANIZATION,
        (scope) => [
          recordViewStatement(scope, {
            tokenHash,
            clientRequestId: NO_SUCH_REQUEST_ID,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            document: "{}",
          }),
          loadViewStatement(scope, tokenHash),
        ],
      );
      for (const statement of statements) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }

      expect(
        await failureOf(`explain delete from ${CONTACT_SUBMISSION_VIEWS}`),
      ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      expect(
        await failureOf(
          `explain update ${CONTACT_SUBMISSION_VIEWS} set revoked_at = now()`,
        ),
      ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    },
  );

  // The reference's check runs when a row is inserted, which `explain` never does, so one insert is sent: of a request
  // id `contact_submissions`' shape check forbids, so no request can carry it and the insert stores nothing. Refused for
  // the reference (23503), not for privilege (42501), it shows the grants as issued are enough for the reference to be
  // checked. It cannot show a grant is unneeded: the role reads `client_request_id` there anyway.
  guardedTest(
    "has an insert into public.contact_submission_views checked by its reference under the role's grants, once the table exists",
    async (context) => {
      await skipUnlessTheViewsTableExists(context);
      const sql = neon(readDatabaseUrl());
      expect(
        await privilegesHeldOn(sql, CONTACT_SUBMISSION_VIEWS, ["INSERT"]),
      ).toEqual(["INSERT"]);
      const references = (await sql`
        select confdeltype::text as on_delete
        from pg_constraint
        where conrelid = ${CONTACT_SUBMISSION_VIEWS}::regclass and contype = 'f'
          and confrelid = ${CONTACT_SUBMISSIONS}::regclass
      `) as { on_delete: string }[];
      expect(
        references,
        "the table holds no cascading reference to contact_submissions, so the probe was not sent",
      ).toEqual([{ on_delete: "c" }]);

      // Since 0054 an insert with no `app.org_id` is refused 42501 by the row-security policy before the reference is
      // checked, so the probe names Lemnaria and sets Lemnaria's context in the same transaction (W8b D17); only the
      // reference can refuse it, and a policy refusal would fail the code and the message below.
      const refusal = await refusalUnderContext(
        readDatabaseUrl(),
        String(LEMNARIA_ORGANIZATION),
        `insert into ${CONTACT_SUBMISSION_VIEWS} (token_hash, client_request_id, schema_version, design_document, organization_id) ` +
          `values ('${"0".repeat(64)}', '${NO_SUCH_REQUEST_ID}', ${String(CURRENT_SCHEMA_VERSION)}, '{}'::jsonb, ${String(LEMNARIA_ORGANIZATION)})`,
      );
      expect(refusal).toMatchObject({ code: FOREIGN_KEY_VIOLATION });
      expect(refusal.message).not.toMatch(ROW_SECURITY_MESSAGE);
    },
  );

  // M8C wave P1, ADR 0168 exception 1: the runbook's grant proof for migration `0011`. The table comes from the
  // migration; the grant is the owner's, so these skip with the reason until both exist. Asked of the catalog,
  // `PUBLIC` and inherited roles included. Nothing is inserted: a row here would be a preset on every Step 1 screen of
  // the database reached, and the role could not remove it. The last probe is `explain`, which plans a statement and
  // never runs it: a delete the role may not make must be refused with 42501, or `explain` is not checking privileges.
  // The column `UPDATE` set is asserted exactly: none before `0031`, `status` and `sort_position` after (M13, ADR 0186
  // decision 2), and the arm that probes each column is the next test. The insert list is `0011`'s eleven columns, `0032`'s
  // `finish` and, since W6b, `organization_id`; the title is the one the runbook's `DELETE` section quotes, so it stays.
  guardedTest(
    "effectively holds select on public.presets, insert on exactly eleven named columns and not on created_at or status, update on exactly the columns the applied migrations grant, nothing through PUBLIC, and has a delete planned only where the owner has granted it, once it exists",
    async (context) => {
      await skipUnlessThePresetsTableExists(context);
      const sql = neon(readDatabaseUrl());
      const hasSortPosition = await presetsHaveSortPosition();
      const hasContentColumns = await presetsHaveContentColumns();

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );
      const deleteGrantState = presetsDeleteGrantStateOf(
        await privilegesHeldOn(sql, PRESETS, known),
      );
      const columns = await columnsOf(sql, PRESETS);
      expect([...columns].sort()).toEqual(
        [
          ...PRESETS_INSERTABLE_COLUMNS,
          ...PRESETS_COLUMNS_THE_ROLE_CANNOT_INSERT,
          ...(hasSortPosition ? [PRESETS_SORT_POSITION] : []),
          ...(hasContentColumns
            ? [PRESETS_CONTENT_REVISION, PRESETS_FINISH]
            : []),
        ].sort(),
      );
      expect(await columnsHolding(sql, PRESETS, "SELECT")).toEqual(columns);
      expect(
        [...(await columnsHolding(sql, PRESETS, "INSERT"))].sort(),
      ).toEqual(
        [
          ...PRESETS_INSERTABLE_COLUMNS,
          ...(hasContentColumns ? [PRESETS_FINISH] : []),
        ].sort(),
      );
      expect(sorted(await columnsHolding(sql, PRESETS, "UPDATE"))).toEqual(
        updatableColumnsExpected({ hasSortPosition, hasContentColumns }),
      );
      expect(await columnsHolding(sql, PRESETS, "REFERENCES")).toEqual([]);
      await expectNothingHeldWithGrantOption(sql, PRESETS, known);
      expect(await grantsToPublicOn(sql, PRESETS)).toBe(0);
      expect(await columnsGrantedToPublic(sql, PRESETS)).toEqual([]);

      await expectTheServerToAgreeWithTheCatalogOnDeletingPresets(
        deleteGrantState,
      );
    },
  );

  // `DELETE` on `presets` is the owner's runbook-only grant ("Granting DELETE on presets"), so the state is read from the
  // catalog: exactly `SELECT` (not granted) or exactly `DELETE, SELECT` (granted). In both: no `TRUNCATE`, no grant
  // option, nothing through `PUBLIC`, `DELETE` on `preset_working_copies` refused, and the server agreeing with the
  // catalog. Without the grant the store's delete statement is refused with 42501, which is how the store fails closed.
  guardedTest(
    "holds exactly select on public.presets or exactly delete and select, never truncate, and has the server agree with the catalog about a delete, once it exists",
    async (context) => {
      await skipUnlessThePresetsTableExists(context);
      const sql = neon(readDatabaseUrl());
      const known = await tablePrivilegesTheServerKnows(sql);
      const state = await presetsDeleteGrantStateNow();

      expect(await privilegesHeldOn(sql, PRESETS, ["TRUNCATE"])).toEqual([]);
      await expectNothingHeldWithGrantOption(sql, PRESETS, known);
      expect(await grantsToPublicOn(sql, PRESETS)).toBe(0);
      expect(await columnsGrantedToPublic(sql, PRESETS)).toEqual([]);
      await expectTheServerToAgreeWithTheCatalogOnDeletingPresets(state);
      if (state === "not-granted" && (await presetsHaveSortPosition())) {
        expect(
          await failureOfPlanning(await deleteStatementUnderProbe()),
          "without the grant the store's delete statement must be refused, so the store fails closed",
        ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      }
      if (await tableExists(PRESET_WORKING_COPIES)) {
        expect(
          await privilegesHeldOn(sql, PRESET_WORKING_COPIES, ["DELETE"]),
        ).toEqual([]);
        expect(
          await failureOf(
            `explain delete from ${PRESET_WORKING_COPIES} where design_id = '${A_PROBE_ID}'`,
          ),
        ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      }
    },
  );

  // The batch arm: where the grant is issued, the delete statement is planned as the role, so a privilege it needs and
  // the role lacks fails here and not at the first delete. The runbook quotes it as run, not skipped.
  guardedTest(
    "can have the staff preset store's delete of a preset with its audit row planned, once DELETE on presets is granted",
    async (context) => {
      await skipUnlessDeleteOnPresetsIsGranted(context);
      await skipUnlessAuditRowsMayNameTheOrganization(context);

      await expect(
        explainOfThePresetStatement(await deleteStatementUnderProbe()),
      ).resolves.toBeDefined();
    },
  );

  // What the grant of `0031` lets the application do to a preset, and what it never does (ADR 0186 decision 2). The
  // exact column set it holds is the test above's, and its negative arms are the columns no grant ever reaches, so it
  // stays true after `0032` widens the set (the next test probes `0032`'s columns). This replaces the old negative control, `explain update presets set
  // status = 'hidden'` refused, which stopped being true when hiding became the staff screen's. It skips only while the
  // column is absent, so it is red on a database that has `0031` but not the grant. `explain` plans a statement and
  // never runs it, and a refusal with 42501 shows it checks privileges at all. `TRUNCATE` is shown absent from the
  // catalog: no statement that would empty the table is ever sent. `DELETE` is the two tests above's, in both states.
  guardedTest(
    "may update status and sort_position on public.presets and no other column, and may not insert either, once 0031 is applied",
    async (context) => {
      await skipUnlessPresetsHaveSortPosition(context);
      const sql = neon(readDatabaseUrl());

      expect(await privilegesHeldOn(sql, PRESETS, ["TRUNCATE"])).toEqual([]);
      for (const column of PRESETS_UPDATABLE_COLUMNS_AFTER_0031) {
        await expect(
          sql.query(`explain update ${PRESETS} set ${column} = ${column}`),
        ).resolves.toBeDefined();
      }
      for (const column of PRESETS_COLUMNS_NEVER_UPDATABLE) {
        expect(
          await failureOf(
            `explain update ${PRESETS} set ${column} = ${column}`,
          ),
          `an update of ${column} must be refused`,
        ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      }
      for (const { column, value } of [
        { column: "status", value: "'hidden'" },
        { column: PRESETS_SORT_POSITION, value: "1" },
      ]) {
        expect(
          await failureOf(
            `explain insert into ${PRESETS} (id, ${column}) values ('${"0".repeat(21)}', ${value})`,
          ),
          `an insert naming ${column} must be refused`,
        ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      }
    },
  );

  // What the grants of `0032` let the application do to a preset, and what they never do (ADR 0186 decisions 2 and 7). The exact `UPDATE` and `INSERT` sets are the first test's; this probes each column. It skips only while a
  // column of `0032` is absent (F8), so it is red on a database that has `0032` but not the grants. Positive: the seven
  // content columns are updatable and `finish` is insertable. Negative, each refused with 42501: no room column, `id` or
  // `created_at` is updatable, and a preset's revision is never inserted (it is born at 1). `explain` plans a statement
  // and never runs it. `DELETE` is the two-state arm's, and is true here with the owner's grant issued and without it.
  guardedTest(
    "may update the content columns and the revision on public.presets and no other column, and may insert finish but not content_revision, once 0032 is applied",
    async (context) => {
      await skipUnlessPresetsHaveContentColumns(context);
      const sql = neon(readDatabaseUrl());

      for (const column of PRESETS_CONTENT_COLUMNS_UPDATABLE_AFTER_0032) {
        await expect(
          sql.query(`explain update ${PRESETS} set ${column} = ${column}`),
          `an update of ${column} must be planned`,
        ).resolves.toBeDefined();
      }
      await expect(
        sql.query(
          `explain insert into ${PRESETS} (id, ${PRESETS_FINISH}) values ('${"0".repeat(21)}', null)`,
        ),
        "an insert naming finish must be planned",
      ).resolves.toBeDefined();
      for (const column of PRESETS_COLUMNS_NEVER_UPDATABLE) {
        expect(
          await failureOf(
            `explain update ${PRESETS} set ${column} = ${column}`,
          ),
          `an update of ${column} must be refused`,
        ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      }
      expect(
        await failureOf(
          `explain insert into ${PRESETS} (id, ${PRESETS_CONTENT_REVISION}) values ('${"0".repeat(21)}', 2)`,
        ),
        "an insert naming content_revision must be refused",
      ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    },
  );

  // As for the csp tables and `contact_submission_views`: `explain` shows the server finds the column grant enough for
  // the two statements the repository sends that the role can plan. They are the repository's own statements, built by
  // the same functions, so they cannot drift from what is planned here. The negative controls show the column grant
  // is what is checked: an insert that names `status`, or `created_at`, is refused with 42501. The record statement
  // names `finish` (`0032`), so it is planned only where that column is.
  guardedTest(
    "can have the repository's record statement planned, and cannot have an insert naming status or created_at planned, once 0032 is applied",
    async (context) => {
      await skipUnlessPresetsHaveContentColumns(context);
      const preset = aPresetToRecord();

      await expect(
        explainOfThePresetStatement(
          await statementBuiltUnderProbe((scope) =>
            insertUnlessHeldStatement(scope, {
              id: "0".repeat(21),
              preset,
              documentJson: requireValidPresetToRecord(preset),
              finishJson: storedFinishJsonOf(preset.design),
            }),
          ),
        ),
      ).resolves.toBeDefined();

      for (const column of PRESETS_COLUMNS_THE_ROLE_CANNOT_INSERT) {
        expect(
          await failureOf(
            `explain insert into ${PRESETS} (id, ${column}) values ('${"0".repeat(21)}', ` +
              `${column === "status" ? "'hidden'" : "now()"})`,
          ),
        ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      }
    },
  );

  // The listing orders by `sort_position` (`0031`) and selects `content_revision` (`0032`), so it can be planned only
  // where both columns are, and it skips, visibly, where they are not. The privilege it needs is the table-level
  // `SELECT` the first test asserts.
  guardedTest(
    "can have the repository's list statement planned, once 0032 is applied",
    async (context) => {
      await skipUnlessPresetsHaveContentColumns(context);

      await expect(
        explainOfThePresetStatement(
          await statementBuiltUnderProbe((scope) =>
            selectPublishedNearStatement(scope, {
              shape: "L",
              walls: aPresetToRecord().walls,
              windowMm: 600,
              limit: 8,
            }),
          ),
        ),
      ).resolves.toBeDefined();
    },
  );

  // The staff preset store sends only the statements of `staff-preset-statements.ts`. Each is planned here as the
  // application role, by name, so a grant a statement needs and the role lacks (`UPDATE (status, sort_position)` for the
  // two updates and for `select ... for update`; the six audit columns for the insert) fails its own arm. `explain`
  // plans and never runs. Like the grant of `0031`, they skip only while the column is absent, and are red on a database
  // that has it but not the grant.
  for (const [name, build] of Object.entries(
    staffPresetStatementsUnderProbe(),
  )) {
    guardedTest(
      `can have the staff preset store's ${name} planned, once ${PROBES_NEEDING_CONTENT_COLUMNS.includes(name) ? "0032" : "0031"} is applied`,
      async (context) => {
        if (PROBES_NEEDING_CONTENT_COLUMNS.includes(name)) {
          await skipUnlessPresetsHaveContentColumns(context);
        } else {
          await skipUnlessPresetsHaveSortPosition(context);
        }
        if (PROBES_WRITING_AN_AUDIT_ROW.includes(name)) {
          await skipUnlessAuditRowsMayNameTheOrganization(context);
        }

        await expect(
          explainOfThePresetStatement(await statementBuiltUnderProbe(build)),
        ).resolves.toBeDefined();
      },
    );
  }

  // The staff preset store's content replacement names `content_revision` and `finish`, so it can be planned only
  // where `0032` is, and it skips, visibly, where it is not. Planned as the application role: the update needs `UPDATE` of
  // the seven content columns and the audit insert the six audit columns, and a role lacking either fails this arm.
  guardedTest(
    "can have the staff preset store's content replacement with its audit row planned, once 0032 is applied",
    async (context) => {
      await skipUnlessPresetsHaveContentColumns(context);
      await skipUnlessAuditRowsMayNameTheOrganization(context);

      await expect(
        explainOfThePresetStatement(
          await contentReplacementStatementUnderProbe(),
        ),
      ).resolves.toBeDefined();
    },
  );

  // M8B Lot 3 wave L3-S1: the runbook's grant proof for migrations `0020` to `0022`. The tables come from the
  // migrations; the grants are the owner's, so these skip with the reason until the tables exist. With a table present
  // and nothing granted, `SELECT` is not held and the first arm is red, which is the runbook's step 3; with exactly the
  // prescribed grants it is green. Asked of the catalog, `PUBLIC` and inherited roles included. Nothing is inserted,
  // updated or deleted: the second arm sends `explain`, which plans a statement and never runs it, and a refusal with
  // 42501 shows `explain` checks privileges at all.
  describe.each(STAFF_TABLE_GRANTS)("the staff table $table", (grant) => {
    guardedTest(
      "effectively holds select, insert and update on exactly its named columns, nothing through PUBLIC and no grant option, once it exists",
      async (context) => {
        await skipUnlessTheTableExists(context, grant.table);
        const sql = neon(readDatabaseUrl());

        const known = await tablePrivilegesTheServerKnows(sql);
        expect(known).toEqual(
          expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
        );
        expect(await privilegesHeldOn(sql, grant.table, known)).toEqual([
          "SELECT",
        ]);
        const columns = await columnsOf(sql, grant.table);
        expect(sorted(columns)).toEqual(sorted(grant.columns));
        expect(await columnsHolding(sql, grant.table, "SELECT")).toEqual(
          columns,
        );
        expect(
          sorted(await columnsHolding(sql, grant.table, "INSERT")),
        ).toEqual(sorted(grant.insertable));
        expect(
          sorted(await columnsHolding(sql, grant.table, "UPDATE")),
        ).toEqual(sorted(grant.updatable));
        expect(await columnsHolding(sql, grant.table, "REFERENCES")).toEqual(
          [],
        );
        await expectNothingHeldWithGrantOption(sql, grant.table, known);
        expect(await grantsToPublicOn(sql, grant.table)).toBe(0);
      },
    );

    guardedTest(
      "can have the store's write planned, and cannot have a delete, an insert or an update the grant leaves out planned, once it exists",
      async (context) => {
        await skipUnlessTheTableExists(context, grant.table);
        const sql = neon(readDatabaseUrl());

        if (grant.insertTail !== null) {
          await expect(
            sql.query(`explain insert into ${grant.table} ${grant.insertTail}`),
          ).resolves.toBeDefined();
        }
        if (grant.updateTail !== null) {
          await expect(
            sql.query(`explain update ${grant.table} ${grant.updateTail}`),
          ).resolves.toBeDefined();
        }

        expect(
          await failureOf(`explain delete from ${grant.table}`),
        ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
        if (grant.refusedInsertTail !== null) {
          expect(
            await failureOf(
              `explain insert into ${grant.table} ${grant.refusedInsertTail}`,
            ),
          ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
        }
        expect(
          await failureOf(
            `explain update ${grant.table} set ${grant.notUpdatable} = ${grant.notUpdatable}`,
          ),
        ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      },
    );
  });

  // M10 wave S2: the price book and availability stores' statements, the stores' own text built by the same functions,
  // planned and never run (`explain` runs no data-modifying branch). Each reads or writes several tables through column
  // grants, so a column a statement names that the role was not granted is a 42501 here and not at the first publish. Red
  // until the owner has issued the `0023` to `0025` grants and the `0020` to `0022` ones the audit row and the actor need.
  guardedTest(
    "can have the price book store's and the availability store's statements planned, once the tables exist",
    async (context) => {
      for (const table of [
        "public.price_book_versions",
        "public.price_book_draft",
        "public.catalogue_availability_head",
        "public.catalogue_availability_changes",
        "public.staff_audit_events",
        "public.account_sessions",
        "public.accounts",
      ]) {
        await skipUnlessTheTableExists(context, table);
      }
      const session = {
        sessionTokenHash: "a".repeat(64),
        idleLifetimeSeconds: {
          client: 2_592_000,
          operator: 43_200,
          administrator: 43_200,
        },
      };
      const auditOf = (action: string, detail: Record<string, unknown>) =>
        prepareStaffAuditRecord({
          ...session,
          entry: { action, detail } as never,
          designId: null,
          subjectAccountId: null,
        });

      for (const statement of [
        ...(await statementsBuiltUnder(PROBE_ORGANIZATION, (scope) => [
          readActiveVersionStatement(scope),
          readVersionStatement(scope, A_PROBE_ID),
          listVersionsStatement(scope, { offset: 0, limit: 20 }),
          readDraftStatement(scope),
          writeDraftStatement(scope, {
            expectedRevision: "0",
            changesJson: "[]",
            detailJson: JSON.stringify({ changeKind: "depth-rule" }),
            audit: auditOf("price-draft-changed", {
              changeKind: "depth-rule",
            }),
          }),
          publishStatement(scope, {
            expectedDraftRevision: "0",
            expectedActiveSequence: "0",
            expectedAvailabilityRevision: "0",
            versionId: A_PROBE_ID,
            label: "a probe",
            note: "",
            bookJson: "{}",
            changeSummaryJson: "[]",
            changeCount: 0,
            createdItemKinds: ["hardware"],
            createdItemIds: ["a-probe"],
            deletedItemsJson: deletedItemsJsonOf([
              { item: { kind: "material", tierId: "a-probe" } },
              {
                item: { kind: "accessory", accessoryId: "a-probe" },
                buildIds: ["a-probe"],
              },
            ]),
            detailJson: JSON.stringify({ provisional: true }),
            audit: auditOf("price-published", {
              provisional: true,
              sequenceNumber: 1,
              changeCount: 0,
            }),
          }),
          seedPriceBookStatement(scope, {
            versionId: A_PROBE_ID,
            label: "a probe",
            note: "",
            bookJson: "{}",
            ownerAccountId: A_PROBE_ID,
          }),
          readCurrentAvailabilityStatement(scope),
          readAvailabilityAtStatement(scope, "0"),
          setItemActiveStatement(scope, {
            expectedRevision: "0",
            itemKind: "material",
            itemId: "a-probe",
            active: false,
            detailJson: JSON.stringify({
              itemKind: "material",
              itemId: "a-probe",
              active: false,
            }),
            audit: auditOf("catalogue-item-active-changed", {
              itemKind: "material",
              itemId: "a-probe",
              active: false,
              availabilityRevision: "0",
            }),
          }),
        ])),
      ]) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }
    },
  );

  // M14 wave W2: the translation store's statements, the store's own text built by the same functions, planned and never
  // run, and the export's three read-only translation reads, run (they change nothing). The statements read and write
  // `translation_versions` and `translation_draft` through column grants and the audit row and the actor through the
  // `0020` and `0012`/`0013` ones, so a column a statement names that the role was not granted is a 42501 here and not
  // at the first publish. Red until the owner has issued the `0034` and `0035` grants (the runbook's step 4); skipped,
  // with the reason, while the tables do not exist. This is the privilege proof of security note S7: run it on preview,
  // as `app_designs`, before any push.
  guardedTest(
    "can have the translation store's statements planned, and the export's translation reads run, once the tables exist",
    async (context) => {
      for (const table of [
        "public.translation_versions",
        "public.translation_draft",
        "public.staff_audit_events",
        "public.account_sessions",
        "public.accounts",
      ]) {
        await skipUnlessTheTableExists(context, table);
      }
      const prepared = (action: string, detail: Record<string, unknown>) =>
        Object.freeze({
          [PREPARED_RECORD]: true as const,
          id: A_PROBE_ID,
          sessionTokenHash: "a".repeat(64),
          idleLifetimeSeconds: {
            client: 2_592_000,
            operator: 43_200,
            administrator: 43_200,
          },
          entry: { action, detail } as never,
          designId: null,
          subjectAccountId: null,
        });

      for (const statement of await statementsBuiltUnder(
        PROBE_ORGANIZATION,
        (scope) => [
          translationStatements.readNewestVersionIdStatement(scope),
          translationStatements.readTextsStatement(scope, A_PROBE_ID),
          translationStatements.readReviewsStatement(scope, A_PROBE_ID),
          translationStatements.readVersionStatement(scope, A_PROBE_ID),
          translationStatements.listVersionsStatement(scope, {
            offset: 0,
            limit: 20,
          }),
          translationStatements.readDraftStatement(scope),
          translationStatements.writeDraftStatement(scope, {
            expectedRevision: "0",
            changesJson: "{}",
            detailJson: JSON.stringify({
              locale: "ro",
              kind: "set",
              key: "a.b",
            }),
            audit: prepared("translation-draft-changed", {
              locale: "ro",
              kind: "set",
              key: "a.b",
            }),
          }),
          translationStatements.publishStatement(scope, {
            expectedDraftRevision: "0",
            expectedSequenceNumber: "1",
            versionId: A_PROBE_ID,
            textsJson: "{}",
            reviewsJson: "{}",
            changeCount: 0,
            detailJson: "{}",
            audit: prepared("translation-published", {
              sequenceNumber: 2,
              changeCount: 0,
            }),
          }),
          translationStatements.restoreToDraftStatement(scope, {
            expectedDraftRevision: "0",
            expectedNewestSequenceNumber: "1",
            changesJson: "{}",
            detailJson: JSON.stringify({ fromSequenceNumber: 1 }),
            audit: prepared("translation-restored-to-draft", {
              fromSequenceNumber: 1,
            }),
          }),
        ],
      )) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }

      // Lemnaria's own executor: only organization 2 holds a seeded translation draft (`0050` keys the draft per organization), and the source asks for one row.
      const exportSource = createNeonPriceDashboardRowSource(
        openScopedExecutor(LEMNARIA_ORGANIZATION),
      );
      await expect(exportSource.fetchTranslationDraft()).resolves.toMatchObject(
        { revision: expect.any(String) as string },
      );
      await expect(
        exportSource.fetchTranslationVersionPage({ pageSize: 1 }),
      ).resolves.toHaveLength(1);
      await expect(
        exportSource.findUnauditedTranslationVersions(),
      ).resolves.toBeInstanceOf(Array);
    },
  );

  // The client's data export reads the notes on its own kitchens in one statement, the store's own text built by the
  // same function, planned and never run. It reads `design_notes` and `designs` and selects no author column, so a
  // missing `design_notes` `SELECT` grant is a 42501 here and not at the first export. Red until the owner has issued
  // the `0021` grants.
  guardedTest(
    "can have the export's notes statement planned, once the notes table exists",
    async (context) => {
      await skipUnlessTheTableExists(context, "public.design_notes");

      await expect(
        explainOfThePresetStatement(
          await statementBuiltUnderProbe((scope) =>
            exportedKitchenNotesStatement(scope, {
              accountId: "0".repeat(21),
              kitchenIds: ["0".repeat(21), "k".repeat(21)],
            }),
          ),
        ),
      ).resolves.toBeDefined();
    },
  );

  // M18 wave W5: the staff kitchen reader's four statements (R1 to R4), the reader's own text built by the same
  // functions under the probe organization, planned and never run. They read six tables, three of them through column
  // grants, and now name `organization_id` on `contact_submissions`, so a column the reader names that the role was not
  // granted is a 42501 here and not at the first staff request. Red until the owner has issued the `0021` and `0022`
  // grants and M18 W5's. The control shows `explain` is what checks the columns: a column of a request the role may not
  // select is refused.
  guardedTest(
    "can have the staff kitchen reader's list, count, kitchen and notes statements planned under an organization, and cannot have a personal column of a request planned, once the tables exist",
    async (context) => {
      for (const table of STAFF_READER_TABLES) {
        await skipUnlessTheTableExists(context, table);
      }

      await expectPlannedUnderProbeOrganization({
        "R1 the list, all kitchens searched": (scope) =>
          staffKitchenListStatement(
            scope,
            {
              segment: "all",
              status: null,
              search: "ana",
              page: 1,
            },
            "sent-or-owned",
          ),
        "R1 the list, sent kitchens of one status": (scope) =>
          staffKitchenListStatement(
            scope,
            {
              segment: "sent",
              status: "new",
              search: null,
              page: 2,
            },
            "sent-or-owned",
          ),
        "R1 the list, changed kitchens only": (scope) =>
          staffKitchenListStatement(
            scope,
            {
              segment: "sent",
              status: null,
              search: null,
              page: 1,
              onlyChanged: true,
            },
            "sent-or-owned",
          ),
        "R2 the changed count": staffChangedCountStatement,
        "R3 the kitchen": (scope) =>
          staffKitchenStatement(scope, "0".repeat(21), "sent-or-owned"),
        "R4 the notes": (scope) =>
          staffKitchenNotesStatement(scope, "0".repeat(21)),
      });
      expect(
        await failureOf(`explain select name from ${CONTACT_SUBMISSIONS}`),
      ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    },
  );

  // M10 wave S4 (migration `0026`, ADR 0178 F2): the one column the owner's grant adds to the seven. Green with
  // `GRANT SELECT (priced) ON TABLE public.contact_submissions TO app_designs;` and red without it (the first plan below
  // is refused with 42501). The controls show the grant is no wider: every personal column, and the snapshot of the
  // document, are still refused, and a statement that names `priced` beside a personal column is refused whole.
  guardedTest(
    "can plan a read of contact_submissions.priced alone, and cannot plan a read of any personal column or of the document, once the grant is issued",
    async (context) => {
      await skipUnlessTheTableExists(context, CONTACT_SUBMISSIONS);

      await expect(
        neon(readDatabaseUrl()).query(
          `explain select priced from ${CONTACT_SUBMISSIONS}`,
        ),
      ).resolves.toBeDefined();
      await expect(
        neon(readDatabaseUrl()).query(
          `explain select priced -> 'totalMinor', design_revision from ${CONTACT_SUBMISSIONS}`,
        ),
      ).resolves.toBeDefined();
      for (const column of [...PERSONAL_COLUMNS, "design_document"]) {
        expect(
          await failureOf(
            `explain select ${quoted(column)} from ${CONTACT_SUBMISSIONS}`,
          ),
          column,
        ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
        expect(
          await failureOf(
            `explain select priced, ${quoted(column)} from ${CONTACT_SUBMISSIONS}`,
          ),
          column,
        ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      }
      expect(
        await failureOf(`explain select * from ${CONTACT_SUBMISSIONS}`),
      ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    },
  );

  // M10 wave S4, converted by M18 wave W5: the seen mark's and the digest's statements (K1 to K4, and the claim's
  // read-back), the stores' own text built by the same functions under the probe organization, planned and never run
  // (`explain` runs no data-modifying branch). Each reads or writes several tables through column grants, so a column a
  // statement names that the role was not granted is a 42501 here and not at the first mark. Without M18 W5's
  // `INSERT (organization_id)` grants the claim (K2) is refused.
  guardedTest(
    "can have the kitchen change store's mark, claim, list and record statements planned under an organization, once the tables exist",
    async (context) => {
      for (const table of [
        "public.design_staff_seen",
        "public.staff_change_digest_rounds",
        "public.staff_change_digest_entries",
        "public.staff_audit_events",
        "public.account_sessions",
        "public.accounts",
        "public.designs",
        "public.design_request_states",
      ]) {
        await skipUnlessTheTableExists(context, table);
      }
      const audit = prepareStaffAuditRecord({
        sessionTokenHash: "a".repeat(64),
        idleLifetimeSeconds: {
          client: 2_592_000,
          operator: 43_200,
          administrator: 43_200,
        },
        entry: { action: "kitchen-seen", detail: {} } as never,
        designId: "0".repeat(21),
        subjectAccountId: null,
      });

      await expectPlannedUnderProbeOrganization({
        "K1 the seen mark": (scope) =>
          markSeenStatement(scope, {
            designId: "0".repeat(21),
            displayedRevision: "1",
            audit,
            visibility: "sent-or-owned",
          }),
        "K2 the day's claim": (scope) =>
          claimDigestDayStatement(scope, "2000-01-01"),
        "K2 helper, the claim's read-back (beyond §4.1)": (scope) =>
          claimedDayStatement(scope, "2000-01-01"),
        "K3 the eligible kitchens": (scope) =>
          listDigestEligibleStatement(scope, {
            nowIso: "2026-10-27T05:00:00.000Z",
            windowMilliseconds: DIGEST_WINDOW_MS,
            stoppingStatuses: DIGEST_STOPPING_STATUSES,
          }),
        "K4 the round's entries": (scope) =>
          recordDigestedStatement(scope, {
            roundId: "2000-01-01",
            designIds: ["0".repeat(21)],
            revisions: ["1"],
          }),
      });
    },
  );

  // M18 wave W5: the contact submission store's four statements (C1 to C4), the store's own text built by its own
  // builders under the probe organization, planned and never run. The insert names `organization_id` (table-level
  // `INSERT`), and the three reads filter on it, which needs the column `SELECT` of M18 W5's grant on a table the role
  // otherwise reads by column; without that grant the lookup (C1) is refused.
  guardedTest(
    "can have the contact submission store's lookup, sent-reference, mark and insert statements planned under an organization, once the table exists",
    async (context) => {
      await skipUnlessTheTableExists(context, CONTACT_SUBMISSIONS);

      await expectPlannedUnderProbeOrganization({
        "C1 the lookup by request id": (scope) =>
          contactSubmissionByClientRequestIdStatement(scope, {
            clientRequestId: "a-probe-request",
            payloadDigest: DIGEST_A,
          }),
        "C2 the latest sent reference": (scope) =>
          latestSentReferenceStatement(scope, {
            designId: A_PROBE_ID,
            revision: "1",
          }),
        "C3 the notified mark": (scope) =>
          markNotifiedStatement(scope, "a-probe-request"),
        "C4 the insert of a design request": (scope) =>
          upsertContactSubmissionStatement(scope, {
            submission: aDesignSubmission("a-probe-request"),
            snapshotJson: { document: "{}", priced: "{}" },
            reference: "LM-AAAAAAAA",
          }),
        "C4 the insert of a callback": (scope) =>
          upsertContactSubmissionStatement(scope, {
            submission: aCallbackSubmission("a-probe-request"),
            snapshotJson: undefined,
            reference: "LM-AAAAAAAA",
          }),
      });
    },
  );

  // M18 wave W5: the staff kitchen actions' statements (A1 to A5), with the audit insert every write of them is batched
  // with, built under the probe organization and planned, never run. Each writes through column grants and reads the
  // session's tables; without M18 W5's `INSERT (organization_id)` grants the note (A1), the status save (A2) and the
  // audit insert (A5) are refused.
  guardedTest(
    "can have the staff kitchen actions' note, status, unhide, facts and audit statements planned under an organization, once the tables exist",
    async (context) => {
      for (const table of [
        "public.design_notes",
        "public.design_request_states",
        "public.staff_audit_events",
        "public.account_sessions",
        "public.accounts",
        "public.designs",
      ]) {
        await skipUnlessTheTableExists(context, table);
      }
      const session = {
        sessionTokenHash: "a".repeat(64),
        idleLifetimeSeconds: {
          client: 2_592_000,
          operator: 43_200,
          administrator: 43_200,
        },
      };
      const audit = prepareStaffAuditRecord({
        ...session,
        entry: { action: "note-added", detail: null },
        designId: A_PROBE_ID,
        subjectAccountId: null,
      });

      await expectPlannedUnderProbeOrganization({
        "A1 the note": (scope) =>
          addNoteStatement(scope, {
            noteId: A_PROBE_ID,
            designId: A_PROBE_ID,
            text: "a probe",
            session,
            visibility: "sent-or-owned",
          }),
        "A2 the first status save": (scope) =>
          saveStatusStatement(scope, {
            designId: A_PROBE_ID,
            status: "new",
            expectedStored: null,
            session,
            visibility: "sent-or-owned",
          }),
        "A2 a status save over a stored one": (scope) =>
          saveStatusStatement(scope, {
            designId: A_PROBE_ID,
            status: "new",
            expectedStored: "new",
            session,
            visibility: "sent-or-owned",
          }),
        "A3 the unhide": (scope) =>
          unhideStatement(scope, A_PROBE_ID, "sent-or-owned"),
        "A4 the status facts": (scope) =>
          statusFactsStatement(
            scope,
            A_PROBE_ID,
            sessionStatementInputOf(session),
            "sent-or-owned",
          ),
        "A5 the audit insert": (scope) =>
          staffAuditInsertStatement(scope, audit),
      });
    },
  );

  // M18 wave W5: the staff audit page statement (S2), built under the probe organization and planned, never run. It
  // reads the audit table, the accounts, the designs and the presets it names, so a column it names that the role was
  // not granted is a 42501 here and not at the first page.
  guardedTest(
    "can have the staff audit log's page statement planned under an organization, once the tables exist",
    async (context) => {
      for (const table of [
        "public.staff_audit_events",
        "public.accounts",
        "public.designs",
        "public.presets",
      ]) {
        await skipUnlessTheTableExists(context, table);
      }

      await expectPlannedUnderProbeOrganization({
        "S2 the unfiltered page": (scope) =>
          staffAuditPageStatement(
            scope,
            {
              actorAccountId: null,
              action: null,
              occurredFrom: null,
              occurredBefore: null,
              page: 1,
            },
            "sent-or-owned",
          ),
        "S2 a filtered page": (scope) =>
          staffAuditPageStatement(
            scope,
            {
              actorAccountId: A_PROBE_ID,
              action: "kitchen-opened",
              occurredFrom: new Date("2026-10-01T00:00:00.000Z"),
              occurredBefore: new Date("2026-11-01T00:00:00.000Z"),
              page: 2,
            },
            "sent-or-owned",
          ),
      });
    },
  );

  // The price-notice store's three statements, the store's own text built by the same functions, planned and never run.
  // The acknowledgement reads `price_book_versions` and `catalogue_availability_head` besides the marker's own table, so
  // a column it names that the role was not granted is a 42501 here and not at the first acknowledgement.
  guardedTest(
    "can have the price notice store's read, first-open and acknowledgement statements planned, once the tables exist",
    async (context) => {
      for (const table of [
        "public.design_price_notices",
        "public.price_book_versions",
        "public.catalogue_availability_head",
      ]) {
        await skipUnlessTheTableExists(context, table);
      }
      const pair = {
        designId: A_PROBE_ID,
        versionId: A_PROBE_ID,
        availabilityRevision: "0",
      };

      for (const statement of await statementsBuiltUnder(
        PROBE_ORGANIZATION,
        (scope) => [
          readAcknowledgedStatement(scope, A_PROBE_ID),
          recordIfAbsentStatement(scope, pair),
          recordAcknowledgedStatement(scope, pair),
        ],
      )) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }
    },
  );
  // QA, M18 W6a: the notice store sends a FOURTH statement the arm above does not plan, the read-back of a first open
  // (`isMarkerHeldStatement`), and no arm of this file has ever RUN a converted statement as this role: a plan can pass
  // where the first execution is refused, and the executor's own `set_config` context statement has not been run here.
  // The reads are run for an organization no row can belong to, so they change nothing.
  guardedTest(
    "can have the notice store's first-open read-back planned, once the table exists",
    async (context) => {
      await skipUnlessTheTableExists(context, "public.design_price_notices");

      for (const statement of await statementsBuiltUnder(
        PROBE_ORGANIZATION,
        (scope) => [isMarkerHeldStatement(scope, A_PROBE_ID)],
      )) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }
    },
  );

  guardedTest(
    "runs every price dashboard read through the scoped executor for an organization that holds nothing, and is refused none",
    async (context) => {
      for (const table of [
        "public.price_book_versions",
        "public.price_book_draft",
        "public.catalogue_availability_changes",
        "public.catalogue_availability_head",
        "public.kitchen_defaults",
        "public.design_price_notices",
        "public.designs",
        "public.translation_versions",
        "public.translation_draft",
        "public.staff_audit_events",
      ]) {
        await skipUnlessTheTableExists(context, table);
      }
      const nobody = parseOrganizationId(7_919_007);
      const executor = openScopedExecutor(nobody, readDatabaseUrl());

      const answers = await executor.queryAll((scope) => [
        readActiveVersionStatement(scope),
        readVersionStatement(scope, A_PROBE_ID),
        listVersionsStatement(scope, { offset: 0, limit: 20 }),
        readDraftStatement(scope),
        readCurrentAvailabilityStatement(scope),
        readAvailabilityAtStatement(scope, "0"),
        readKitchenDefaultsStatement(scope),
        readAcknowledgedStatement(scope, A_PROBE_ID),
        isMarkerHeldStatement(scope, A_PROBE_ID),
        countDesignsChoosingTierStatement(scope, {
          settingKey: "materialTierId",
          tierId: "a-probe",
          isFallback: true,
        }),
        countDesignsPlacingBodiesStatement(scope, ["a-probe"]),
        readDesignPageStatement(scope, { afterId: "", pageSize: 5 }),
        versionPageStatement(scope, { pageSize: 2 }),
        changePageStatement(scope, { pageSize: 2 }),
        availabilityHeadStatement(scope),
        kitchenDefaultsExportStatement(scope),
        translationVersionPageStatement(scope, { pageSize: 2 }),
        translationDraftStatement(scope),
        unauditedTranslationVersionsStatement(scope),
      ]);

      expect(answers).toHaveLength(19);
      expect(answers[2]).toEqual([
        expect.objectContaining({ total: 0, id: null }),
      ]);
      expect(answers[8]).toEqual([{ is_marker_held: false }]);
      expect(answers[9]).toEqual([{ designs: 0 }]);
      expect(answers[10]).toEqual([{ designs: 0 }]);
      for (const empty of [
        0, 1, 3, 4, 5, 6, 7, 11, 12, 13, 14, 15, 16, 17, 18,
      ]) {
        expect(answers[empty], `statement ${String(empty)}`).toEqual([]);
      }
    },
  );

  // The price dashboard export's statements (M18 W6a), built by the source's own builders under the probe organization and
  // planned, never run: its seven reads, each of one table through the column grants of `0023` to `0029`, `0034` and `0035`,
  // and the cross-check, which also reads the audit log. A column a statement names that the role was not granted is a 42501
  // here and not at the first backup.
  guardedTest(
    "can have the price dashboard export's statements planned, once the tables exist",
    async (context) => {
      for (const table of [
        "public.price_book_versions",
        "public.catalogue_availability_changes",
        "public.catalogue_availability_head",
        "public.kitchen_defaults",
        "public.translation_versions",
        "public.translation_draft",
        "public.staff_audit_events",
      ]) {
        await skipUnlessTheTableExists(context, table);
      }

      for (const statement of await statementsBuiltUnder(
        PROBE_ORGANIZATION,
        (scope) => [
          versionPageStatement(scope, { pageSize: 1 }),
          versionPageStatement(scope, {
            afterSequenceNumber: "0",
            pageSize: 1,
          }),
          changePageStatement(scope, { pageSize: 1 }),
          changePageStatement(scope, { afterRevision: "0", pageSize: 1 }),
          availabilityHeadStatement(scope),
          kitchenDefaultsExportStatement(scope),
          translationVersionPageStatement(scope, { pageSize: 1 }),
          translationVersionPageStatement(scope, {
            afterSequenceNumber: "0",
            pageSize: 1,
          }),
          translationDraftStatement(scope),
          unauditedTranslationVersionsStatement(scope),
        ],
      )) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }
    },
  );

  // The test-only appender's insert, built by its own builder under the probe organization and planned: the insert lists
  // `organization_id`, which the `INSERT (organization_id)` grant of the runbook's M18 W6a section gives the role.
  guardedTest(
    "can have the test-only price version append planned, once the table exists",
    async (context) => {
      await skipUnlessTheTableExists(context, "public.price_book_versions");

      for (const statement of await statementsBuiltUnder(
        PROBE_ORGANIZATION,
        (scope) => [
          appendPriceVersionStatement(scope, {
            versionId: A_PROBE_ID,
            bookJson: "{}",
            publishedByAccountId: A_PROBE_ID,
          }),
        ],
      )) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }
    },
  );

  // The defaults store's two statements and the usage reader's three, the stores' own text built by the same functions,
  // planned and never run. The save reads and updates `catalogue_availability_head` and updates `kitchen_defaults` besides
  // writing the audit row, and the reader reads `designs` (its document and `deleted_by_client_at`), so a column a
  // statement names that the role was not granted is a 42501 here and not at the first save.
  // The card thumbnails (migration `0030`, ADR 0181 d3, d9): the one table of the application role that holds `DELETE`
  // beside a column-scoped `UPDATE`. Asked of the catalog, `PUBLIC` and inherited roles included. Red until the owner has
  // issued the two grants, which is the runbook's step 3; skipped, with the reason, until the table exists.
  guardedTest(
    "effectively holds select, insert and delete and update of four columns on design_thumbnails, nothing through PUBLIC and no grant option, once it exists",
    async (context) => {
      await skipUnlessTheTableExists(context, DESIGN_THUMBNAILS);
      const sql = neon(readDatabaseUrl());

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(known).toEqual(
        expect.arrayContaining([...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS]),
      );
      expect(await privilegesHeldOn(sql, DESIGN_THUMBNAILS, known)).toEqual(
        DESIGN_THUMBNAILS_TABLE_PRIVILEGES,
      );
      const columns = await columnsOf(sql, DESIGN_THUMBNAILS);
      expect(sorted(columns)).toEqual(DESIGN_THUMBNAILS_COLUMNS);
      expect(await columnsHolding(sql, DESIGN_THUMBNAILS, "SELECT")).toEqual(
        columns,
      );
      expect(await columnsHolding(sql, DESIGN_THUMBNAILS, "INSERT")).toEqual(
        columns,
      );
      expect(
        sorted(await columnsHolding(sql, DESIGN_THUMBNAILS, "UPDATE")),
      ).toEqual(DESIGN_THUMBNAILS_UPDATABLE_COLUMNS);
      expect(
        await columnsHolding(sql, DESIGN_THUMBNAILS, "REFERENCES"),
      ).toEqual([]);
      await expectNothingHeldWithGrantOption(sql, DESIGN_THUMBNAILS, known);
      expect(await grantsToPublicOn(sql, DESIGN_THUMBNAILS)).toBe(0);
    },
  );

  // The store's own write and read, built by the same functions, and the delete of one row, planned and never run. A
  // column a statement names that the role was not granted is a 42501 here and not at the first picture. The negative
  // control is what makes the omission of `UPDATE (design_id)` checked and not assumed.
  guardedTest(
    "can have the thumbnail store's statements and the delete of one picture planned, and cannot have an update of design_id planned, once the table exists",
    async (context) => {
      await skipUnlessTheTableExists(context, DESIGN_THUMBNAILS);
      await skipUnlessTheTableExists(context, "public.designs");
      const sql = neon(readDatabaseUrl());
      const write = {
        designId: A_PROBE_ID,
        revision: "1",
        imageHex: "00",
        imageType: "image/webp",
      };

      const statements = await statementsBuiltUnder(
        PROBE_ORGANIZATION,
        (scope) => [
          storeThumbnailStatement(scope, {
            ...write,
            credential: { kind: "write-token", hash: "a".repeat(64) },
          }),
          storeThumbnailStatement(scope, {
            ...write,
            credential: { kind: "account", accountId: A_PROBE_ID },
          }),
          loadOwnThumbnailStatement(scope, {
            accountId: A_PROBE_ID,
            designId: A_PROBE_ID,
          }),
        ],
      );
      for (const statement of statements) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }
      await expect(
        sql.query(
          `explain delete from ${DESIGN_THUMBNAILS} where design_id = '${A_PROBE_ID}'`,
        ),
      ).resolves.toBeDefined();
      expect(
        await failureOf(
          `explain update ${DESIGN_THUMBNAILS} set design_id = design_id`,
        ),
      ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    },
  );

  guardedTest(
    "can have the kitchen defaults store's and the usage reader's statements planned, once the tables exist",
    async (context) => {
      for (const table of [
        "public.kitchen_defaults",
        "public.catalogue_availability_head",
        "public.staff_audit_events",
        "public.account_sessions",
        "public.accounts",
        "public.designs",
      ]) {
        await skipUnlessTheTableExists(context, table);
      }
      const audit = prepareStaffAuditRecord({
        sessionTokenHash: "a".repeat(64),
        idleLifetimeSeconds: {
          client: 2_592_000,
          operator: 43_200,
          administrator: 43_200,
        },
        entry: {
          action: "kitchen-defaults-saved",
          detail: { changedFields: ["handle"] },
        } as never,
        designId: null,
        subjectAccountId: null,
      });

      for (const statement of [
        ...(await statementsBuiltUnder(PROBE_ORGANIZATION, (scope) => [
          readKitchenDefaultsStatement(scope),
          saveKitchenDefaultsStatement(scope, {
            expectedRevision: "0",
            expectedAvailabilityRevision: "0",
            defaultsJson: "{}",
            detailJson: JSON.stringify({ changedFields: ["handle"] }),
            audit,
          }),
        ])),
        ...(await statementsBuiltUnder(PROBE_ORGANIZATION, (scope) => [
          countDesignsChoosingTierStatement(scope, {
            settingKey: "materialTierId",
            tierId: "a-probe",
            isFallback: true,
          }),
          countDesignsPlacingBodiesStatement(scope, ["a-probe"]),
          readDesignPageStatement(scope, { afterId: "", pageSize: 100 }),
        ])),
      ]) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }
    },
  );

  // Adds to the staff table loop what it does not read: a column privilege held by `PUBLIC` lives in the column's own ACL,
  // which `grantsToPublicOn` does not see. The title is the one `0033`'s runbook section and text test quote, so it stays;
  // the insert list it asserts is `0033`'s three columns and `organization_id` (W6b).
  guardedTest(
    "holds exactly select and insert of design_id, preset_id and created_by_account_id on public.preset_working_copies, and no update, delete, truncate, column privilege to PUBLIC or grant option, once 0033 is applied",
    async (context) => {
      await skipUnlessTheTableExists(context, PRESET_WORKING_COPIES);
      const sql = neon(readDatabaseUrl());

      const known = await tablePrivilegesTheServerKnows(sql);
      expect(await privilegesHeldOn(sql, PRESET_WORKING_COPIES, known)).toEqual(
        ["SELECT"],
      );
      expect(
        sorted(await columnsHolding(sql, PRESET_WORKING_COPIES, "INSERT")),
      ).toEqual(PRESET_WORKING_COPIES_INSERTABLE_COLUMNS);
      for (const privilege of ["UPDATE", "REFERENCES"]) {
        expect(
          await columnsHolding(sql, PRESET_WORKING_COPIES, privilege),
        ).toEqual([]);
      }
      await expectNothingHeldWithGrantOption(sql, PRESET_WORKING_COPIES, known);
      expect(await grantsToPublicOn(sql, PRESET_WORKING_COPIES)).toBe(0);
      expect(await columnsGrantedToPublic(sql, PRESET_WORKING_COPIES)).toEqual(
        [],
      );
      for (const refused of [
        `explain delete from ${PRESET_WORKING_COPIES} where design_id = '${A_PROBE_ID}'`,
        `explain update ${PRESET_WORKING_COPIES} set preset_id = preset_id`,
        `explain insert into ${PRESET_WORKING_COPIES} (created_at) values (now())`,
      ]) {
        expect(await failureOf(refused), refused).toMatchObject({
          code: INSUFFICIENT_PRIVILEGE,
        });
      }
    },
  );

  // The platform tables of `0036` are read by column and written by nobody. `has_table_privilege` is false for a
  // grant made column by column, so the table-level list is empty and the columns are read apart.
  guardedTest(
    "holds exactly select on the granted columns of public.organizations and public.organization_domains, and no insert, update, delete, truncate, references, column privilege to PUBLIC or grant option, once 0036 is applied",
    async (context) => {
      for (const { table } of ORGANIZATION_TABLES) {
        await skipUnlessTheTableExists(context, table);
      }
      const sql = neon(readDatabaseUrl());
      const known = await tablePrivilegesTheServerKnows(sql);

      for (const { table, columns, refusedWrites } of ORGANIZATION_TABLES) {
        expect(await privilegesHeldOn(sql, table, known), table).toEqual([]);
        expect(
          sorted(await columnsHolding(sql, table, "SELECT")),
          table,
        ).toEqual(columns);
        for (const privilege of ["INSERT", "UPDATE", "REFERENCES"]) {
          expect(
            await columnsHolding(sql, table, privilege),
            `${table} ${privilege}`,
          ).toEqual([]);
        }
        await expectNothingHeldWithGrantOption(sql, table, known);
        expect(await grantsToPublicOn(sql, table), table).toBe(0);
        expect(await columnsGrantedToPublic(sql, table), table).toEqual([]);
        for (const refused of refusedWrites) {
          expect(await failureOf(refused), refused).toMatchObject({
            code: INSUFFICIENT_PRIVILEGE,
          });
        }
      }
    },
  );

  // The directory's own statements, run: a column they read and the grant lacks fails here, which a catalog read of the
  // grant would not show. The statements are read-only.
  guardedTest(
    "resolves the fallback organization through the directory's own statement as the application role, once 0036 is applied",
    async (context) => {
      for (const { table } of ORGANIZATION_TABLES) {
        await skipUnlessTheTableExists(context, table);
      }
      const directory = new NeonOrganizationDirectory(readDatabaseUrl());

      for (const host of ["no-host-maps-to-this.invalid", "NOT A HOST"]) {
        expect(await directory.resolveHost(host), host).toMatchObject({
          slug: "lemnaria",
          kind: "manufacturer",
        });
      }
    },
  );

  // The store's own binding and its read, planned and never run.
  guardedTest(
    "can have the staff preset store's working-copy binding and its read planned, once 0033 is applied",
    async (context) => {
      for (const table of [
        PRESET_WORKING_COPIES,
        "public.presets",
        "public.account_sessions",
        "public.accounts",
      ]) {
        await skipUnlessTheTableExists(context, table);
      }

      for (const statement of await statementsBuiltUnder(
        PROBE_ORGANIZATION,
        bindingStatementsUnderProbe,
      )) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }
    },
  );

  // The one statement that inserts a preset and its audit row together (ADR 0186 decision 13): the role holds INSERT on
  // the preset columns the public record names and on the audit table's, and the statement names no other. Planned,
  // never run; it names `finish` (`0032`), so only where that column is.
  guardedTest(
    "can have the staff preset store's preset-from-a-kitchen insert planned, once 0032 is applied",
    async (context) => {
      await skipUnlessPresetsHaveContentColumns(context);
      for (const table of ["public.account_sessions", "public.accounts"]) {
        await skipUnlessTheTableExists(context, table);
      }
      await skipUnlessAuditRowsMayNameTheOrganization(context);

      await expect(
        explainOfThePresetStatement(
          await statementBuiltUnderProbe(recordFromKitchenStatementUnderProbe),
        ),
      ).resolves.toBeDefined();
    },
  );

  // M18 W6b (plan 8.2): the one column the family adds to each preset table is granted for `INSERT` and never for
  // `UPDATE`, so the organization of a row is written once, by the statement that makes it. `explain update` of it must
  // be refused with 42501, or `explain` is not checking the column.
  guardedTest(
    "holds insert of organization_id on public.presets and public.preset_working_copies, and no update of it, once the W6b grants are issued",
    async (context) => {
      for (const table of [PRESETS, PRESET_WORKING_COPIES]) {
        await skipUnlessTheTableExists(context, table);
        context.skip(
          !(await columnsOf(neon(readDatabaseUrl()), table)).includes(
            ORGANIZATION_ID,
          ),
          `${table}.${ORGANIZATION_ID} does not exist yet on this database`,
        );
      }
      const sql = neon(readDatabaseUrl());

      for (const table of [PRESETS, PRESET_WORKING_COPIES]) {
        expect(
          await columnsHolding(sql, table, "INSERT"),
          `${table} insert`,
        ).toContain(ORGANIZATION_ID);
        expect(
          await columnsHolding(sql, table, "UPDATE"),
          `${table} update`,
        ).not.toContain(ORGANIZATION_ID);
        expect(
          await failureOf(
            `explain update ${table} set ${ORGANIZATION_ID} = ${ORGANIZATION_ID}`,
          ),
          `an update of ${table}.${ORGANIZATION_ID} must be refused`,
        ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
      }
    },
  );

  // W6b-16, the translation half: the publish names the organization in its insert into `translation_versions`, whose
  // `INSERT` is granted by column, so the role needs `INSERT (organization_id)` there and never `UPDATE` of it.
  guardedTest(
    "holds insert of organization_id on public.translation_versions, and no update of it, once the W6b translations grant is issued",
    async (context) => {
      await skipUnlessTheTableExists(context, TRANSLATION_VERSIONS);
      const sql = neon(readDatabaseUrl());
      context.skip(
        !(await columnsOf(sql, TRANSLATION_VERSIONS)).includes(ORGANIZATION_ID),
        `${TRANSLATION_VERSIONS}.${ORGANIZATION_ID} does not exist yet on this database`,
      );

      expect(
        await columnsHolding(sql, TRANSLATION_VERSIONS, "INSERT"),
      ).toContain(ORGANIZATION_ID);
      expect(
        await columnsHolding(sql, TRANSLATION_VERSIONS, "UPDATE"),
      ).not.toContain(ORGANIZATION_ID);
      expect(
        await failureOf(
          `explain update ${TRANSLATION_VERSIONS} set ${ORGANIZATION_ID} = ${ORGANIZATION_ID}`,
        ),
        `an update of ${TRANSLATION_VERSIONS}.${ORGANIZATION_ID} must be refused`,
      ).toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    },
  );

  // W6b-16, the preset half, in two arms so that each new grant is proven on its own: every converted public and staff
  // preset statement, built through an executor under one organization, planned as the application role. A column a
  // statement names that the role lacks (the organization in the preset and binding inserts) is a 42501 here and not at
  // the first request. This arm holds the statements that write no audit row, so it needs `INSERT (organization_id)` on
  // `presets` and `preset_working_copies` only. Planned, never run.
  guardedTest(
    "can have every converted preset and staff preset statement that writes no audit row planned under one organization as the application role",
    async (context) => {
      await skipUnlessPresetsHaveContentColumns(context);
      for (const table of [
        PRESET_WORKING_COPIES,
        "public.account_sessions",
        "public.accounts",
      ]) {
        await skipUnlessTheTableExists(context, table);
      }
      const preset = aPresetToRecord();
      const staffBuilders = Object.entries(staffPresetStatementsUnderProbe())
        .filter(([name]) => !PROBES_WRITING_AN_AUDIT_ROW.includes(name))
        .map(([, build]) => build);

      const statements = await statementsBuiltUnder(
        PROBE_ORGANIZATION,
        (scope) => [
          insertUnlessHeldStatement(scope, {
            id: "0".repeat(21),
            preset,
            documentJson: requireValidPresetToRecord(preset),
            finishJson: storedFinishJsonOf(preset.design),
          }),
          selectPublishedNearStatement(scope, {
            shape: "L",
            walls: preset.walls,
            windowMm: 600,
            limit: 8,
          }),
          ...bindingStatementsUnderProbe(scope),
          ...staffBuilders.map((build) => build(scope)),
        ],
      );

      expect(statements).toHaveLength(4 + staffBuilders.length);
      for (const statement of statements) {
        await expect(
          explainOfThePresetStatement(statement),
          statement.text,
        ).resolves.toBeDefined();
      }
    },
  );

  // The other half: the statements that write an audit row, which need the audit table's `INSERT (organization_id)` (W5's
  // grant) as well, so they skip, naming why, until it is held. The delete is planned too where `DELETE` on presets is
  // granted, which is the owner's own option (ADR 0186 decision 11) and is not required here.
  guardedTest(
    "can have every converted staff preset statement that writes an audit row planned under one organization as the application role",
    async (context) => {
      await skipUnlessPresetsHaveContentColumns(context);
      await skipUnlessAuditRowsMayNameTheOrganization(context);
      for (const table of ["public.account_sessions", "public.accounts"]) {
        await skipUnlessTheTableExists(context, table);
      }
      const auditBuilders = Object.entries(staffPresetStatementsUnderProbe())
        .filter(([name]) => PROBES_WRITING_AN_AUDIT_ROW.includes(name))
        .map(([, build]) => build);
      const isDeletePlannable =
        (await presetsDeleteGrantStateNow()) === "granted";

      const statements = [
        ...(await statementsBuiltUnder(PROBE_ORGANIZATION, (scope) => [
          recordFromKitchenStatementUnderProbe(scope),
          ...auditBuilders.map((build) => build(scope)),
        ])),
        await contentReplacementStatementUnderProbe(),
        ...(isDeletePlannable ? [await deleteStatementUnderProbe()] : []),
      ];

      expect(statements).toHaveLength(
        auditBuilders.length + 2 + (isDeletePlannable ? 1 : 0),
      );
      for (const statement of statements) {
        await expect(
          explainOfThePresetStatement(statement),
          statement.text,
        ).resolves.toBeDefined();
      }
    },
  );

  // The configuration repository's statements, built by its own builders under the probe organization, planned and never
  // run (R13: no grant is added, so a column or table a statement names that the role lacks is a 42501 here and not at
  // the first design). The mint is built in all three shapes and the save in both credential arms.
  guardedTest(
    "can have the configuration repository's statements planned, once the designs table exists",
    async (context) => {
      await skipUnlessTheTableExists(context, "public.designs");
      const mint = {
        id: A_PROBE_ID,
        design: KITCHEN_L_DESIGN,
        writeTokenHash: "a".repeat(64),
        visitor: { kind: "fresh", visitorHash: "b".repeat(64) },
        accountId: undefined,
      } as const;
      const rotating = {
        ...mint,
        visitor: {
          kind: "rotate",
          visitorHash: "b".repeat(64),
          fromVisitorHash: "c".repeat(64),
        },
      } as const;
      const save = {
        id: A_PROBE_ID,
        design: KITCHEN_L_DESIGN,
        credential: { kind: "write-token", hash: "a".repeat(64) },
        expectedRevision: "1",
        requestVisitor: { kind: "present", visitorHash: "b".repeat(64) },
      } as const;
      const probe = { id: A_PROBE_ID, visitorHash: "b".repeat(64) };

      const statements = await statementsBuiltUnder(
        PROBE_ORGANIZATION,
        (scope) => [
          ...mintStatements(scope, mint),
          ...mintStatements(scope, { ...mint, accountId: A_PROBE_ID }),
          ...mintStatements(scope, rotating),
          saveByWriteTokenStatement(scope, save, "a".repeat(64)),
          saveByAccountStatement(scope, save, A_PROBE_ID),
          loadDesignStatement(scope, A_PROBE_ID),
          loadOwnedStatement(scope, { ...probe, accountId: A_PROBE_ID }),
          loadAuthorizedStatement(scope, {
            id: A_PROBE_ID,
            writeTokenHash: "a".repeat(64),
            visitorHash: probe.visitorHash,
          }),
          loadEditableByWriteTokenStatement(scope, {
            id: A_PROBE_ID,
            writeTokenHash: "a".repeat(64),
          }),
          loadEditableByAccountStatement(scope, {
            id: A_PROBE_ID,
            accountId: A_PROBE_ID,
          }),
          resumeStatement(scope, {
            visitorHash: probe.visitorHash,
            accountId: A_PROBE_ID,
          }),
          countClaimableStatement(scope, probe.visitorHash),
          claimVisitorDesignsStatement(scope, {
            visitorHash: probe.visitorHash,
            accountId: A_PROBE_ID,
          }),
        ],
      );

      // Three mints of 2, 2 and 3 statements, then ten single ones: a builder that silently built none would plan nothing.
      expect(statements).toHaveLength(17);
      for (const statement of statements) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }
    },
  );

  // The share-link repository's statements, built by its own builders under the probe organization, planned and never
  // run (R13: no grant is added, so a column or table a statement names that the role lacks is a 42501 here and not at
  // the first share). Both credential arms of the four-statement issue, the revoke and the status, and the public read.
  guardedTest(
    "can have the share-link repository's statements planned, once the share-link table exists",
    async (context) => {
      await skipUnlessTheTableExists(context, "public.design_share_links");
      const tokenHash = "c".repeat(64);
      const byWriteToken = {
        designId: A_PROBE_ID,
        credential: {
          kind: "write-token",
          writeTokenHash: "a".repeat(64),
          visitorHash: "b".repeat(64),
        },
      } as const;
      const byAccount = {
        designId: A_PROBE_ID,
        credential: { kind: "account", accountId: A_PROBE_ID },
      } as const;

      const statements = await statementsBuiltUnder(
        PROBE_ORGANIZATION,
        (scope) => [
          ...issueStatementsByWriteToken(scope, { ...byWriteToken, tokenHash }),
          ...issueStatementsByAccount(scope, { ...byAccount, tokenHash }),
          revokeByWriteTokenStatement(scope, byWriteToken),
          revokeByAccountStatement(scope, byAccount),
          statusByWriteTokenStatement(scope, byWriteToken),
          statusByAccountStatement(scope, byAccount),
          loadSharedStatement(scope, tokenHash),
        ],
      );

      // Two issues of four statements, then five single ones: a builder that silently built none would plan nothing.
      expect(statements).toHaveLength(13);
      for (const statement of statements) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }
    },
  );

  // The backup row source's statements, built by its own builder under the probe organization, planned and never run
  // (R13: no grant is added, so a column the export names that the role lacks is a 42501 here and not at the first
  // backup). The first page and a later one, the two shapes the keyset walk sends.
  guardedTest(
    "can have the design row source's statements planned, once the designs table exists",
    async (context) => {
      await skipUnlessTheTableExists(context, "public.designs");

      const statements = await statementsBuiltUnder(
        PROBE_ORGANIZATION,
        (scope) => [
          designPageStatement(scope, { pageSize: 1 }),
          designPageStatement(scope, { afterId: A_PROBE_ID, pageSize: 1 }),
        ],
      );

      // Two shapes: a builder that silently built none would plan nothing.
      expect(statements).toHaveLength(2);
      for (const statement of statements) {
        await expect(
          explainOfThePresetStatement(statement),
        ).resolves.toBeDefined();
      }
    },
  );
});

/**
 * M18 W4b-15: the statements the converted account, e-mail change, session and kitchen stores send, built by their own
 * builders under the probe organization and planned as the application role, so a grant a statement needs and the role
 * lacks is a 42501 here and not in production. Each is built on a first send and on the send that repeats a first one
 * that failed (`isRetry`), because a retry arm is text the first send never carries.
 */
interface BuiltStatements {
  readonly name: string;
  readonly build: StatementListBuilder<RecordedStatement>;
}

const ACCOUNTS = "public.accounts";
const ACCOUNT_SESSIONS = "public.account_sessions";
const ACCOUNT_EMAIL_TOKENS = "public.account_email_tokens";

/** The columns of `INSERT` on `accounts` (runbook, `0012` to `0015` section, step 4) and the one W4b adds. */
const ACCOUNTS_INSERTABLE_COLUMNS = [
  "id",
  "email",
  "email_normal_form",
  "password_hash",
  "locale",
  "phone",
  "phone_normal_form",
  "privacy_notice_version",
  ORGANIZATION_ID,
];

const A_PROBE_TOKEN_HASH = "a".repeat(64);
const A_PROBE_PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`;
const A_PROBE_NEW_PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"C".repeat(22)}$${"D".repeat(43)}`;
const A_PROBE_EMAIL = "probe@example.invalid";
const A_PROBE_EXPIRY = new Date("2030-01-01T00:00:00.000Z");
const A_PROBE_PHONE = { entered: "069 000 111", normalForm: "+37369000111" };
const A_PROBE_SESSION_LIFETIMES = {
  client: 30,
  operator: 20,
  administrator: 10,
};
const A_PROBE_PASSWORD_CHANGE = {
  accountId: A_PROBE_ID,
  expectedPasswordHash: A_PROBE_PASSWORD_HASH,
  passwordHash: A_PROBE_NEW_PASSWORD_HASH,
};
const A_PROBE_CONFIRMATION_SUBJECT = {
  tokenHash: A_PROBE_TOKEN_HASH,
  purpose: "email-change",
} as const;
const A_PROBE_REVERT_SUBJECT = {
  tokenHash: A_PROBE_TOKEN_HASH,
  purpose: "email-change-revert",
} as const;

/** A1 to A13 of the plan (`neon-account-store.ts`). */
const ACCOUNT_STORE_STATEMENTS: readonly BuiltStatements[] = [
  {
    name: "A1 findByNormalForm",
    build: (scope) => [findByNormalFormStatement(scope, A_PROBE_EMAIL)],
  },
  {
    name: "A2 findById",
    build: (scope) => [findByIdStatement(scope, A_PROBE_ID)],
  },
  {
    name: "A3 findProfile",
    build: (scope) => [findProfileStatement(scope, A_PROBE_ID)],
  },
  {
    name: "A4 updateProfile",
    build: (scope) => [
      updateProfileStatement(scope, {
        accountId: A_PROBE_ID,
        changes: { name: "Ana" },
      }),
    ],
  },
  {
    name: "A5 fillProfileBlanks",
    build: (scope) => [
      fillProfileBlanksStatement(scope, {
        accountId: A_PROBE_ID,
        fill: { name: "Ana", address: "Chisinau", phone: A_PROBE_PHONE },
      }),
    ],
  },
  {
    name: "A6 findByLiveToken",
    build: (scope) => [
      findByLiveTokenStatement(scope, {
        tokenHash: A_PROBE_TOKEN_HASH,
        purpose: "reset-password",
      }),
    ],
  },
  {
    name: "A7 createUnverified (inserts organization_id)",
    build: (scope) => [
      createUnverifiedStatement(scope, {
        account: {
          email: "Probe@Example.invalid",
          emailNormalForm: A_PROBE_EMAIL,
          phone: A_PROBE_PHONE,
          locale: "ro",
          privacyNoticeVersion: "2026-10-draft",
          passwordHash: A_PROBE_PASSWORD_HASH,
        },
        accountId: A_PROBE_ID,
      }),
    ],
  },
  {
    name: "A8 replaceUnverifiedRegistration",
    build: (scope) => [
      replaceUnverifiedRegistrationStatement(scope, {
        emailNormalForm: A_PROBE_EMAIL,
        phone: undefined,
        locale: "ro",
        privacyNoticeVersion: "2026-10-draft",
        passwordHash: A_PROBE_PASSWORD_HASH,
      }),
    ],
  },
  {
    name: "A9 issueToken",
    build: (scope) => [
      issueTokenStatement(scope, {
        accountId: A_PROBE_ID,
        purpose: "reset-password",
        tokenHash: A_PROBE_TOKEN_HASH,
        expiresAt: A_PROBE_EXPIRY,
        holdingEmailNormalForm: A_PROBE_EMAIL,
      }),
    ],
  },
  {
    name: "A10 confirmEmail",
    build: (scope) => [
      confirmEmailStatement(scope, {
        tokenHash: A_PROBE_TOKEN_HASH,
        accountId: A_PROBE_ID,
        verifiedPasswordHash: A_PROBE_PASSWORD_HASH,
      }),
    ],
  },
  {
    name: "A11 completeReset (two statements)",
    build: (scope) =>
      completeResetStatements(scope, {
        tokenHash: A_PROBE_TOKEN_HASH,
        passwordHash: A_PROBE_NEW_PASSWORD_HASH,
      }),
  },
  {
    name: "A12 replacePasswordHash",
    build: (scope) => [
      replacePasswordHashStatement(scope, A_PROBE_PASSWORD_CHANGE),
    ],
  },
  {
    name: "A13 changePassword (three statements)",
    build: (scope) => changePasswordStatements(scope, A_PROBE_PASSWORD_CHANGE),
  },
];

/** E1 to E6 of the plan (`neon-account-email-change.ts`); E3 and E4 are the three statements each sends. */
const EMAIL_CHANGE_STATEMENTS: readonly BuiltStatements[] = [
  {
    name: "E1 issueEmailChangeToken",
    build: (scope) => [
      issueEmailChangeTokenStatement(scope, {
        accountId: A_PROBE_ID,
        verifiedPasswordHash: A_PROBE_PASSWORD_HASH,
        tokenHash: A_PROBE_TOKEN_HASH,
        newEmail: "new@example.invalid",
        newEmailNormalForm: "new@example.invalid",
        expiresAt: A_PROBE_EXPIRY,
      }),
    ],
  },
  {
    name: "E2 retireEmailChangeTokens",
    build: (scope) => [retireEmailChangeTokensStatement(scope, A_PROBE_ID)],
  },
  {
    name: "E3 confirmEmailChange (three statements, inserts organization_id)",
    build: (scope) => [
      lockTokenAccountStatement(scope, A_PROBE_CONFIRMATION_SUBJECT),
      confirmEmailChangeStatement(scope, {
        tokenHash: A_PROBE_TOKEN_HASH,
        revertTokenHash: "b".repeat(64),
        revertExpiresAt: A_PROBE_EXPIRY,
      }),
      revokeSessionsOfUsedTokenStatement(scope, A_PROBE_CONFIRMATION_SUBJECT),
    ],
  },
  {
    name: "E4 revertEmailChange (three statements)",
    build: (scope) => [
      lockTokenAccountStatement(scope, A_PROBE_REVERT_SUBJECT),
      revertEmailChangeStatement(scope, {
        tokenHash: A_PROBE_TOKEN_HASH,
        passwordHash: A_PROBE_PASSWORD_HASH,
      }),
      revokeSessionsOfUsedTokenStatement(scope, A_PROBE_REVERT_SUBJECT),
    ],
  },
  {
    name: "E5 isAddressReserved",
    build: (scope) => [
      isAddressReservedStatement(scope, {
        emailNormalForm: A_PROBE_EMAIL,
        exceptAccountId: A_PROBE_ID,
      }),
    ],
  },
  {
    name: "E6 findRevertAddress",
    build: (scope) => [findRevertAddressStatement(scope, A_PROBE_TOKEN_HASH)],
  },
];

/** S1 to S6 of the plan (`neon-session-store.ts`). */
const SESSION_STORE_STATEMENTS: readonly BuiltStatements[] = [
  {
    name: "S1 create (inserts organization_id)",
    build: (scope) => [
      createSessionStatement(scope, {
        tokenHash: A_PROBE_TOKEN_HASH,
        accountId: A_PROBE_ID,
        expectedPasswordHash: A_PROBE_PASSWORD_HASH,
        absoluteExpiresAt: A_PROBE_EXPIRY,
      }),
    ],
  },
  {
    name: "S2 findLive, which S3 findLiveWithoutRetry builds as well",
    build: (scope) => [
      findLiveStatement(scope, {
        tokenHash: A_PROBE_TOKEN_HASH,
        idleLifetimeSeconds: A_PROBE_SESSION_LIFETIMES,
      }),
    ],
  },
  {
    name: "S4 touch",
    build: (scope) => [
      touchSessionStatement(scope, {
        tokenHash: A_PROBE_TOKEN_HASH,
        idleLifetimeSeconds: A_PROBE_SESSION_LIFETIMES,
      }),
    ],
  },
  {
    name: "S5 revoke",
    build: (scope) => [revokeSessionStatement(scope, A_PROBE_TOKEN_HASH)],
  },
  {
    name: "S6 revokeAllForAccount",
    build: (scope) => [revokeAllSessionsOfAccountStatement(scope, A_PROBE_ID)],
  },
];

const A_PROBE_KITCHEN_OWNER = { accountId: A_PROBE_ID };
const A_PROBE_KITCHEN_MARK = { accountId: A_PROBE_ID, designId: A_PROBE_ID };

/** K1 to K11 of the plan (`neon-account-kitchen-store.ts`, `account-kitchen-notes-statement.ts`); K9 and K10 are two. */
const ACCOUNT_KITCHEN_STATEMENTS: readonly BuiltStatements[] = [
  {
    name: "K1 listPage, first page",
    build: (scope) => [
      listFirstPageStatement(scope, { ...A_PROBE_KITCHEN_OWNER, limit: 12 }),
    ],
  },
  {
    name: "K2 listPage, page after a cursor",
    build: (scope) => [
      listPageAfterStatement(scope, {
        ...A_PROBE_KITCHEN_OWNER,
        limit: 12,
        after: { updatedAt: "2026-10-19T09:30:00.123456Z", id: A_PROBE_ID },
      }),
    ],
  },
  {
    name: "K3 countListed",
    build: (scope) => [countListedStatement(scope, A_PROBE_KITCHEN_OWNER)],
  },
  {
    name: "K4 measureExport",
    build: (scope) => [measureExportStatement(scope, A_PROBE_KITCHEN_OWNER)],
  },
  {
    name: "K5 exportAll",
    build: (scope) => [exportAllStatement(scope, A_PROBE_KITCHEN_OWNER)],
  },
  {
    name: "K6 exportNotes",
    build: (scope) => [
      exportedKitchenNotesStatement(scope, {
        ...A_PROBE_KITCHEN_OWNER,
        kitchenIds: [A_PROBE_ID],
      }),
    ],
  },
  {
    name: "K7 rename",
    build: (scope) => [
      renameStatement(scope, { ...A_PROBE_KITCHEN_MARK, name: "Nou" }),
    ],
  },
  {
    name: "K8 duplicate (inserts designs.organization_id)",
    build: (scope) => [
      duplicateStatement(scope, {
        ...A_PROBE_KITCHEN_MARK,
        name: "Copie",
        copyId: "1".repeat(21),
      }),
    ],
  },
  {
    name: "K9 hide (two statements)",
    build: (scope) => [
      lockKitchenStatement(scope, A_PROBE_KITCHEN_MARK),
      hideKitchenStatement(scope, A_PROBE_KITCHEN_MARK),
    ],
  },
  {
    name: "K10 markDeleted (two statements)",
    build: (scope) => [
      lockKitchenStatement(scope, A_PROBE_KITCHEN_MARK),
      deleteKitchenStatement(scope, A_PROBE_KITCHEN_MARK),
    ],
  },
  {
    name: "K11 markSent",
    build: (scope) => [markSentStatement(scope, A_PROBE_ID)],
  },
];

/** Plans every statement of every builder, on a first send and on a repeat, and names the one the server refuses. */
async function expectPlannedAsTheApplicationRole(
  builders: readonly BuiltStatements[],
): Promise<void> {
  for (const { name, build } of builders) {
    for (const isRetry of [false, true]) {
      const { statements } = await builtOnAttempt(PROBE_ORGANIZATION, build, {
        isRetry,
      });
      expect(statements.length, name).toBeGreaterThan(0);
      for (const statement of statements) {
        const failure = await failureOfPlanning(statement);
        expect(
          failure,
          `${name}, isRetry ${String(isRetry)}, was refused`,
        ).toBeUndefined();
      }
    }
  }
}

describe.skipIf(!hasLiveDatabase)(
  "the application's database role, for the account tables of M18 W4b",
  () => {
    // Step 1b of M18 section 5.4: `accounts` is granted `INSERT` by column, so the organization it now names in the column
    // list of A7 is a column the grant must list. The sessions and tokens tables hold `INSERT` on the whole table, which
    // covers the column `0044` added; the runbook's staff checklist lists columns for `account_sessions`, so this
    // confirms the grant actually issued is the table-level one.
    guardedTest(
      "holds INSERT on exactly the eight columns of accounts and organization_id, no UPDATE of organization_id, and table-level INSERT on the sessions and tokens tables, once 0044 is applied",
      async (context) => {
        for (const table of [
          ACCOUNTS,
          ACCOUNT_SESSIONS,
          ACCOUNT_EMAIL_TOKENS,
        ]) {
          await skipUnlessTheTableExists(context, table);
        }
        const sql = neon(readDatabaseUrl());

        expect(sorted(await columnsHolding(sql, ACCOUNTS, "INSERT"))).toEqual(
          sorted(ACCOUNTS_INSERTABLE_COLUMNS),
        );
        expect(await privilegesHeldOn(sql, ACCOUNTS, ["INSERT"])).toEqual([]);
        expect(await columnsHolding(sql, ACCOUNTS, "UPDATE")).not.toContain(
          ORGANIZATION_ID,
        );
        for (const table of [ACCOUNT_SESSIONS, ACCOUNT_EMAIL_TOKENS]) {
          expect(await privilegesHeldOn(sql, table, ["INSERT"]), table).toEqual(
            ["INSERT"],
          );
          expect(await columnsHolding(sql, table, "INSERT"), table).toEqual(
            await columnsOf(sql, table),
          );
          expect(
            await columnsHolding(sql, table, "UPDATE"),
            table,
          ).not.toContain(ORGANIZATION_ID);
        }
      },
    );

    guardedTest(
      "can have every statement of the account store planned, A7 included, once 0044 is applied",
      async (context) => {
        for (const table of [
          ACCOUNTS,
          ACCOUNT_SESSIONS,
          ACCOUNT_EMAIL_TOKENS,
        ]) {
          await skipUnlessTheTableExists(context, table);
        }

        await expectPlannedAsTheApplicationRole(ACCOUNT_STORE_STATEMENTS);
      },
    );

    guardedTest(
      "can have every statement of the e-mail change store planned, once 0044 is applied",
      async (context) => {
        for (const table of [
          ACCOUNTS,
          ACCOUNT_SESSIONS,
          ACCOUNT_EMAIL_TOKENS,
        ]) {
          await skipUnlessTheTableExists(context, table);
        }

        await expectPlannedAsTheApplicationRole(EMAIL_CHANGE_STATEMENTS);
      },
    );

    guardedTest(
      "can have every statement of the session store planned, once 0044 is applied",
      async (context) => {
        for (const table of [ACCOUNTS, ACCOUNT_SESSIONS]) {
          await skipUnlessTheTableExists(context, table);
        }

        await expectPlannedAsTheApplicationRole(SESSION_STORE_STATEMENTS);
      },
    );

    // K8 inserts `designs.organization_id`, and K6 reads `design_notes` under the organization (W5's table, scoped here).
    guardedTest(
      "can have every statement of the account kitchen store planned, K8 and K6 included, once the tables exist",
      async (context) => {
        for (const table of [
          "public.designs",
          "public.design_share_links",
          DESIGN_THUMBNAILS,
          "public.design_notes",
        ]) {
          await skipUnlessTheTableExists(context, table);
        }

        expect(
          await privilegesHeldOn(neon(readDatabaseUrl()), "public.designs", [
            "INSERT",
          ]),
          "K8 names designs.organization_id in its insert list, which a table-level INSERT covers",
        ).toEqual(["INSERT"]);
        await expectPlannedAsTheApplicationRole(ACCOUNT_KITCHEN_STATEMENTS);
      },
    );
  },
);
