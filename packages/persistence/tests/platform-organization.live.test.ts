import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { databaseNameOf, openDatabaseSession } from "../src/open-database.js";
import {
  printedDatabaseOf,
  runPlatformCommand,
} from "../src/platform-organization.js";
import type {
  PlatformCommand,
  PlatformResult,
  PlatformTarget,
} from "../src/platform-organization.js";
import {
  SUSPENSION,
  changeStatusStatement,
} from "../src/platform-organization-statements.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { spawnPersistenceCli } from "./support/spawn-persistence-cli.js";
import {
  createTestOrganizations,
  insertOrganization,
  randomSlugSuffix,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: `expire-signups` deletes every expired row of a table that is not organization-scoped, so no other file
// that writes `organization_signups` runs beside this one (as `neon-public-sign-up-store.live.test.ts`).
holdExclusiveTestSchemaLock();

const REPOSITORY_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const execFileAsync = promisify(execFile);

const SUITE_NAME = "platform:org (live test database)";
const SLUG_MARKER = "m23w6-platform-org-live-";
const SIGN_UP_ID_PREFIX = "m23w6plo";
const ENVIRONMENT = "test";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * The platform command on the test database (M23 W6 S1; plan D2 to D8), as the owner, over organizations this file makes
 * (ids from 3, never organization 1 or 2: those are only read, and refused). It shows what the unit tests cannot: the
 * one statement locking a row, a reactivate that waited behind an uncommitted suspend, a database name that is not the
 * one reached refused in the statement itself, the real command line, and the prune deleting what is past its time while
 * leaving what is not. Rows of other runs may sit in `organization_signups`: assertions are on this file's rows by id.
 *
 * This file runs no migration. It needs `0036` (organizations) and `0059` (organization_signups) applied.
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const owner = () => neon(liveTestDatabaseUrl);
  const target: PlatformTarget = {
    connectionUrl: liveTestDatabaseUrl,
    readFrom: "TEST_DATABASE_URL",
    databaseName: databaseNameOf(liveTestDatabaseUrl),
    environment: ENVIRONMENT,
  };
  let organizations: TestOrganizationPair;
  let slugs: { a: string; b: string; archived: string };
  let archivedId: number;

  const run = (
    command: PlatformCommand,
    over: Partial<PlatformTarget> = {},
  ): Promise<PlatformResult> =>
    runPlatformCommand({ target: { ...target, ...over }, command });

  async function rowOfSlug(
    slug: string,
  ): Promise<Record<string, unknown> | undefined> {
    const rows = (await owner().query(
      `select id::text as id, slug, kind, display_name, status, is_fallback_for_unmapped_hosts, created_at::text as created_at
       from organizations where slug = $1::text`,
      [slug],
    )) as Record<string, unknown>[];
    return rows[0];
  }

  beforeAll(async () => {
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
    const base = (await owner().query(
      "select slug from organizations where id = ANY($1::bigint[])",
      [[organizations.a, organizations.b]],
    )) as { slug: string }[];
    const [slugA, slugB] = base.map((row) => row.slug).sort();
    const archived = `${SLUG_MARKER}${randomSlugSuffix()}-z`;
    archivedId = await insertOrganization(liveTestDatabaseUrl, archived);
    await owner().query(
      "update organizations set status = 'archived' where id = $1::bigint",
      [archivedId],
    );
    if (slugA === undefined || slugB === undefined)
      throw new Error("the test organizations were not found");
    slugs = { a: slugA, b: slugB, archived };
    await owner().query("delete from organization_signups where id like $1", [
      `${SIGN_UP_ID_PREFIX}%`,
    ]);
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await owner().query("delete from organization_signups where id like $1", [
      `${SIGN_UP_ID_PREFIX}%`,
    ]);
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER);
  });

  describe("list", () => {
    it("answers organizations 1 and 2 as they are seeded and this file's organizations, active, in id order", async () => {
      const result = await run({ kind: "list" });

      expect(result.kind).toBe("listed");
      const listed = result.kind === "listed" ? result.organizations : [];
      expect(listed.map((organization) => organization.id)).toEqual(
        [...listed.map((organization) => organization.id)].sort(
          (left, right) => left - right,
        ),
      );
      expect(listed.find(({ id }) => id === 1)).toMatchObject({
        slug: "platform",
        kind: "consumer",
        isFallback: false,
      });
      expect(listed.find(({ id }) => id === 2)).toMatchObject({
        slug: "lemnaria",
        kind: "manufacturer",
        isFallback: true,
      });
      expect(listed.find(({ id }) => id === organizations.a)).toMatchObject({
        slug: slugs.a,
        status: "active",
      });
      expect(listed.find(({ id }) => id === archivedId)).toMatchObject({
        status: "archived",
        isFallback: false,
      });
    });

    it("refuses a database name that is not the one reached, and lists nothing", async () => {
      expect(
        await run({ kind: "list" }, { databaseName: "some_other_database" }),
      ).toEqual({
        kind: "refused",
        action: "list",
        reason: "wrong-database",
      });
    });
  });

  describe("suspend and reactivate", () => {
    it("suspends, repeats without writing, reactivates and repeats, changing only status and nothing of organization b", async () => {
      const before = await rowOfSlug(slugs.a);
      const neighbour = await rowOfSlug(slugs.b);

      const suspended = await run({ kind: "suspend", slug: slugs.a });
      const afterSuspend = await rowOfSlug(slugs.a);
      const repeated = await run({ kind: "suspend", slug: slugs.a });
      const reactivated = await run({ kind: "reactivate", slug: slugs.a });
      const reactivatedAgain = await run({ kind: "reactivate", slug: slugs.a });

      expect(suspended).toMatchObject({
        kind: "changed",
        action: "suspend",
        statusAfter: "suspended",
        organization: { status: "active" },
      });
      expect(afterSuspend).toEqual({ ...before, status: "suspended" });
      expect(repeated).toMatchObject({
        kind: "unchanged",
        action: "suspend",
        organization: { status: "suspended" },
      });
      expect(reactivated).toMatchObject({
        kind: "changed",
        action: "reactivate",
        statusAfter: "active",
        organization: { status: "suspended" },
      });
      expect(reactivatedAgain).toMatchObject({
        kind: "unchanged",
        action: "reactivate",
      });
      expect(await rowOfSlug(slugs.a)).toEqual(before);
      expect(await rowOfSlug(slugs.b)).toEqual(neighbour);
    });

    it("refuses the fallback, organization 1 and a status nobody knows, writing nothing", async () => {
      const untouched = [
        await rowOfSlug("lemnaria"),
        await rowOfSlug("platform"),
        await rowOfSlug(slugs.archived),
      ];

      const results = [
        await run({ kind: "suspend", slug: "lemnaria" }),
        await run({ kind: "suspend", slug: "platform" }),
        await run({ kind: "suspend", slug: slugs.archived }),
        await run({ kind: "reactivate", slug: slugs.archived }),
      ];

      expect(
        results.map((result) =>
          result.kind === "refused" ? result.reason : result.kind,
        ),
      ).toEqual([
        "fallback",
        "not-a-manufacturer",
        "unknown-status",
        "unknown-status",
      ]);
      expect([
        await rowOfSlug("lemnaria"),
        await rowOfSlug("platform"),
        await rowOfSlug(slugs.archived),
      ]).toEqual(untouched);
    });

    it("tells a slug nobody has from a database that is not the one reached, and writes nothing in either", async () => {
      const before = await rowOfSlug(slugs.a);

      const nobody = await run({
        kind: "suspend",
        slug: `${SLUG_MARKER}nobody-${randomSlugSuffix()}`,
      });
      const elsewhere = await run(
        { kind: "suspend", slug: slugs.a },
        { databaseName: "some_other_database" },
      );

      expect(nobody).toMatchObject({
        kind: "refused",
        reason: "unknown-organization",
      });
      expect(elsewhere).toMatchObject({
        kind: "refused",
        reason: "wrong-database",
      });
      expect(await rowOfSlug(slugs.a)).toEqual(before);
    });

    it("lets two suspends at once change the row once: one answers changed and the other already", async () => {
      const both = await Promise.all([
        run({ kind: "suspend", slug: slugs.b }),
        run({ kind: "suspend", slug: slugs.b }),
      ]);

      expect(both.map((result) => result.kind).sort()).toEqual([
        "changed",
        "unchanged",
      ]);
      expect((await rowOfSlug(slugs.b))?.["status"]).toBe("suspended");
      await run({ kind: "reactivate", slug: slugs.b });
    });

    it("lets a reactivate that waited behind an uncommitted suspend find it suspended, and write active", async () => {
      const session = openDatabaseSession(
        liveTestDatabaseUrl,
        "TEST_DATABASE_URL",
      );
      session.on("error", () => undefined);
      await session.connect();
      try {
        await session.query("begin");
        const suspension = changeStatusStatement(numberedTag, {
          expectedDatabase: target.databaseName,
          slug: slugs.a,
          rule: SUSPENSION,
        });
        await session.query(suspension.text, [...suspension.values]);
        let isSettled = false;
        const waiting = run({ kind: "reactivate", slug: slugs.a }).finally(
          () => {
            isSettled = true;
          },
        );

        await untilABackendWaitsOnALock();
        expect(isSettled).toBe(false);
        await session.query("commit");
        const result = await waiting;

        expect(result).toMatchObject({
          kind: "changed",
          action: "reactivate",
          statusAfter: "active",
          organization: { status: "suspended" },
        });
        expect((await rowOfSlug(slugs.a))?.["status"]).toBe("active");
      } finally {
        await session.query("rollback").catch(() => undefined);
        await session.end().catch(() => undefined);
      }
    });
  });

  describe("the real command line", () => {
    const cli = (...args: string[]) =>
      spawnPersistenceCli("src/platform-org.ts", [ENVIRONMENT, ...args], {
        MIGRATION_DATABASE_URL: liveTestDatabaseUrl,
      });

    it("prints and exits as the plan says for list, suspend, a repeat, reactivate and each refusal", async () => {
      const listing = await cli("list");
      const suspended = await cli("suspend", slugs.a);
      const repeated = await cli("suspend", slugs.a);
      const reactivated = await cli("reactivate", slugs.a);
      const fallback = await cli("suspend", "lemnaria");
      const unknown = await cli(
        "suspend",
        `${SLUG_MARKER}nobody-${randomSlugSuffix()}`,
      );

      expect(
        [listing, suspended, repeated, reactivated].map(
          ({ exitCode }) => exitCode,
        ),
      ).toEqual([0, 0, 0, 0]);
      expect([fallback, unknown].map(({ exitCode }) => exitCode)).toEqual([
        1, 1,
      ]);
      expect(listing.stdout).toContain(
        `${printedDatabaseOf(target)}: ${String(organizations.a)} ${slugs.a} manufacturer active`,
      );
      expect(suspended.stdout).toContain(
        `suspended organization ${String(organizations.a)} ${slugs.a} "M18 live test": active -> suspended.`,
      );
      expect(suspended.stdout).toContain("usually within about half a minute");
      expect(repeated.stdout).toContain(
        "is already suspended; nothing was written.",
      );
      expect(reactivated.stdout).toContain("suspended -> active.");
      expect(fallback.stdout).toContain("suspend refused");
      expect(unknown.stdout).toContain("no organization has that slug");
      for (const result of [
        listing,
        suspended,
        repeated,
        reactivated,
        fallback,
        unknown,
      ]) {
        expect(result.stderr).toBe("");
        expect(result.stdout).not.toContain("postgres");
      }
    });

    it("through the root script with --silent, prints the command's own lines and nothing of what was typed or run", async () => {
      const { stdout, stderr } = await execFileAsync(
        "pnpm",
        ["--silent", "platform:org", ENVIRONMENT, "list"],
        {
          cwd: REPOSITORY_ROOT,
          env: {
            PATH: process.env["PATH"] ?? "",
            HOME: process.env["HOME"] ?? "",
            MIGRATION_DATABASE_URL: liveTestDatabaseUrl,
          },
        },
      );

      expect(stderr).toBe("");
      const lines = stdout.trimEnd().split("\n");
      expect(lines.length).toBeGreaterThan(2);
      for (const line of lines) expect(line).toMatch(/^\[platform-org\] /);
      expect(stdout).not.toMatch(/pnpm|^> /m);
    });

    it("refuses a label that is not this database's, exit 1, before it connects", async () => {
      const result = await spawnPersistenceCli(
        "src/platform-org.ts",
        ["preview", "list"],
        { MIGRATION_DATABASE_URL: liveTestDatabaseUrl },
      );

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain("MigrationTargetMismatchError");
    });
  });

  describe("expire-signups", () => {
    const HOUR = "interval '1 hour'";
    const planted: Record<
      "live" | "expired" | "consumedOld" | "consumedRecent",
      string
    > = {
      live: id("live"),
      expired: id("expired"),
      consumedOld: id("old"),
      consumedRecent: id("recent"),
    };

    function id(label: string): string {
      return `${SIGN_UP_ID_PREFIX}-${label}-${randomBytes(4).toString("hex")}`
        .padEnd(21, "x")
        .slice(0, 21);
    }

    async function plant(row: {
      id: string;
      createdAgoHours: number;
      expiresInHours: number;
      consumedAgoHours?: number;
    }): Promise<void> {
      const consumed = row.consumedAgoHours !== undefined;
      await owner().query(
        `insert into organization_signups
           (id, token_hash, slug, display_name, email, email_normal_form, locales, default_locale, created_at, expires_at,
            consumed_at, organization_id)
         values ($1::text, encode(sha256(convert_to($1::text, 'UTF8')), 'hex'), $2::text, 'A planted sign-up',
           $3::text, $3::text, array['ro'], 'ro',
           now() - ($4::int * ${HOUR}), now() - ($4::int * ${HOUR}) + ($5::int * ${HOUR}),
           case when $6::int is null then null else now() - ($6::int * ${HOUR}) end,
           case when $6::int is null then null else $7::bigint end)`,
        [
          row.id,
          `m23w6-${row.id.slice(9, 20).toLowerCase()}`,
          consumed ? null : "planted@example.invalid",
          row.createdAgoHours,
          row.expiresInHours,
          row.consumedAgoHours ?? null,
          organizations.a,
        ],
      );
      if (consumed) {
        await owner().query(
          "update organization_signups set email = null, email_normal_form = null where id = $1::text",
          [row.id],
        );
      }
    }

    async function surviving(): Promise<string[]> {
      const rows = (await owner().query(
        "select id from organization_signups where id like $1",
        [`${SIGN_UP_ID_PREFIX}%`],
      )) as { id: string }[];
      return rows.map((row) => row.id).sort();
    }

    beforeAll(async () => {
      await plant({ id: planted.live, createdAgoHours: 1, expiresInHours: 24 });
      await plant({
        id: planted.expired,
        createdAgoHours: 48,
        expiresInHours: 24,
      });
      await plant({
        id: planted.consumedOld,
        createdAgoHours: 240,
        expiresInHours: 24,
        consumedAgoHours: 200,
      });
      await plant({
        id: planted.consumedRecent,
        createdAgoHours: 30,
        expiresInHours: 24,
        consumedAgoHours: 24,
      });
    });

    it("deletes nothing when the database is not the one reached: the guard raises before the delete", async () => {
      const result = await run(
        { kind: "expire-signups" },
        { databaseName: "some_other_database" },
      );

      expect(result).toEqual({
        kind: "refused",
        action: "expire-signups",
        reason: "wrong-database",
      });
      expect(await surviving()).toEqual(Object.values(planted).sort());
    });

    it("removes this file's expired and long-consumed rows, keeps its live and recently consumed rows, and counts", async () => {
      const result = await run({ kind: "expire-signups" });

      expect(await surviving()).toEqual(
        [planted.live, planted.consumedRecent].sort(),
      );
      expect(result.kind).toBe("signups-pruned");
      if (result.kind !== "signups-pruned") return;
      expect(result.before.live).toBeGreaterThanOrEqual(1);
      expect(result.before.expired).toBeGreaterThanOrEqual(1);
      expect(result.before.consumed).toBeGreaterThanOrEqual(2);
      expect(result.removed).toBeGreaterThanOrEqual(2);
      expect(result.after.live).toBeGreaterThanOrEqual(1);
      expect(result.after.consumed).toBeGreaterThanOrEqual(1);
    });

    it("answers a second run with nothing of this file's left to remove", async () => {
      const result = await run({ kind: "expire-signups" });

      expect(result).toMatchObject({
        kind: "signups-pruned",
        after: { expired: 0 },
      });
      expect(await surviving()).toEqual(
        [planted.live, planted.consumedRecent].sort(),
      );
    });
  });

  /** The text of a statement as a session sends it: `$1`, `$2`, in place of each bound value. */
  function numberedTag(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): { text: string; values: unknown[] } {
    const text = strings.reduce(
      (joined, piece, index) =>
        `${joined}${piece}${index < values.length ? `$${String(index + 1)}` : ""}`,
      "",
    );
    return { text, values };
  }

  /** Polls the server until a backend of this database waits on a lock, so the reactivate is known to be blocked. */
  async function untilABackendWaitsOnALock(): Promise<void> {
    const limit = Date.now() + 20_000;
    while (Date.now() < limit) {
      const [row] = (await owner().query(
        `select count(*)::int as waiting from pg_stat_activity
         where datname = current_database() and wait_event_type = 'Lock' and wait_event <> 'advisory' and query ilike '%for update%' and pid <> pg_backend_pid()`,
      )) as { waiting: number }[];
      if ((row?.waiting ?? 0) > 0) return;
      await new Promise((resume) => setTimeout(resume, 200));
    }
    throw new Error(
      "no backend waited on a lock: the reactivate was never blocked behind the suspend",
    );
  }
});
