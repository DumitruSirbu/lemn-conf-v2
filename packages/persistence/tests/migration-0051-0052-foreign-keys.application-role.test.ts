// Against the application database, as the application role, after migrations 0048 to 0053: the 22 organization keys the role can reach refuse a row of an organization that does not exist, and the six composite keys refuse a row of a real organization that names a parent which does not exist. Every statement here is refused, and each is sent in a transaction that is forced to fail, so nothing is written even if a key regressed.
import { neon } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { readDatabaseUrl } from "../src/read-database-url.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import {
  EXPECTED_COMPOSITE_FOREIGN_KEYS,
  SINGLETON_TABLES,
} from "./support/m18-contract-catalogue.js";
import { PNG_BYTES } from "./support/png-probe-bytes.js";
import { FOREIGN_KEY_VIOLATION } from "./support/refused-plant.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);

const ORGANIZATION_ID_GAP = 1_000_000;
const FORCED_FAILURE_STATEMENT = "select 1/0";

const PROBE_ID = "0".repeat(21);
const PROBE_HASH = "a".repeat(64);
const PROBE_REQUEST_ID = "w8a-role-probe-request";
/** The privileges test plans a round for 2000-01-01, so the entry's day is another one. */
const PROBE_ROUND_DAY = "2000-01-01";
const PROBE_ENTRY_DAY = "2000-01-02";

/**
 * The tables the role cannot insert into: the five singletons, four seeded and only updated and the CSP cursor, which
 * is only advanced. A statement here would be refused 42501 and not by a key, so no case asserts one; the live arm
 * below reads the role's grants and fails if one of these gains an `INSERT`.
 */
const TABLES_THE_ROLE_CANNOT_INSERT_INTO: readonly string[] =
  SINGLETON_TABLES.map(({ table }) => table);

/**
 * One insert per table the role can insert into, naming only columns its grants hold (the columns each store sends,
 * `application-role-privileges.test.ts`) and shaped to pass every check, so that only a foreign key can refuse it. The
 * privileges test keeps its tails inside non-exported tables per family and cannot be imported without registering its
 * whole suite, so the offline guard below pins this list to `TENANT_TABLES` and the live one to the role's grants.
 * Written in the order of `TENANT_TABLES`.
 */
