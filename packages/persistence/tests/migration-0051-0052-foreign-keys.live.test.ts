// Live, after migrations 0048 to 0053: public's catalogue judged against hand-written lists (W8a-5, -6, -7, -10), every foreign key refusing what it guards (W8a-8), and designs.id and accounts.id still global (W8a-11). Every insert runs in a transaction that is rolled back; the application-role arm only sends inserts that are refused.
import { randomBytes } from "node:crypto";

import { Client } from "@neondatabase/serverless";
import { fc } from "@fast-check/vitest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  EXPECTED_COMPOSITE_FOREIGN_KEYS,
  SHAPE_CHECKED_TABLES,
  catalogueSnapshotOf,
  contractedStateFindings,
  foreignKeyCensusFindings,
  nameFindings,
  singletonFindings,
} from "./support/m18-contract-catalogue.js";
import type {
  CatalogueSnapshot,
  ConstraintRow,
  ExpectedCompositeForeignKey,
} from "./support/m18-contract-catalogue.js";
import {
  idOf,
  insertTestOrganization,
  plantOneOrganization,
  plantStatementsFor,
  sha256Of,
} from "./support/m18-rehearsal-plants.js";
import type {
  PlantedOrganization,
  PlantedOrganizations,
} from "./support/m18-rehearsal-plants.js";
import { refusalOf, rowsOf } from "./support/m18-rehearsal-session.js";
import type { Refusal } from "./support/m18-rehearsal-session.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: every write is inside a transaction that is rolled back, or is refused, and nothing here asserts on a
// whole-table count. The file calls no runner: it reads the schema the database is at, so running it early cannot apply
// a migration, and it is red until 0053 has been applied.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "the contracted schema: foreign keys, names and global keys (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

const FOREIGN_KEY_VIOLATION = "23503";
const UNIQUE_VIOLATION = "23505";
const SETUP_TIMEOUT_MS = 60_000;
const PROPERTY_TIMEOUT_MS = 240_000;
/** Ordinals of the planted organizations: clear of 1 to 3 (the live apply's own plants) and 7, 8 (the cleanup census). */
const FREE_ORDINALS = [4, 5, 6, 9] as const;
const PROPERTY_RUNS = 4;
const PROPERTY_SEED = 18_081_214;
const LEMNARIA: PlantedOrganization = { id: 2, ordinal: 1 };
const PNG_BYTES = "decode('89504e470d0a1a0a', 'hex')";
const GLOBAL_KEY_TABLES = ["designs", "accounts"] as const;

/** The singleton tables hold only the seeded row of organization 2, so a row for another organization is cloned from it. */
const SINGLETON_TABLES = [
  "price_book_draft",
  "catalogue_availability_head",
  "kitchen_defaults",
  "translation_draft",
  "csp_report_cursor",
] as const;

function foreignKeysOf(snapshot: CatalogueSnapshot): ConstraintRow[] {
  return snapshot.constraints.filter(({ type }) => type === "f");
}

