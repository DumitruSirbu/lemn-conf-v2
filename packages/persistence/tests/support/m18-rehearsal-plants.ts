// The rows the rehearsal plants at `0047`, so that `0048` to `0053` run over populated tables and never over empty ones:
// organization 2 and two test organizations hold a row in every table the contract touches. At `0047` the old global
// keys still bind, so every global key differs between the three; the five singleton tables hold only organization 2's
// seeded row there, because their old keys admit no second row.
import { createHash } from "node:crypto";

import type { Client } from "@neondatabase/serverless";

import { SINGLETON_TABLES } from "./m18-contract-catalogue.js";
import { ORPHANS_ON_THE_TEST_DATABASE } from "./m18-test-database-orphans.js";
import type { RecordedOrphan } from "./m18-test-database-orphans.js";
import { rowsOf } from "./rows-of.js";
import { LEMNARIA_ORGANIZATION } from "./lemnaria-organization.js";
import { PNG_BYTES } from "./png-probe-bytes.js";
import { M18_TENANT_TABLES } from "./m18-tables.js";

export interface PlantedOrganization {
  readonly id: number;
  /** 1 for organization 2, 2 and 3 for the test organizations: what keeps a global key distinct at `0047`. */
  readonly ordinal: number;
}

export interface PlantedOrganizations {
  readonly lemnaria: PlantedOrganization;
  readonly a: PlantedOrganization;
  readonly b: PlantedOrganization;
}

export function organizationsOf(
  organizations: PlantedOrganizations,
): PlantedOrganization[] {
  return [organizations.lemnaria, organizations.a, organizations.b];
}

/** The tables organization 2 holds only through the seeds of `0009`, `0024`, `0025`, `0029` and `0035`. */
export const SEEDED_SINGLETON_TABLES: readonly string[] = SINGLETON_TABLES.map(
  ({ table }) => table,
);

const ID_LENGTH = 21;
/** The day key `2026-12-<ordinal>` stays a day every month has, and the reference `REH-000<ordinal>` stays nine characters. */
export const MAX_PLANT_ORDINAL = 28;
const TEST_ORGANIZATION_KIND = "manufacturer";

export async function plantOrganizations(
  client: Client,
): Promise<PlantedOrganizations> {
  const [a, b] = [
    await insertTestOrganization(client, "rehearsal-a"),
    await insertTestOrganization(client, "rehearsal-b"),
  ];
  return {
    lemnaria: { id: LEMNARIA_ORGANIZATION, ordinal: 1 },
    a: { id: a, ordinal: 2 },
    b: { id: b, ordinal: 3 },
  };
}

export async function insertTestOrganization(
  client: Client,
  slug: string,
): Promise<number> {
  const [row] = await rowsOf(
    client,
    `insert into organizations (slug, kind, display_name)
     values ($1, '${TEST_ORGANIZATION_KIND}', 'M18 W8a rehearsal') returning id::text as id`,
    [slug],
  );
  return Number(row?.["id"]);
}

export async function plantEveryTouchedTable(
  client: Client,
  organizations: PlantedOrganizations,
): Promise<void> {
  for (const organization of organizationsOf(organizations)) {
    await plantOneOrganization(client, organization, organizations);
  }
}

/** One organization's rows in every table `plantEveryTouchedTable` fills, for a caller that must not touch the others. */
export async function plantOneOrganization(
  client: Client,
  organization: PlantedOrganization,
  all: PlantedOrganizations,
): Promise<void> {
  for (const statement of plantStatementsFor(organization, all)) {
    await client.query(statement);
  }
}

/** A 21-character id of the shape most tenant tables check, unique per organization and label. */
export function idOf(organization: PlantedOrganization, label: string): string {
  return `rh${String(organization.ordinal)}${label}`
    .padEnd(ID_LENGTH, "_")
    .slice(0, ID_LENGTH);
}

