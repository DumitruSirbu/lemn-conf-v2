// W9-6 (D14): the organization that must survive every test cleanup. It is not a test organization: its slug prefix is
// no cleanup's marker, so only a cleanup that stopped naming the organization it was handed could reach a row of it.
// Every row names `organization_id`, and each key a cleanup is handed is the key a survivor row carries too, so the
// organization is the only thing that separates the two.
import { createHash, randomBytes } from "node:crypto";

import type { Client } from "@neondatabase/serverless";

import { SINGLETON_TABLES } from "./m18-contract-catalogue.js";
import { clonedFromOrganizationTwo } from "./m18-singleton-clone.js";
import { PNG_BYTES } from "./png-probe-bytes.js";
import { rowsOf } from "./rows-of.js";
import { FIRST_TEST_ORGANIZATION_ID } from "./test-organizations.js";

/** No cleanup's marker is a prefix of this, or `removeMarkedOrganizations` could reach the survivor by its slug. */
export const SURVIVOR_SLUG_PREFIX = "w9-survivor-";

const SURVIVOR_ID_LENGTH = 21;
const SLUG_RANDOM_BYTES = 5;
const SURVIVOR_KIND = "manufacturer";

/** The eight characters a staff fixture marker is made of (`MARKER_SHAPE` in `staff-fixtures-for-tests.ts`). */
export const SURVIVOR_STAFF_MARKER = "w9sv0001";

/**
 * What each cleanup is handed. Every key is distinct, so the cleanup that removed a row is the one whose step reports
 * it. Each survivor row below carries the same key.
 */
export const SURVIVOR_KEYS = {
  /** A design id, as the e2e minted-designs cleanup hands `deleteDesignsForTests`. */
  designId: padToStoredId("w9dh0001design"),
  /** A client request id (sixteen to sixty-four characters), as the e2e contact run hands the contact delete. */
  contactRequestId: "w9-contact-helper-request-01",
  /** A rate-limit bucket key, a sha-256 digest, as the e2e rate-limit teardown and the contact run hand the counter delete. */
  counterBucketKey: digestOf("counter-bucket-key"),
  /** The key a staff world's counters are removed under, handed with the organization in `removeStaffFixturesForTests`' scope. */
  staffScopeBucketKey: digestOf("staff-scope-bucket-key"),
  /** The marker every staff fixture id of the survivor starts with. */
  staffMarkerOfTheSurvivor: SURVIVOR_STAFF_MARKER,
  /**
   * The marker a staff world hands `removeStaffFixturesForTests`. That delete stays keyed by the run's marker alone
   * (D14, beside the CSP mark below; ruled for W9-6): none of its `MARKED_ROWS` predicates names `organization_id`. The
   * marker is a fresh random eight-character prefix per run (`newStaffFixtureMarker`, 36 symbols), and a row a
   * production user adds has a random nanoid id of 21 characters over 64 symbols, so a given production id starts with a
   * given marker with probability 64^-8 (about 3.6e-15) per id, and a marker is drawn from 36^8 (about 2.8e12)
   * values: no non-test organization's row carries a test run's marker. The survivor's staff rows carry another marker,
   * as a production row would; its scope bucket key below equals the call's, since the counter delete is keyed by
   * organization.
   */
  staffMarkerTheRunIsHanded: "w9rn0001",
  /**
   * The writer mark the e2e teardown hands `deleteCspReportsForTests`: the keyed digest of the server it started. The
   * delete stays keyed by mark alone (D14, the same exception kind as the staff marker above): the e2e server writes reports under several hosts' organizations, so an
   * organization predicate would leave rows behind. A mark is a writing server's and no production writer holds a test
   * run's, because `readCspReportWriterMark` (`apps/web/src/lib/server/csp/csp-report-writer-mark.ts`) digests a constant
   * under the secret of the environment the server runs in, and `route.ts` stamps it on every row at `:105`. The
   * survivor's report carries another mark, as a production server's would.
   */
  cspMarkTheTeardownIsHanded: digestOf("csp-mark-the-teardown-is-handed"),
  cspMarkOfTheSurvivor: digestOf("csp-mark-of-the-survivor"),
} as const;