function primaryKeyOf(
  snapshot: CatalogueSnapshot,
  table: string,
): ConstraintRow | undefined {
  return snapshot.constraints.find(
    (constraint) => constraint.table === table && constraint.type === "p",
  );
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let catalogue: Client;
  let snapshot: CatalogueSnapshot;

  beforeAll(async () => {
    catalogue = new Client(liveTestDatabaseUrl);
    catalogue.on("error", () => undefined);
    await catalogue.connect();
    snapshot = await catalogueSnapshotOf(catalogue, "public");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await catalogue.end().catch(() => undefined);
  });

  describe("the catalogue, against lists written out by hand", () => {
    it("W8a-6: every tenant table has its organization key, the six composites are exactly the expected six, and organization_domains is the one exception", () => {
      expect(foreignKeyCensusFindings(snapshot)).toEqual([]);
    });

    it("W8a-6: the foreign keys of public are the 27 organization keys, the six composites and organization_domains' own, and no other", () => {
      expect(foreignKeysOf(snapshot)).toHaveLength(
        TENANT_TABLES.length + EXPECTED_COMPOSITE_FOREIGN_KEYS.length + 1,
      );
    });

    it("W8a-7: every foreign key is validated, the six d10 tables hold no other key, and the unique-index census holds", () => {
      expect(contractedStateFindings(snapshot)).toEqual([]);
    });

    it("W8a-7: the five composites that cascade and the digest entries' that does not, and every organization key with no action", () => {
      const onDeleteOf = (table: string, name: string): string | undefined =>
        foreignKeysOf(snapshot).find(
          (foreignKey) =>
            foreignKey.table === table && foreignKey.name === name,
        )?.onDelete;

      expect(
        EXPECTED_COMPOSITE_FOREIGN_KEYS.map(({ table, name }) => [
          name,
          onDeleteOf(table, name),
        ]),
      ).toEqual([
        ["design_share_links_organization_design_fkey", "c"],
        ["design_thumbnails_organization_design_fkey", "c"],
        ["account_sessions_organization_account_fkey", "c"],
        ["account_email_tokens_organization_account_fkey", "c"],
        ["contact_submission_views_organization_request_fkey", "c"],
        ["staff_change_digest_entries_organization_day_fkey", "a"],
      ]);
      expect(
        TENANT_TABLES.filter(
          (table) => onDeleteOf(table, `${table}_organization_id_fkey`) !== "a",
        ),
      ).toEqual([]);
    });

    it("W8a-5: every promoted key keeps its index's name, every dropped name is gone and the surviving unique indexes are plain indexes", () => {
      expect(nameFindings(snapshot)).toEqual([]);
    });

    it("W8a-10: the five singleton columns are not null and keep their check", () => {
      expect(singletonFindings(snapshot)).toEqual([]);
    });

    it("W8a-11: designs and accounts are keyed by id alone, and the two staff tables by design_id alone", () => {
      expect(
        [
          "designs",
          "accounts",
          "design_staff_seen",
          "design_request_states",
        ].map((table) => [
          table,
          primaryKeyOf(snapshot, table)?.name,
          primaryKeyOf(snapshot, table)?.columns,
        ]),
      ).toEqual([
        ["designs", "designs_pkey", "id"],
        ["accounts", "accounts_pkey", "id"],
        ["design_staff_seen", "design_staff_seen_pkey", "design_id"],
        ["design_request_states", "design_request_states_pkey", "design_id"],
      ]);
    });

    it("W8a-7: the six shape-checked tables are the six of ADR 0197 decision 10", () => {
      expect([...SHAPE_CHECKED_TABLES].sort()).toEqual(
        [
          "design_notes",
          "design_price_notices",
          "design_request_states",
          "design_staff_seen",
          "preset_working_copies",
          "staff_audit_events",
        ].sort(),
      );
    });
  });

  describe("W8a-11: designs.id and accounts.id stay global keys", () => {
    it.each(GLOBAL_KEY_TABLES)(
      "refuses a %s row of B planted under an id that A holds, 23505 on its primary key",
      async (table) => {
        const refusal = await inRolledBackTransaction(async (client) => {
          const [a, b] = await twoPlantedOrganizations(client, [4, 5]);
          const first = await rowsOf(
            client,
            `select id from ${table} where organization_id = $1 limit 1`,
            [a.id],
          );
          const heldByA = String(first[0]?.["id"]);
          expect(heldByA.length).toBeGreaterThan(0);
          expect(b.id).not.toBe(a.id);
          return refusalOf(
            client,
            sameIdForAnotherOrganization(table, heldByA, b),
          );
        });

        expect(refusal).toEqual({
          code: UNIQUE_VIOLATION,
          constraint: `${table}_pkey`,
        });
      },
      PROPERTY_TIMEOUT_MS,
    );
  });

  describe("W8a-8: a foreign key refuses what it guards, with the SQLSTATE and the constraint it names", () => {
    it(
      "refuses a child stamped B that names A's parent, on that composite and no other, and accepts the same child stamped A",
      async () => {
        let runs = 0;
        await fc.assert(
          fc.asyncProperty(
            fc.uniqueArray(fc.constantFrom(...FREE_ORDINALS), {
              minLength: 2,
              maxLength: 2,
            }),
            async (ordinals) => {
              const outcome = await inRolledBackTransaction(async (client) => {
                const [a, b] = await twoPlantedOrganizations(client, ordinals);
                const refused = await refusalsOf(client, childrenNaming(a, b));
                const accepted = await refusalsOf(client, childrenNaming(a, a));
                return { refused, accepted };
              });

              runs += 1;
              expect(outcome.refused).toEqual(
                EXPECTED_COMPOSITE_FOREIGN_KEYS.map(({ name }) => ({
                  code: FOREIGN_KEY_VIOLATION,
                  constraint: name,
                })),
              );
              expect(outcome.accepted).toEqual(
                EXPECTED_COMPOSITE_FOREIGN_KEYS.map(() => undefined),
              );
            },
          ),
          { numRuns: PROPERTY_RUNS, seed: PROPERTY_SEED },
        );
        expect(runs).toBe(PROPERTY_RUNS);
      },
      PROPERTY_TIMEOUT_MS,
    );

    it(
      "refuses a row of an organization that does not exist, 23503 on the table's own organization key, in every one of the 27 tables",
      async () => {
        const outcomes = await inRolledBackTransaction(orphanRefusals);

        expect(outcomes.map(({ table }) => table)).toEqual([...TENANT_TABLES]);
        for (const { table, refusal } of outcomes) {
          expect(refusal?.code, table).toBe(FOREIGN_KEY_VIOLATION);
        }
        // A child of a composite names a parent that cannot exist under an organization that does not, so both its
        // keys refuse it. PostgreSQL fires the after-row checks in constraint-trigger name order, which is creation
        // order here, and measured 2026-12-14 on w8a (three repeats of each of the six): the organization key reports
        // first. The composite is pinned exactly by the arm above, so this arm still names the key it is about.
        for (const { table, refusal } of outcomes) {
          expect(refusal?.constraint, table).toBe(
            `${table}_organization_id_fkey`,
          );
        }
      },
      PROPERTY_TIMEOUT_MS,
    );

    it(
      "refuses a platform domain of an organization that does not exist, 23503 on the one key organization_domains has",
      async () => {
        const [domainsKey] = foreignKeysOf(snapshot).filter(
          ({ table }) => table === "organization_domains",
        );

        const refusal = await inRolledBackTransaction(async (client) => {
          const missingOrganization = await missingOrganizationId(client);
          return refusalOf(
            client,
            `insert into organization_domains (host, organization_id, kind)
             values ('w8a-fk.invalid', ${String(missingOrganization)}, 'probe')`,
          );
        });

        expect(refusal).toEqual({
          code: FOREIGN_KEY_VIOLATION,
          constraint: domainsKey?.name,
        });
      },
      PROPERTY_TIMEOUT_MS,
    );
  });
});

