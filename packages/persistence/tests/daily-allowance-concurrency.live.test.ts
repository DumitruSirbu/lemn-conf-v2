import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonDailyAllowanceStore } from "../src/neon-daily-allowance-store.js";
import type { AllowanceSpend } from "../src/daily-allowance-store.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  lemnariaEntitlementRowCounts,
  newTestAccountId,
  plantAllowanceUsage,
  removeEntitlementTestOrganizations,
} from "./support/entitlement-test-rows.js";
import type { EntitlementRowCounts } from "./support/entitlement-test-rows.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { createTestOrganizations } from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file spends rows only for the two organizations it creates, asserts no whole-table figure and needs the
// schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "the daily allowance's judge-and-count upsert under concurrent spends (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * M21 W3 (criterion W3-5): what the parent plan's section 6.5 inferred, that one upsert both judges and counts, so that
 * N concurrent spends of one account's day admit exactly the figure. Every call is its own store over its own
 * executor, so each is a separate HTTP transaction. The oracle is the stored `used`, read by the owner, never an
 * answer alone. The control runs the same race against an upsert without the guard, which must overshoot: it shows the
 * oracle can see the failure the guard prevents. The rows are the two test organizations' own, removed with them
 * (ADR 0151).
 */
const SLUG_MARKER = "m21-allowance-race-live-";
const SETUP_TIMEOUT_MS = 120_000;
const TEST_TIMEOUT_MS = 90_000;
const DAY = "2001-07-08";

