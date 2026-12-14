import {
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import { randomBytes } from "node:crypto";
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
import { NeonKitchenChangeStore } from "../src/neon-kitchen-change-store.js";
import { runMigrations } from "../src/migrate.js";
import { EVERY } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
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

// Shared: this file writes only designs, requests, rounds and entries under ids it mints for organizations it creates, asserts no whole-table figure and needs the schema intact. The one day key both organizations claim is shared safely since 0052 keyed a round by its organization, which is why `neon-kitchen-change-store.live.test.ts` is exclusive and this file is not.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "the staff-change digest's job over the job executor, two manufacturers (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * M18 W8a S5, the digest's Neon arm that W7 deferred to the contract (W7 plan 9.2; W8a-23). Each manufacturer's job is the
 * digest's own sequence of store calls (claim the day, list the eligible kitchens, record the entries) over a
 * `NeonKitchenChangeStore` built on `openJobScopedExecutor`, so the first statements of every transaction are the guard and
 * the `current_setting('app.org_id')` echo of ADR 0197 decision 11. Two test manufacturers (ids from 3, never organization 2)
 * hold different numbers of eligible kitchens and both claim **the same `day_key`**: before `0052` the second claim failed
 * on the still-global key, and here each one succeeds. For each organization and each table the job touched, the job's count
 * is compared with the owner's count of that organization's rows, read inside a transaction that sets that organization's
 * context, and asserted greater than 0 first.
 *
 * **What this does not run:** `runStaffChangeDigestForEveryManufacturer`, the cron route and its 503 verdict. They are
 * `apps/web` code, which persistence cannot import, and `apps/web` has no live harness. The run's isolation and its failure
 * answer are pinned on a fake wire by `qa-m18-w7-digest-job-wire.test.ts` ("answers 503 naming the organization whose echo
 * ... and finishes the other") and `run-staff-change-digest-for-manufacturers.test.ts`. What is shown here, against the real
 * database, is the layer under that verdict: one organization's job context refused makes its transaction raise in Postgres
 * and write nothing after the guard, while the other organization's job finishes and equals its owner counts.
 *
 * The directory handed to the jobs is a fake listing the test pair only (W5 D-3): no `NeonOrganizationDirectory` is
 * constructed here, which a test below checks in this file's text. `afterAll` removes the rows and the organizations of this
 * file's markers and nothing else (ADR 0151).
 */
const SLUG_MARKER = "w8a-digest-job-counts-live-";
const FAILURE_MARKER = "w8a-digest-job-failure-live-";
const DAY_KEY = "2026-12-14";
const KITCHENS_OF_FIRST = 3;
const KITCHENS_OF_SECOND = 2;
const DESIGN_REVISION = "2";
const SUBMISSION_REVISION = "1";
const SENT_DAYS_AGO = "1 day";
const REFERENCE_RANDOM_BYTES = 6;
const PAYLOAD_DIGEST_BYTES = 32;
const REQUEST_PHONE = "+37360777555";

type Which = keyof TestOrganizationPair;
type DigestTable =
  | "designs"
  | "staff_change_digest_rounds"
  | "staff_change_digest_entries";

const DIGEST_TABLES: readonly DigestTable[] = [
  "designs",
  "staff_change_digest_rounds",
  "staff_change_digest_entries",
];

/** What one organization's job did, as the figures to compare with the owner's counts. */
interface DigestJobCounts {
  readonly claimKind: "claimed" | "already-claimed";
  readonly claimedRounds: number;
  readonly eligibleKitchens: number;
  readonly recordedEntries: number;
}

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const sql = () => neon(liveTestDatabaseUrl);
  let organizations: TestOrganizationPair;
  const jobResults = {} as Record<Which, DigestJobCounts>;
  let numberOfFailureWorlds = 0;

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await plantWorld(SLUG_MARKER);
    const settled = await Promise.all([
      runDigestJob(jobStoreOf(organizations, "a")),
      runDigestJob(jobStoreOf(organizations, "b")),
    ]);
    jobResults.a = settled[0];
    jobResults.b = settled[1];
  });

  afterAll(async () => {
    for (const marker of [SLUG_MARKER, FAILURE_MARKER]) {
      await removeMarkedOrganizations(liveTestDatabaseUrl, marker, [
        "contact_submissions",
        "designs",
      ]);
    }
  });

  function jobStoreOf(
    pair: TestOrganizationPair,
    which: Which,
  ): NeonKitchenChangeStore {
    return new NeonKitchenChangeStore(
      openJobScopedExecutor(pair[which], liveTestDatabaseUrl),
    );
  }

  /** A job executor whose driver stops sending the organization's context after `healthyTransactions` transactions. */
  function storeLosingContext(
    organization: OrganizationId,
    healthyTransactions: number,
  ): NeonKitchenChangeStore {
    const query = sql();
    let sent = 0;
    const driver: ScopedDriver<NeonStatement> = {
      sql: (strings, ...values) => query(strings, ...values),
      transaction: (statements, mode) => {
        sent += 1;
        const isLost = sent > healthyTransactions;
        return query.transaction(
          isLost ? [query`select 1`, ...statements.slice(1)] : statements,
          mode,
        );
      },
    };
    return new NeonKitchenChangeStore(
      new ScopedExecutor(organization, withContextEcho(organization, driver)),
    );
  }

  /** The digest's own sequence of calls for one organization, with the counts of what it did. */
  async function runDigestJob(
    store: NeonKitchenChangeStore,
  ): Promise<DigestJobCounts> {
    const claim = await store.claimDigestDay(DAY_KEY);
    if (claim.kind === "already-claimed") {
      return {
        claimKind: claim.kind,
        claimedRounds: 0,
        eligibleKitchens: 0,
        recordedEntries: 0,
      };
    }
    const eligible = await store.listDigestEligible(new Date());
    await store.recordDigested(
      claim.roundId,
      eligible.map(({ designId, revision }) => ({ designId, revision })),
    );
    return {
      claimKind: claim.kind,
      claimedRounds: 1,
      eligibleKitchens: eligible.length,
      recordedEntries: eligible.length,
    };
  }

  async function plantWorld(marker: string): Promise<TestOrganizationPair> {
    const pair = await createTestOrganizations(liveTestDatabaseUrl, marker);
    await plantEligibleKitchens(pair.a, KITCHENS_OF_FIRST);
    await plantEligibleKitchens(pair.b, KITCHENS_OF_SECOND);
    return pair;
  }

  /**
   * A kitchen is listed when its revision differs from the effective seen revision, which with no seen mark is the
   * revision of its latest request. A request at revision 1 under a design at revision 2 is therefore a kitchen changed
   * after it was sent, named by the request's reference.
   */
  async function plantEligibleKitchens(
    organization: OrganizationId,
    count: number,
  ): Promise<void> {
    for (let index = 0; index < count; index += 1) {
      const designId = nanoid();
      await sql()`
        insert into designs (id, schema_version, document, name, sent_at, updated_at, revision, organization_id)
        values (${designId}, ${CURRENT_SCHEMA_VERSION}, ${JSON.stringify(KITCHEN_L_DESIGN)}::jsonb, 'W8a digest kitchen',
          now() - ${SENT_DAYS_AGO}::interval, now() - ${SENT_DAYS_AGO}::interval, ${DESIGN_REVISION}::bigint,
          ${organization}::bigint)
      `;
      await plantRequestFor(organization, designId);
    }
  }

  async function plantRequestFor(
    organization: OrganizationId,
    designId: string,
  ): Promise<void> {
    const reference = `W8A-${randomBytes(REFERENCE_RANDOM_BYTES).toString("hex").toUpperCase()}`;
    await sql()`
      insert into contact_submissions (client_request_id, reference, design_id, design_revision, payload_digest,
        name, phone, phone_normal_form, locality, channel, consent_text_version, locale, design_document, priced,
        organization_id)
      values (${nanoid()}, ${reference}, ${designId}, ${SUBMISSION_REVISION}::bigint,
        ${randomBytes(PAYLOAD_DIGEST_BYTES).toString("hex")}, 'W8a request name', ${REQUEST_PHONE}, ${REQUEST_PHONE},
        'Chisinau', 'phone', '1', 'ro', '{}'::jsonb, '{}'::jsonb, ${organization}::bigint)
    `;
  }

  /** The owner's count of an organization's rows, read inside a transaction that sets that organization's context. */
  async function ownerCountOf(
    organization: OrganizationId,
    table: DigestTable,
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

  /**
   * The comparison of W7-2, table by table: each owner count is asserted greater than 0, and the tables whose count
   * the job did not report equal to it are returned, so a sabotaged result can be shown to name the table.
   */
  async function tablesDifferingFromOwner(
    organization: OrganizationId,
    counts: DigestJobCounts,
  ): Promise<DigestTable[]> {
    const jobCountOf: Record<DigestTable, number> = {
      designs: counts.eligibleKitchens,
      staff_change_digest_rounds: counts.claimedRounds,
      staff_change_digest_entries: counts.recordedEntries,
    };
    const differing: DigestTable[] = [];
    for (const table of DIGEST_TABLES) {
      const owner = await ownerCountOf(organization, table);
      expect(owner).toBeGreaterThan(0);
      if (owner !== jobCountOf[table]) differing.push(table);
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
        organizationOf(pair.a, "digest-job-a"),
        organizationOf(pair.b, "digest-job-b"),
      ],
      domains: [],
    });
  }

  it("plants a different, non-zero number of eligible kitchens for each manufacturer, which the owner reads back in its own context", async () => {
    expect(await ownerCountOf(organizations.a, "designs")).toBe(
      KITCHENS_OF_FIRST,
    );
    expect(await ownerCountOf(organizations.b, "designs")).toBe(
      KITCHENS_OF_SECOND,
    );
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
    const construction = /new NeonOrganizationDirectory\(/;

    expect(text).not.toMatch(construction);
  });

  describe("two manufacturers claim the same day_key", () => {
    it.each(["a", "b"] as const)(
      "answers claimed for manufacturer %s, which failed for the second one before 0052",
      (which) => {
        expect(jobResults[which].claimKind).toBe("claimed");
      },
    );

    it.each(["a", "b"] as const)(
      "leaves manufacturer %s exactly one round for the day, which the owner reads in its context",
      async (which) => {
        expect(
          await ownerCountOf(
            organizations[which],
            "staff_change_digest_rounds",
          ),
        ).toBe(1);
      },
    );

    it("answers already-claimed to a manufacturer's own second claim of the day, whoever else claimed it", async () => {
      const second = await jobStoreOf(organizations, "a").claimDigestDay(
        DAY_KEY,
      );

      expect(second.kind).toBe("already-claimed");
      expect(
        await ownerCountOf(organizations.a, "staff_change_digest_rounds"),
      ).toBe(1);
    });
  });

  describe("each manufacturer's job counts, table by table, equal the owner's counts", () => {
    it.each(["a", "b"] as const)(
      "reports for manufacturer %s the eligible kitchens it planted, the one round it claimed and the entries it recorded",
      (which) => {
        const planted = which === "a" ? KITCHENS_OF_FIRST : KITCHENS_OF_SECOND;

        expect(jobResults[which]).toEqual({
          claimKind: "claimed",
          claimedRounds: 1,
          eligibleKitchens: planted,
          recordedEntries: planted,
        });
      },
    );

    it.each(["a", "b"] as const)(
      "matches the owner's non-zero count of designs, rounds and entries of manufacturer %s",
      async (which) => {
        expect(
          await tablesDifferingFromOwner(
            organizations[which],
            jobResults[which],
          ),
        ).toEqual([]);
      },
    );

    it("keeps each round's sent_count at the entries the owner reads under it", async () => {
      for (const which of ["a", "b"] as const) {
        const [row] = (await sql()`
          select sent_count::int as sent_count from staff_change_digest_rounds
          where organization_id = ${organizations[which]}::bigint and day_key = ${DAY_KEY}
        `) as { sent_count: number }[];

        expect(row?.sent_count).toBe(jobResults[which].recordedEntries);
      }
    });
  });

  describe("the comparison turns red for a job that is wrong", () => {
    it("reports the other manufacturer's figures: a store wired to the wrong organization", async () => {
      expect(
        await tablesDifferingFromOwner(organizations.a, jobResults.b),
      ).toEqual(["designs", "staff_change_digest_entries"]);
    });

    it("drops the last recorded entry, and names the entries table alone", async () => {
      const dropsOne = {
        ...jobResults.a,
        recordedEntries: jobResults.a.recordedEntries - 1,
      };

      expect(await tablesDifferingFromOwner(organizations.a, dropsOne)).toEqual(
        ["staff_change_digest_entries"],
      );
    });

    it("records twice and lists nothing, so the total stays right and two tables are named", async () => {
      const total = jobResults.a.eligibleKitchens;
      const skewed = {
        ...jobResults.a,
        eligibleKitchens: 0,
        recordedEntries: total * 2,
      };

      expect(await tablesDifferingFromOwner(organizations.a, skewed)).toEqual([
        "designs",
        "staff_change_digest_entries",
      ]);
    });
  });

  describe("one manufacturer's job context refused, the other's work is done", () => {
    const refusals = [
      ["its claim", 0, 0, 0],
      ["its record, after its claim and its listing", 2, 1, 0],
    ] as const;

    it.each(refusals)(
      "refuses the job context at %s: nothing it wrote after the guard, and the other manufacturer finished",
      async (_step, healthyTransactions, roundsOfFirst, entriesOfFirst) => {
        numberOfFailureWorlds += 1;
        const pair = await plantWorld(
          `${FAILURE_MARKER}${String(numberOfFailureWorlds)}-`,
        );
        const listed = await directoryOf(pair).listOrganizations({
          kinds: ["manufacturer"],
          statuses: EVERY,
        });
        const storeOf = (id: OrganizationId) =>
          id === pair.a
            ? storeLosingContext(id, healthyTransactions)
            : new NeonKitchenChangeStore(
                openJobScopedExecutor(id, liveTestDatabaseUrl),
              );

        const answers = await Promise.allSettled(
          listed.map(({ id }) => runDigestJob(storeOf(id))),
        );

        const answerOf = (id: OrganizationId) =>
          answers[listed.findIndex((organization) => organization.id === id)];
        const first = answerOf(pair.a);
        const second = answerOf(pair.b);
        expect(first?.status).toBe("rejected");
        expect(
          first?.status === "rejected"
            ? jobFailureCauseOf(first.reason)
            : undefined,
        ).toBe("context-mismatch");
        expect(second?.status).toBe("fulfilled");
        expect(await ownerCountOf(pair.a, "staff_change_digest_rounds")).toBe(
          roundsOfFirst,
        );
        expect(await ownerCountOf(pair.a, "staff_change_digest_entries")).toBe(
          entriesOfFirst,
        );
        if (second?.status !== "fulfilled") {
          throw new Error(
            `the second manufacturer's job is ${second?.status ?? "missing"}, not fulfilled`,
          );
        }
        expect(await tablesDifferingFromOwner(pair.b, second.value)).toEqual(
          [],
        );
        expect(second.value.eligibleKitchens).toBe(KITCHENS_OF_SECOND);
      },
    );
  });
});