async function inRolledBackTransaction<Result>(
  work: (client: Client) => Promise<Result>,
): Promise<Result> {
  const client = new Client(liveTestDatabaseUrl);
  client.on("error", () => undefined);
  await client.connect();
  try {
    await client.query("begin");
    return await work(client);
  } finally {
    await client.query("rollback").catch(() => undefined);
    await client.end().catch(() => undefined);
  }
}

/** Two organizations made inside the caller's transaction, each holding a full planted row set. */
async function twoPlantedOrganizations(
  client: Client,
  ordinals: readonly number[],
): Promise<[PlantedOrganization, PlantedOrganization]> {
  const [first, second] = ordinals;
  const made = [
    {
      id: await insertTestOrganization(client, uniqueSlug()),
      ordinal: Number(first),
    },
    {
      id: await insertTestOrganization(client, uniqueSlug()),
      ordinal: Number(second),
    },
  ] as const;
  const all: PlantedOrganizations = {
    lemnaria: LEMNARIA,
    a: made[0],
    b: made[1],
  };
  await plantOneOrganization(client, made[0], all);
  await plantOneOrganization(client, made[1], all);
  return [made[0], made[1]];
}

function uniqueSlug(): string {
  return `w8a-fk-${randomBytes(5).toString("hex")}`;
}

async function missingOrganizationId(client: Client): Promise<number> {
  const [row] = await rowsOf(
    client,
    "select coalesce(max(id), 0)::bigint + 1000000 as id from organizations",
  );
  return Number(row?.["id"]);
}

function sameIdForAnotherOrganization(
  table: (typeof GLOBAL_KEY_TABLES)[number],
  id: string,
  organization: PlantedOrganization,
): string {
  return table === "designs"
    ? `insert into designs (id, schema_version, document, organization_id)
       values ('${id}', 1, '{}', ${String(organization.id)})`
    : `insert into accounts (id, email, email_normal_form, password_hash, locale, privacy_notice_version,
         organization_id)
       values ('${id}', 'w8a-fk-${String(organization.ordinal)}@example.test',
         'w8a-fk-${String(organization.ordinal)}@example.test',
         '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', 'ro', '2026.1',
         ${String(organization.id)})`;
}