/** Figure, and how many spends race for it: twice the figure, and more than twice. */
const RACES_FROM_NO_ROW = [
  [1, 2],
  [3, 6],
  [3, 9],
] as const;
/** Figure, and the use already stored: one below the figure. */
const RACES_FROM_ONE_BELOW = [
  [2, 1],
  [3, 2],
] as const;
const SPENDS_RACING_FOR_THE_LAST = 4;
/** The overlap control races this many counters, each of this many calls, before it gives up. */
const OVERLAP_ROUNDS = 5;
const OVERLAP_CALLS = 8;

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  let lemnariaBefore: EntitlementRowCounts;
  const owner = () => neon(liveTestDatabaseUrl);

  const freshStoreOf = (organization: keyof TestOrganizationPair) =>
    new NeonDailyAllowanceStore(
      openScopedExecutor(organizations[organization], liveTestDatabaseUrl),
    );

  function raceSpends(
    organization: keyof TestOrganizationPair,
    accountId: string,
    figure: number,
    attempts: number,
  ): Promise<AllowanceSpend[]> {
    return Promise.all(
      Array.from({ length: attempts }, () =>
        freshStoreOf(organization).spendOne({ accountId, day: DAY, figure }),
      ),
    );
  }

  /** The owner's reading of organization a's stored use of the account's day: no entry for no row, else one. */
  async function storedUses(accountId: string): Promise<number[]> {
    const rows = (await owner().query(
      `select used from daily_allowance_usage where account_id = $1 and day = $2::date and organization_id = $3::bigint`,
      [accountId, DAY, organizations.a],
    )) as { used: number }[];
    return rows.map((row) => row.used);
  }

  function spentCounts(answers: readonly AllowanceSpend[]): number[] {
    return answers
      .flatMap((answer) => (answer.kind === "spent" ? [answer.usedToday] : []))
      .sort((first, second) => first - second);
  }

  function oneToN(n: number): number[] {
    return Array.from({ length: n }, (_unused, index) => index + 1);
  }

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
    lemnariaBefore = await lemnariaEntitlementRowCounts(liveTestDatabaseUrl);
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await removeEntitlementTestOrganizations(liveTestDatabaseUrl, SLUG_MARKER);
  }, SETUP_TIMEOUT_MS);

  it.each(RACES_FROM_NO_ROW)(
    "admits exactly the figure %i of %i concurrent spends from no row, counting 1 to the figure, and stores the figure",
    async (figure, attempts) => {
      const accountId = newTestAccountId();

      const answers = await raceSpends("a", accountId, figure, attempts);

      expect(spentCounts(answers)).toEqual(oneToN(figure));
      expect(
        answers.filter((answer) => answer.kind === "refused"),
      ).toHaveLength(attempts - figure);
      expect(await storedUses(accountId)).toEqual([figure]);
    },
    TEST_TIMEOUT_MS,
  );

  it.each(RACES_FROM_NO_ROW)(
    "leaves another account of the organization and the same account of the other organization at 0 after a race at figure %i",
    async (figure, attempts) => {
      const accountId = newTestAccountId();

      await raceSpends("a", accountId, figure, attempts);

      expect(
        await freshStoreOf("a").usedOn({
          accountId: newTestAccountId(),
          day: DAY,
        }),
      ).toBe(0);
      expect(await freshStoreOf("b").usedOn({ accountId, day: DAY })).toBe(0);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "admits none of two concurrent spends at figure 0 and writes no row",
    async () => {
      const accountId = newTestAccountId();

      const answers = await raceSpends("a", accountId, 0, 2);

      expect(answers).toEqual([{ kind: "refused" }, { kind: "refused" }]);
      expect(await storedUses(accountId)).toEqual([]);
    },
    TEST_TIMEOUT_MS,
  );

  it.each(RACES_FROM_ONE_BELOW)(
    "admits exactly one of the concurrent spends from a row at figure %i minus 1, which is stored as the figure",
    async (figure, alreadyUsed) => {
      const accountId = newTestAccountId();
      await plantAllowanceUsage(liveTestDatabaseUrl, {
        organizationId: organizations.a,
        accountId,
        day: DAY,
        used: alreadyUsed,
      });

      const answers = await raceSpends(
        "a",
        accountId,
        figure,
        SPENDS_RACING_FOR_THE_LAST,
      );

      expect(answers.filter((answer) => answer.kind === "spent")).toEqual([
        { kind: "spent", usedToday: figure },
      ]);
      expect(await storedUses(accountId)).toEqual([figure]);
    },
    TEST_TIMEOUT_MS,
  );

  /** A counter that reads, then writes what it read plus one, in two requests: it loses an update when two overlap. */
  async function readThenWrite(accountId: string): Promise<void> {
    const [row] = (await owner().query(
      `select used from daily_allowance_usage where organization_id = $1::bigint and account_id = $2 and day = $3::date`,
      [organizations.a, accountId, DAY],
    )) as { used: number }[];
    await owner().query(
      `insert into daily_allowance_usage as allowance (account_id, day, used, organization_id)
       values ($1, $2::date, $3::int, $4::bigint)
       on conflict (organization_id, account_id, day) do update set used = excluded.used`,
      [accountId, DAY, (row?.used ?? 0) + 1, organizations.a],
    );
  }

  it(
    "control: concurrent calls from this file interleave at the database, since a read-then-write counter loses an update when raced (up to 5 rounds); it does not show that any one spend of a race overlapped another",
    async () => {
      const storedAfterEachRound: number[] = [];

      for (let round = 0; round < OVERLAP_ROUNDS; round += 1) {
        const accountId = newTestAccountId();
        await Promise.all(
          Array.from({ length: OVERLAP_CALLS }, () => readThenWrite(accountId)),
        );
        const [stored] = await storedUses(accountId);
        storedAfterEachRound.push(stored ?? 0);
        if ((stored ?? 0) < OVERLAP_CALLS) break;
      }

      expect(
        storedAfterEachRound.some((stored) => stored < OVERLAP_CALLS),
        `no round lost an update: stored ${storedAfterEachRound.join(", ")} of ${String(OVERLAP_CALLS)}`,
      ).toBe(true);
    },
    TEST_TIMEOUT_MS * OVERLAP_ROUNDS,
  );

  it(
    "control: the same race against an upsert without the guard counts past the figure, so the stored use is the oracle that sees it",
    async () => {
      const accountId = newTestAccountId();
      const attempts = 6;

      await Promise.all(
        Array.from({ length: attempts }, () =>
          owner().query(
            `insert into daily_allowance_usage as allowance (account_id, day, used, organization_id)
             values ($1, $2::date, 1, $3::bigint)
             on conflict (organization_id, account_id, day) do update set used = allowance.used + 1`,
            [accountId, DAY, organizations.a],
          ),
        ),
      );

      expect(await storedUses(accountId)).toEqual([attempts]);
    },
    TEST_TIMEOUT_MS,
  );

  it("left Lemnaria's and the platform's rows in both tables as it found them", async () => {
    expect(await lemnariaEntitlementRowCounts(liveTestDatabaseUrl)).toEqual(
      lemnariaBefore,
    );
  });
});
