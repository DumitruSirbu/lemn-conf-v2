import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import vitestConfig from "../vitest.config.js";
import {
  databaseReachingFiles,
  destructiveFilesNotExclusive,
  discoverTestFiles,
  filesReadingAUrlWithoutTheGuard,
  filesRunningMigrationsWithoutAUrl,
  gateOf,
  lockRegistrationOf,
  misplacedRegistrations,
  opensConnection,
  readTestTree,
  setupFilesOf,
  setupFilesThatConnect,
  sourceOf,
} from "./support/live-suite-census-scanner.js";
import type {
  Gate,
  LockDeclaration,
} from "./support/live-suite-census-scanner.js";

/**
 * The two censuses of M7 wave 7T (T-J7; criteria 7 and 13): **which gate** each database-reaching
 * test file uses, and **which test-schema lock mode** it declares. Both sweep exactly the files
 * vitest's `include` resolves — nested directories too — and compare what they find with a literal
 * table, so a new file that reaches a database without being classified here turns this file red.
 *
 * **Both census assertions must stay green, and must not be deleted or marked `it.fails` again.**
 * A registration goes before any module-scope statement that can run code — directly after the
 * imports is the simple way.
 *
 * **What this is, by ruling (coordinator, 2026-09-22): a tripwire against honest
 * misclassification, not a sandbox against an adversarial author.** It catches a live file somebody
 * forgot to classify or register. It does not try to catch one written to evade it.
 *
 * **How it reads a file.** Sources are parsed with the TypeScript compiler, not matched as text, so
 * a commented-out registration counts for nothing and an aliased import is read as the function it
 * really names. Pattern checks (URL sources, gates, the destructive pattern) run over the source
 * reprinted without comments. Module links followed: static imports, `export … from` re-exports and
 * `import("…")` with a literal path. `vitest.config.ts`'s `setupFiles` must match a literal list,
 * and none may open a connection.
 *
 * **What the lock covers, and what it cannot.** The lock is taken in a `beforeAll`, so it covers
 * **hooks and tests only**. Vitest runs module-scope statements, `vi.hoisted` and `describe` bodies
 * at **collection**, before any `beforeAll` — so database work there is never under the lock, by
 * vitest's design, wherever the registration sits. That is what this package's rule *"database
 * work only inside hooks and tests"* exists for. **The registration-first check guards hook order
 * only**: it makes the lock's `beforeAll` run before any other module-scope hook. It does not make
 * code below the registration safe, and nothing here checks collection-time database work.
 *
 * **Limits, stated so nobody trusts more than this proves:**
 * - **URL through a constant.** A file "reaches a database" if it names a database-URL source, or
 *   imports (by the links above) a module under `tests/` that opens a connection. A URL copied into
 *   a constant, a literal or another module's export that is not a connecting module escapes.
 * - **Opener names outside the list.** "Opens a connection" means calling or constructing a name in
 *   `CONNECTION_OPENERS`, bare or as a namespace member (`driver.neon(…)`, `new driver.Client(…)`).
 *   An opener outside that list, or reached under a renamed binding, escapes. A local function
 *   sharing a listed name is a false alarm, which fails loudly rather than quietly.
 * - **Dynamic paths.** An `import()` whose argument is not a string literal is not followed.
 * - **Collection-time code**, as above.
 * - A registration hidden inside a wrapper function counts as no registration, which is red, never
 *   green.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE_DIRECTORY = resolve(HERE, "..");
/** The census's own two files name every pattern they search for, so they would classify
 *  themselves: the scanner's synthetic sources spell out both gates, a registration and an opener. */
const OWN_FILES: ReadonlySet<string> = new Set([
  "live-suite-census.test.ts",
  "live-suite-census-scanner.test.ts",
]);
/** The population the censuses sweep had 20 files when the wave was planned; fewer means the
 *  discovery is broken, not that files were deleted. */
const MINIMUM_TEST_FILE_COUNT = 20;

interface ExpectedClassification {
  readonly gate: Gate;
  readonly lock: LockDeclaration;
  readonly reason: string;
  /** Set only on a "none" file that calls a connection opener and still reaches nothing, for
   *  example by constructing a handle on a `.invalid` host and never querying it. Says why. */
  readonly constructsWithoutConnecting?: string;
}

/** The literal table (T-J7): three exclusive, four shared, two application-database files, and the
 *  files that name a database-URL source without taking the schema lock. Keys are paths under
 *  `tests/`.
 *
 *  **Fourteen rows, not the thirteen of 7E3c S2** (docs/decisions/0169, 2026-09-28):
 *  `read-database-url.test.ts` joined as a fifth "none" file — a unit test of `readDatabaseUrl` and
 *  `readMigrationDatabaseUrl` that names those functions without ever connecting, same reason
 *  `test-database-url.test.ts` is a "none" file rather than a gated one. Before that,
 *  `share-link-repository.test.ts` joined as the fourth shared file (D3: it writes rows and needs
 *  the schema intact, same reason `design-row-source.test.ts` is shared rather than exclusive), and
 *  before that, T-J5 Amendment B ruling 3's eleven grew to twelve when S3 added
 *  `test-database-schema-status.test.ts` under C-7T-1 (b), the third shared file. The count moves
 *  whenever a live file is added — that is the census working, not drifting. */
const EXPECTED_CLASSIFICATION: Readonly<
  Record<string, ExpectedClassification>
