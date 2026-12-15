import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { confirmEmailChange } from "../src/neon-account-email-change.js";
import {
  openScopedExecutor,
  ScopedExecutorError,
} from "../src/scoped-executor.js";
import { describeEmailChangeTwoOrganizationContract } from "./support/account-email-change-contract.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  neonEmailChangeOperations,
  newNeonEmailChangeWorld,
} from "./support/neon-email-change-world.js";
import type { EmailChangeSuiteRows } from "./support/neon-email-change-world.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: every row is minted under a random id of this file's own organizations, and no assertion reads a whole-table figure.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "The e-mail change under two organizations (live test database)";
const SLUG_MARKER = "w4b-email-change-live-";
const SUITE_TABLES = [
  "account_sessions",
  "account_email_tokens",
  "accounts",
] as const;
const ONE_HOUR_MS = 3_600_000;
const ADDRESS_KEY = "accounts_organization_email_normal_form_unique";
// The owner's transaction holds the address uncommitted for this long; the confirmation starts after the head start,
// so it reads a snapshot that cannot see the address taken and is stopped by the key alone.
const HOLD_SECONDS = 4;
const HEAD_START_MS = 1_000;
const HASH_BYTES = 32;
const ADDRESS_BYTES = 6;

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * `neon-account-email-change.ts` against the test database, as the **owner** credential (no policy), with the contract
 * the fake also passes, and what only a database shows: the sessions of B left live by A's sweep. Every row names one of
 * the two organizations this file creates (ids from 3, never organization 2), and `afterAll` removes those rows and the
 * organizations (ADR 0151). The one address key is fired in the database below (W8a-13), after `0048`.
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let rows: EmailChangeSuiteRows;
  const newWorld = () => Promise.resolve(newNeonEmailChangeWorld(rows));
  const anAddress = () =>
    `w4b-${randomBytes(ADDRESS_BYTES).toString("hex")}@example.invalid`;

  beforeAll(async () => {
    rows = {
      connectionUrl: liveTestDatabaseUrl,
      organizations: await createTestOrganizations(
        liveTestDatabaseUrl,
        SLUG_MARKER,
      ),
      accountIds: [],
    };
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
      SUITE_TABLES,
    );
  });

  describeEmailChangeTwoOrganizationContract("NeonEmailChange", newWorld);

  describe("an address another account of the same organization takes first (W8a-13)", () => {
    it("is stopped by the database on the one per-organization key, and the confirmation answers invalid", async () => {
      const organization = rows.organizations.a;
      const world = await newWorld();
      const mover = await world.plantAccount("a", anAddress());
      const taker = await world.plantAccount("a", anAddress());
      const contested = anAddress();
      const executor = openScopedExecutor(organization, liveTestDatabaseUrl);
      const operations = neonEmailChangeOperations(executor);
      const tokenHash = randomBytes(HASH_BYTES).toString("hex");
      const issued = await operations.issueEmailChangeToken({
        accountId: mover.accountId,
        verifiedPasswordHash: mover.passwordHash,
        newEmail: contested,
        newEmailNormalForm: contested,
        tokenHash,
        expiresAt: new Date(Date.now() + ONE_HOUR_MS),
      });
      expect(issued).toEqual({ kind: "issued" });
      const sent = vi.spyOn(executor, "queryAll");
      const owner = neon(liveTestDatabaseUrl);

      const taking = owner.transaction([
        owner`update accounts set email = ${contested}, email_normal_form = ${contested}
          where organization_id = ${organization}::bigint and id = ${taker.accountId}`,
        owner`select pg_sleep(${HOLD_SECONDS})`,
      ]);
      await new Promise((resolve) => setTimeout(resolve, HEAD_START_MS));
      const outcome = await confirmEmailChange(executor, {
        tokenHash,
        revertTokenHash: randomBytes(HASH_BYTES).toString("hex"),
        revertExpiresAt: new Date(Date.now() + ONE_HOUR_MS),
      });
      await taking;

      const raised = await (
        sent.mock.results[0]?.value as Promise<unknown>
      ).then(
        () => undefined,
        (failure: unknown) => failure,
      );
      const [held] = (await owner`
        select
          (select email_normal_form from accounts where id = ${mover.accountId}) as mover_address,
          (select email_normal_form from accounts where id = ${taker.accountId}) as taker_address,
          (select used_at is null from account_email_tokens where token_hash = ${tokenHash}) as token_is_unused
      `) as {
        mover_address: string;
        taker_address: string;
        token_is_unused: boolean;
      }[];
      expect(sent).toHaveBeenCalledTimes(1);
      expect(raised).toBeInstanceOf(ScopedExecutorError);
      expect(raised).toMatchObject({ constraint: ADDRESS_KEY });
      expect(outcome).toEqual({ kind: "invalid" });
      expect(held).toEqual({
        mover_address: mover.email,
        taker_address: contested,
        token_is_unused: true,
      });
    });
  });

  describe("the unique keys the e-mail change's neighbours rely on (W8a-7, last point)", () => {
    it("leaves designs, account_sessions and account_email_tokens with the unique indexes A9, E1, S1 and K8 expect, and no other", async () => {
      const found = (await neon(liveTestDatabaseUrl)`
        select tbl.relname as table_name, idx.relname as name,
          (select string_agg(att.attname, ',' order by key.position)
             from unnest(i.indkey::int2[]) with ordinality as key(attnum, position)
             join pg_attribute att on att.attrelid = i.indrelid and att.attnum = key.attnum) as columns
        from pg_index i
        join pg_class idx on idx.oid = i.indexrelid
        join pg_class tbl on tbl.oid = i.indrelid
        where i.indisunique and tbl.relnamespace = 'public'::regnamespace
          and tbl.relname = any(${["designs", "account_sessions", "account_email_tokens"]})
      `) as { table_name: string; name: string; columns: string }[];

      expect(
        found
          .map(
            ({ table_name, name, columns }) =>
              `${table_name} ${name}(${columns})`,
          )
          .sort(),
      ).toEqual([
        "account_email_tokens account_email_tokens_pkey(token_hash)",
        "account_sessions account_sessions_pkey(token_hash)",
        "designs designs_organization_id_unique(organization_id,id)",
        "designs designs_pkey(id)",
      ]);
    });
  });

  describe("sessions", () => {
    it("revokes A's sessions on a confirmed change and leaves B's live", async () => {
      const world = await newWorld();
      const a = await world.plantAccount("a", anAddress());
      const b = await world.plantAccount("b", anAddress());
      const operations = world.operations("a");
      const tokenHash = randomBytes(HASH_BYTES).toString("hex");
      const newEmail = anAddress();
      await operations.issueEmailChangeToken({
        accountId: a.accountId,
        verifiedPasswordHash: a.passwordHash,
        newEmail,
        newEmailNormalForm: newEmail,
        tokenHash,
        expiresAt: new Date(Date.now() + ONE_HOUR_MS),
      });

      const outcome = await operations.confirmEmailChange({
        tokenHash,
        revertTokenHash: randomBytes(HASH_BYTES).toString("hex"),
        revertExpiresAt: new Date(Date.now() + ONE_HOUR_MS),
      });

      const live = (await neon(liveTestDatabaseUrl)`
        select account_id, count(account_id)::int as live from account_sessions
        where account_id = any(${[a.accountId, b.accountId]}) and revoked_at is null
        group by account_id
      `) as { account_id: string; live: number }[];
      expect(outcome).toMatchObject({ kind: "changed" });
      expect(live).toEqual([{ account_id: b.accountId, live: 1 }]);
    });
  });
});