function digestOf(label: string): string {
  return createHash("sha256").update(`w9-survivor:${label}`).digest("hex");
}

function padToStoredId(text: string): string {
  return text.padEnd(SURVIVOR_ID_LENGTH, "_").slice(0, SURVIVOR_ID_LENGTH);
}

function staffId(label: string): string {
  return padToStoredId(`${SURVIVOR_STAFF_MARKER}${label}`);
}

const PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";

/** One insert per tenant table, every one naming the organization: the 22 plantable tables, then the 5 singleton clones. */
export function survivorStatements(
  organizationId: number,
  slug: string,
): string[] {
  const org = String(organizationId);
  return [
    ...designStatements(org),
    ...accountStatements(org),
    ...contactAndStaffStatements(org),
    ...priceAndAvailabilityStatements(org),
    ...presetAndTranslationStatements(org),
    ...telemetryStatements(org),
    `insert into organization_domains (host, organization_id, kind)
       values ('${slug}.invalid', ${org}, 'probe')`,
    ...SINGLETON_TABLES.map(({ table }) =>
      clonedFromOrganizationTwo(table, organizationId),
    ),
  ];
}

function designStatements(org: string): string[] {
  const first = staffId("design1");
  const second = staffId("design2");
  const staff = staffId("acct");
  return [
    `insert into designs (id, schema_version, document, organization_id)
       values ('${first}', 1, '{}', ${org}), ('${second}', 1, '{}', ${org}),
         ('${SURVIVOR_KEYS.designId}', 1, '{}', ${org})`,
    `insert into design_share_links (token_hash, design_id, organization_id)
       values ('${digestOf("share")}', '${first}', ${org})`,
    `insert into design_thumbnails (design_id, revision, image, image_type, organization_id)
       values ('${first}', 1, ${PNG_BYTES}, 'image/png', ${org})`,
    `insert into design_notes (id, design_id, author_account_id, body, organization_id)
       values ('${staffId("note")}', '${first}', '${staff}', 'a note', ${org})`,
    `insert into design_request_states (design_id, status, changed_by_account_id, organization_id)
       values ('${first}', 'new', '${staff}', ${org})`,
    `insert into design_staff_seen (design_id, seen_revision, seen_by_account_id, organization_id)
       values ('${first}', 1, '${staff}', ${org})`,
    `insert into design_price_notices (design_id, acknowledged_version_id, acknowledged_availability_revision, organization_id)
       values ('${first}', '${staffId("version")}', 0, ${org})`,
  ];
}

function accountStatements(org: string): string[] {
  const account = staffId("acct");
  const email = `${SURVIVOR_STAFF_MARKER}@example.test`;
  return [
    `insert into accounts (id, email, email_normal_form, password_hash, locale, privacy_notice_version, organization_id)
       values ('${account}', '${email}', '${email}', '${PASSWORD_HASH}', 'ro', '2026.1', ${org})`,
    `insert into account_sessions (token_hash, account_id, absolute_expires_at, organization_id)
       values ('${digestOf("session")}', '${account}', now() + interval '1 day', ${org})`,
    `insert into account_email_tokens (token_hash, account_id, purpose, expires_at, organization_id)
       values ('${digestOf("email-token")}', '${account}', 'verify', now() + interval '1 day', ${org})`,
  ];
}