> = {
  "migrate.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason: "drops the ledger, forgets rows and synthesises versions",
  },
  "migration-0048-0053-rehearsal.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M18 W8a S2a: applies 0001 to 0053 to a scratch schema inside one transaction it always rolls back, reads the whole catalogue, calls no runner and never touches public.schema_migrations",
  },
  "neon-configuration-repository.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "mints, saves and deletes designs under ids it generates and needs the schema intact; its column-dropping migration test moved to the revision-migration file so this one can share (owner, 2026-11-12)",
  },
  "neon-configuration-repository.revision-migration.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "drops the revision column and forgets ledger rows to re-apply 0004 and later",
  },
  "neon-configuration-repository.adversarial.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason: "drops write_token_hash and asserts a whole-table count",
  },
  "design-row-source.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason: "mints rows and needs the schema intact",
  },
  "price-dashboard-row-source.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "plants a second organization's versions above Lemnaria's newest, which another suite's whole-table max + 1 would take (M18 W6a section 5.9)",
  },
  "backup-restore-round-trip.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason: "mints rows and needs the schema intact",
  },
  "test-database-schema-status.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "reads the ledger and the deployed columns, and needs both intact (C-7T-1 (b))",
  },
  "share-link-repository.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes share-link rows through a fresh design per test and needs the schema intact (M7 wave 7E3c D3)",
  },
  "neon-contact-submission-store.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes contact submission rows under ids that carry a marker only tests write, and needs the schema intact",
  },
  "sent-kitchen-view-repository.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes contact submission and view rows under ids that carry a marker only this file writes, mints designs it deletes by id, and needs the schema intact (M8 wave 8V)",
  },
  "neon-csp-report-store.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "moves the one shared report cursor, writes report rows under marks of its own and asserts a whole-table row count (M8 wave 8Q2)",
  },
  "delete-csp-reports-for-tests.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes report rows under marks of its own, removes them only through the guarded helper, asserts no whole-table figure and needs the schema intact (M8 wave 8Q2)",
  },
  "count-csp-reports-for-tests.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes report rows under marks of its own, removes them only through the guarded helper, asserts no whole-table figure and needs the schema intact (M8 wave 8Q2)",
  },
  "qa-8q2-csp-pattern-differential.adversarial.test.ts": {
    gate: "live test database",
    lock: "none",
    reason:
      "adversarial QA of 8Q2: one read-only select over generate_series per probe, comparing migration 0009's patterns with the code's checks; reads no table, writes and alters nothing (M8 8Q2 QA)",
  },
  "neon-rate-limit-store.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason: "writes counter rows under random keys and needs the schema intact",
  },
  "qa-8e-rate-limit-live.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of 8E: writes counter rows under random keys in its own era and needs the schema intact (M8 8E QA)",
  },
  "qa-8i-contact-submission-live.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of 8I: writes contact submission rows under ids that carry its own marker and needs the schema intact (M8 8I QA)",
  },
  "qa-l3-s1-staff-tables.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of L3-S1: inserts into the three staff tables only inside a rolled-back transaction, creates temporary tables and functions of its own, asserts no whole-table figure and needs the schema intact (M8B Lot 3 L3-S1 QA)",
  },
  "qa-l3-s1-staff-tables.reapply.adversarial.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "adversarial QA of L3-S1: runs migrations 0020-0022 over the real staff tables and compares their whole contents before and after, so another file's committed row fails it (M8B Lot 3 L3-S1 QA; split out 2026-11-12)",
  },
  "qa-l3-s3-statements-on-postgres.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of L3-S3: runs the audit store's statements inside a transaction it rolls back, with the one organization it inserts in that same transaction (never organization 2), writes nothing that survives, asserts no whole-table figure and needs the schema intact (M8B Lot 3 L3-S3 QA; M18 W4b)",
  },
  "qa-l3-s3-contract-parity.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of L3-S3: writes accounts, sessions, kitchens and audit rows under random ids it mints, deletes them by those ids when it finishes, asserts no whole-table figure and needs the schema intact (M8B Lot 3 L3-S3 QA)",
  },
  "qa-l3-s4-statements-on-postgres.adversarial.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "adversarial QA of L3-S4: runs the staff kitchen reader's statements inside a repeatable-read transaction it rolls back, but pages the unfiltered list and requires its planted kitchens first, which another file's live changed kitchen outranks (M8B Lot 3 L3-S4 QA; exclusive since 2026-11-12)",
  },
  "qa-m12-w6d-sent-lines-on-postgres.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of M12 W6d: runs the staff kitchen statement over hostile stored snapshots and addresses inside a transaction it rolls back after each test, and asserts no whole-table figure (a search names a string only its own planted account holds)",
  },
  "qa-m10-s4-seen-and-digest-on-postgres.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of M10 wave S4: runs the seen mark, the digest list and record and the staff kitchen reader's additions inside a repeatable-read transaction it rolls back, writes nothing that survives (the rounds and entries it claims included), asserts no whole-table figure (a membership test looks at the kitchens it planted, a count is compared with one read in the same snapshot before planting) and needs the schema intact (M10 wave S4 QA)",
  },
  "qa-m10-k3-seen-at.live.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of the staff list's seen instant: writes accounts, kitchens, seen marks and requests under random ids it mints, deletes them by those ids when it finishes, asserts no whole-table figure and needs the schema intact",
  },
  "neon-configuration-repository.editable.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "plants designs under random ids it mints, deletes them by those ids when it finishes, asserts no whole-table figure and needs the schema intact; it marks and duplicates designs in organization 2, through the planting column default, until M18 W4a",
  },
  "neon-staff-audit-store.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes accounts, sessions, kitchens and audit rows under random ids it mints, deletes them by those ids when it finishes, asserts no whole-table figure and needs the schema intact (M8B Lot 3 L3-S3)",
  },
  "neon-account-store.fill-profile.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes accounts under random ids it mints, in two organizations it creates under the marker w4b-fill-profile-live- (ids from 3, never organization 2), reads them back by those ids and removes the accounts, sessions and tokens of those organizations and then the organizations when it finishes, asserts no whole-table figure and needs the schema intact (M11 wave W2a; M18 W4b)",
  },
  "qa-w2a-fill-profile-concurrency.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of W2a: writes accounts under random ids it mints, in two organizations it creates under the marker w4b-fill-concurrency-live- (ids from 3, never organization 2), reads them back by those ids and removes the accounts, sessions and tokens of those organizations and then the organizations when it finishes, asserts no whole-table figure and needs the schema intact (M11 wave W2a QA; M18 W4b)",
  },
  "neon-staff-kitchen-reader.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "asserts how far the whole-database changed count moves from a baseline read in an earlier statement, so another run's saves, marks or deletes land in between; it failed so beside a parallel shard in run 43217351639 (owner, 2026-11-12). Writes accounts, kitchens, requests, sent copies, statuses, notes, seen marks and their audit rows under random ids it mints and deletes them by those ids (M8B Lot 3 L3-S4; M10 wave S4)",
  },
  "neon-design-thumbnail-store.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes kitchens and their thumbnails under random ids it mints, deletes them by those ids when it finishes, asserts no whole-table figure and needs the schema intact; its one blocked-write test holds a row lock on a kitchen of its own (M11 wave W4a)",
  },
  "qa-m18-w1b-tenant-isolation.live.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of M18 W1b: writes counter rows under random keys and reads them back as owner, with two organizations it creates (ids from 3, never organization 2), asserts no whole-table figure, removes its rows and the organizations when it finishes and needs the schema intact",
  },
  "qa-m18-w5-cross-linked-rows.live.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of M18 W5: plants rows of one organization that name another organization's designs, sessions that mix two organizations, and races of claims, records and marks, with kitchens, accounts, requests, digest rounds and entries it mints under test organizations it creates (ids from 3, never organization 2), asserts no whole-table figure, removes its rows and the organizations when it finishes and needs the schema intact",
  },
  "qa-m18-w3-thumbnail-cross-stamp.live.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of M18 W3: plants one organization's thumbnail under another organization's design id, with kitchens it mints under two organizations it creates (ids from 3), deletes them by those ids and removes the organizations when it finishes, asserts no whole-table figure and needs the schema intact",
  },
  "scoped-executor.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "runs the scoped executor's transactions over two organizations it creates (ids from 3) and one design it mints and removes by id, asserts no whole-table figure and needs the schema intact (M18 wave W3)",
  },
  "job-scoped-executor.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "runs the job executor's echo over two organizations it creates (ids from 3), writes no row, asserts no whole-table figure and needs the schema intact (M18 wave W7)",
  },
  "qa-m18-w7-designs-job-counts.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "walks the designs backup's read path over the job executor for two organizations it creates under the marker w7-designs-job-counts-live- (ids from 3, never organization 2), plants and moves designs under random ids, compares each walk with the owner's count of that organization's rows only, removes those rows and the organizations when it finishes, asserts no whole-table figure and needs the schema intact (M18 wave W7)",
  },
  "qa-m18-w7-prune-job-counts.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "runs the rate-limit prune's store over the job executor for two organizations it creates under the marker w7-prune-job-counts-live- (ids from 3, never organization 2), plants and moves counter rows under random keys in the year 2020, compares what each prune removed with the owner's count of that organization's expired rows only, removes those rows and the organizations when it finishes, asserts no whole-table figure and needs the schema intact (M18 wave W7)",
  },
  "qa-m18-w7-presets-job-counts.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "walks the presets backup's read path over the job executor for two organizations it creates under the marker w7-presets-job-counts-live- (ids from 3, never organization 2), plants and moves presets under random ids, compares each walk with the owner's count of that organization's rows only, removes those rows and the organizations when it finishes, asserts no whole-table figure and needs the schema intact (M18 wave W7)",
  },
  "qa-m18-w7-presets-restore-round-trip.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "exports presets of two organizations it creates under the marker w7-presets-restore-round-trip-live- (ids from 3, never organization 2) through the job executor's row source, deletes and restores the first one's rows by the runbook's insert, asserts the refused and foreign-held cases write nothing, removes those rows and the organizations when it finishes, asserts no whole-table figure and needs the schema intact (M18 wave W7)",
  },
  "neon-preset-repository.cross-organization.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes presets under two organizations it creates (ids from 3), at null positions only, deletes them by organization and removes the organizations, asserts no whole-table figure and needs the schema intact (M18 wave W6b)",
  },
  "neon-account-store.two-organizations.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "runs the account store and its two-organization contract over two organizations it creates under the marker w4b-accounts-live- (ids from 3, never organization 2), mints accounts and tokens under random ids, removes the rows of those organizations and then the organizations when it finishes, asserts no whole-table figure and needs the schema intact (M18 wave W4b)",
  },
  "neon-account-email-change.two-organizations.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "runs the e-mail change and its two-organization contract over two organizations it creates under the marker w4b-email-change-live- (ids from 3, never organization 2), mints accounts, sessions and tokens under random ids, removes the rows of those organizations and then the organizations when it finishes, asserts no whole-table figure and needs the schema intact (M18 wave W4b)",
  },
  "neon-session-store.two-organizations.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "runs the session store and its two-organization contract over two organizations it creates under the marker w4b-session-live- (ids from 3, never organization 2), mints accounts and sessions under random ids, removes the rows of those organizations and then the organizations when it finishes, asserts no whole-table figure and needs the schema intact (M18 wave W4b)",
  },
  "neon-account-kitchen-store.two-organizations.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "runs the account kitchen store, the sent-mark store and their two-organization contract over two organizations it creates under the marker w4b-kitchen-two-orgs-live- (ids from 3, never organization 2), mints kitchens, share links, thumbnails and notes under random ids, removes the rows of those organizations and then the organizations when it finishes, asserts no whole-table figure and needs the schema intact (M18 wave W4b)",
  },
  "qa-m18-w4b-retry-arms.live.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of M18 W4b: loses the first reply of calls under two organizations it creates under the marker qa-m18-w4b-retry-live- (ids from 3, never organization 2), mints accounts, tokens, sessions and kitchens under random ids, removes the rows of those organizations and then the organizations when it finishes, asserts no whole-table figure and needs the schema intact",
  },
  "qa-m18-w4b-global-key-collisions.live.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of M18 W4b: offers one organization's random keys to another and races one organization's inserts against themselves, in two organizations it creates under the marker qa-m18-w4b-global-key-live- (ids from 3, never organization 2), mints accounts, tokens, sessions and kitchens under random ids, removes the rows of those organizations and then the organizations when it finishes, asserts no whole-table figure and needs the schema intact",
  },
  "neon-preset-order.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes preset rows in rooms and at positions only it uses, deletes them by the ids it made when each case finishes, asserts no whole-table figure and needs the schema intact (M13 wave W1a)",
  },
  "neon-preset-library-bound.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "the bound counts every live preset in the table, so no other file may write a preset while it runs; it fills the library to a count with presets under random ids it mints, writes up to 200 of them, and deletes them by those ids when each case ends",
  },
  "neon-preset-library-bound.adversarial.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "the bound counts every live preset in the table, so no other file may write a preset while it runs; it fills the library to a count, up to 225 rows, under random ids it mints, and deletes them by those ids when each case ends",
  },
  "neon-preset-order.adversarial.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of M13 wave W1a: writes preset rows in a room and at positions only it uses, deletes them by the ids it made after every case, re-runs migration 0031 (additive, idempotent) and asserts no whole-table figure (M13 W1a QA)",
  },
  "neon-staff-preset-store.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "a move renumbers every live preset in the table and the list answers every one, so no other file may write a preset while it runs; writes presets, accounts, sessions, audit rows and working-copy bindings under random ids it mints and deletes them by those ids when each test ends, and holds a row lock on every live preset from a second connection in one test",
  },
  "neon-staff-preset-store.cross-organization.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "moves and deletes renumber positions 1..n within one organization under presets_organization_sort_position_unique, a partial per-organization index; writes presets, accounts, sessions, audit rows and working-copy bindings under two organizations it creates (ids from 3), deletes them by the ids it made and removes the organizations, and holds a row lock on the live presets of one of those organizations from a second connection in one test. No concrete reason for exclusive remains: the statements written in this file are each filtered by an organization it created, and none reads a whole table or touches organization 2. Kept exclusive conservatively; the test audit decides whether shared is enough",
  },
  "qa-m18-w6b-presets.live.adversarial.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "moves and deletes renumber positions 1..n within one organization under presets_organization_sort_position_unique, a partial per-organization index; writes presets (up to 251 in one case), accounts, sessions, bindings and audit rows under two organizations it creates (ids from 3, marker w6b-qa-presets-live-), deletes them by the ids it made and removes the organizations, and holds a row lock on the live presets of one of those organizations from a second connection in one test. No concrete reason for exclusive remains: the statements written in this file are each filtered by an organization it created, and none reads a whole table or touches organization 2. Kept exclusive conservatively; the test audit decides whether shared is enough",
  },
  "qa-m13-w1b-neon-staff-preset-store.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "adversarial QA of M13 W1b: a move renumbers every live preset in the table and the list answers every one, so no other file may write a preset while it runs; writes presets (up to 251 in one case), accounts, sessions and audit rows under ids it mints and deletes them by those ids when each test ends, and holds a row lock on every live preset from a second connection in one test",
  },
  "neon-staff-preset-delete.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "a delete renumbers every live preset in the table as a move does, and its races assert that the whole table's positions end 1..m, so no other file may write a preset while it runs; writes presets, accounts, sessions, audit rows and a taken audit id under random ids it mints and deletes them by those ids when each test ends, holds a row lock on every live preset, or an uncommitted delete, from a second connection while concurrent deletes, moves, edits and hides queue behind it, and removes every other preset inside one transaction it rolls back (M13 wave W6a)",
  },
  "neon-account-kitchen-store.thumbnail-delete.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes kitchens and their thumbnails under random ids it mints, in two organizations it creates under the marker w4b-kitchen-thumbnail-live- (ids from 3, never organization 2), removes the rows of those organizations and then the organizations when it finishes, asserts no whole-table figure and needs the schema intact (M11 wave W4a; M18 W4b)",
  },
  "qa-m11-w4a-design-thumbnails.live.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of M11 W4a: writes kitchens and their thumbnails under random ids it mints, pushes each id before the insert and deletes by those ids when it finishes, races a thumbnail write against the client's delete of the same kitchen and awaits both to their end, asserts no whole-table figure and needs the schema intact",
  },
  "neon-account-kitchen-store.notes.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes accounts, kitchens and notes under random ids it mints, in two organizations it creates under the marker w4b-kitchen-notes-live- (ids from 3, never organization 2), removes the notes, kitchens and accounts of those organizations and then the organizations when it finishes, asserts no whole-table figure and needs the schema intact (M8B Lot 3 L3-S9; M18 W4b)",
  },
  "neon-staff-kitchen-actions-store.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes accounts, sessions, kitchens, notes, statuses and audit rows under random ids it mints, deletes them by those ids when it finishes, asserts no whole-table figure and needs the schema intact (M8B Lot 3 L3-S5)",
  },
  "qa-l3-s5-actions-sweep.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of L3-S5: writes accounts, sessions, kitchens, share links, notes, statuses and audit rows under random ids it mints, deletes them by those ids when it finishes, asserts no whole-table figure and needs the schema intact (M8B Lot 3 L3-S5 QA)",
  },
  "qa-l3-s5-atomicity-and-errors.adversarial.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "adversarial QA of L3-S5: adds a NOT VALID check constraint, a deferred constraint trigger and a function named qa_l3_s5_* to the staff tables for the length of one test each and drops them in a finally, so no other run may write those tables meanwhile (M8B Lot 3 L3-S5 QA)",
  },
  "neon-price-book-store.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "the price book contract asserts over global singletons (the draft, the newest version and the availability head, which every publish moves), and each publish leaves a version no test can remove: versions are append-only, so no other run may read the newest one meanwhile (M10 wave S2, plan S2 recorded choice a)",
  },
  "neon-translation-store.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "the translation contract asserts over global singletons (the draft and the newest version, which every publish moves), and each publish leaves a version no test can remove: versions are append-only and the application role has no DELETE, so no other run may read the newest one meanwhile (M14 wave W2)",
  },
  "neon-translation-store.cross-organization.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "plants translation versions at sequence numbers it chooses under two organizations it creates (ids from 3) and reads organization 2's draft and newest version to assert they are unchanged, so no publish may run meanwhile; deletes the versions, sessions, accounts and audit rows it planted by their ids, as the owner, before it removes the organizations (M18 wave W6b)",
  },
  "qa-m10-s2c-guard.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "adversarial QA of the publish's guard on a deleted item: it publishes a version through the store and reads the newest version, the draft, the head and the log rows before and after a refusal, so no other run may append a version or move the head meanwhile; the designs it plants name random ids and are deleted by those ids when it finishes",
  },
  "neon-catalogue-availability-store.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "the availability contract asserts over a global singleton (the availability head, which every write moves by exactly one) and its log is append-only, so no other run may write the head meanwhile (M10 wave S2, ex-S2b)",
  },
  "neon-kitchen-change-store.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "the digest contract lists over the whole designs table and writes about eighty kitchens of its own, and the rounds it claims are append-only for the application role (it leaves them, at day keys in years 3000 to 8999), so no other run may read the digest tables or count designs meanwhile (M10 wave S4, plan S2 recorded choice a)",
  },
  "neon-price-notice-store.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "the notice contract publishes versions and switches an item off to move the availability head, and a version and a log row are append-only, so no other run may read the newest version or the head meanwhile",
  },
  "neon-kitchen-defaults-store.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "a save moves the one defaults row and the availability head, and the contract publishes a version and switches an item off, all append-only or global, so no other run may read the head, the newest version or the defaults meanwhile",
  },
  "neon-kitchen-usage-reader.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "a count reads the whole designs table, and the walk's before and after readings must differ by the designs the file plants and by nothing else, so no other run may write designs meanwhile",
  },
  "table-privileges.test.ts": {
    gate: "live test database",
    lock: "none",
    reason:
      "reads the server's privilege catalogue and one system table; writes nothing and touches no table of ours",
  },
  "retried-writes-leave-no-trace.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes rows keyed by random per-run visitors and needs the schema intact",
  },
  "qa-ce-s4-retry.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "interleaves writes on fresh per-test designs with lost replies and needs the schema intact (M7C CE S4 QA)",
  },
  "test-organization-cleanup.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M18 W8a S2b, QA1.6, W9-6: compares ORGANIZATION_CLEANUP_TABLES with the catalogue, plants and removes two test organizations of its own markers with a row in every one of the 36 listed tables (the 34 tenant tables, the host map and the sign-up table; the five singletons copied from organization 2's seeded row, a host of its own in organization_domains, a consumed row of its own in organization_signups), and counts every organization's rows per table (organization 2's included), and W9-6 (D14) plants a non-test survivor organization (slug prefix w9-survivor-) with a row in each tenant table, runs the five src deleters and the shared test-organization cleanups with their callers' arguments, and counts organization 2's and the survivor's rows after each step; so another file's writes would move its counts",
  },
  "migration-0051-0052-foreign-keys.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "M18 W8a S2b: reads public's catalogue after 0053; every insert is in a rolled-back transaction; calls no runner",
  },
  "migration-0051-0052-foreign-keys.application-role.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "M18 W8a S2b, QA1.1: as the application role, one insert into each of the 27 tenant tables it can insert into, naming an organization that does not exist, is refused 23503 on its organization key, and six inserts stamped organization 2 naming a parent that does not exist are refused 23503 on their composite; every statement is refused and sent in one transaction forced to fail after it, so nothing is written even if a key regressed, and the file reads the role's INSERT grants, the organizations table and four parent keys, and nothing else",
  },
  "qa-m18-w8a-digest-job-counts.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "M18 W8a S5: runs the staff-change digest's claim, listing and record over the job executor for two manufacturers it creates under its own markers (ids from 3, never organization 2), claims one shared day_key for both and compares each job's counts with the owner's count of that organization's rows only, removes its rows and organizations, asserts no whole-table figure; shared because 0052 keyed a round by its organization",
  },
  "qa-m18-w8a-price-dashboard-job-counts.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "M18 W8a S5: walks the price-dashboard backup's seven-table read path over the job executor for two manufacturers it creates under its own marker (ids from 3, never organization 2), compares each table's count with the owner's count of that organization's rows only, removes its rows and organizations, asserts no whole-table figure",
  },
  "migration-0054-catalogue.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M18 W8b S3, W9-3: reads public's row-security catalogue after 0054, asserts after 0055 that no tenant organization_id has a default, and re-runs 0054's text, a drifted policy and a stray policy, each in a transaction it always rolls back; also plants three tables in the pg_temp of one session it opens, reads them through the readers' schema argument and drops them in finally, never creating anything in public; compares the catalogue with its start-of-file snapshot, so another file's DDL would move it",
  },
  "no-default.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "M18 W9 S5, W9-2 (D1 a, b): as the owner, each of the 34 tenant tables' insert that omits organization_id fails 23502 on that column under no context and a test context, every insert in a transaction it always rolls back; reads the catalogue for 34 not-null defaultless organization_id columns; asserts no aggregate; calls no runner (ledger guard: 0054 applied)",
  },
  "no-default.application-role.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "M18 W9 S5, W9-2 (D1 c, D2): as the application role under context 2, one insert into designs that omits organization_id, under a fresh w9-nodefault- id, is refused 42501 by row-level security in a transaction forced to fail; the owner then finds no row with that id; calls no runner, so it is run alone",
  },
  "rls-isolation-property.application-role.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "M18 W9 S6, W9-1: as the application role, fast-check runs of raw unscoped select, update, delete and cross-organization insert, and no-context and empty-context probes, over random ordered pairs and a bystander from a pool of three test organizations (ordinals 10-12, ids from 3, marker w9-property-) that it plants and removes as the owner through MIGRATION_DATABASE_URL; every run is one session transaction that is always rolled back, and the other organizations' rows are read under their own context inside it; prints its seed and per-table coverage, so it is run alone",
  },
  "rls-organization-isolation.application-role.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "M18 W8b S3: as the application role, each tenant table's no-context insert is refused 42501 and reads, updates and deletes see only their own organization; plants and removes two test organizations of its own (ids from 3) as the owner through MIGRATION_DATABASE_URL, so it is run alone",
  },
  "rls-on-conflict.application-role.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "M18 W8b S3, W8b-9: as the application role, each guarded upsert of another organization's id under the scoped executor is measured, and the other organization's row is compared before and after; commits control writes on two test organizations of its own and removes them",
  },
  "qa-m18-w8b-guard-drift-and-break-glass.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M18 W8b QA1: plants policy drifts, an extra table and a half-forced table, and runs the break-glass disable and 0054's re-enable, every write in a transaction it rolls back; reads the whole catalogue, so another file's DDL would move it",
  },
  "qa-m18-w8b-on-conflict-do-nothing.application-role.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "M18 W8b QA1.4: as the application role, the presets restore's on conflict do nothing over another organization's id, and no-context and wrong-context inserts; plants and removes two test organizations of its own as the owner, so it is run alone",
  },
  "organization-settings-update.application-role.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "M20 W4 S1: as the application role, updates of organization_settings, its column grant and the checks of 0063, every statement rolled back; plants and removes two test organizations of its own as the owner through MIGRATION_DATABASE_URL, so it is run alone",
  },
  "application-role-privileges.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "asserts the application role, on the application database (ADR 0008)",
  },
  "write-token-schema.adversarial.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason: "reads the application database's own schema",
  },
  "test-schema-lock.test.ts": {
    gate: "live test database",
    lock: "none",
    reason:
      "the lock's self-test: contends only on random keys and touches no table",
  },
  "qa-7t-s2b-lock.adversarial.test.ts": {
    gate: "live test database",
    lock: "none",
    reason: "adversarial QA of the lock: random keys only, touches no table",
  },
  "test-database-url.test.ts": {
    gate: "none",
    lock: "none",
    reason:
      "unit test of the resolver: sets its variables and connects nowhere",
  },
  "migrate.already-applied.test.ts": {
    gate: "none",
    lock: "none",
    reason:
      "runs applyMigrations over a scripted driver the file mocks, on an unreachable well-formed value: no database is reachable",
    constructsWithoutConnecting:
      "the driver module is replaced by a scripted ledger and the value names an unreachable host",
  },
  "migrate.driver-failure.test.ts": {
    gate: "none",
    lock: "none",
    reason:
      "runs applyMigrations over a driver the file mocks to fail, on an unreachable well-formed value: no database is reachable",
    constructsWithoutConnecting:
      "the driver module is replaced by one that fails and the value names an unreachable host",
  },
  "migration-connection-errors.test.ts": {
    gate: "none",
    lock: "none",
    reason:
      "feeds applyMigrations and runMigrations malformed or unreachable values to read the refusals: no database is reachable",
    constructsWithoutConnecting:
      "every value is malformed or names an unreachable host, so the opener refuses or the connect fails",
  },
  "qa-8b-connection-leaks.adversarial.test.ts": {
    gate: "none",
    lock: "none",
    reason:
      "adversarial QA of M8B wave 8b: stubs DATABASE_URL and MIGRATION_DATABASE_URL to values whose hosts end in .invalid or do not parse, and reads every refusal for leaked markers",
    constructsWithoutConnecting:
      "every value names a .invalid host or does not parse; runMigrations() with no argument reads only the stubbed value",
  },
  "qa-8b-query-through.adversarial.test.ts": {
    gate: "none",
    lock: "none",
    reason:
      "adversarial QA of M8B wave 8b: sends hostile values through the opener and the runner and reads the refusals for leaked markers: no database is reachable",
    constructsWithoutConnecting:
      "every value is malformed or names an unreachable host",
  },
  "qa-8b-thrown-cause.adversarial.test.ts": {
    gate: "none",
    lock: "none",
    reason:
      "adversarial QA of M8B wave 8b: runs applyMigrations over a driver the file mocks to throw hostile causes: no database is reachable",
    constructsWithoutConnecting:
      "the driver module is replaced by one that throws and the value names an unreachable host",
  },
  "qa-m22-w2b-ledger-tables.adversarial.test.ts": {
    gate: "none",
    lock: "none",
    reason:
      "M22 W2-B and W2-D adversarial: reads 0064 to 0067, the runbook and test sources as text, and builds the billing plants' and the role probes' statement strings from support modules that can open a connection: no database is reachable",
    constructsWithoutConnecting:
      "the statement builders return strings that are never sent, and no connection URL is read",
  },
  "read-database-url.test.ts": {
    gate: "none",
    lock: "none",
    reason:
      "unit test of the two readers: sets and deletes its own variables, connects nowhere",
  },
  "seed-price-book.test.ts": {
    gate: "none",
    lock: "none",
    reason:
      "unit test of the owner-run seed: the driver is replaced, and the spawned command is given an unresolvable probe URL and is refused before it connects (M10 wave S2)",
  },
  "delete-rate-limit-counters-for-tests.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes counter rows under random keys in its own era and needs the schema intact",
  },
  "qa-m18-w1-organization-tables.adversarial.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "adversarial QA of M18 W1: reads the whole catalogue, applies 0036 to 0042 to scratch tables inside a transaction it always rolls back, and writes organizations, domains and one counter row under the mark qa-m18-w1- that only it removes",
  },
  "migration-0056.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M23 W1 S1: applies 0036 and 0056 to private tables in a scratch schema inside one transaction it always rolls back, reads the catalogue of that schema, writes nothing to public and never touches public.schema_migrations",
  },
  "neon-organization-directory.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "lists organizations and reads the host directory and one host entry over the organizations it creates (two under one marker, one mapped to three hosts; two under the marker w4b-entry-live-, mapped to three hosts, one suspended; ids from 3) and asserts on those and on ids 1 and 2 alone, never a whole-table figure, removes them and their hosts when it finishes and needs the schema intact (M18 wave W1b, M23 W1 S1, M23 W4b S2)",
  },
  "neon-rate-limit-totals.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes counter rows under random keys in its own era and needs the schema intact",
  },
  "delete-contact-submissions-for-tests.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes synthetic contact rows under ids that carry a marker only this file writes, and needs the schema intact",
  },
  "count-contact-submissions-for-tests.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes synthetic contact rows under ids that carry a marker only this file writes, and needs the schema intact",
  },
  "find-write-token-hashes-for-tests.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "mints design rows under hashes of its own and needs the schema intact",
  },
  "delete-designs-for-tests.test.ts": {
    gate: "none",
    lock: "none",
    reason: "unit test with the driver mocked: connects nowhere",
  },
  "staff-fixtures-for-tests.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "writes accounts, sessions, kitchens, requests, statuses, notes, audit rows and counters under markers it mints, all in organization 2 (Lemnaria: the rows take its column default and the counter goes through an executor scoped to it), and creates no organization; removes them only through the guarded helper, asserts no whole-table figure and needs the schema intact",
  },
  "test-database-connection-errors.test.ts": {
    gate: "none",
    lock: "none",
    reason:
      "fake values only, every host ends in .invalid: no database is reachable",
    constructsWithoutConnecting:
      "calls openDatabase and openDatabaseSession on .invalid hosts only to show they construct without throwing; the driver connects lazily and no query is ever sent (M18 W8b census ruling, 2026-12-15)",
  },
  "qa-8b-test-database-guard.adversarial.test.ts": {
    gate: "none",
    lock: "none",
    reason:
      "adversarial QA of 8B: fake values only, every host ends in .invalid or does not parse (M8 8B QA)",
  },
  "neon-configuration-repository.two-organizations.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "plants designs under random ids it mints for two organizations it creates (ids from 3, never organization 2), deletes them by those ids and removes the organizations when it finishes, plants no share link, asserts no whole-table figure and needs the schema intact (M18 wave W4a S2b)",
  },
  "qa-m18-w4a-share-cross-stamp.live.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "plants one organization's share link under another organization's design id, with designs it mints under two organizations it creates (ids from 3, never organization 2), deletes them by those ids and removes the organizations when it finishes, asserts no whole-table figure and needs the schema intact (M18 wave W4a S3)",
  },
  "qa-m18-w4a-mint-foreign-id.live.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "mints under one of two organizations it creates (ids from 3, never organization 2) with a drawn id forced onto a row it plants under the other, deletes its rows by those ids and removes the organizations when it finishes, asserts no whole-table figure and needs the schema intact (M18 wave W4a QA)",
  },
  "qa-m18-w4a-share-issue-over-foreign-link.live.adversarial.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "plants one organization's share link under another organization's design id, with designs it mints under two organizations it creates (ids from 3, never organization 2), deletes them by those ids and removes the organizations when it finishes, asserts no whole-table figure and needs the schema intact (M18 wave W4a QA)",
  },
  "migration-0061-0062.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M21 W3 (W3-1b, W3-2): applies 0036, 0061 and 0062 to private tables in a scratch schema inside one transaction it always rolls back, reads the catalogue of the scratch schema, shows each named check refusing its row by constraint name and a second run changing nothing, calls no runner and writes nothing in public",
  },
  "migration-0064-0065.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M22 W2-B (D16, W2-1): applies 0036, 0064 and 0065 to private tables in a scratch schema inside one transaction it always rolls back, reads the catalogue of the scratch schema, shows each named check and the one-reversal index refusing their rows by constraint name, a second run changing no row and a policy of another name stopping each file; calls no runner and writes nothing in public",
  },
  "migration-0066-0067.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M22 W2-D (D16, W2-1): applies 0036, 0066 and 0067 to private tables in a scratch schema inside one transaction it always rolls back, reads the catalogue of the scratch schema, shows each named check and the two global keys refusing their rows by constraint name, a second run changing no row and a policy of another name stopping each file; calls no runner and writes nothing in public",
  },
  "migration-0063.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M20 W4 S1: applies 0036, 0057 and 0063 to private tables in a scratch schema inside one transaction it always rolls back, shows the two checks refusing their rows by constraint name, the provisioning insert the application builds and a second run changing no row; reads the catalogue of the scratch schema, calls no runner and writes nothing in public",
  },
  "neon-daily-allowance-store.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "M21 W3 (W3-3 Neon arm, W3-4): runs the allowance contract over the scoped executor for two organizations it creates under the marker m21-allowance-store-live- (ids from 3, never organizations 1 or 2), spends and prunes only their rows, reads Lemnaria's and the platform's rows before and after and finds them equal, removes its rows and the organizations when it finishes, asserts no whole-table figure and needs the schema intact",
  },
  "neon-premium-pass-store.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "M21 W3 (W3-3 Neon arm): runs the pass contract over the scoped executor for two organizations it creates under the marker m21-pass-store-live- (ids from 3, never organizations 1 or 2), plants passes for them as the owner, reads Lemnaria's and the platform's rows before and after and finds them equal, removes its rows and the organizations when it finishes, asserts no whole-table figure and needs the schema intact",
  },
  "daily-allowance-concurrency.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "M21 W3 (W3-5): races concurrent spends of one account's day over separate executors for two organizations it creates under the marker m21-allowance-race-live- (ids from 3, never organizations 1 or 2), compares the answers with the stored use the owner reads, runs an unguarded upsert as the control, removes its rows and the organizations when it finishes, asserts no whole-table figure and needs the schema intact",
  },
  "daily-allowance-prune.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M21 W3 (W3-8, W3-11): runs the allowance prune over the job executor for two organizations it creates under the marker m21-allowance-prune-live- (ids from 3, never organizations 1 or 2), plants rows on days around a cutoff, compares what each prune removed with the owner's count of that organization's rows only (counts that name an organization, never the whole table), removes its rows and the organizations when it finishes",
  },
  "daily-allowance-store.application-role.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "M21 W3 (W3-5 role upsert, W3-7 row security): as the application role, spends, reads and prunes the allowance and reads the pass under row security for two organizations it creates under the marker m21-allowance-role- (ids from 3, never organizations 1 or 2), shows each isolation claim against the owner's reading of the same rows, commits only those organizations' rows and removes them when it finishes",
  },
  "neon-credit-ledger-store.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "M22 W2-C: runs the credit ledger contract over the scoped executor for two organizations it creates under the marker m22-ledger-store-live- (ids from 3, never organizations 1 or 2), plants their grants and balances as the owner, removes their rows and the organizations when it finishes, asserts no whole-table figure and needs the schema intact",
  },
  "credit-ledger-concurrency.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "M22 W2-C: races spends and reversals of one account over separate executors for two organizations it creates under the marker m22-ledger-race-live- (ids from 3, never organizations 1 or 2), holds one of their balance rows locked in a transaction of its own while a call waits, removes their rows and the organizations when it finishes, asserts no whole-table figure and needs the schema intact",
  },
  "credit-ledger-store.application-role.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "M22 W2-C: as the application role, the credit ledger contract and its races for two organizations it creates under the marker m22-ledger-role- (ids from 3, never organizations 1 or 2), with grants planted and rows read by the owner through MIGRATION_DATABASE_URL; commits only those organizations' rows and removes them when it finishes",
  },
  "neon-payment-intent-store.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "M22 W2-E: runs the payment intent contract over the scoped executor for two organizations it creates under the marker m22-intent-store-live- (ids from 3, never organizations 1 or 2), plants a balance and reads which of the two holds an event as the owner, removes their rows and the organizations when it finishes, asserts no whole-table figure and needs the schema intact",
  },
  "settle-provider-event.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "M22 W2-E: races settlements of one payment against each other and against reverse() over separate executors for two organizations it creates under the marker m22-settle-live- (ids from 3, never organizations 1 or 2), holds one of their balance rows, or one of their intent rows under an uncommitted settlement's writes, in a transaction of its own while a call waits, plants intent statuses as the owner, removes their rows and the organizations when it finishes, asserts no whole-table figure and needs the schema intact",
  },
  "payment-intent-store.application-role.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "M22 W2-E: as the application role, the payment intent contract and the settlement races for two organizations it creates under the marker m22-intent-role- (ids from 3, never organizations 1 or 2), with balances and statuses planted and rows read by the owner through MIGRATION_DATABASE_URL; commits only those organizations' rows and removes them when it finishes",
  },
  "qa-m22-w2e-payment-settlement.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "M22 W2-E QA: plays payment settlement counterexamples, a state matrix and seeded sequences over the scoped executor for two organizations it creates under the marker m22-qa-w2e-live- (ids from 3, never organizations 1 or 2), plants balances and reads which of the two holds an event as the owner, removes their rows and the organizations when it finishes, asserts no whole-table figure and needs the schema intact",
  },
  "qa-m22-w2e-payment-settlement.application-role.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "M22 W2-E QA: as the application role, the same counterexamples, matrix and sequences for two organizations it creates under the marker m22-qa-w2e-role- (ids from 3, never organizations 1 or 2), with balances planted and event rows read by the owner through MIGRATION_DATABASE_URL; commits only those organizations' rows and removes them when it finishes",
  },
  "migration-0057.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M23 W2 I (W2-6): applies 0036 and 0057 to private tables in a scratch schema inside one transaction it always rolls back, shows each check refusing its rows by constraint name, the two seeds, the catalogue and a second run changing nothing, with a role it creates inside that transaction; reads the catalogue of the scratch schema, calls no runner and writes nothing in public",
  },
  "migration-0058.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M23 W3 I (W3-1): applies 0007 and 0058 to private tables in a scratch schema inside one transaction it always rolls back, compares the two tables, shows each check refusing its rows by constraint name and the store's three statements, built by its builders, running on the table, the window check firing through do update; reads the catalogue of the scratch schema, calls no runner and writes nothing in public",
  },
  "migration-0059.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M23 W4 (the sign-up table): applies 0036 and 0059 to private tables in a scratch schema inside one transaction it always rolls back, shows each check refusing a row that breaks only it by constraint name, the two-way rule of a consumed row, the plain organization key and the refused deletion of an organization whose consumed row remains, the partial index, an expired row deleted so that its name is held again by the store's own hold statements, and the prune; reads the catalogue of the scratch schema, calls no runner, needs no role and writes nothing in public",
  },
  "neon-organization-settings-store.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "M23 W2 I: runs the settings store contract over three organizations it creates (ids from 3, never organization 2), plants and replaces their settings rows by the owner in each one's context, reads the seeded rows of organizations 1 and 2 without writing them, asserts on those five and never a whole-table figure, and removes its organizations and rows by its marker",
  },
  "organization-settings-backup.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "M23 W2 I (W2-7): reads the settings backup row through the job executor for three organizations it creates (ids from 3) and for organization 2 without writing it, and runs the restore step of design-db-restore.md as the owner on its own organizations, each script rolled back; asserts on those rows only and removes its organizations and rows by its marker",
  },
  "neon-platform-rate-limit-store.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M23 W3 I (W3-2): runs the single-counter contract on platform_rate_limit_counters, whose prunes reach every row of an era; shows the window check through do update, a refused request counting nothing, concurrent counts, opposite lock orders beside a prune, and the platform bucket beside two organizations' own; writes under random digests and sweeps its two eras and its keys, so no other file of that table runs beside it",
  },
  "migration-0060.provisioning-role.live.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "M23 W4 (probe P7): as the provisioning role (PROVISIONING_DATABASE_URL, beside the owner's and the application role's URLs, one test database), reads the role's exact grants as itself and shows every read, update and delete of a tenant table refused for lack of a grant; once 0060 is applied shows the guard refusing every guarded table for an existing organization, in transactions it always rolls back; the owner commits only organizations of the marker m23guard and removes them before and after; calls no runner and creates no role",
  },
  "qa-m23-w4-0060.provisioning-role.live.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "adversarial QA of M23 W4's migration 0060 as the provisioning role (PROVISIONING_DATABASE_URL, beside the owner's and the application role's URLs, one test database): makes an organization in the role's own transaction and attacks another with multi-row, merge, view, DO-block and prepared inserts, shows the guard answering before row security, reads the row counts a silently skipped seed would hide, and, as the owner switched to the role in a rolled-back transaction, an old created_at beside this transaction's xmin and a sign-up pointed at Lemnaria; commits only one organization of its own marker and removes it; skips until the owner has applied 0060",
  },
  "platform-organization.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M23 W6 S1 (platform:org): as the owner, suspends and reactivates three organizations it creates (ids from 3), refuses the fallback, organization 1 and an unknown status by only reading them, holds a suspend uncommitted so a reactivate waits on its row lock, runs the real command line against the database, and runs expire-signups, whose prune deletes every expired row of a table that is not organization-scoped, so no other file that writes organization_signups runs beside it; asserts on its own rows by id and removes its sign-up rows by id prefix and its organizations by their marker",
  },
  "qa-m23-w6-s1-races.live.test.ts": {
    gate: "live test database",
    lock: "shared",
    reason:
      "adversarial QA of M23 W6 S1 (platform:org): as the owner, makes organizations of its own marker m23w6qa- (ids from 3) and suspends and reactivates only those, behind a holder session whose uncommitted edit, rename, delete or lock the commands are proven to wait on (pg_blocking_pids), compares whole rows with xmin and ctid, sends names that differ from the database reached, runs the real command line over display names of escape codes, and reads organizations 1 and 2 without ever naming them in a command; never runs expire-signups, so it needs no exclusive lock; removes its organizations by marker",
  },
  "neon-public-sign-up-store.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M23 W4 early: runs the public side of the sign-up contract on organization_signups over the owner credential, with a stand-in for the provisioning batch's consume (an organization of its own marker, ids from 3), shifts only its own rows' times by id, and reads what a hold stores; its prune deletes every expired row of a table no other file may write beside it, so it runs alone, and it removes its rows by id and its organizations by their marker",
  },
  "qa-m23-w4-signup-store.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "adversarial QA of M23 W4 early: builds the races of the sign-up store on organization_signups on purpose (an owner transaction that changes a row and sleeps in pg_sleep while the store holds, takes over and prunes), stores only rows of random ids and token hashes of its own and removes them by id, makes stand-in organizations of its own marker (ids from 3) and removes them by it, creates no role; its prunes delete every expired row of a table no other file may write beside it, so it runs alone",
  },
  "neon-provisioning-store.provisioning-role.live.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "M23 W4: as the provisioning role (PROVISIONING_DATABASE_URL, with the application role and the owner beside it, all three for one test database), runs the provisioning half of the sign-up contract and probes P6 and P8 on the real tables; commits rows under slugs of its own marker m23pv- and a tag of the run, plants other organizations as the owner by running the real batch (ids from 3), makes only its own sign-up rows older by id, and removes sign-up rows, tenant rows, domains and organizations by that marker after the file and after each check; calls no runner and creates no role; its public-side prune deletes every expired row of the sign-up table whoever made it, so it is run alone, as the application-role file beside it is",
  },
  "qa-m23-w4-provisioning-store.provisioning-role.live.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "adversarial QA of M23 W4's Neon provisioning store as the provisioning role (PROVISIONING_DATABASE_URL, with the application role and the owner beside it, all three for one test database): draws ids from the sequence, ages a link out and takes a slug or a host between the store's read and its batch, provisions five submits of one link at once, and hands a store the application role's connection string; commits rows under slugs of its own marker m23qa- and a tag of the run (ids from 3), runs no prune, ages only its own sign-up rows by token hash, and removes sign-up rows, tenant rows, domains and organizations by that marker before and after, counting what is left; calls no runner and creates no role",
  },
  "neon-public-sign-up-store.application-role.test.ts": {
    gate: "DATABASE_URL",
    lock: "none",
    reason:
      "M23 W4 early: as the application role, the sign-up store's hold, name check, takeover of an expired name and prune on organization_signups with the grants of ADR 0201 decision 6; the owner (MIGRATION_DATABASE_URL) ages and removes only this file's own rows by id; calls no runner, and the prune deletes every expired row of the table, so it is run alone",
  },
  "platform-rate-limit-prune.live.test.ts": {
    gate: "live test database",
    lock: "exclusive",
    reason:
      "M23 W3 I (W3-5): plants platform and organization counter rows in its own era, counts them as the owner before and after, and prunes at an instant later than every era another file of the table writes in, which removes every expired row of the platform table whoever wrote it; so it runs alone, and counts the rows it did not write before it asserts a number",
  },
};