const INSERT_STATEMENTS: readonly {
  readonly table: string;
  readonly statement: (organizationId: string) => string;
}[] = [
  {
    table: "designs",
    statement: (org) =>
      `insert into designs (id, schema_version, document, organization_id) values ('${PROBE_ID}', 1, '{}', ${org})`,
  },
  {
    table: "design_share_links",
    statement: (org) =>
      `insert into design_share_links (token_hash, design_id, organization_id) values ('${PROBE_HASH}', '${PROBE_ID}', ${org})`,
  },
  {
    table: "design_thumbnails",
    statement: (org) =>
      `insert into design_thumbnails (design_id, revision, image, image_type, organization_id) values ('${PROBE_ID}', 1, ${PNG_BYTES}, 'image/png', ${org})`,
  },
  {
    table: "design_notes",
    statement: (org) =>
      `insert into design_notes (id, design_id, author_account_id, body, organization_id) values ('${PROBE_ID}', '${PROBE_ID}', '${PROBE_ID}', 'a probe', ${org})`,
  },
  {
    table: "design_request_states",
    statement: (org) =>
      `insert into design_request_states (design_id, status, changed_by_account_id, organization_id) values ('${PROBE_ID}', 'new', '${PROBE_ID}', ${org})`,
  },
  {
    table: "design_staff_seen",
    statement: (org) =>
      `insert into design_staff_seen (design_id, seen_revision, seen_by_account_id, organization_id) values ('${PROBE_ID}', 1, '${PROBE_ID}', ${org})`,
  },
  {
    table: "design_price_notices",
    statement: (org) =>
      `insert into design_price_notices (design_id, acknowledged_version_id, acknowledged_availability_revision, organization_id) values ('${PROBE_ID}', '${PROBE_ID}', 0, ${org})`,
  },
  {
    table: "accounts",
    statement: (org) =>
      `insert into accounts (id, email, email_normal_form, password_hash, locale, privacy_notice_version, organization_id) values ('${PROBE_ID}', 'w8a-role-probe@example.test', 'w8a-role-probe@example.test', '$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}', 'ro', '2026.1', ${org})`,
  },
  {
    table: "account_sessions",
    statement: (org) =>
      `insert into account_sessions (token_hash, account_id, absolute_expires_at, organization_id) values ('${PROBE_HASH}', '${PROBE_ID}', now() + interval '1 day', ${org})`,
  },
  {
    table: "account_email_tokens",
    statement: (org) =>
      `insert into account_email_tokens (token_hash, account_id, purpose, expires_at, organization_id) values ('${PROBE_HASH}', '${PROBE_ID}', 'verify', now() + interval '1 day', ${org})`,
  },
  {
    table: "contact_submissions",
    statement: (org) =>
      `insert into contact_submissions (client_request_id, reference, payload_digest, name, phone, phone_normal_form, locality, channel, consent_text_version, locale, intent, organization_id) values ('${PROBE_REQUEST_ID}', 'REH-00000', '${PROBE_HASH}', 'Name', '+37369000000', '37369000000', 'Chisinau', 'phone', '2026.1', 'ro', 'callback', ${org})`,
  },
  {
    table: "contact_submission_views",
    statement: (org) =>
      `insert into contact_submission_views (token_hash, client_request_id, schema_version, design_document, organization_id) values ('${PROBE_HASH}', '${PROBE_REQUEST_ID}', 1, '{}', ${org})`,
  },
  {
    table: "staff_audit_events",
    statement: (org) =>
      `insert into staff_audit_events (id, actor_account_id, action, organization_id) values ('${PROBE_ID}', '${PROBE_ID}', 'kitchen-opened', ${org})`,
  },
  {
    table: "staff_change_digest_rounds",
    statement: (org) =>
      `insert into staff_change_digest_rounds (day_key, organization_id) values ('${PROBE_ROUND_DAY}', ${org})`,
  },
  {
    table: "staff_change_digest_entries",
    statement: (org) =>
      `insert into staff_change_digest_entries (day_key, design_id, revision, organization_id) values ('${PROBE_ENTRY_DAY}', '${PROBE_ID}', 1, ${org})`,
  },
  {
    table: "price_book_versions",
    statement: (org) =>
      `insert into price_book_versions (id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id, organization_id) values ('${PROBE_ID}', 1, 'a probe', '', '{}'::jsonb, '[]'::jsonb, 0, '${PROBE_ID}', ${org})`,
  },
  {
    table: "catalogue_availability_changes",
    statement: (org) =>
      `insert into catalogue_availability_changes (revision, item_kind, item_id, active, changed_by_account_id, organization_id) values (1, 'material', 'a-probe', false, '${PROBE_ID}', ${org})`,
  },
  {
    // Not `sort_position`: a preset is born unplaced and the role holds no INSERT on that column (0031).
    table: "presets",
    statement: (org) =>
      `insert into presets (id, shape, wall_a_mm, height_mm, schema_version, design_document, thumbnail, thumbnail_type, organization_id) values ('${PROBE_ID}', 'linear', 3000, 2400, 1, '{}', ${PNG_BYTES}, 'image/png', ${org})`,
  },
  {
    table: "preset_working_copies",
    statement: (org) =>
      `insert into preset_working_copies (design_id, preset_id, created_by_account_id, organization_id) values ('${PROBE_ID}', '${PROBE_ID}', '${PROBE_ID}', ${org})`,
  },
  {
    table: "translation_versions",
    statement: (org) =>
      `insert into translation_versions (id, sequence_number, texts, reviews, change_count, published_by_account_id, organization_id) values ('${PROBE_ID}', 1, '{}'::jsonb, '{}'::jsonb, 0, '${PROBE_ID}', ${org})`,
  },
  {
    table: "rate_limit_counters",
    statement: (org) =>
      `insert into rate_limit_counters (bucket_key, window_start, window_end, hits, organization_id) values ('${PROBE_HASH}', now(), now() + interval '1 hour', 1, ${org})`,
  },
  {
    table: "csp_reports",
    statement: (org) =>
      `insert into csp_reports (slot, report_number, received_at, writer_mark, directive, blocked, page, locale, origin, disposition, organization_id) values (1, 1, now(), '${PROBE_HASH}', 'img-src', 'self', 'other', 'none', 'none', 'enforce', ${org})`,
  },
];

/**
 * How to ask whether the parent a composite child names is held, by the parent's table, with the key the probe
 * statements give it. Read as the role: a parent that is held would let the insert succeed and write a real row.
 */
const PARENT_KEY_PREDICATES: Readonly<Record<string, string>> = {
  designs: `id = '${PROBE_ID}'`,
  accounts: `id = '${PROBE_ID}'`,
  contact_submissions: `client_request_id = '${PROBE_REQUEST_ID}'`,
  staff_change_digest_rounds: `day_key = '${PROBE_ENTRY_DAY}'`,
};

function statementFor(table: string, organizationId: string): string {
  const entry = INSERT_STATEMENTS.find(
    (candidate) => candidate.table === table,
  );
  if (entry === undefined) {
    throw new Error(`no insert is written for ${table}`);
  }
  return entry.statement(organizationId);
}

function parentKeyPredicateOf(parent: string): string {
  const predicate = PARENT_KEY_PREDICATES[parent];
  if (predicate === undefined) {
    throw new Error(`no probe is written for the parent ${parent}`);
  }
  return predicate;
}

async function organizationIdNoOrganizationHas(): Promise<number> {
  const [row] = (await neon(readDatabaseUrl())`
    select coalesce(max(id), 0)::bigint + ${ORGANIZATION_ID_GAP}::bigint as id from organizations
  `) as { id: string }[];
  return Number(row?.id);
}

async function isHeld(query: string): Promise<boolean> {
  const [row] = (await neon(readDatabaseUrl()).query(query)) as {
    is_held: boolean;
  }[];
  return row?.is_held === true;
}

