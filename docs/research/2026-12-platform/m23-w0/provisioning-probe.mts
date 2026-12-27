/**
 * M23 W0 item 1 (plan §5.4). Runs as `app_provisioning` itself, whose grants are ADR 0201 decision 2 as its dated notes
 * change it, and not as the separate probe role `provisioning-probe-owner-setup.sql` describes: that role was never made.
 *
 * Every write is inside a transaction that ends in a division by zero, so nothing is kept but sequence gaps. A probe
 * passes on the SQLSTATE that ends it: `22012` means every statement before the division was accepted.
 *
 * Run from `packages/persistence`, after `pnpm run build:deps`, with PROVISIONING_PROBE_DATABASE_URL set in the shell to
 * the role's connection string: `pnpm exec tsx ../../docs/research/2026-12-platform/m23-w0/provisioning-probe.mts`
 */
import { SAMPLE_PRICE_BOOK } from "../../../../packages/configurator-domain/src/index.js";
import {
  agreedDatabaseNameOf,
  isNeonDbError,
  openDatabase,
} from "../../../../packages/persistence/src/open-database.js";
import { parseOrganizationId } from "../../../../packages/persistence/src/organization-directory.js";
import type { OrganizationId } from "../../../../packages/persistence/src/organization-directory.js";
import { seedPriceBookStatement } from "../../../../packages/persistence/src/price-book-statements.js";
import {
  ScopedExecutorError,
  scopedExecutorOver,
} from "../../../../packages/persistence/src/scoped-executor.js";
import type {
  NeonStatement,
  StatementScope,
} from "../../../../packages/persistence/src/scoped-executor.js";

type Sql = ReturnType<typeof openDatabase>;

const URL_VARIABLE = "PROVISIONING_PROBE_DATABASE_URL";
/** By name, not from the shared allowlist: after M23 merges that list holds the shared staging database again. */
const PROBE_DATABASE = "lemn_conf_m23_test";
const PROBE_ROLE = "app_provisioning";
const ACCOUNT_ID = "m23w0ProbeAccount0001";
const VERSION_ID = "m23w0ProbeVersion0001";
/** Has the PHC shape the column checks and is the hash of nothing. */
const UNUSABLE_PASSWORD_HASH =
  "$argon2id$v=19$m=1,t=1,p=1$AAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAA";

const ALL_ACCEPTED = "22012";
const REFUSED = "42501";

interface Ending {
  readonly code: string;
  /** Tells a policy's refusal from a missing grant: both are 42501. */
  readonly isPolicyRefusal: boolean;
}

const EXPECTED_PRIVILEGES: readonly string[] = [
  "accounts INSERT(email,email_normal_form,email_verified_at,id,locale,organization_id,password_hash,privacy_notice_version,role)",
  "catalogue_availability_head INSERT(organization_id,revision,singleton)",
  "csp_report_cursor INSERT(last_number,organization_id,singleton)",
  "kitchen_defaults INSERT(defaults,organization_id,revision,singleton)",
  "organization_domains INSERT(host,is_canonical,kind,organization_id,verified_at)",
  "organization_settings INSERT(default_locale,display_name,locales,notification_address,organization_id)",
  "organization_signups SELECT(consumed_at,default_locale,display_name,email,email_normal_form,expires_at,id,locales,organization_id,slug,token_hash)",
  "organization_signups UPDATE(consumed_at,email,email_normal_form,organization_id)",
  "organizations INSERT(display_name,id,kind,slug)",
  "organizations SELECT(created_at,id,xmin)",
  "price_book_draft INSERT(base_version_id,changes,organization_id,revision,singleton)",
  "price_book_versions INSERT(book,change_count,change_summary,id,label,note,organization_id,published_by_account_id,sequence_number)",
  "translation_draft INSERT(changes,organization_id,revision,singleton)",
  "translation_versions INSERT(change_count,id,organization_id,reviews,sequence_number,texts)",
];

let failures = 0;

function report(probe: string, isPass: boolean, measured: string): void {
  if (!isPass) failures += 1;
  console.info(`${isPass ? "PASS" : "FAIL"} ${probe}: ${measured}`);
}

function openProbeConnection(): Sql {
  const url = process.env[URL_VARIABLE]?.trim() ?? "";
  if (url === "") throw new Error(`${URL_VARIABLE} is not set.`);
  const sql = openDatabase(url);
  if (agreedDatabaseNameOf(url) !== PROBE_DATABASE) {
    throw new Error(`The connection does not name ${PROBE_DATABASE}.`);
  }
  return sql;
}

async function assertReachedAsProbeRole(sql: Sql): Promise<void> {
  const [row] = await sql`
    select current_database() as database, current_user::text as role, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolinherit,
      (select count(*) from pg_auth_members where member = me.oid)::int as memberships,
      (select count(*) from pg_class where relowner = me.oid)::int as owned,
      (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity and c.relforcerowsecurity)::int as forced_tables
    from pg_roles me where rolname = current_user`;
  console.info(`identity ${JSON.stringify(row)}`);
  const isSafe =
    row?.["database"] === PROBE_DATABASE && row?.["role"] === PROBE_ROLE;
  if (!isSafe) throw new Error("Not the provisioning role on the probe database.");
  const isNarrow =
    [
      row["rolsuper"],
      row["rolbypassrls"],
      row["rolcreaterole"],
      row["rolcreatedb"],
      row["rolinherit"],
    ].every((held) => held === false) && row["owned"] === 0 && row["memberships"] === 0;
  report(
    "P0 the role is narrow, belongs to no other role and owns nothing",
    isNarrow,
    JSON.stringify({ isNarrow }),
  );
}