/**
 * M21 W3 D3: every test file and every `tests/support` module that reads a database URL from the environment itself, so
 * no guard has looked at it, each with why that is safe. Every other file gets its URL from `liveTestDatabaseUrl`, which
 * `support/live-test-database.ts` resolves through `resolveTestDatabaseUrl`, the allowlist guard. A new reader is red
 * until it is pinned here, with a reason, whether or not the table classifies it.
 */
const READS_A_URL_WITHOUT_THE_GUARD: Readonly<Record<string, string>> = {
  "application-role-privileges.test.ts":
    "connects as the application role on DATABASE_URL and sends catalogue reads, deletes of a row that does not exist after the catalogue has refused the role, and one insert its own check forbids; it holds no owner credential and migrates nothing",
  "write-token-schema.adversarial.test.ts":
    "connects as the application role on DATABASE_URL and sends catalogue reads only; it migrates nothing",
  "migration-0051-0052-foreign-keys.application-role.test.ts":
    "connects as the application role on DATABASE_URL and sends statements inside transactions made to fail or read-only selects; it holds no owner credential and migrates nothing",
  "migration-0060.provisioning-role.live.test.ts":
    "opens TEST_DATABASE_URL and the provisioning role's URL itself, then asks the server for current_database() and refuses unless ALLOWED_TEST_DATABASE_NAMES lists it, before it writes",
  "neon-provisioning-store.provisioning-role.live.test.ts":
    "reads the three variables as its skip gate only; its connections come from requireProvisioningConnections, which goes through requireTwoRoleConnections (see no-default.application-role.test.ts) and then shows the provisioning role is on the owner's database, before anything is written",
  "neon-public-sign-up-store.application-role.test.ts":
    "reads DATABASE_URL as its skip gate only; its connections come from requireTwoRoleConnections (see no-default.application-role.test.ts)",
  "qa-m23-w4-0060.provisioning-role.live.test.ts":
    "reads TEST_DATABASE_URL, PROVISIONING_DATABASE_URL and DATABASE_URL itself, then asks the server for current_database() on each and refuses unless ALLOWED_TEST_DATABASE_NAMES lists it, before it writes",
  "qa-m23-w4-provisioning-store.provisioning-role.live.test.ts":
    "reads the three variables as its skip gate only; its connections come from requireProvisioningConnections (see neon-provisioning-store.provisioning-role.live.test.ts)",
  "organization-settings-update.application-role.test.ts":
    "reads DATABASE_URL as its skip gate only; its connections come from requireTwoRoleConnections (see no-default.application-role.test.ts)",
  "neon-configuration-repository.test.ts":
    "reads DATABASE_URL only to compare its database name with the test URL's; its connections use liveTestDatabaseUrl",
  "no-default.application-role.test.ts":
    "reads DATABASE_URL as its skip gate only; its connections come from requireTwoRoleConnections, which refuses unless the server's current_database() is allowlisted, before anything is written",
  "qa-m22-w2e-payment-settlement.application-role.test.ts":
    "reads DATABASE_URL as its skip gate only; its connections come from requireTwoRoleConnections (see no-default.application-role.test.ts)",
  "payment-intent-store.application-role.test.ts":
    "reads DATABASE_URL as its skip gate only; its connections come from requireTwoRoleConnections (see no-default.application-role.test.ts)",
  "credit-ledger-store.application-role.test.ts":
    "reads DATABASE_URL as its skip gate only; its connections come from requireTwoRoleConnections (see no-default.application-role.test.ts)",
  "daily-allowance-store.application-role.test.ts":
    "reads DATABASE_URL as its skip gate only; its connections come from requireTwoRoleConnections (see no-default.application-role.test.ts)",
  "qa-m18-w8b-on-conflict-do-nothing.application-role.test.ts":
    "reads DATABASE_URL as its skip gate only; its connections come from requireTwoRoleConnections (see no-default.application-role.test.ts)",
  "rls-isolation-property.application-role.test.ts":
    "reads DATABASE_URL as its skip gate only; its connections come from requireTwoRoleConnections (see no-default.application-role.test.ts)",
  "rls-on-conflict.application-role.test.ts":
    "reads DATABASE_URL as its skip gate only; its connections come from requireTwoRoleConnections (see no-default.application-role.test.ts)",
  "rls-organization-isolation.application-role.test.ts":
    "reads DATABASE_URL as its skip gate only; its connections come from requireTwoRoleConnections (see no-default.application-role.test.ts)",
  "delete-designs-for-tests.test.ts":
    "offline: sets and deletes the variables to exercise the guard, with the driver module replaced so no connection opens",
  "read-database-url.test.ts":
    "offline: sets and deletes the variables to read the two readers' refusals; the values name .invalid hosts and nothing connects",
  "test-database-url.test.ts":
    "offline: sets and deletes the variables to exercise the guard; it parses and refuses and nothing connects",
};