export function sha256Of(
  organization: PlantedOrganization,
  label: string,
): string {
  return createHash("sha256")
    .update(`rehearsal:${String(organization.ordinal)}:${label}`)
    .digest("hex");
}

const PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";

export function plantStatementsFor(
  organization: PlantedOrganization,
  all: PlantedOrganizations,
): string[] {
  assertOrdinalCanBePlanted(organization.ordinal);
  return [
    ...designStatements(organization),
    ...accountStatements(organization),
    ...contactAndStaffStatements(organization),
    ...priceAndAvailabilityStatements(organization),
    ...presetAndTranslationStatements(organization, all),
    ...telemetryStatements(organization),
  ];
}

function assertOrdinalCanBePlanted(ordinal: number): void {
  if (
    !Number.isInteger(ordinal) ||
    ordinal < 1 ||
    ordinal > MAX_PLANT_ORDINAL
  ) {
    throw new Error(
      `a plant ordinal is a whole number from 1 to ${String(MAX_PLANT_ORDINAL)}, not ${String(ordinal)}`,
    );
  }
}

function designStatements(o: PlantedOrganization): string[] {
  const org = String(o.id);
  const first = idOf(o, "design1");
  const second = idOf(o, "design2");
  return [
    `insert into designs (id, schema_version, document, organization_id)
       values ('${first}', 1, '{}', ${org}), ('${second}', 1, '{}', ${org})`,
    `insert into design_share_links (token_hash, design_id, organization_id)
       values ('${sha256Of(o, "share")}', '${first}', ${org})`,
    `insert into design_thumbnails (design_id, revision, image, image_type, organization_id)
       values ('${first}', 1, ${PNG_BYTES}, 'image/png', ${org})`,
    `insert into design_notes (id, design_id, author_account_id, body, organization_id)
       values ('${idOf(o, "note")}', '${first}', '${idOf(o, "staff")}', 'a note', ${org})`,
    `insert into design_request_states (design_id, status, changed_by_account_id, organization_id)
       values ('${first}', 'new', '${idOf(o, "staff")}', ${org})`,
    `insert into design_staff_seen (design_id, seen_revision, seen_by_account_id, organization_id)
       values ('${first}', 1, '${idOf(o, "staff")}', ${org})`,
    `insert into design_price_notices (design_id, acknowledged_version_id, acknowledged_availability_revision, organization_id)
       values ('${first}', '${idOf(o, "version")}', 0, ${org})`,
  ];
}

function accountStatements(o: PlantedOrganization): string[] {
  const org = String(o.id);
  const account = idOf(o, "account");
  return [
    `insert into accounts (id, email, email_normal_form, password_hash, locale, privacy_notice_version, organization_id)
       values ('${account}', 'rh${String(o.ordinal)}@example.test', 'rh${String(o.ordinal)}@example.test',
         '${PASSWORD_HASH}', 'ro', '2026.1', ${org})`,
    `insert into account_sessions (token_hash, account_id, absolute_expires_at, organization_id)
       values ('${sha256Of(o, "session")}', '${account}', now() + interval '1 day', ${org})`,
    `insert into account_email_tokens (token_hash, account_id, purpose, expires_at, organization_id)
       values ('${sha256Of(o, "token")}', '${account}', 'verify', now() + interval '1 day', ${org})`,
  ];
}

/** The day key and the reference are fixed-width, so an ordinal up to 28 (a day of December) is padded to two digits. */
function twoDigits(ordinal: number): string {
  return String(ordinal).padStart(2, "0");
}