function contactAndStaffStatements(org: string): string[] {
  const markedRequestId = staffId("request");
  const day = "2026-12-30";
  return [
    contactSubmissionStatement(org, markedRequestId, "W9S-0000001"),
    contactSubmissionStatement(
      org,
      SURVIVOR_KEYS.contactRequestId,
      "W9S-0000002",
    ),
    `insert into contact_submission_views (token_hash, client_request_id, schema_version, design_document, organization_id)
       values ('${digestOf("view")}', '${markedRequestId}', 1, '{}', ${org})`,
    `insert into staff_audit_events (id, actor_account_id, action, organization_id)
       values ('${staffId("audit")}', '${staffId("acct")}', 'w9-survivor', ${org})`,
    `insert into staff_change_digest_rounds (day_key, organization_id) values ('${day}', ${org})`,
    `insert into staff_change_digest_entries (day_key, design_id, revision, organization_id)
       values ('${day}', '${staffId("design1")}', 1, ${org})`,
  ];
}

function contactSubmissionStatement(
  org: string,
  clientRequestId: string,
  reference: string,
): string {
  return `insert into contact_submissions (client_request_id, reference, payload_digest, name, phone, phone_normal_form,
         locality, channel, consent_text_version, locale, intent, organization_id)
       values ('${clientRequestId}', '${reference}', '${digestOf(`payload:${reference}`)}', 'Name', '+37369000000',
         '37369000000', 'Chisinau', 'phone', '2026.1', 'ro', 'callback', ${org})`;
}

function priceAndAvailabilityStatements(org: string): string[] {
  const staff = staffId("acct");
  return [
    `insert into price_book_versions (id, sequence_number, label, note, book, change_summary, change_count,
         published_by_account_id, organization_id)
       values ('${staffId("version")}', 1, 'w9-survivor', '', '{}', '[]', 0, '${staff}', ${org})`,
    `insert into catalogue_availability_changes (revision, item_kind, item_id, active, changed_by_account_id, organization_id)
       values (1, 'surface', 'item1', true, '${staff}', ${org})`,
  ];
}

function presetAndTranslationStatements(org: string): string[] {
  const staff = staffId("acct");
  return [
    `insert into presets (id, shape, wall_a_mm, height_mm, schema_version, design_document, thumbnail,
         thumbnail_type, sort_position, organization_id)
       values ('${staffId("preset")}', 'linear', 3000, 2400, 1, '{}', ${PNG_BYTES}, 'image/png', 1, ${org})`,
    `insert into preset_working_copies (design_id, preset_id, created_by_account_id, organization_id)
       values ('${staffId("design2")}', '${staffId("preset")}', '${staff}', ${org})`,
    `insert into translation_versions (id, sequence_number, texts, reviews, change_count,
         published_by_account_id, organization_id)
       values ('${staffId("translation")}', 1, '{}', '{}', 0, '${staff}', ${org})`,
  ];
}

function telemetryStatements(org: string): string[] {
  const counterRow = (bucketKey: string): string =>
    `insert into rate_limit_counters (bucket_key, window_start, window_end, hits, organization_id)
       values ('${bucketKey}', now(), now() + interval '1 hour', 1, ${org})`;
  return [
    counterRow(SURVIVOR_KEYS.counterBucketKey),
    counterRow(SURVIVOR_KEYS.staffScopeBucketKey),
    `insert into csp_reports (slot, report_number, received_at, writer_mark, directive, blocked, page, locale, origin,
         disposition, organization_id)
       values (1, 1, now(), '${SURVIVOR_KEYS.cspMarkOfTheSurvivor}', 'img-src', 'self', 'other', 'none', 'none',
         'enforce', ${org})`,
  ];
}

export interface PlantedSurvivor {
  readonly id: number;
  readonly slug: string;
}

