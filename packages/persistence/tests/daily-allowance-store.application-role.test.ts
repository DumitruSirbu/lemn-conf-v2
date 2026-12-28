// Against the application database, as the application role, once M21's two grants are applied (M21 W3, criteria W3-5's
// role upsert and W3-7's row security): the allowance's spend, read and prune and the pass's read, as `app_m18` holding
// only `SELECT`, `DELETE`, column `INSERT` and `UPDATE (used)` on the usage table and `SELECT` on the pass table, under
// forced row security. Each isolation claim has a control. A read or write that names no organization is sent in one
// organization's context and must see or change only that organization's rows, and the owner, which bypasses row
// security, reads the same rows and sees both: a policy that went missing turns the first red, and an empty plant turns
// the second red. Plants go in as the owner through `requireTwoRoleConnections(…).ownerUrl`.
import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { openJobScopedExecutor } from "../src/job-scoped-executor.js";
import { spendOneStatement } from "../src/daily-allowance-statements.js";
import { NeonDailyAllowanceStore } from "../src/neon-daily-allowance-store.js";
import { NeonPremiumPassStore } from "../src/neon-premium-pass-store.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  INSUFFICIENT_PRIVILEGE,
  ROW_SECURITY_MESSAGE,
  refusalUnderContext,
  rowsUnderContext,
} from "./support/application-role-transactions.js";
import type { OrganizationContext } from "./support/application-role-transactions.js";
import {
  lemnariaEntitlementRowCounts,
  newTestAccountId,
  plantAllowanceUsage,
  removeEntitlementTestOrganizations,
  requireCount,
} from "./support/entitlement-test-rows.js";
import type { EntitlementRowCounts } from "./support/entitlement-test-rows.js";
import { plantPremiumPass } from "./support/plant-premium-pass.js";
import { recordingScopeOf } from "./support/captured-scope.js";
import { createTestOrganizations } from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { requireTwoRoleConnections } from "./support/two-role-connections.js";
import type { TwoRoleConnections } from "./support/two-role-connections.js";

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);
if (!hasLiveDatabase) {
  console.warn(
    "[live-suite skipped] the daily allowance and the premium pass as the application role under row security (M21 W3): " +
      "DATABASE_URL, which this file needs to be the application role's connection, is not set. Nothing here was asserted.",
  );
}

const LABEL = "daily-allowance-store";
const SLUG_MARKER = "m21-allowance-role-";
const SETUP_TIMEOUT_MS = 120_000;
const TEST_TIMEOUT_MS = 60_000;
const DAY = "2001-09-01";
const OLD_DAY = "2001-08-01";
const CUTOFF = "2001-08-15";
const PASS_INSTANT = new Date("2031-05-17T08:09:10.123Z");
const RIVAL_PASS_INSTANT = new Date("2032-01-02T03:04:05.678Z");
/** `refusalUnderContext` ends every transaction in a division by zero, so an accepted statement reports this code. */
const ACCEPTED_AND_ROLLED_BACK = "22012";
const CHECK_VIOLATION = "23514";

