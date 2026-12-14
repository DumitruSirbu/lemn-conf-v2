// Live, rolled back: migrations 0001 to 0047 applied to a scratch schema, populated for organization 2 and two test organizations in every table the contract touches, then 0048 to 0053 applied over those rows.
import { readFileSync } from "node:fs";

import type { Client, QueryResult } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { executableStatementsOf } from "../src/migration-safety.js";
import {
  DROPPED_CONSTRAINT_NAMES,
  DROPPED_INDEX_NAMES,
  EXPECTED_COMPOSITE_FOREIGN_KEYS,
  PROMOTED_PRIMARY_KEYS,
  SINGLETON_TABLES,
  SURVIVING_UNIQUE_INDEXES,
  catalogueSnapshotOf,
  contractedStateFindings,
  foreignKeyCensusFindings,
  nameFindings,
  singletonFindings,
} from "./support/m18-contract-catalogue.js";
import type { CatalogueSnapshot } from "./support/m18-contract-catalogue.js";
import { ORPHANS_ON_THE_TEST_DATABASE } from "./support/m18-test-database-orphans.js";
import { KEY_OPENING_CASES } from "./support/m18-key-opening-cases.js";
import type { KeyOpeningCase } from "./support/m18-key-opening-cases.js";
import {
  countsByOrganization,
  idOf,
  insertTestOrganization,
  missingPlants,
  plantEveryTouchedTable,
  plantOrganizations,
  plantOrphansOfTheTestDatabase,
  sha256Of,
  snapshotTenantTables,
} from "./support/m18-rehearsal-plants.js";
import type {
  PlantedOrganization,
  PlantedOrganizations,
  TableSnapshot,
} from "./support/m18-rehearsal-plants.js";
import {
  REHEARSAL_SCHEMA,
  applyFile,
  applyFiles,
  applyKeepingUnlessRefused,
  assertSearchPathIsRehearsalSchemaAlone,
  currentSearchPath,
  migrationFilesFrom,
  openRehearsal,
  refusalFrom,
  refusalOfFile,
  rowsOf,
  withinSavepoint,
} from "./support/m18-rehearsal-session.js";
import type { Refusal, Row } from "./support/m18-rehearsal-session.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
} from "./support/live-test-database.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive, as the census requires of a file that names a schema alteration: every statement is confined to one
// transaction in a scratch schema that is always rolled back, but the file reads the whole catalogue and is not one to
// run beside others. It calls no `runMigrations` and neither reads nor writes `public.schema_migrations`.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "migrations 0048 to 0053 rehearsed over populated tables in a rolled-back scratch schema (live test database)";
if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

const LAST_EXPAND_VERSION = 47;
const FIRST_CONTRACT_VERSION = 48;
const LAST_CONTRACT_VERSION = 53;
const SETUP_TIMEOUT_MS = 300_000;
const TEST_TIMEOUT_MS = 180_000;
const UNIQUE_VIOLATION = "23505";
const FOREIGN_KEY_VIOLATION = "23503";
const FILE_0051 = "0051_organization_foreign_keys.sql";
const SHARE_LINK_COMPOSITE = "design_share_links_organization_design_fkey";
const DESIGNS_ORGANIZATION_FK = "designs_organization_id_fkey";

const PREFLIGHT_PATH = new URL(
  "../../../docs/runbooks/m18-contract-preflight.sql",
  import.meta.url,
);

function log(line: string): void {
  console.info(`[rehearsal] ${line}`);
}

function preflightStatements(): { nameCheck: string; violationCounts: string } {
  const statements = executableStatementsOf(
    readFileSync(PREFLIGHT_PATH, "utf8"),
  );
  const [nameCheck, violationCounts, ...rest] = statements;
  if (
    nameCheck === undefined ||
    violationCounts === undefined ||
    rest.length > 0
  ) {
    throw new Error(
      `the pre-flight must be two statements, found ${String(statements.length)}`,
    );
  }
  return { nameCheck, violationCounts };
}

function contractFiles() {
  return migrationFilesFrom(FIRST_CONTRACT_VERSION, LAST_CONTRACT_VERSION);
}

interface World {
  readonly client: Client;
  readonly close: () => Promise<void>;
  readonly organizations: PlantedOrganizations;
}

/** The scratch schema at `0047`, populated. The caller owns `close`. */
async function openPopulatedWorldAt0047(): Promise<World> {
  const { client, close } = await openRehearsal();
  try {
    expect(await currentSearchPath(client)).toBe(REHEARSAL_SCHEMA);
    await applyFiles(client, migrationFilesFrom(1, LAST_EXPAND_VERSION));
    const organizations = await plantOrganizations(client);
    await plantEveryTouchedTable(client, organizations);
    return { client, close, organizations };
  } catch (failure) {
    await close();
    throw failure;
  }
}

interface Observation {
  readonly tables: ReadonlyMap<string, TableSnapshot>;
  readonly catalogue: CatalogueSnapshot;
}

async function observe(client: Client): Promise<Observation> {
  return {
    tables: await snapshotTenantTables(client),
    catalogue: await catalogueSnapshotOf(client, REHEARSAL_SCHEMA),
  };
}

async function publicPresetIndex(client: Client): Promise<string | null> {
  const [row] = await rowsOf(
    client,
    "select to_regclass('public.presets_sort_position_unique')::text as name",
  );
  return (row?.["name"] as string | null | undefined) ?? null;
}