interface ChildInsert {
  readonly table: string;
  readonly statement: string;
}

/**
 * The six children of the composites, each stamped `stamp` and naming a parent `parent` holds, in the order of
 * `EXPECTED_COMPOSITE_FOREIGN_KEYS`. Each carries a key of its own, so the only thing that can refuse it is the stamp.
 */
function childrenNaming(
  parent: PlantedOrganization,
  stamp: PlantedOrganization,
): ChildInsert[] {
  const org = String(stamp.id);
  const day = `2026-12-0${String(parent.ordinal)}`;
  const children: ChildInsert[] = [
    {
      table: "design_share_links",
      statement: `insert into design_share_links (token_hash, design_id, organization_id)
        values ('${sha256Of(stamp, "fk-share")}', '${idOf(parent, "design2")}', ${org})`,
    },
    {
      table: "design_thumbnails",
      statement: `insert into design_thumbnails (design_id, revision, image, image_type, organization_id)
        values ('${idOf(parent, "design2")}', 1, ${PNG_BYTES}, 'image/png', ${org})`,
    },
    {
      table: "account_sessions",
      statement: `insert into account_sessions (token_hash, account_id, absolute_expires_at, organization_id)
        values ('${sha256Of(stamp, "fk-session")}', '${idOf(parent, "account")}', now() + interval '1 day', ${org})`,
    },
    {
      table: "account_email_tokens",
      statement: `insert into account_email_tokens (token_hash, account_id, purpose, expires_at, organization_id)
        values ('${sha256Of(stamp, "fk-token")}', '${idOf(parent, "account")}', 'verify', now() + interval '1 day', ${org})`,
    },
    {
      table: "contact_submission_views",
      statement: `insert into contact_submission_views (token_hash, client_request_id, schema_version, design_document,
          organization_id)
        values ('${sha256Of(stamp, "fk-view")}', 'rehearsal-request-${String(parent.ordinal)}', 1, '{}', ${org})`,
    },
    {
      table: "staff_change_digest_entries",
      statement: `insert into staff_change_digest_entries (day_key, design_id, revision, organization_id)
        values ('${day}', '${idOf(parent, "design2")}', 2, ${org})`,
    },
  ];
  expect(children.map(({ table }) => table)).toEqual(
    EXPECTED_COMPOSITE_FOREIGN_KEYS.map(
      ({ table }: ExpectedCompositeForeignKey) => table,
    ),
  );
  return children;
}

async function refusalsOf(
  client: Client,
  children: readonly ChildInsert[],
): Promise<(Refusal | undefined)[]> {
  const refusals: (Refusal | undefined)[] = [];
  for (const { statement } of children) {
    refusals.push(await refusalOf(client, statement));
  }
  return refusals;
}

interface TableRefusal {
  readonly table: string;
  readonly refusal: Refusal | undefined;
}

/** One insert into each tenant table for an organization that does not exist, each answered by what refused it. */
async function orphanRefusals(client: Client): Promise<TableRefusal[]> {
  const missing = await missingOrganizationId(client);
  const stranger: PlantedOrganization = { id: missing, ordinal: 9 };
  const statements = plantStatementsFor(stranger, {
    lemnaria: LEMNARIA,
    a: stranger,
    b: stranger,
  });
  const outcomes: TableRefusal[] = [];
  for (const table of TENANT_TABLES) {
    const own = statements.find(
      (statement) => insertedTableOf(statement) === table,
    );
    const statement =
      own ??
      ((SINGLETON_TABLES as readonly string[]).includes(table)
        ? clonedFromOrganizationTwo(table, missing)
        : undefined);
    if (statement === undefined) {
      throw new Error(`no insert is written for ${table}`);
    }
    outcomes.push({ table, refusal: await refusalOf(client, statement) });
  }
  return outcomes;
}

function insertedTableOf(statement: string): string | undefined {
  return /^\s*insert into (\w+)/.exec(statement)?.[1];
}

/** A copy of organization 2's seeded row with only the organization changed: nothing else about it can be refused. */
function clonedFromOrganizationTwo(
  table: string,
  organizationId: number,
): string {
  return `insert into ${table}
    select (jsonb_populate_record(null::${table},
      to_jsonb(seeded) || jsonb_build_object('organization_id', ${String(organizationId)}::bigint))).*
    from ${table} seeded where seeded.organization_id = ${String(LEMNARIA.id)}`;
}