describe.skipIf(!hasLiveDatabase)(
  "the daily allowance and the premium pass as the application role under row security (application database)",
  () => {
    let connections: TwoRoleConnections;
    let organizations: TestOrganizationPair;
    let lemnariaBefore: EntitlementRowCounts;
    /** Set as soon as the role pair is shown, so `afterAll` has something to clean with even if `beforeAll` fails later. */
    let ownerUrlToClean: string | undefined;

    const ownerSql = () => neon(connections.ownerUrl);
    const contextOf = (organization: keyof TestOrganizationPair) =>
      String(organizations[organization]);

    const allowanceStoreOf = (organization: keyof TestOrganizationPair) =>
      new NeonDailyAllowanceStore(
        openScopedExecutor(
          organizations[organization],
          connections.applicationUrl,
        ),
      );

    const pruneStoreOf = (organization: keyof TestOrganizationPair) =>
      new NeonDailyAllowanceStore(
        openJobScopedExecutor(
          organizations[organization],
          connections.applicationUrl,
        ),
      );

    const passStoreOf = (organization: keyof TestOrganizationPair) =>
      new NeonPremiumPassStore(
        openScopedExecutor(
          organizations[organization],
          connections.applicationUrl,
        ),
      );

    /** One statement as the role, in `context`; it is rolled back whether or not it was accepted. */
    function probe(context: OrganizationContext, statement: string) {
      return refusalUnderContext(
        connections.applicationUrl,
        context,
        statement,
      );
    }

    /** A statement's rows as the role, in `context`; a write in it is committed. */
    function rowsAsRole(context: OrganizationContext, statement: string) {
      return rowsUnderContext(connections.applicationUrl, context, statement);
    }

    async function plantUsage(
      organization: keyof TestOrganizationPair,
      accountId: string,
      day: string,
      used: number,
    ): Promise<void> {
      await plantAllowanceUsage(connections.ownerUrl, {
        organizationId: organizations[organization],
        accountId,
        day,
        used,
      });
    }

    /** What the owner reads of an account's day in both organizations, which bypasses row security. */
    async function ownerUsesOf(accountId: string, day: string) {
      return (await ownerSql().query(
        `select organization_id::int as organization_id, used from daily_allowance_usage
         where account_id = $1 and day = $2::date order by organization_id`,
        [accountId, day],
      )) as { organization_id: number; used: number }[];
    }

    /** `spendOneStatement` as the store builds it for organization a, with each value written into the text. */
    async function spendStatementAsText(accountId: string): Promise<string> {
      const scope = await recordingScopeOf(organizations.a);
      const { numberedText, values } = spendOneStatement(scope, {
        accountId,
        day: DAY,
        figure: 3,
      });
      return numberedText.replace(/\$(\d+)/g, (_match, position: string) => {
        const value = values[Number(position) - 1];
        return typeof value === "number" ? String(value) : `'${String(value)}'`;
      });
    }

    async function ownerRowsBefore(
      organization: keyof TestOrganizationPair,
      cutoff: string,
    ): Promise<number> {
      const [row] = (await ownerSql().query(
        `select count(*)::int as n from daily_allowance_usage where organization_id = $1::bigint and day < $2::date`,
        [organizations[organization], cutoff],
      )) as { n: number }[];
      return requireCount(row?.n, "the organization's rows before the cutoff");
    }

    beforeAll(async () => {
      connections = await requireTwoRoleConnections(LABEL);
      ownerUrlToClean = connections.ownerUrl;
      organizations = await createTestOrganizations(
        connections.ownerUrl,
        SLUG_MARKER,
      );
      lemnariaBefore = await lemnariaEntitlementRowCounts(connections.ownerUrl);
    }, SETUP_TIMEOUT_MS);

    afterAll(async () => {
      if (ownerUrlToClean === undefined) return;
      await removeEntitlementTestOrganizations(ownerUrlToClean, SLUG_MARKER);
    }, SETUP_TIMEOUT_MS);

    describe("the allowance store as the role", () => {
      it(
        "spends through the insert arm and the do-update arm, which needs UPDATE (used), and counts as numbers",
        async () => {
          const store = allowanceStoreOf("a");
          const accountId = newTestAccountId();
          const request = { accountId, day: DAY, figure: 3 };

          const answers = [
            await store.spendOne(request),
            await store.spendOne(request),
            await store.spendOne(request),
            await store.spendOne(request),
          ];
          const used = await store.usedOn({ accountId, day: DAY });

          expect(answers).toEqual([
            { kind: "spent", usedToday: 1 },
            { kind: "spent", usedToday: 2 },
            { kind: "spent", usedToday: 3 },
            { kind: "refused" },
          ]);
          expect(typeof used).toBe("number");
          expect(used).toBe(3);
          expect(await ownerUsesOf(accountId, DAY)).toEqual([
            { organization_id: organizations.a, used: 3 },
          ]);
          expect(
            await allowanceStoreOf("a").usedOn({
              accountId: newTestAccountId(),
              day: DAY,
            }),
          ).toBe(0);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "counts the organization's own first spend of a day another organization has already spent, and leaves that organization's row as it was",
        async () => {
          const accountId = newTestAccountId();
          await plantUsage("b", accountId, DAY, 2);

          const answer = await allowanceStoreOf("a").spendOne({
            accountId,
            day: DAY,
            figure: 2,
          });

          expect(answer).toEqual({ kind: "spent", usedToday: 1 });
          expect(await ownerUsesOf(accountId, DAY)).toEqual([
            { organization_id: organizations.a, used: 1 },
            { organization_id: organizations.b, used: 2 },
          ]);
        },
        TEST_TIMEOUT_MS,
      );
    });

    describe("what the grants allow, and nothing past them", () => {
      it(
        "refuses an update of any column but used, as a missing privilege and not as row security, and accepts one of used",
        async () => {
          const accountId = newTestAccountId();
          await plantUsage("a", accountId, DAY, 1);
          const own = `organization_id = ${contextOf("a")} and account_id = '${accountId}'`;

          for (const column of ["day", "account_id", "organization_id"]) {
            const refusal = await probe(
              contextOf("a"),
              `update daily_allowance_usage set ${column} = ${column} where ${own}`,
            );
            expect(refusal.code).toBe(INSUFFICIENT_PRIVILEGE);
            expect(refusal.message).not.toMatch(ROW_SECURITY_MESSAGE);
          }
          expect(
            (
              await probe(
                contextOf("a"),
                `update daily_allowance_usage set used = used where ${own}`,
              )
            ).code,
          ).toBe(ACCEPTED_AND_ROLLED_BACK);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "refuses an insert into the pass table as a missing privilege, since the role only reads it",
        async () => {
          const refusal = await probe(
            contextOf("a"),
            `insert into account_premium_passes (account_id, expires_at, organization_id)
             values ('${newTestAccountId()}', '2031-01-01 00:00:00+00', ${contextOf("a")})`,
          );

          expect(refusal.code).toBe(INSUFFICIENT_PRIVILEGE);
          expect(refusal.message).not.toMatch(ROW_SECURITY_MESSAGE);
        },
        TEST_TIMEOUT_MS,
      );
    });

    describe("the checks, sent as the role", () => {
      const insertUsage = (accountId: string, used: number) =>
        `insert into daily_allowance_usage (account_id, day, used, organization_id)
         values ('${accountId}', '${DAY}', ${String(used)}, ${contextOf("a")})`;

      it(
        "refuses an account id of the wrong shape and a use of 0, each by the constraint that names it, and accepts a row that breaks neither",
        async () => {
          expect(
            await probe(contextOf("a"), insertUsage("short", 1)),
          ).toMatchObject({
            code: CHECK_VIOLATION,
            constraint: "daily_allowance_usage_account_id_shape",
          });
          expect(
            await probe(contextOf("a"), insertUsage(newTestAccountId(), 0)),
          ).toMatchObject({
            code: CHECK_VIOLATION,
            constraint: "daily_allowance_usage_used_is_positive",
          });
          expect(
            (await probe(contextOf("a"), insertUsage(newTestAccountId(), 1)))
              .code,
          ).toBe(ACCEPTED_AND_ROLLED_BACK);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "refuses an insert that names no organization, which row security answers before the not-null check",
        async () => {
          const refusal = await probe(
            contextOf("a"),
            `insert into daily_allowance_usage (account_id, day, used)
             values ('${newTestAccountId()}', '${DAY}', 1)`,
          );

          expect(refusal.code).toBe(INSUFFICIENT_PRIVILEGE);
          expect(refusal.message).toMatch(ROW_SECURITY_MESSAGE);
        },
        TEST_TIMEOUT_MS,
      );
    });

    describe("row security of the usage table, with the owner as the control", () => {
      it.each([
        ["no context at all", undefined],
        ["an empty context", ""],
      ] as const)(
        "refuses an insert under %s with a row-security message, and accepts the same insert under the organization's context",
        async (_label, context) => {
          const statement = `insert into daily_allowance_usage (account_id, day, used, organization_id)
            values ('${newTestAccountId()}', '${DAY}', 1, ${contextOf("a")})`;

          const refusal = await probe(context, statement);

          expect(refusal.code).toBe(INSUFFICIENT_PRIVILEGE);
          expect(refusal.message).toMatch(ROW_SECURITY_MESSAGE);
          expect((await probe(contextOf("a"), statement)).code).toBe(
            ACCEPTED_AND_ROLLED_BACK,
          );
        },
        TEST_TIMEOUT_MS,
      );

      it.each([
        ["no context at all", undefined],
        ["an empty context", ""],
      ] as const)(
        "refuses the store's own spend statement under %s with a row-security message, and the owner then reads no row, while the same statement under the organization's context is accepted",
        async (_label, context) => {
          const accountId = newTestAccountId();
          const spend = await spendStatementAsText(accountId);

          const refusal = await probe(context, spend);

          expect(refusal.code).toBe(INSUFFICIENT_PRIVILEGE);
          expect(refusal.message).toMatch(ROW_SECURITY_MESSAGE);
          expect(await ownerUsesOf(accountId, DAY)).toEqual([]);
          expect((await probe(contextOf("a"), spend)).code).toBe(
            ACCEPTED_AND_ROLLED_BACK,
          );
          expect(await ownerUsesOf(accountId, DAY)).toEqual([]);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "shows the role only its own organization's rows when the read names no organization, while the owner sees both",
        async () => {
          const accountId = newTestAccountId();
          await plantUsage("a", accountId, DAY, 1);
          await plantUsage("b", accountId, DAY, 2);
          const unscopedRead = `select organization_id::int as organization_id, used from daily_allowance_usage
            where account_id = '${accountId}' order by organization_id`;

          const asTheRole = await rowsAsRole(contextOf("a"), unscopedRead);

          expect(asTheRole).toEqual([
            { organization_id: organizations.a, used: 1 },
          ]);
          expect(await ownerUsesOf(accountId, DAY)).toEqual([
            { organization_id: organizations.a, used: 1 },
            { organization_id: organizations.b, used: 2 },
          ]);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "changes and deletes none of the other organization's rows, and refuses to insert or upsert one, while the same statements reach the organization's own row",
        async () => {
          const accountId = newTestAccountId();
          await plantUsage("a", accountId, DAY, 1);
          await plantUsage("b", accountId, DAY, 2);
          const rowOf = (organization: keyof TestOrganizationPair) =>
            `organization_id = ${contextOf(organization)} and account_id = '${accountId}'`;

          expect(
            await rowsAsRole(
              contextOf("a"),
              `update daily_allowance_usage set used = 99 where ${rowOf("b")} returning used`,
            ),
          ).toEqual([]);
          expect(
            await rowsAsRole(
              contextOf("a"),
              `delete from daily_allowance_usage where ${rowOf("b")} returning used`,
            ),
          ).toEqual([]);
          for (const statement of [
            `insert into daily_allowance_usage (account_id, day, used, organization_id)
             values ('${newTestAccountId()}', '${DAY}', 1, ${contextOf("b")})`,
            `insert into daily_allowance_usage as allowance (account_id, day, used, organization_id)
             values ('${accountId}', '${DAY}', 1, ${contextOf("b")})
             on conflict (organization_id, account_id, day) do update set used = allowance.used + 1`,
          ]) {
            const refusal = await probe(contextOf("a"), statement);
            expect(refusal.code).toBe(INSUFFICIENT_PRIVILEGE);
            expect(refusal.message).toMatch(ROW_SECURITY_MESSAGE);
          }
          expect(await ownerUsesOf(accountId, DAY)).toEqual([
            { organization_id: organizations.a, used: 1 },
            { organization_id: organizations.b, used: 2 },
          ]);
          expect(
            await rowsAsRole(
              contextOf("a"),
              `update daily_allowance_usage set used = used where ${rowOf("a")} returning used`,
            ),
          ).toEqual([{ used: 1 }]);
        },
        TEST_TIMEOUT_MS,
      );
    });

    describe("the prune as the role", () => {
      it(
        "removes exactly the organization's rows before the cutoff, the count the owner read before, leaves the other's, and removes nothing the second time",
        async () => {
          const accountId = newTestAccountId();
          await plantUsage("a", accountId, OLD_DAY, 1);
          await plantUsage("a", newTestAccountId(), OLD_DAY, 2);
          await plantUsage("b", accountId, OLD_DAY, 1);
          await plantUsage("a", accountId, DAY, 1);
          const [ownBefore, rivalBefore] = [
            await ownerRowsBefore("a", CUTOFF),
            await ownerRowsBefore("b", CUTOFF),
          ];
          expect(ownBefore).toBeGreaterThan(0);
          expect(rivalBefore).toBeGreaterThan(0);

          const removed = await pruneStoreOf("a").pruneDaysBefore(CUTOFF);
          const removedAgain = await pruneStoreOf("a").pruneDaysBefore(CUTOFF);

          expect(removed).toBe(ownBefore);
          expect(removedAgain).toBe(0);
          expect(await ownerRowsBefore("a", CUTOFF)).toBe(0);
          expect(await ownerRowsBefore("b", CUTOFF)).toBe(rivalBefore);
          expect((await ownerUsesOf(accountId, DAY)).length).toBeGreaterThan(0);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "removes only the organization's rows when the delete names no organization, because row security hides the other's, while the owner's count of both is what was planted",
        async () => {
          const accountId = newTestAccountId();
          await plantUsage("a", accountId, OLD_DAY, 1);
          await plantUsage("b", accountId, OLD_DAY, 1);
          const rivalBefore = await ownerRowsBefore("b", CUTOFF);
          expect(rivalBefore).toBeGreaterThan(0);

          const removed = await rowsAsRole(
            contextOf("a"),
            `delete from daily_allowance_usage where day < '${CUTOFF}'::date returning organization_id::int as organization_id`,
          );

          expect(removed.length).toBeGreaterThan(0);
          expect(
            removed.every((row) => row["organization_id"] === organizations.a),
          ).toBe(true);
          expect(await ownerRowsBefore("b", CUTOFF)).toBe(rivalBefore);
        },
        TEST_TIMEOUT_MS,
      );
    });

    describe("the pass store as the role", () => {
      it(
        "reads the organization's own pass as a valid Date, and shows no other organization's when the read names no organization, while the owner sees both",
        async () => {
          const accountId = newTestAccountId();
          await plantPremiumPass(connections.ownerUrl, {
            organizationId: organizations.a,
            accountId: accountId,
            expiresAt: PASS_INSTANT,
          });
          await plantPremiumPass(connections.ownerUrl, {
            organizationId: organizations.b,
            accountId: accountId,
            expiresAt: RIVAL_PASS_INSTANT,
          });
          const unscopedRead = `select organization_id::int as organization_id from account_premium_passes
            where account_id = '${accountId}' order by organization_id`;

          const reading = await passStoreOf("a").expiryOf(accountId);
          const asTheRole = await rowsAsRole(contextOf("a"), unscopedRead);
          const asTheOwner = await ownerSql().query(unscopedRead);

          expect(reading).toEqual({ kind: "expires", expiresAt: PASS_INSTANT });
          expect(
            reading.kind === "expires" &&
              Number.isNaN(reading.expiresAt.getTime()),
          ).toBe(false);
          expect(asTheRole).toEqual([{ organization_id: organizations.a }]);
          expect(asTheOwner).toEqual([
            { organization_id: organizations.a },
            { organization_id: organizations.b },
          ]);
        },
        TEST_TIMEOUT_MS,
      );
    });

    it("left Lemnaria's and the platform's rows in both tables as it found them", async () => {
      expect(await lemnariaEntitlementRowCounts(connections.ownerUrl)).toEqual(
        lemnariaBefore,
      );
    });
  },
);