async function applyEachTimed(
  client: Client,
  files: ReturnType<typeof contractFiles>,
): Promise<Record<string, number>> {
  const durations: Record<string, number> = {};
  for (const file of files) {
    const startedAt = performance.now();
    await applyFile(client, file);
    durations[file.fileName] = Math.round(performance.now() - startedAt);
  }
  return durations;
}

describe.skipIf(!isLiveTestDatabaseConfigured)(
  `${SUITE_NAME}: the expand state, 0047`,
  () => {
    let world: World;

    beforeAll(async () => {
      world = await openPopulatedWorldAt0047();
      const [server] = await rowsOf(
        world.client,
        "select version() as version",
      );
      log(`server ${String(server?.["version"])}`);
    }, SETUP_TIMEOUT_MS);

    afterAll(async () => {
      await world.close();
    });

    it(
      "R1.9: a migration is refused when public follows the scratch schema on the search path",
      async () => {
        const file = fileNamed(FILE_0051);

        const outcome = await withinSavepoint(world.client, async () => {
          await world.client.query(
            `set local search_path to ${REHEARSAL_SCHEMA}, public`,
          );
          return {
            path: await currentSearchPath(world.client),
            applied: await applyFile(world.client, file).then(
              () => true,
              () => false,
            ),
          };
        });

        expect(outcome).toEqual({
          path: `${REHEARSAL_SCHEMA},public`,
          applied: false,
        });
        expect(await currentSearchPath(world.client)).toBe(REHEARSAL_SCHEMA);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "W8a-2: the pre-flight name check finds every name present, in the scratch schema",
      async () => {
        const rows = await rowsOf(
          world.client,
          preflightStatements().nameCheck,
        );

        const unexpected = rows.filter((row) => row["is_as_expected"] !== true);
        log(
          `name check at 0047 in ${REHEARSAL_SCHEMA}: ${String(rows.length)} rows, ${String(unexpected.length)} not as expected`,
        );
        expect(rows.length).toBeGreaterThan(0);
        expect(unexpected).toEqual([]);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "W8a-2b: every table the contract touches holds a planted row for each organization that can hold one at 0047",
      async () => {
        const counts = await countsByOrganization(world.client);

        for (const table of TENANT_TABLES) {
          const held = [...(counts.get(table) ?? new Map())]
            .filter(([organizationId]) => organizationId >= 2)
            .map(
              ([organizationId, count]) =>
                `org${String(organizationId)}=${String(count)}`,
            );
          log(`planted ${table}: ${held.join(" ")}`);
        }
        expect(missingPlants(counts, world.organizations)).toEqual([]);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "§3.1: dropping a singleton's primary key alone leaves, or removes, its not null (measured, then the file's explicit set not null covers either)",
      async () => {
        for (const { table } of SINGLETON_TABLES) {
          const measured = await measureSingletonKeyDrop(world.client, table);
          log(
            `${table}.singleton attnotnull: before drop ${String(measured.before)}, after dropping ${table}_pkey alone ${String(measured.after)}; not-null constraint rows after: ${String(measured.notNullConstraintRows)}`,
          );
          expect(measured.before).toBe(true);
          expect(measured.notNullConstraintRows).toBe(measured.after ? 1 : 0);
        }
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "D10: W8a's C4, K2 and K4 composite-target statements run once each for organization 2 on the expand-only schema",
      async () => {
        const results = await withinSavepoint(world.client, () =>
          runCompositeTargetStatementsOnce(world.client),
        );

        log(`D10 C4 returned ${JSON.stringify(results.contact)}`);
        log(`D10 K2 returned ${JSON.stringify(results.claim)}`);
        log(`D10 K4 returned ${JSON.stringify(results.record)}`);
        log(`D10 rows landed ${JSON.stringify(results.landed)}`);
        expect(results.contact).toEqual([
          {
            reference: "REH-D10-0001",
            is_new: true,
            is_same_payload: true,
            is_notified: false,
          },
        ]);
        expect(results.claim).toEqual([{ day_key: "2026-11-30" }]);
        expect(results.record).toEqual([
          { is_claimed: true, listed_rows: 2, counted_rows: 1 },
        ]);
        expect(results.landed).toEqual({
          requests: 1,
          rounds: 1,
          sent_count: 2,
          entries: 2,
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "closed state: the same key planted for two organizations is refused 23505 by the old key, for every key the contract opens",
      async () => {
        const { a, b } = world.organizations;

        for (const keyCase of KEY_OPENING_CASES) {
          const refusal = await firstRefusalOfPair(world.client, keyCase, a, b);
          log(
            `closed at 0047: ${keyCase.name} -> ${refusal?.code ?? "accepted"} ${refusal?.constraint ?? ""}`,
          );
          expect(refusal?.code).toBe(UNIQUE_VIOLATION);
          expect(keyCase.closedBy).toContain(refusal?.constraint);
        }
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "W8a-6: the foreign-key census reports the 27 missing organization keys and the six missing composites at 0047",
      async () => {
        const findings = foreignKeyCensusFindings(
          await catalogueSnapshotOf(world.client, REHEARSAL_SCHEMA),
        );

        expect(
          findings.filter((f) =>
            f.startsWith("missing organization foreign key"),
          ),
        ).toHaveLength(TENANT_TABLES.length);
        expect(
          findings.filter((f) => f.startsWith("missing composite foreign key")),
        ).toHaveLength(EXPECTED_COMPOSITE_FOREIGN_KEYS.length);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "W8a-9: the pre-flight's violation counts are all 0 over the populated rows",
      async () => {
        const counts = await violationCountsOf(world.client);

        expect(counts.size).toBe(
          TENANT_TABLES.length + EXPECTED_COMPOSITE_FOREIGN_KEYS.length,
        );
        expect([...counts].filter(([, count]) => count !== 0)).toEqual([]);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "W8a-9: one planted orphan and one planted cross-stamped share link each count 1, against the key they would break",
      async () => {
        const counted = await withinSavepoint(world.client, async () => {
          await plantOrphanDesignAndCrossStampedLink(
            world.client,
            world.organizations,
          );
          return violationCountsOf(world.client);
        });

        const nonZero = Object.fromEntries(
          [...counted].filter(([, count]) => count !== 0),
        );
        log(
          `planted orphan and cross-stamp; non-zero violation counts: ${JSON.stringify(nonZero)}`,
        );
        expect(nonZero).toEqual({
          [DESIGNS_ORGANIZATION_FK]: 1,
          [SHARE_LINK_COMPOSITE]: 1,
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "W8a-9: the remediation script deletes exactly the listed keys in a scratch copy, and keeps every other row",
      async () => {
        const outcome = await withinSavepoint(world.client, async () => {
          await plantOrphansOfTheTestDatabase(world.client);
          const result = await runRemediationScript(world.client);
          return { result, orphansLeft: await countOrphans(world.client) };
        });

        const byTable: Record<string, Row | undefined> = Object.fromEntries(
          outcome.result.map((row): [string, Row] => [
            String(row["table_name"]),
            row,
          ]),
        );
        log(
          `remediation script in scratch: ${JSON.stringify(outcome.result.filter((row) => Number(row["expected_orphans"]) > 0))}`,
        );
        expect(outcome.result).toHaveLength(TENANT_TABLES.length);
        for (const [table, listed] of Object.entries(listedKeyCounts())) {
          expect(byTable[table]).toMatchObject({
            expected_orphans: String(listed),
            orphans_before: String(listed),
            orphans_after: "0",
          });
          expect(
            Number(byTable[table]?.["rows_before"]) -
              Number(byTable[table]?.["rows_after"]),
          ).toBe(listed);
        }
        expect(
          outcome.result.filter(
            (row) => row["rows_before"] !== row["rows_after"],
          ),
        ).toHaveLength(Object.keys(listedKeyCounts()).length);
        expect(outcome.orphansLeft).toBe(0);
      },
      TEST_TIMEOUT_MS,
    );

    it("W8a-9: the remediation script carries exactly the recorded keys and organization ids, and no others", () => {
      const quoted = [
        ...remediationScriptText().matchAll(
          /\('([a-z_]+)', '([A-Za-z0-9_-]+)', (\d+)\)/g,
        ),
      ].map(
        (match) =>
          `${String(match[1])}|${String(match[2])}|${String(match[3])}`,
      );
      const recorded = ORPHANS_ON_THE_TEST_DATABASE.map(
        ({ table, key, organizationId }) =>
          `${table}|${key}|${String(organizationId)}`,
      );

      expect(recorded).toHaveLength(32);
      expect([...quoted].sort()).toEqual([...recorded].sort());
    });

    it(
      "W8a-9: the remediation script deletes nothing when a listed key is missing",
      async () => {
        const outcome = await withinSavepoint(world.client, async () => {
          await plantOrphansOfTheTestDatabase(world.client);
          const [design] = listedKeys("designs");
          await world.client.query("delete from designs where id = $1", [
            design?.key,
          ]);
          return refusalAndWhatIsLeft(world.client);
        });

        log(`remediation script, a listed design missing: ${outcome.message}`);
        expect(outcome.message).toContain(
          "listed keys that are missing, stamped differently or no longer orphans: designs",
        );
        expect(outcome.orphansLeft).toBe(outcome.orphansBefore);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "W8a-9: the remediation script deletes nothing when a listed key is stamped with another organization",
      async () => {
        const outcome = await withinSavepoint(world.client, async () => {
          await plantOrphansOfTheTestDatabase(world.client);
          const [account] = listedKeys("accounts");
          await world.client.query(
            "update accounts set organization_id = organization_id + 1 where id = $1",
            [account?.key],
          );
          return refusalAndWhatIsLeft(world.client);
        });

        log(
          `remediation script, a listed account restamped: ${outcome.message}`,
        );
        expect(outcome.message).toContain(
          "listed keys that are missing, stamped differently or no longer orphans: accounts",
        );
        expect(outcome.orphansLeft).toBe(outcome.orphansBefore);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "W8a-9: the remediation script deletes nothing when a listed key's organization exists again",
      async () => {
        const outcome = await withinSavepoint(world.client, async () => {
          await plantOrphansOfTheTestDatabase(world.client);
          const [design] = listedKeys("designs");
          await world.client.query(
            "insert into organizations (id, slug, kind, display_name) values ($1, 'rehearsal-back', 'manufacturer', 'back')",
            [design?.organizationId],
          );
          return refusalAndWhatIsLeft(world.client);
        });

        log(
          `remediation script, a listed organization back: ${outcome.message}`,
        );
        expect(outcome.message).toContain(
          "listed keys that are missing, stamped differently or no longer orphans",
        );
        expect(outcome.orphansLeft).toBe(outcome.orphansBefore);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "W8a-9: the remediation script deletes nothing when an unlisted orphan exists",
      async () => {
        const outcome = await withinSavepoint(world.client, async () => {
          await plantOrphansOfTheTestDatabase(world.client);
          await world.client.query(
            "insert into designs (id, schema_version, document, organization_id) values ('rhunlisteddesign_____', 1, '{}', 2689)",
          );
          return refusalAndWhatIsLeft(world.client);
        });

        log(`remediation script, an unlisted orphan: ${outcome.message}`);
        expect(outcome.message).toContain(
          "unlisted orphans exist: designs has 19 orphans, 18 listed",
        );
        expect(outcome.orphansLeft).toBe(outcome.orphansBefore);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "W8a-9: the remediation script deletes nothing when a cascade would take a row of a live organization",
      async () => {
        const outcome = await withinSavepoint(world.client, async () => {
          await plantOrphansOfTheTestDatabase(world.client);
          const [design] = listedKeys("designs");
          await world.client.query(
            "insert into design_share_links (token_hash, design_id, organization_id) values ($1, $2, $3)",
            [
              sha256Of(world.organizations.a, "cascade"),
              design?.key,
              world.organizations.a.id,
            ],
          );
          return refusalAndWhatIsLeft(world.client);
        });

        log(
          `remediation script, a live share link on a listed design: ${outcome.message}`,
        );
        expect(outcome.message).toContain(
          "1 rows of live organizations would be deleted with a listed parent by a cascade",
        );
        expect(outcome.orphansLeft).toBe(outcome.orphansBefore);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "W8a-9: applying 0051 over those rows raises 23503 naming the key, and leaves no 0051 constraint",
      async () => {
        const outcome = await withinSavepoint(world.client, async () => {
          await plantOrphanDesignAndCrossStampedLink(
            world.client,
            world.organizations,
          );
          const withOrphan = await refusalOfFile(
            world.client,
            fileNamed(FILE_0051),
          );
          const leftAfterOrphan = await addedForeignKeyNamesPresent(
            world.client,
          );
          await world.client.query(
            "delete from designs where organization_id not in (select id from organizations)",
          );
          const withCrossStampOnly = await withinSavepoint(world.client, () =>
            applyStatementsUntilRefused(world.client, fileNamed(FILE_0051)),
          );
          const leftAfterCrossStamp = await addedForeignKeyNamesPresent(
            world.client,
          );
          return {
            withOrphan,
            leftAfterOrphan,
            withCrossStampOnly,
            leftAfterCrossStamp,
          };
        });

        log(
          `0051 over an orphan: ${JSON.stringify(outcome.withOrphan)}; over a cross-stamp alone, statement by statement: ${JSON.stringify(outcome.withCrossStampOnly)}`,
        );
        expect(outcome.withOrphan).toEqual({
          code: FOREIGN_KEY_VIOLATION,
          constraint: DESIGNS_ORGANIZATION_FK,
        });
        expect(outcome.leftAfterOrphan).toEqual([]);
        expect(outcome.withCrossStampOnly).toEqual({
          refusal: {
            code: FOREIGN_KEY_VIOLATION,
            constraint: SHARE_LINK_COMPOSITE,
          },
          addedKeysJustBeforeTheRefusal: TENANT_TABLES.length,
        });
        expect(outcome.leftAfterCrossStamp).toEqual([]);
      },
      TEST_TIMEOUT_MS,
    );
  },
);

describe.skipIf(!isLiveTestDatabaseConfigured)(
  `${SUITE_NAME}: the contracted state, 0053`,
  () => {
    let world: World;
    let before: Observation;
    let afterFirstApply: Observation;
    let afterSecondApply: Observation;
    let durationsMs: Record<string, number>;
    let publicIndex: { before: string | null; after: string | null };

    beforeAll(async () => {
      world = await openPopulatedWorldAt0047();
      before = await observe(world.client);
      publicIndex = {
        before: await publicPresetIndex(world.client),
        after: null,
      };
      durationsMs = await applyEachTimed(world.client, contractFiles());
      afterFirstApply = await observe(world.client);
      await applyFiles(world.client, contractFiles());
      afterSecondApply = await observe(world.client);
      publicIndex = {
        ...publicIndex,
        after: await publicPresetIndex(world.client),
      };
      log(
        `0048 to 0053 applied over populated rows, durations in ms: ${JSON.stringify(durationsMs)}`,
      );
    }, SETUP_TIMEOUT_MS);

    afterAll(async () => {
      await world.close();
    });

    it("W8a-2b: every planted row is present and byte-equal after the contract, in every tenant table", () => {
      for (const table of TENANT_TABLES) {
        const planted = before.tables.get(table);
        expect(planted?.count, `${table} held no row before`).toBeGreaterThan(
          0,
        );
        expect(afterFirstApply.tables.get(table), table).toEqual(planted);
      }
      log(
        `row_to_json digest and count equal before and after for ${String(TENANT_TABLES.length)} tables`,
      );
    });

    it("W8a-3: applying 0048 to 0053 a second time leaves the catalogue and every row identical", () => {
      expect(afterSecondApply.catalogue.constraints).toEqual(
        afterFirstApply.catalogue.constraints,
      );
      expect(afterSecondApply.catalogue.indexes).toEqual(
        afterFirstApply.catalogue.indexes,
      );
      expect(afterSecondApply.catalogue.notNullColumns).toEqual(
        afterFirstApply.catalogue.notNullColumns,
      );
      expect(afterSecondApply.tables).toEqual(afterFirstApply.tables);
      expect(afterFirstApply.catalogue.constraints.length).toBeGreaterThan(
        before.catalogue.constraints.length,
      );
    });

    it("W8a-3 and R1.9: the first and second application leave public's presets index exactly as it was", () => {
      log(
        `public.presets_sort_position_unique before ${String(publicIndex.before)}, after ${String(publicIndex.after)}`,
      );
      expect(publicIndex.after).toBe(publicIndex.before);
    });

    it("W8a-5: promoted keys keep their index's name, dropped names are gone, surviving unique indexes stay indexes", () => {
      expect(nameFindings(afterFirstApply.catalogue)).toEqual([]);
      expect(nameFindings(before.catalogue)).not.toEqual([]);
    });

    it("W8a-5: every index the contract neither promotes nor drops with a key is unchanged, columns and predicate", () => {
      const touched = new Set([
        ...PROMOTED_PRIMARY_KEYS.map(({ name }) => name),
        ...DROPPED_INDEX_NAMES,
        ...DROPPED_CONSTRAINT_NAMES,
      ]);
      const untouched = (indexes: CatalogueSnapshot["indexes"]) =>
        indexes
          .filter(({ name }) => !touched.has(name))
          .map(({ table, name, columns, predicate, isUnique }) => ({
            table,
            name,
            columns,
            predicate,
            isUnique,
          }));

      expect(
        untouched(before.catalogue.indexes).map(({ name }) => name),
      ).toEqual(
        expect.arrayContaining(
          SURVIVING_UNIQUE_INDEXES.map(({ name }) => name),
        ),
      );
      expect(untouched(afterFirstApply.catalogue.indexes)).toEqual(
        untouched(before.catalogue.indexes),
      );
    });

    it(
      "W8a-6: the foreign-key census finds nothing after the contract, and reports both a dropped organization key and a global key under sabotage",
      async () => {
        expect(foreignKeyCensusFindings(afterFirstApply.catalogue)).toEqual([]);

        const sabotaged = await withinSavepoint(world.client, async () => {
          await world.client.query(
            "alter table design_notes drop constraint design_notes_organization_id_fkey",
          );
          await world.client.query(
            "alter table design_notes add constraint design_notes_sabotage_fkey foreign key (design_id) references designs (id)",
          );
          return foreignKeyCensusFindings(
            await catalogueSnapshotOf(world.client, REHEARSAL_SCHEMA),
          );
        });

        log(`census under sabotage: ${JSON.stringify(sabotaged)}`);
        expect(
          sabotaged.some((finding) =>
            finding.startsWith(
              "missing organization foreign key: design_notes",
            ),
          ),
        ).toBe(true);
        expect(
          sabotaged.some((finding) =>
            finding.startsWith(
              "unexpected foreign key to a tenant table: design_notes_sabotage_fkey",
            ),
          ),
        ).toBe(true);
      },
      TEST_TIMEOUT_MS,
    );

    it("W8a-7: every foreign key is validated, the six shape-checked tables gain only the organization key, the unique indexes are as listed", () => {
      expect(contractedStateFindings(afterFirstApply.catalogue)).toEqual([]);
      const keys = afterFirstApply.catalogue.constraints.filter(
        ({ type }) => type === "f",
      );
      expect(keys.length).toBeGreaterThan(TENANT_TABLES.length);
    });

    it(
      "W8a-7 and W8a-10 under sabotage: a nullable singleton and an unvalidated foreign key are each reported",
      async () => {
        const sabotaged = await withinSavepoint(world.client, async () => {
          await world.client.query(
            "alter table price_book_draft alter column singleton drop not null",
          );
          await world.client.query(
            "alter table design_staff_seen add constraint design_staff_seen_sabotage_fkey foreign key (design_id) references designs (id) not valid",
          );
          const snapshot = await catalogueSnapshotOf(
            world.client,
            REHEARSAL_SCHEMA,
          );
          return {
            singleton: singletonFindings(snapshot),
            contracted: contractedStateFindings(snapshot),
          };
        });

        expect(sabotaged.singleton).toEqual([
          "price_book_draft.singleton is nullable",
        ]);
        expect(sabotaged.contracted).toEqual(
          expect.arrayContaining([
            "foreign key design_staff_seen_sabotage_fkey is not validated",
          ]),
        );
        expect(
          sabotaged.contracted.some((finding) =>
            finding.startsWith("design_staff_seen has foreign keys"),
          ),
        ).toBe(true);
      },
      TEST_TIMEOUT_MS,
    );

    it("W8a-10 and R1.4: the five singleton columns are not null and keep check (singleton), holding organization 2's row unchanged", () => {
      expect(singletonFindings(afterFirstApply.catalogue)).toEqual([]);
      for (const { table } of SINGLETON_TABLES) {
        expect(afterFirstApply.tables.get(table), table).toEqual(
          before.tables.get(table),
        );
        expect(before.tables.get(table)?.count).toBeGreaterThan(0);
      }
    });

    it("§3.1: a foreign key can reference a plain unique index, and a unique index a foreign key references can be promoted to a primary key", () => {
      const constraints = afterFirstApply.catalogue.constraints;
      const supportOf = (name: string) =>
        constraints.find((c) => c.name === name)?.supportingIndex;
      const asConstraint = (indexName: string) =>
        constraints.find((c) => c.name === indexName)?.type;

      log(
        `designs composite supported by ${String(supportOf(SHARE_LINK_COMPOSITE))}, which is a constraint of type ${String(asConstraint("designs_organization_id_unique"))}`,
      );
      expect(supportOf(SHARE_LINK_COMPOSITE)).toBe(
        "designs_organization_id_unique",
      );
      expect(asConstraint("designs_organization_id_unique")).toBeUndefined();

      const viewsKey = "contact_submission_views_organization_request_fkey";
      const entriesKey = "staff_change_digest_entries_organization_day_fkey";
      log(
        `views composite supported by ${String(supportOf(viewsKey))} (now type ${String(asConstraint("contact_submissions_organization_client_request_id_unique"))}); entries composite by ${String(supportOf(entriesKey))} (now type ${String(asConstraint("staff_change_digest_rounds_organization_day_key_unique"))})`,
      );
      expect(supportOf(viewsKey)).toBe(
        "contact_submissions_organization_client_request_id_unique",
      );
      expect(
        asConstraint(
          "contact_submissions_organization_client_request_id_unique",
        ),
      ).toBe("p");
      expect(supportOf(entriesKey)).toBe(
        "staff_change_digest_rounds_organization_day_key_unique",
      );
      expect(
        asConstraint("staff_change_digest_rounds_organization_day_key_unique"),
      ).toBe("p");
    });

    it(
      "open state: the same key planted for two organizations is accepted, for every key the contract opens",
      async () => {
        const { a, b } = world.organizations;

        for (const keyCase of KEY_OPENING_CASES) {
          const refusal = await firstRefusalOfPair(world.client, keyCase, a, b);
          log(
            `open at 0053: ${keyCase.name} -> ${refusal?.code ?? "accepted"} ${refusal?.constraint ?? ""}`,
          );
          expect(refusal, keyCase.name).toBeUndefined();
        }
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "D3: re-applying 0001 to 0053 over the populated rows passes, every file",
      async () => {
        const reapplied = await withinSavepoint(world.client, () =>
          reapplyEveryFile(world.client),
        );

        log(
          `re-apply 0001 to 0053 over populated rows: ${JSON.stringify(reapplied)}`,
        );
        expect(reapplied.firstRefusal).toBeUndefined();
        expect(reapplied.appliedCount).toBe(
          migrationFilesFrom(1, LAST_CONTRACT_VERSION).length,
        );
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "D3's known limit: two organizations holding one sort position make the re-run fail at 0031 (measured)",
      async () => {
        const { a, b } = world.organizations;

        const reapplied = await withinSavepoint(world.client, async () => {
          for (const statement of sortPositionPlants(a, b))
            await world.client.query(statement);
          return reapplyEveryFile(world.client);
        });

        log(
          `re-apply 0001 to 0053 with one shared sort position: ${JSON.stringify(reapplied)}`,
        );
        expect(reapplied.firstRefusal?.file).toMatch(/^0031_/);
        expect(reapplied.firstRefusal?.refusal.code).toBe(UNIQUE_VIOLATION);
      },
      TEST_TIMEOUT_MS,
    );
  },
);

function fileNamed(fileName: string) {
  const file = migrationFilesFrom(1, LAST_CONTRACT_VERSION).find(
    (candidate) => candidate.fileName === fileName,
  );
  if (file === undefined) throw new Error(`no migration named ${fileName}`);
  return file;
}

async function measureSingletonKeyDrop(
  client: Client,
  table: string,
): Promise<{ before: boolean; after: boolean; notNullConstraintRows: number }> {
  return withinSavepoint(client, async () => {
    const before = await isSingletonNotNull(client, table);
    await client.query(`alter table ${table} drop constraint ${table}_pkey`);
    const after = await isSingletonNotNull(client, table);
    const [rows] = await rowsOf(
      client,
      `select count(*)::int as count from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
        where c.conrelid = $1::regclass and c.contype = 'n' and a.attname = 'singleton'`,
      [table],
    );
    return { before, after, notNullConstraintRows: Number(rows?.["count"]) };
  });
}

async function isSingletonNotNull(
  client: Client,
  table: string,
): Promise<boolean> {
  const [row] = await rowsOf(
    client,
    "select attnotnull from pg_attribute where attrelid = $1::regclass and attname = 'singleton'",
    [table],
  );
  return row?.["attnotnull"] === true;
}

async function violationCountsOf(
  client: Client,
): Promise<ReadonlyMap<string, number>> {
  const rows = await rowsOf(client, preflightStatements().violationCounts);
  return new Map(
    rows.map((row) => [
      String(row["foreign_key"]),
      Number(row["violation_count"]),
    ]),
  );
}

/** A design stamped with an organization that was then removed, and a share link of B naming a design of A. */
async function plantOrphanDesignAndCrossStampedLink(
  client: Client,
  organizations: PlantedOrganizations,
): Promise<void> {
  const orphanOrganization = await insertTestOrganization(
    client,
    "rehearsal-orphan",
  );
  await client.query(
    "insert into designs (id, schema_version, document, organization_id) values ($1, 1, '{}', $2)",
    [`rhorphan${"_".repeat(12)}`, orphanOrganization],
  );
  await client.query("delete from organizations where id = $1", [
    orphanOrganization,
  ]);
  await client.query(
    "insert into design_share_links (token_hash, design_id, organization_id) values ($1, $2, $3)",
    [
      sha256Of(organizations.b, "crossstamp"),
      idOf(organizations.a, "design2"),
      organizations.b.id,
    ],
  );
}

async function addedForeignKeyNamesPresent(client: Client): Promise<string[]> {
  const names = [
    ...TENANT_TABLES.map((table) => `${table}_organization_id_fkey`),
    ...EXPECTED_COMPOSITE_FOREIGN_KEYS.map(({ name }) => name),
  ];
  const rows = await rowsOf(
    client,
    "select conname from pg_constraint where connamespace = $1::regnamespace and conname = any ($2::text[]) order by conname",
    [REHEARSAL_SCHEMA, names],
  );
  return rows.map((row) => String(row["conname"]));
}

/** The first statement of the case's two plants that the database refuses, with everything it wrote undone. */
async function firstRefusalOfPair(
  client: Client,
  keyCase: KeyOpeningCase,
  first: PlantedOrganization,
  second: PlantedOrganization,
): Promise<Refusal | undefined> {
  const statements = [first, second].flatMap((organization) =>
    keyCase.statementsFor(organization),
  );
  return withinSavepoint(client, async () => {
    for (const statement of statements) {
      try {
        await client.query(statement);
      } catch (failure) {
        return refusalFrom(failure);
      }
    }
    return undefined;
  });
}

interface Reapplication {
  readonly appliedCount: number;
  readonly firstRefusal?: { readonly file: string; readonly refusal: Refusal };
}

/** Re-applies every shipped file in order, stopping at the first refusal as the runner does. */
async function reapplyEveryFile(client: Client): Promise<Reapplication> {
  let appliedCount = 0;
  for (const file of migrationFilesFrom(1, LAST_CONTRACT_VERSION)) {
    const refusal = await applyKeepingUnlessRefused(client, file);
    if (refusal !== undefined) {
      return { appliedCount, firstRefusal: { file: file.fileName, refusal } };
    }
    appliedCount += 1;
  }
  return { appliedCount };
}

/** Legal only after 0050: two organizations holding the one positioned preset slot. */
function sortPositionPlants(
  a: PlantedOrganization,
  b: PlantedOrganization,
): string[] {
  return [a, b].map(
    (organization) =>
      `insert into presets (id, shape, wall_a_mm, height_mm, schema_version, design_document, thumbnail,
           thumbnail_type, sort_position, organization_id)
         values ('${idOf(organization, "sameposition")}', 'linear', 3000, 2400, 1, '{}', decode('89504e47', 'hex'),
           'image/png', 7, ${String(organization.id)})`,
  );
}

// W8a's C4, K2 and K4 as ADR 0197 decision 11 and plan section 3.9 give them: the composite target, no `do update` guard on
// C4, no `foreign_entries` on K4, no re-send. They are written out here because S3a owns the statement modules, and S3a's
// statement tests must pin texts identical to these.
const CONTACT_UPSERT_TEXT = `
    insert into contact_submissions as submission (
      organization_id, client_request_id, reference, design_id, design_revision, payload_digest,
      name, phone, phone_normal_form, locality, channel, email, consent_text_version, locale,
      intent, design_document, priced
    ) values (
      $1::bigint, $2, $3, $4, $5::bigint, $6,
      $7, $8, $9, $10, $11,
      $12, $13, $14,
      $15, $16::jsonb, $17::jsonb
    )
    on conflict (organization_id, client_request_id)
    do update set notified_at = submission.notified_at
    returning submission.reference,
      (submission.reference = $3) as is_new,
      (submission.payload_digest = $6) as is_same_payload,
      (submission.notified_at is not null) as is_notified
  `;

const CLAIM_DAY_TEXT = `
    insert into staff_change_digest_rounds (organization_id, day_key)
    values ($1::bigint, $2)
    on conflict (organization_id, day_key) do nothing
    returning day_key
  `;

const RECORD_DIGESTED_TEXT = `
    with round as (
      select r.day_key
      from staff_change_digest_rounds r
      where r.organization_id = $1::bigint and r.day_key = $2
    ),
    listed as (
      insert into staff_change_digest_entries (organization_id, day_key, design_id, revision)
      select $1::bigint, r.day_key, e.design_id, e.revision::bigint
      from round r
      cross join unnest($3::text[], $4::text[]) as e(design_id, revision)
      on conflict (organization_id, day_key, design_id) do nothing
      returning design_id
    ),
    counted as (
      update staff_change_digest_rounds r
      set sent_count = (
          select count(*)
          from staff_change_digest_entries held
          where held.organization_id = r.organization_id and held.day_key = r.day_key
        )
        + (select count(*) from listed)
      where r.organization_id = $1::bigint and r.day_key = $2
      returning r.sent_count
    )
    select exists (select 1 from round) as is_claimed,
      (select count(*) from listed)::int as listed_rows,
      (select count(*) from counted)::int as counted_rows
  `;

const D10_ORGANIZATION = 2;
const D10_DAY_KEY = "2026-11-30";
const D10_REQUEST_ID = "rehearsal-d10-request-1";

async function runCompositeTargetStatementsOnce(client: Client) {
  const contact = await rowsOf(client, CONTACT_UPSERT_TEXT, [
    D10_ORGANIZATION,
    D10_REQUEST_ID,
    "REH-D10-0001",
    null,
    null,
    "0".repeat(64),
    "Name",
    "+37369000000",
    "37369000000",
    "Chisinau",
    "phone",
    null,
    "2026.1",
    "ro",
    "callback",
    null,
    null,
  ]);
  const claim = await rowsOf(client, CLAIM_DAY_TEXT, [
    D10_ORGANIZATION,
    D10_DAY_KEY,
  ]);
  const record = await rowsOf(client, RECORD_DIGESTED_TEXT, [
    D10_ORGANIZATION,
    D10_DAY_KEY,
    ["rhd10design1_________", "rhd10design2_________"],
    ["1", "2"],
  ]);
  const [landed] = await rowsOf(
    client,
    `select (select count(*)::int from contact_submissions where organization_id = $1 and client_request_id = $2) as requests,
            (select count(*)::int from staff_change_digest_rounds where organization_id = $1 and day_key = $3) as rounds,
            (select sent_count::int from staff_change_digest_rounds where organization_id = $1 and day_key = $3) as sent_count,
            (select count(*)::int from staff_change_digest_entries where organization_id = $1 and day_key = $3) as entries`,
    [D10_ORGANIZATION, D10_REQUEST_ID, D10_DAY_KEY],
  );
  return { contact, claim, record, landed };
}

const REMEDIATION_PATH = new URL(
  "../../../docs/runbooks/m18-test-preflight-remediation.sql",
  import.meta.url,
);

/** The script as a scratch-schema copy: its own begin and commit lines removed so the rehearsal's transaction is never ended. */
function remediationScriptForScratchSchema(): string {
  const text = readFileSync(REMEDIATION_PATH, "utf8");
  const withoutTransactionControl = text.replace(/^(begin|commit);$/gm, "");
  const inScratch = withoutTransactionControl.replace(
    "'public'::regnamespace",
    `'${REHEARSAL_SCHEMA}'::regnamespace`,
  );
  if (
    inScratch === withoutTransactionControl ||
    /\b(commit|rollback)\b/i.test(inScratch.replace(/^--.*$/gm, ""))
  ) {
    throw new Error(
      "the remediation script is not in the shape the rehearsal can run without ending its transaction",
    );
  }
  return inScratch;
}

async function runRemediationScript(client: Client): Promise<Row[]> {
  const result: unknown = await client.query(
    remediationScriptForScratchSchema(),
  );
  const results = (Array.isArray(result) ? result : [result]) as QueryResult[];
  const table = results.find((candidate) =>
    candidate.rows.some((row) => "orphans_after" in row),
  );
  return (table?.rows ?? []) as Row[];
}

/** The message the script raises, with everything it did undone; `undefined` is a failure of the test, so it throws. */
async function remediationScriptRefusal(client: Client): Promise<string> {
  return withinSavepoint(client, async () => {
    try {
      await runRemediationScript(client);
    } catch (failure) {
      return (failure as Error).message;
    }
    throw new Error(
      "the remediation script was expected to refuse and did not",
    );
  });
}

const ORPHAN_TABLES = [
  "designs",
  "design_thumbnails",
  "accounts",
  "account_email_tokens",
];

/** Orphan rows across the four tables the script names: rows whose organization has no row in `organizations`. */
async function countOrphans(client: Client): Promise<number> {
  let total = 0;
  for (const table of ORPHAN_TABLES) {
    const [row] = await rowsOf(
      client,
      `select count(*)::int as count from ${table} t where not exists (select 1 from organizations o where o.id = t.organization_id)`,
    );
    total += Number(row?.["count"]);
  }
  return total;
}

/** The refusal message, and the orphans held just before and just after the attempt: equal when nothing was deleted. */
async function refusalAndWhatIsLeft(
  client: Client,
): Promise<{ message: string; orphansBefore: number; orphansLeft: number }> {
  const orphansBefore = await countOrphans(client);
  const message = await remediationScriptRefusal(client);
  return { message, orphansBefore, orphansLeft: await countOrphans(client) };
}

function remediationScriptText(): string {
  return readFileSync(REMEDIATION_PATH, "utf8");
}

function listedKeys(table: string) {
  return ORPHANS_ON_THE_TEST_DATABASE.filter(
    (orphan) => orphan.table === table,
  );
}

function listedKeyCounts(): Record<string, number> {
  return Object.fromEntries(
    ORPHAN_TABLES.map((table) => [table, listedKeys(table).length]),
  );
}

/**
 * Applies the file one statement at a time until the database refuses one, and counts how many of the keys the file adds
 * were already present just before that statement: proof that "leaves no constraint" is a rollback of keys that existed,
 * not a read of a state where none was ever added. The caller's savepoint undoes everything.
 */
async function applyStatementsUntilRefused(
  client: Client,
  file: ReturnType<typeof fileNamed>,
): Promise<{
  refusal: Refusal | undefined;
  addedKeysJustBeforeTheRefusal: number;
}> {
  await assertSearchPathIsRehearsalSchemaAlone(client);
  let presentBefore = (await addedForeignKeyNamesPresent(client)).length;
  for (const statement of executableStatementsOf(file.sql)) {
    try {
      await client.query(statement);
    } catch (failure) {
      return {
        refusal: refusalFrom(failure),
        addedKeysJustBeforeTheRefusal: presentBefore,
      };
    }
    presentBefore = (await addedForeignKeyNamesPresent(client)).length;
  }
  return { refusal: undefined, addedKeysJustBeforeTheRefusal: presentBefore };
}
