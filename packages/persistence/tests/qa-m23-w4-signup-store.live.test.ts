import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonPublicSignUpStore } from "../src/neon-public-sign-up-store.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  insertOrganization,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: `pruneExpired` deletes every expired row of a table that is not organization-scoped, so no other file that
// writes it runs beside this one.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "NeonPublicSignUpStore, races (live test database, QA M23 W4)";
const CHECK_TIMEOUT_MS = 120_000;
const ORGANIZATION_MARKER = "m23qa-race-";
const COMPETITOR_SLEEP_SECONDS = 4;
/** The competitor still has most of its sleep left when it is seen, so a store call that waited on it took this long. */
const LEAST_WAIT_ON_THE_COMPETITOR_MS = 1_000;
const SECONDS_TO_SEE_THE_COMPETITOR = 20;
const POLL_INTERVAL_MS = 100;
const HOURS_PAST_EXPIRY = 25;
const RACING_NAMES = 6;
const ROUNDS = 3;

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * Adversarial QA of M23 W4 early (`NeonPublicSignUpStore`) on the real table, where a race has to be made on purpose.
 * `Promise.all` alone may never put two transactions on the same row at once, so the overlap here is built: the owner
 * opens a transaction that changes a row and then sleeps in `pg_sleep`, the test waits until that sleeping statement is
 * seen in `pg_stat_activity`, and only then does the store act. It runs over the owner credential and creates no role.
 * Every row is a random id and token hash of this run, removed by id after each test; the stand-in organizations are
 * removed by their marker.
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const ownerSql = () => neon(liveTestDatabaseUrl);
  const sentIds: string[] = [];
  const sentTokenHashes: string[] = [];

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    await removeMarkedOrganizations(liveTestDatabaseUrl, ORGANIZATION_MARKER);
  });

  afterEach(async () => {
    await ownerSql().query(
      "delete from organization_signups where id = any($1::text[]) or token_hash = any($2::text[])",
      [sentIds, sentTokenHashes],
    );
    sentIds.length = 0;
    sentTokenHashes.length = 0;
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(liveTestDatabaseUrl, ORGANIZATION_MARKER);
  });

  function newRow(slug: string): NewSignUp {
    const tag = randomBytes(8).toString("hex");
    const row: NewSignUp = {
      id: `qaRace${tag}`.padEnd(21, "0").slice(0, 21),
      tokenHash: randomBytes(32).toString("hex"),
      slug,
      displayName: `Qa race ${tag}`,
      email: `race-${tag}@example.test`,
      emailNormalForm: `race-${tag}@example.test`,
      locales: ["ro", "ru"],
      defaultLocale: "ro",
    };
    sentIds.push(row.id);
    sentTokenHashes.push(row.tokenHash);
    return row;
  }

  function freshSlug(base: string): string {
    return `${base}${randomBytes(6).toString("hex")}`;
  }

  async function unconsumedRowsOf(slug: string): Promise<string[]> {
    const rows = (await ownerSql().query(
      "select id from organization_signups where slug = $1::text and consumed_at is null and id = any($2::text[]) order by id",
      [slug, sentIds],
    )) as { id: string }[];
    return rows.map(({ id }) => id).sort();
  }

  async function allRowsOf(slug: string): Promise<string[]> {
    const rows = (await ownerSql().query(
      "select id from organization_signups where slug = $1::text and id = any($2::text[]) order by id",
      [slug, sentIds],
    )) as { id: string }[];
    return rows.map(({ id }) => id).sort();
  }

  /** Makes a row expired by moving its own time back, as the contract's world does (`created_at` moves with it). */
  async function expire(row: NewSignUp): Promise<void> {
    await ownerSql().query(
      `update organization_signups
       set created_at = created_at - ($2::int * interval '1 hour'), expires_at = expires_at - ($2::int * interval '1 hour')
       where id = $1::text and consumed_at is null`,
      [row.id, HOURS_PAST_EXPIRY],
    );
  }

  /**
   * Starts a transaction of the owner's that runs `statements` and then sleeps, and resolves when the sleeping statement
   * is seen from another connection: the transaction is open then, with its changes uncommitted. `finished` settles
   * when it commits or aborts (it never rejects: an abort is `"aborted"`).
   */
  async function openCompetingTransaction(
    statements: readonly { text: string; values: unknown[] }[],
    options: { readonly thenAbort: boolean },
  ): Promise<{
    finished: Promise<"committed" | "aborted">;
    hasSettled: () => boolean;
  }> {
    const marker = `pg_sleep(${String(COMPETITOR_SLEEP_SECONDS)}.${String(
      100_000 + Math.floor(Math.random() * 899_999),
    )})`;
    const finished = ownerSql()
      .transaction((transaction) => [
        ...statements.map(({ text, values }) =>
          transaction.query(text, values),
        ),
        transaction.query(`select 1 as slept from ${marker}`),
        ...(options.thenAbort ? [transaction.query("select 1 / 0")] : []),
      ])
      .then(() => "committed" as const)
      .catch(() => "aborted" as const);
    const progress = { hasSettled: false };
    void finished.then(() => {
      progress.hasSettled = true;
    });
    await untilSeen(marker, finished);
    return { finished, hasSettled: () => progress.hasSettled };
  }

  async function untilSeen(
    marker: string,
    finished: Promise<unknown>,
  ): Promise<void> {
    const progress = { hasFinished: false };
    void finished.then(() => {
      progress.hasFinished = true;
    });
    const deadline = Date.now() + SECONDS_TO_SEE_THE_COMPETITOR * 1_000;
    while (Date.now() < deadline) {
      if (progress.hasFinished) break;
      const [seen] = (await ownerSql().query(
        "select count(*)::int as seen from pg_stat_activity where state = 'active' and pid <> pg_backend_pid() and query like $1::text",
        [`%${marker}%`],
      )) as { seen: number }[];
      if ((seen?.seen ?? 0) > 0) return;
      await new Promise((resume) => setTimeout(resume, POLL_INTERVAL_MS));
    }
    throw new Error(
      `the competing transaction was not seen sleeping (${marker}): the race was not made, which says nothing of the store`,
    );
  }

  async function timed<Value>(
    call: Promise<Value>,
  ): Promise<{ value: Value; elapsedMs: number }> {
    const startedAt = Date.now();
    const value = await call;
    return { value, elapsedMs: Date.now() - startedAt };
  }

  const INSERT_AS_OWNER = `insert into organization_signups (id, token_hash, slug, display_name, email, email_normal_form, locales, default_locale, expires_at)
    values ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text[], $8::text, now() + interval '24 hours')`;

  function ownerInsert(row: NewSignUp): { text: string; values: unknown[] } {
    return {
      text: INSERT_AS_OWNER,
      values: [
        row.id,
        row.tokenHash,
        row.slug,
        row.displayName,
        row.email,
        row.emailNormalForm,
        [...row.locales],
        row.defaultLocale,
      ],
    };
  }

  it(
    "a hold that meets a competing hold still uncommitted waits, gets the unique violation, and is already-held for a name found held: one row, the rival's",
    async () => {
      const slug = freshSlug("qarival");
      const rival = newRow(slug);
      const mine = newRow(slug);
      const competing = await openCompetingTransaction([ownerInsert(rival)], {
        thenAbort: false,
      });

      const { value: outcome, elapsedMs } = await timed(
        new NeonPublicSignUpStore(liveTestDatabaseUrl).holdName(mine),
      );

      expect(await competing.finished).toBe("committed");
      expect(elapsedMs).toBeGreaterThanOrEqual(LEAST_WAIT_ON_THE_COMPETITOR_MS);
      expect(outcome).toBe("already-held");
      expect(await allRowsOf(slug)).toEqual([rival.id]);
      expect(
        await new NeonPublicSignUpStore(liveTestDatabaseUrl).isNameHeld(slug),
      ).toBe(true);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    "a hold that waits on a competing hold which then aborts is held, and stores its own row alone",
    async () => {
      const slug = freshSlug("qaabort");
      const rival = newRow(slug);
      const mine = newRow(slug);
      const competing = await openCompetingTransaction([ownerInsert(rival)], {
        thenAbort: true,
      });

      const { value: outcome, elapsedMs } = await timed(
        new NeonPublicSignUpStore(liveTestDatabaseUrl).holdName(mine),
      );

      expect(await competing.finished).toBe("aborted");
      expect(elapsedMs).toBeGreaterThanOrEqual(LEAST_WAIT_ON_THE_COMPETITOR_MS);
      expect(outcome).toBe("held");
      expect(await allRowsOf(slug)).toEqual([mine.id]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    "an expired row being consumed in a transaction still open is neither deleted by a takeover nor by a prune, and the takeover is held beside it",
    async () => {
      const slug = freshSlug("qaconsume");
      const organizationSlug = `${ORGANIZATION_MARKER}${randomBytes(5).toString("hex")}`;
      const organizationId = await insertOrganization(
        liveTestDatabaseUrl,
        organizationSlug,
      );
      const store = new NeonPublicSignUpStore(liveTestDatabaseUrl);
      const expired = newRow(slug);
      expect(await store.holdName(expired)).toBe("held");
      await expire(expired);
      const takeover = newRow(slug);
      const competing = await openCompetingTransaction(
        [
          {
            text: `update organization_signups
              set consumed_at = now(), organization_id = $2::bigint, email = null, email_normal_form = null
              where id = $1::text and consumed_at is null`,
            values: [expired.id, organizationId],
          },
        ],
        { thenAbort: false },
      );

      const [heldAfter, removedAfter] = await Promise.all([
        timed(
          new NeonPublicSignUpStore(liveTestDatabaseUrl).holdName(takeover),
        ),
        timed(new NeonPublicSignUpStore(liveTestDatabaseUrl).pruneExpired()),
      ]);
      const { value: held, elapsedMs: holdMs } = heldAfter;
      const { value: removed, elapsedMs: pruneMs } = removedAfter;

      expect(await competing.finished).toBe("committed");
      expect(holdMs).toBeGreaterThanOrEqual(LEAST_WAIT_ON_THE_COMPETITOR_MS);
      expect(pruneMs).toBeGreaterThanOrEqual(LEAST_WAIT_ON_THE_COMPETITOR_MS);
      expect(held).toBe("held");
      expect(Number.isInteger(removed) && removed >= 0).toBe(true);
      expect(await unconsumedRowsOf(slug)).toEqual([takeover.id]);
      expect(await allRowsOf(slug)).toEqual([expired.id, takeover.id].sort());
      const [consumed] = (await ownerSql().query(
        "select organization_id::text as organization_id, email is null as has_no_email from organization_signups where id = $1::text",
        [expired.id],
      )) as { organization_id: string; has_no_email: boolean }[];
      expect(consumed).toEqual({
        organization_id: String(organizationId),
        has_no_email: true,
      });
      expect(await store.isNameHeld(slug)).toBe(true);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    "a live row consumed in a transaction still open is not taken over: the hold finds it, and the name is already-held",
    async () => {
      const slug = freshSlug("qalive");
      const organizationId = await insertOrganization(
        liveTestDatabaseUrl,
        `${ORGANIZATION_MARKER}${randomBytes(5).toString("hex")}`,
      );
      const store = new NeonPublicSignUpStore(liveTestDatabaseUrl);
      const live = newRow(slug);
      expect(await store.holdName(live)).toBe("held");
      const late = newRow(slug);
      const competing = await openCompetingTransaction(
        [
          {
            text: `update organization_signups
              set consumed_at = now(), organization_id = $2::bigint, email = null, email_normal_form = null
              where id = $1::text and consumed_at is null`,
            values: [live.id, organizationId],
          },
        ],
        { thenAbort: false },
      );

      const outcome = await store.holdName(late);
      const wasCompetitorStillOpen = !competing.hasSettled();

      expect(await competing.finished).toBe("committed");
      expect(wasCompetitorStillOpen).toBe(true);
      expect(outcome).toBe("already-held");
      expect(await allRowsOf(slug)).toEqual([live.id]);
      expect(await store.isNameHeld(slug)).toBe(false);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    "holds and prunes sent together over expired names leave exactly one unconsumed row of each name, one held and one already-held, and no error",
    async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const slugs = Array.from({ length: RACING_NAMES }, () =>
          freshSlug("qastorm"),
        );
        const expired = slugs.map((slug) => newRow(slug));
        for (const row of expired) {
          expect(
            await new NeonPublicSignUpStore(liveTestDatabaseUrl).holdName(row),
          ).toBe("held");
          await expire(row);
        }
        const contenders = slugs.map(
          (slug) => [newRow(slug), newRow(slug)] as const,
        );

        const settled = await Promise.allSettled([
          ...slugs.flatMap((_slug, index) =>
            (contenders[index] ?? []).map((row) =>
              new NeonPublicSignUpStore(liveTestDatabaseUrl).holdName(row),
            ),
          ),
          new NeonPublicSignUpStore(liveTestDatabaseUrl).pruneExpired(),
          new NeonPublicSignUpStore(liveTestDatabaseUrl).pruneExpired(),
        ]);

        expect(
          settled.filter(({ status }) => status === "rejected"),
          `round ${String(round)}`,
        ).toEqual([]);
        const outcomes = settled
          .slice(0, RACING_NAMES * 2)
          .map((result) => (result.status === "fulfilled" ? result.value : ""));
        for (const [index, slug] of slugs.entries()) {
          const pair = [outcomes[index * 2], outcomes[index * 2 + 1]].sort();
          expect(pair, slug).toEqual(["already-held", "held"]);
          expect(await unconsumedRowsOf(slug), slug).toHaveLength(1);
        }
      }
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    "prunes sent together beside name checks never remove a live row, and every live name stays held",
    async () => {
      const store = new NeonPublicSignUpStore(liveTestDatabaseUrl);
      const slugs = Array.from({ length: RACING_NAMES }, () =>
        freshSlug("qakeep"),
      );
      for (const slug of slugs) {
        expect(await store.holdName(newRow(slug))).toBe("held");
      }

      const answers = await Promise.all([
        ...Array.from({ length: 8 }, () =>
          new NeonPublicSignUpStore(liveTestDatabaseUrl).pruneExpired(),
        ),
        ...slugs.map((slug) =>
          new NeonPublicSignUpStore(liveTestDatabaseUrl).isNameHeld(slug),
        ),
      ]);

      expect(answers.slice(8)).toEqual(slugs.map(() => true));
      for (const slug of slugs) {
        expect(await unconsumedRowsOf(slug), slug).toHaveLength(1);
      }
    },
    CHECK_TIMEOUT_MS,
  );
});