function contactAndStaffStatements(o: PlantedOrganization): string[] {
  const org = String(o.id);
  const requestId = `rehearsal-request-${String(o.ordinal)}`;
  const day = `2026-12-${twoDigits(o.ordinal)}`;
  return [
    `insert into contact_submissions (client_request_id, reference, payload_digest, name, phone, phone_normal_form,
         locality, channel, consent_text_version, locale, intent, organization_id)
       values ('${requestId}', 'REH-000${twoDigits(o.ordinal)}', '${sha256Of(o, "payload")}', 'Name', '+37369000000',
         '37369000000', 'Chisinau', 'phone', '2026.1', 'ro', 'callback', ${org})`,
    `insert into contact_submission_views (token_hash, client_request_id, schema_version, design_document, organization_id)
       values ('${sha256Of(o, "view")}', '${requestId}', 1, '{}', ${org})`,
    `insert into staff_audit_events (id, actor_account_id, action, organization_id)
       values ('${idOf(o, "audit")}', '${idOf(o, "staff")}', 'rehearsal', ${org})`,
    `insert into staff_change_digest_rounds (day_key, organization_id) values ('${day}', ${org})`,
    `insert into staff_change_digest_entries (day_key, design_id, revision, organization_id)
       values ('${day}', '${idOf(o, "design1")}', 1, ${org})`,
  ];
}

function priceAndAvailabilityStatements(o: PlantedOrganization): string[] {
  const org = String(o.id);
  return [
    `insert into price_book_versions (id, sequence_number, label, note, book, change_summary, change_count,
         published_by_account_id, organization_id)
       values ('${idOf(o, "version")}', ${String(o.ordinal)}, 'rehearsal', '', '{}', '[]', 0, '${idOf(o, "staff")}', ${org})`,
    `insert into catalogue_availability_changes (revision, item_kind, item_id, active, changed_by_account_id, organization_id)
       values (${String(o.ordinal)}, 'surface', 'item1', true, '${idOf(o, "staff")}', ${org})`,
  ];
}

function presetAndTranslationStatements(
  o: PlantedOrganization,
  all: PlantedOrganizations,
): string[] {
  const org = String(o.id);
  const presetStatements = [
    `insert into presets (id, shape, wall_a_mm, height_mm, schema_version, design_document, thumbnail,
         thumbnail_type, sort_position, organization_id)
       values ('${idOf(o, "preset")}', 'linear', 3000, 2400, 1, '{}', ${PNG_BYTES}, 'image/png', ${String(o.ordinal)}, ${org})`,
    `insert into preset_working_copies (design_id, preset_id, created_by_account_id, organization_id)
       values ('${idOf(o, "design2")}', '${idOf(o, "preset")}', '${idOf(o, "staff")}', ${org})`,
  ];
  // Organization 2's translation version 1 is the seed of 0034: a second row for it would collide with its own seed.
  const translationStatements =
    o === all.lemnaria
      ? []
      : [
          `insert into translation_versions (id, sequence_number, texts, reviews, change_count,
               published_by_account_id, organization_id)
             values ('${idOf(o, "translation")}', ${String(o.ordinal)}, '{}', '{}', 0, '${idOf(o, "staff")}', ${org})`,
        ];
  return [...presetStatements, ...translationStatements];
}

function telemetryStatements(o: PlantedOrganization): string[] {
  const org = String(o.id);
  const number = String(o.ordinal);
  return [
    `insert into rate_limit_counters (bucket_key, window_start, window_end, hits, organization_id)
       values ('${sha256Of(o, "bucket")}', now(), now() + interval '1 hour', 1, ${org})`,
    `insert into csp_reports (slot, report_number, received_at, writer_mark, directive, blocked, page, locale, origin,
         disposition, organization_id)
       values (${number}, ${number}, now(), '${sha256Of(o, "writer")}', 'img-src', 'self', 'other', 'none', 'none',
         'enforce', ${org})`,
  ];
}

// ---------------------------------------------------------------------------------------------------------------------
// Reading the plants back
// ---------------------------------------------------------------------------------------------------------------------

export interface TableSnapshot {
  readonly count: number;
  /** An md5 over every row's `row_to_json` text, in a fixed order: equal before and after means no row changed. */
  readonly digest: string;
}