/**
 * Files that call the migration runner with no URL, an `undefined` one, or one read straight from the environment, so it
 * would take `MIGRATION_DATABASE_URL` past the test-URL guard. A live file must never; an offline one says why it may.
 */
const RUNS_MIGRATIONS_WITHOUT_A_GUARDED_URL: Readonly<Record<string, string>> =
  {
    "qa-8b-connection-leaks.adversarial.test.ts":
      "offline: calls runMigrations() after stubbing MIGRATION_DATABASE_URL to a value whose host ends in .invalid or that does not parse, to read the refusal for leaked markers",
  };

/** The only files allowed to call a connection opener while connecting nowhere. A new one needs a
 *  ruling, not just a table edit, so the set is pinned here as well as in the table. */
const EXPECTED_CONSTRUCTS_WITHOUT_CONNECTING: readonly string[] = [
  "migrate.already-applied.test.ts",
  "migrate.driver-failure.test.ts",
  "migration-connection-errors.test.ts",
  "qa-8b-connection-leaks.adversarial.test.ts",
  "qa-8b-query-through.adversarial.test.ts",
  "qa-8b-thrown-cause.adversarial.test.ts",
  "qa-m22-w2b-ledger-tables.adversarial.test.ts",
  "test-database-connection-errors.test.ts",
];