interface Refusal {
  readonly code: string | undefined;
  readonly constraint: string | undefined;
}

/**
 * Sends the insert in one transaction that is made to fail after it: if a key regressed and the insert were accepted,
 * the division by zero rolls it back and the probe reports 22012, so a regression turns the test red and commits no
 * row. A refused insert reports its own 23503 and the statement after it never runs.
 */
async function refusalOf(statement: string): Promise<Refusal> {
  try {
    await neon(readDatabaseUrl()).transaction((transaction) => [
      transaction.query(statement),
      transaction.query(FORCED_FAILURE_STATEMENT),
    ]);
  } catch (failure) {
    const { code, constraint } = failure as Refusal;
    return { code, constraint };
  }
  throw new Error(
    `the transaction of ${statement} did not fail, though it ends in a division by zero`,
  );
}

describe("W8a-8, as the application role: the inserts are written for exactly the tables the role can reach", () => {
  it("has one insert per tenant table the role can insert into, in the order of TENANT_TABLES, and none for the five it cannot", () => {
    const reachable = TENANT_TABLES.filter(
      (table) => !TABLES_THE_ROLE_CANNOT_INSERT_INTO.includes(table),
    );

    expect(INSERT_STATEMENTS.map(({ table }) => table)).toEqual(reachable);
    expect(reachable).toHaveLength(22);
    expect(
      TABLES_THE_ROLE_CANNOT_INSERT_INTO.filter(
        (table) => !TENANT_TABLES.includes(table),
      ),
    ).toEqual([]);
  });

  it("writes every insert into its own table and names the organization it is given, once", () => {
    for (const { table, statement } of INSERT_STATEMENTS) {
      const text = statement("ORGANIZATION_MARK");

      expect(text.startsWith(`insert into ${table} (`), table).toBe(true);
      expect(text.split("ORGANIZATION_MARK"), table).toHaveLength(2);
      expect(text, table).not.toMatch(/on conflict|returning/);
    }
  });

  it("has an insert and a parent probe for each of the six composite children", () => {
    const insertedTables = INSERT_STATEMENTS.map(({ table }) => table);

    expect(EXPECTED_COMPOSITE_FOREIGN_KEYS).toHaveLength(6);
    for (const { table, parent } of EXPECTED_COMPOSITE_FOREIGN_KEYS) {
      expect(insertedTables, table).toContain(table);
      expect(Object.keys(PARENT_KEY_PREDICATES), table).toContain(parent);
    }
  });
});

describe.skipIf(!hasLiveDatabase)(
  "W8a-8, as the application role: the foreign keys refuse what they guard (application database)",
  () => {
    it("holds INSERT on each of the 22 tables a case is written for, and on none of the five it is not", async () => {
      const sql = neon(readDatabaseUrl());
      const insertable: string[] = [];
      for (const table of TENANT_TABLES) {
        const [row] = (await sql.query(
          `select has_any_column_privilege('public.${table}', 'INSERT') as is_held`,
        )) as { is_held: boolean }[];
        if (row?.is_held === true) insertable.push(table);
      }

      expect(insertable).toEqual(INSERT_STATEMENTS.map(({ table }) => table));
    });

    it.each(INSERT_STATEMENTS)(
      "refuses a $table row naming an organization that does not exist, 23503 on the table's own organization key",
      async ({ table, statement }) => {
        const missingOrganizationId = await organizationIdNoOrganizationHas();

        const refusal = await refusalOf(
          statement(String(missingOrganizationId)),
        );

        // A child of a composite names a parent that cannot exist under an organization that does not, so both its keys
        // refuse it. The organization key reports first, measured on the owner side 2026-12-14 (the live arm of
        // migration-0051-0052-foreign-keys.live.test.ts, one insert into each of the 27 tables); the composite is pinned
        // by the arm below. That the organization key reports before the composite relies on the order of the
        // referential-integrity triggers, which fire by name; it was measured once (N6) and is not a documented
        // guarantee.
        expect(refusal).toEqual({
          code: FOREIGN_KEY_VIOLATION,
          constraint: `${table}_organization_id_fkey`,
        });
      },
    );

    it.each(EXPECTED_COMPOSITE_FOREIGN_KEYS)(
      "refuses a $table row of Lemnaria naming a $parent row that does not exist, 23503 on $name",
      async ({ table, parent, name }) => {
        const lemnariaId = String(LEMNARIA_ORGANIZATION);
        expect(
          await isHeld(
            `select exists (select 1 from organizations where id = ${lemnariaId}) as is_held`,
          ),
          "organization 2 exists, so its own key cannot be what refuses",
        ).toBe(true);
        expect(
          await isHeld(
            `select exists (select 1 from ${parent} where ${parentKeyPredicateOf(parent)}) as is_held`,
          ),
          `the probe's ${parent} row is absent, so the insert below can only be refused`,
        ).toBe(false);

        const refusal = await refusalOf(statementFor(table, lemnariaId));

        expect(refusal).toEqual({
          code: FOREIGN_KEY_VIOLATION,
          constraint: name,
        });
      },
    );
  },
);