export async function snapshotTenantTables(
  client: Client,
): Promise<ReadonlyMap<string, TableSnapshot>> {
  const snapshots = new Map<string, TableSnapshot>();
  for (const table of M18_TENANT_TABLES) {
    const [row] = await rowsOf(
      client,
      `select count(*)::int as count,
         coalesce(md5(string_agg(row_to_json(t)::text, '|' order by row_to_json(t)::text)), '') as digest
       from ${table} t`,
    );
    snapshots.set(table, {
      count: Number(row?.["count"]),
      digest: String(row?.["digest"]),
    });
  }
  return snapshots;
}

/** How many rows each organization holds in each tenant table. */
export async function countsByOrganization(
  client: Client,
): Promise<ReadonlyMap<string, ReadonlyMap<number, number>>> {
  const counts = new Map<string, ReadonlyMap<number, number>>();
  for (const table of M18_TENANT_TABLES) {
    const rows = await rowsOf(
      client,
      `select organization_id::int as organization_id, count(*)::int as count from ${table} group by 1`,
    );
    counts.set(
      table,
      new Map(
        rows.map((row) => [
          Number(row["organization_id"]),
          Number(row["count"]),
        ]),
      ),
    );
  }
  return counts;
}

/** Each planted combination of table and organization that holds no row: empty when every plant landed. */
export function missingPlants(
  counts: ReadonlyMap<string, ReadonlyMap<number, number>>,
  organizations: PlantedOrganizations,
): string[] {
  return M18_TENANT_TABLES.flatMap((table) =>
    organizationsOf(organizations)
      .filter((organization) =>
        isPlantedAt0047(table, organization, organizations),
      )
      .filter(
        (organization) => (counts.get(table)?.get(organization.id) ?? 0) === 0,
      )
      .map(
        (organization) =>
          `${table} holds no row of organization ${String(organization.id)}`,
      ),
  );
}

function isPlantedAt0047(
  table: string,
  organization: PlantedOrganization,
  all: PlantedOrganizations,
): boolean {
  return (
    !SEEDED_SINGLETON_TABLES.includes(table) || organization === all.lemnaria
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The orphans found on lemn_conf_m18_test, planted in the scratch schema under their own keys
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Plants every recorded orphan with its exact key and organization id. No `organizations` row exists for those ids in the
 * scratch schema, so each stays an orphan. Nothing is planted for a thumbnail's design or a token's account: a
 * thumbnail's design is a listed design, and each token is given a listed account in turn.
 */
export async function plantOrphansOfTheTestDatabase(
  client: Client,
): Promise<void> {
  const keysOf = (table: string): RecordedOrphan[] =>
    ORPHANS_ON_THE_TEST_DATABASE.filter((orphan) => orphan.table === table);
  for (const design of keysOf("designs")) {
    await client.query(
      `insert into designs (id, schema_version, document, organization_id) values ($1, 1, '{}', $2)`,
      [design.key, design.organizationId],
    );
  }
  for (const thumbnail of keysOf("design_thumbnails")) {
    await client.query(
      `insert into design_thumbnails (design_id, revision, image, image_type, organization_id)
       values ($1, 1, ${PNG_BYTES}, 'image/png', $2)`,
      [thumbnail.key, thumbnail.organizationId],
    );
  }
  const accounts = keysOf("accounts");
  for (const [index, account] of accounts.entries()) {
    await client.query(
      `insert into accounts (id, email, email_normal_form, password_hash, locale, privacy_notice_version, organization_id)
       values ($1, $2, $2, $3, 'ro', '2026.1', $4)`,
      [
        account.key,
        `orphan${String(index)}@example.test`,
        PASSWORD_HASH,
        account.organizationId,
      ],
    );
  }
  for (const [index, token] of keysOf("account_email_tokens").entries()) {
    await client.query(
      `insert into account_email_tokens (token_hash, account_id, purpose, expires_at, organization_id)
       values ($1, $2, 'verify', now() + interval '1 day', $3)`,
      [token.key, accounts[index % accounts.length]?.key, token.organizationId],
    );
  }
}