/** Every module `vitest.config.ts` lists in `setupFiles`, as written there. Vitest runs each before
 *  every test file, so one that connects would reach the database outside any file's lock. */
const EXPECTED_SETUP_FILES: readonly string[] = [];

describe("the live-suite census (T-J7)", () => {
  const tree = readTestTree(PACKAGE_DIRECTORY);
  const testFiles = discoverTestFiles(PACKAGE_DIRECTORY).filter(
    (name) => !OWN_FILES.has(name),
  );
  const databaseReaching = databaseReachingFiles(tree, testFiles);

  it("sweeps every file vitest's include resolves, nested directories too", () => {
    expect(testFiles.length).toBeGreaterThanOrEqual(MINIMUM_TEST_FILE_COUNT);
  });

  it("classifies exactly the database-reaching files the table lists — a new one must be added", () => {
    expect(databaseReaching).toEqual(
      Object.keys(EXPECTED_CLASSIFICATION).sort(),
    );
  });

  it("finds no connection in a file the table says connects nowhere", () => {
    const connectingNowhere = Object.entries(EXPECTED_CLASSIFICATION)
      .filter(
        ([, expected]) =>
          expected.gate === "none" &&
          expected.lock === "none" &&
          expected.constructsWithoutConnecting === undefined,
      )
      .map(([name]) => name);

    expect(connectingNowhere.length).toBeGreaterThan(0);
    expect(
      connectingNowhere.filter((name) => opensConnection(tree, name)),
    ).toEqual([]);
  });

  it("exempts exactly the pinned files that construct without connecting, each with a reason", () => {
    const exempt = Object.entries(EXPECTED_CLASSIFICATION).filter(
      ([, expected]) => expected.constructsWithoutConnecting !== undefined,
    );

    expect(exempt.map(([name]) => name).sort()).toEqual(
      [...EXPECTED_CONSTRUCTS_WITHOUT_CONNECTING].sort(),
    );
    expect(
      exempt.filter(
        ([, expected]) => expected.constructsWithoutConnecting?.trim() === "",
      ),
    ).toEqual([]);
  });

  it("finds an opener in every exempt file, and each is a file that connects nowhere", () => {
    const exempt = Object.entries(EXPECTED_CLASSIFICATION).filter(
      ([, expected]) => expected.constructsWithoutConnecting !== undefined,
    );

    expect(
      exempt
        .filter(
          ([name, expected]) =>
            !opensConnection(tree, name) ||
            expected.gate !== "none" ||
            expected.lock !== "none",
        )
        .map(([name]) => name),
    ).toEqual([]);
  });

  const everyTestAndSupportFile = [...tree.keys()].sort();

  it("gives every file its URL through the guard: the files that read one from the environment themselves, classified or not, are pinned with a reason", () => {
    expect(
      filesReadingAUrlWithoutTheGuard(tree, everyTestAndSupportFile),
    ).toEqual(Object.keys(READS_A_URL_WITHOUT_THE_GUARD).sort());
    expect(
      Object.entries(READS_A_URL_WITHOUT_THE_GUARD)
        .filter(([, reason]) => reason.trim() === "")
        .map(([name]) => name),
    ).toEqual([]);
  });

  it("runs the migration runner with a URL in every file but the pinned offline ones, which would otherwise read MIGRATION_DATABASE_URL past the guard", () => {
    expect(
      filesRunningMigrationsWithoutAUrl(tree, everyTestAndSupportFile),
    ).toEqual(Object.keys(RUNS_MIGRATIONS_WITHOUT_A_GUARDED_URL).sort());
    expect(
      Object.entries(RUNS_MIGRATIONS_WITHOUT_A_GUARDED_URL)
        .filter(([, reason]) => reason.trim() === "")
        .map(([name]) => name),
    ).toEqual([]);
  });

  it("runs no setup module the table does not list, and none that opens a connection", () => {
    const setupFiles = setupFilesOf(vitestConfig.test?.setupFiles);

    expect(setupFiles).toEqual(EXPECTED_SETUP_FILES);
    expect(setupFilesThatConnect(tree, setupFiles)).toEqual([]);
  });

  it("gates every test-database file through live-test-database.ts, and only the files the table names on DATABASE_URL", () => {
    const observed = Object.fromEntries(
      databaseReaching.map((name) => [name, gateOf(sourceOf(tree, name))]),
    );

    expect(observed).toEqual(expectedField("gate"));
  });

  it("gives each file its declared lock mode, first at module scope, and every destructive file exclusive", () => {
    const registrations = new Map(
      databaseReaching.map((name) => [
        name,
        lockRegistrationOf(sourceOf(tree, name)),
      ]),
    );
    const observedModes = Object.fromEntries(
      [...registrations].map(([name, registration]) => [
        name,
        registration.mode,
      ]),
    );

    expect(observedModes).toEqual(expectedField("lock"));
    expect(misplacedRegistrations(registrations)).toEqual([]);
    expect(destructiveFilesNotExclusive(tree, registrations)).toEqual([]);
  });
});

function expectedField<Field extends "gate" | "lock">(
  field: Field,
): Record<string, ExpectedClassification[Field]> {
  return Object.fromEntries(
    Object.entries(EXPECTED_CLASSIFICATION).map(([name, expected]) => [
      name,
      expected[field],
    ]),
  );
}