async function nextOrganizationId(sql: Sql): Promise<OrganizationId> {
  const [row] =
    await sql`select nextval(pg_get_serial_sequence('public.organizations', 'id'))::text as id`;
  return parseOrganizationId(row?.["id"]);
}

const contextOf = (sql: Sql, id: OrganizationId | ""): NeonStatement =>
  sql`select set_config('app.org_id', ${String(id)}, true)`;

const rollBack = (sql: Sql): NeonStatement => sql`select 1 / 0`;

async function endingOf(
  sql: Sql,
  statements: NeonStatement[],
): Promise<Ending> {
  try {
    await sql.transaction([...statements, rollBack(sql)]);
  } catch (error) {
    if (!isNeonDbError(error)) throw new Error("The driver failed, not SQL.");
    return {
      code: error.code ?? "none",
      isPolicyRefusal: error.message.includes("row-level security policy"),
    };
  }
  throw new Error("The transaction committed: the rollback did not run.");
}

function insertOrganization(sql: Sql, id: OrganizationId): NeonStatement {
  return sql`insert into organizations (id, slug, kind, display_name)
    values (${id}::bigint, ${`m23-w0-probe-${String(id)}`}, 'manufacturer', 'M23 W0 probe')`;
}

function insertVersion(sql: Sql, id: OrganizationId): NeonStatement {
  return sql`insert into price_book_versions (organization_id, id, sequence_number, label, note, book, change_summary,
      change_count, published_by_account_id)
    values (${id}::bigint, ${VERSION_ID}, 1, 'Versiunea 1', '', ${JSON.stringify(SAMPLE_PRICE_BOOK)}::jsonb, '[]'::jsonb, 0,
      ${ACCOUNT_ID})`;
}

/** The migrations' literal rows, in the order the provisioning transaction sends them, without the price book. */
function seedRowsBeforeTheBook({
  sql,
  organizationId: id,
}: StatementScope<NeonStatement>): NeonStatement[] {
  return [
    sql`insert into organizations (id, slug, kind, display_name)
      values (${id}::bigint, ${`m23-w0-probe-${String(id)}`}, 'manufacturer', 'M23 W0 probe')`,
    sql`insert into organization_domains (host, organization_id, kind, verified_at, is_canonical)
      values (${`m23-w0-probe-${String(id)}.example.test`}, ${id}::bigint, 'subdomain', now(), true)`,
    sql`insert into accounts (organization_id, id, email, email_normal_form, email_verified_at, password_hash, role, locale,
        privacy_notice_version)
      values (${id}::bigint, ${ACCOUNT_ID}, 'probe@example.test', 'probe@example.test', now(), ${UNUSABLE_PASSWORD_HASH},
        'administrator', 'ro', 'm23-w0-probe')`,
    sql`insert into csp_report_cursor (organization_id, singleton, last_number) values (${id}::bigint, true, 0)`,
    sql`insert into catalogue_availability_head (organization_id, singleton, revision) values (${id}::bigint, true, 0)`,
    sql`insert into kitchen_defaults (organization_id, singleton, revision, defaults) values (${id}::bigint, true, 0, '{}')`,
    sql`insert into translation_versions (organization_id, id, sequence_number, texts, reviews, change_count)
      values (${id}::bigint, 'translationVersion001', 1, '{}', '{}', 0)`,
    sql`insert into translation_draft (organization_id, singleton, revision, changes) values (${id}::bigint, true, 0, '{}')`,
  ];
}

function insertOnlyBook({
  sql,
  organizationId: id,
}: StatementScope<NeonStatement>): NeonStatement[] {
  return [
    sql`insert into price_book_versions (organization_id, id, sequence_number, label, note, book, change_summary,
        change_count, published_by_account_id)
      values (${id}::bigint, ${VERSION_ID}, 1, 'Versiunea 1', '', ${JSON.stringify(SAMPLE_PRICE_BOOK)}::jsonb, '[]'::jsonb, 0,
        ${ACCOUNT_ID})`,
    sql`insert into price_book_draft (organization_id, singleton, revision, changes, base_version_id)
      values (${id}::bigint, true, 0, '[]', ${VERSION_ID})`,
  ];
}

function bookThroughTheOwnerSeed(
  scope: StatementScope<NeonStatement>,
): NeonStatement[] {
  return [
    scope.sql`insert into price_book_draft (organization_id, singleton, revision, changes)
      values (${scope.organizationId}::bigint, true, 0, '[]')`,
    seedPriceBookStatement(scope, {
      versionId: VERSION_ID,
      label: "Versiunea 1",
      note: "",
      bookJson: JSON.stringify(SAMPLE_PRICE_BOOK),
      ownerAccountId: ACCOUNT_ID,
    }),
  ];
}