/** Inserts the organization as the owner and plants its rows; the id is checked to be a test-range id, never 2 or below. */
export async function plantSurvivor(client: Client): Promise<PlantedSurvivor> {
  const slug = `${SURVIVOR_SLUG_PREFIX}${randomHex()}`;
  const [row] = await rowsOf(
    client,
    `insert into organizations (slug, kind, display_name)
     values ($1, '${SURVIVOR_KIND}', 'M18 W9 survivor') returning id::text as id`,
    [slug],
  );
  const id = Number(row?.["id"]);
  if (!(id >= FIRST_TEST_ORGANIZATION_ID)) {
    throw new Error(
      `the survivor organization was made with the id ${String(row?.["id"])}, below ${String(FIRST_TEST_ORGANIZATION_ID)}`,
    );
  }
  for (const statement of survivorStatements(id, slug)) {
    await client.query(statement);
  }
  return { id, slug };
}

function randomHex(): string {
  return randomBytes(SLUG_RANDOM_BYTES).toString("hex");
}

/** The ids of survivors an interrupted run left, found by slug prefix and never below the first test id. */
export async function leftoverSurvivorIds(client: Client): Promise<number[]> {
  const rows = await rowsOf(
    client,
    `select id::text as id from organizations where slug like $1 and id >= ${String(FIRST_TEST_ORGANIZATION_ID)}`,
    [`${SURVIVOR_SLUG_PREFIX}%`],
  );
  return rows.map((row) => Number(row["id"]));
}

/**
 * Removes one survivor by its id, children first and then the organization, in one transaction. It is deliberately not
 * `removeMarkedOrganizations`: handing that the survivor's prefix would make the prefix a cleanup's marker.
 */
export async function removeSurvivorById(
  client: Client,
  organizationId: number,
  cleanupTables: readonly string[],
): Promise<void> {
  if (!(organizationId >= FIRST_TEST_ORGANIZATION_ID)) {
    throw new Error(
      `refusing to remove organization ${String(organizationId)}: ids below ${String(FIRST_TEST_ORGANIZATION_ID)} are never a survivor`,
    );
  }
  await client.query("begin");
  try {
    for (const table of cleanupTables) {
      await client.query(`delete from ${table} where organization_id = $1`, [
        organizationId,
      ]);
    }
    await client.query(
      `delete from organizations where id = $1 and slug like $2`,
      [organizationId, `${SURVIVOR_SLUG_PREFIX}%`],
    );
    await client.query("commit");
  } catch (failure) {
    await client.query("rollback");
    throw failure;
  }
}

/** Rows held per table and organization, under the key `table@organization`. */
export type RowCounts = ReadonlyMap<string, number>;

function countKey(table: string, organizationId: number): string {
  return `${table}@${String(organizationId)}`;
}

/** The owner's count of what each listed organization holds in each table, in one statement. */
export async function ownerRowCounts(
  client: Client,
  tables: readonly string[],
  organizationIds: readonly number[],
): Promise<RowCounts> {
  const statement = tables
    .map(
      (table) =>
        `select '${table}' as table_name, organization_id::int as organization_id, count(*)::int as count
         from ${table} where organization_id = any($1::bigint[]) group by 2`,
    )
    .join(" union all ");
  const rows = await rowsOf(client, statement, [[...organizationIds]]);
  return new Map(
    rows.map((row) => [
      countKey(String(row["table_name"]), Number(row["organization_id"])),
      Number(row["count"]),
    ]),
  );
}

/** Each table and organization whose count differs between two reads, named by the step between them. */
export function countChanges(
  step: string,
  before: RowCounts,
  after: RowCounts,
): string[] {
  const keys = [...new Set([...before.keys(), ...after.keys()])].sort();
  return keys
    .filter((key) => (before.get(key) ?? 0) !== (after.get(key) ?? 0))
    .map(
      (key) =>
        `${step}: ${key} went from ${String(before.get(key) ?? 0)} to ${String(after.get(key) ?? 0)} rows`,
    );
}

/** The tables, of those listed, in which the organization holds no row. */
export function tablesHoldingNothing(
  counts: RowCounts,
  tables: readonly string[],
  organizationId: number,
): string[] {
  return tables.filter(
    (table) => (counts.get(countKey(table, organizationId)) ?? 0) === 0,
  );
}