async function executorEnding(
  sql: Sql,
  book: (scope: StatementScope<NeonStatement>) => NeonStatement[],
): Promise<string> {
  const executor = scopedExecutorOver(await nextOrganizationId(sql), sql);
  try {
    await executor.queryAll((scope) => [
      ...seedRowsBeforeTheBook(scope),
      ...book(scope),
      scope.sql`select 1 / 0`,
    ]);
  } catch (error) {
    if (!(error instanceof ScopedExecutorError)) throw error;
    return (error.cause as { code?: string } | undefined)?.code ?? "none";
  }
  throw new Error("The transaction committed: the rollback did not run.");
}

async function probeSequence(sql: Sql): Promise<void> {
  const first = await nextOrganizationId(sql);
  const second = await nextOrganizationId(sql);
  report(
    "P1 nextval answers over HTTP and moves forward",
    first >= 3 && second > first,
    `${String(first)}, ${String(second)}`,
  );

  const ending = await endingOf(sql, [
    contextOf(sql, second),
    insertOrganization(sql, second),
    sql`insert into organizations (slug, kind, display_name) values ('m23-w0-probe-default-id', 'manufacturer', 'M23 W0 probe')`,
  ]);
  report(
    "P2 an explicit id does not collide with the next default id",
    ending.code === ALL_ACCEPTED,
    JSON.stringify(ending),
  );
}

async function probeSeed(sql: Sql): Promise<void> {
  const insertOnly = await executorEnding(sql, insertOnlyBook);
  report(
    "P3a the insert-only seed passes every policy and grant",
    insertOnly === ALL_ACCEPTED,
    insertOnly,
  );

  const ownerSeed = await executorEnding(sql, bookThroughTheOwnerSeed);
  report(
    "P3b the owner's seedPriceBookStatement is refused without SELECT and UPDATE",
    ownerSeed === REFUSED,
    ownerSeed,
  );
}

async function probeIsolation(sql: Sql): Promise<void> {
  const mine = await nextOrganizationId(sql);
  const other = await nextOrganizationId(sql);
  const planted = [
    contextOf(sql, mine),
    insertOrganization(sql, mine),
    insertVersion(sql, mine),
  ];

  const read = await endingOf(sql, [
    ...planted,
    sql`select count(organization_id) from price_book_versions`,
  ]);
  report(
    "P4a the role cannot read back even the row it just planted: it has no grant to read",
    read.code === REFUSED && !read.isPolicyRefusal,
    JSON.stringify(read),
  );

  const foreign = await endingOf(sql, [
    ...planted,
    contextOf(sql, other),
    sql`insert into kitchen_defaults (organization_id, singleton, revision, defaults) values (${mine}::bigint, true, 0, '{}')`,
  ]);
  report(
    "P4b an insert naming another organization is refused by the policy",
    foreign.code === REFUSED && foreign.isPolicyRefusal,
    JSON.stringify(foreign),
  );

  const contextless = await endingOf(sql, [
    ...planted,
    contextOf(sql, ""),
    sql`insert into kitchen_defaults (organization_id, singleton, revision, defaults) values (${mine}::bigint, true, 0, '{}')`,
  ]);
  report(
    "P4c an insert with no context is refused by the policy",
    contextless.code === REFUSED && contextless.isPolicyRefusal,
    JSON.stringify(contextless),
  );
}

/** Table and column grants held directly or through PUBLIC, from the catalogue: compared as a set, in both directions. */
async function probePrivileges(sql: Sql): Promise<void> {
  const rows = await sql`
    with me as (select oid from pg_roles where rolname = current_user),
    held as (
      select c.relname, g.privilege_type, null::name as column_name
      from pg_class c join pg_namespace n on n.oid = c.relnamespace, aclexplode(c.relacl) g, me
      where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p') and g.grantee in (me.oid, 0)
      union all
      select c.relname, g.privilege_type, a.attname
      from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace,
        aclexplode(a.attacl) g, me
      where n.nspname = 'public' and not a.attisdropped and g.grantee in (me.oid, 0)
    )
    select relname || ' ' || privilege_type || '(' ||
      coalesce(string_agg(column_name::text, ',' order by column_name::text collate "C"), 'whole table') || ')' as privilege
    from held group by relname, privilege_type order by 1`;
  const held = rows.map((row) => String(row["privilege"]));
  const missing = EXPECTED_PRIVILEGES.filter((name) => !held.includes(name));
  const excess = held.filter((name) => !EXPECTED_PRIVILEGES.includes(name));
  report(
    "P5 the grant set is exactly the expected one",
    missing.length + excess.length === 0,
    JSON.stringify({ held: held.length, missing, excess }),
  );
}

const sql = openProbeConnection();
await assertReachedAsProbeRole(sql);
await probeSequence(sql);
await probeSeed(sql);
await probeIsolation(sql);
await probePrivileges(sql);
console.info(
  failures === 0 ? "ALL PROBES PASSED" : `${String(failures)} PROBES FAILED`,
);
process.exitCode = failures === 0 ? 0 : 1;
