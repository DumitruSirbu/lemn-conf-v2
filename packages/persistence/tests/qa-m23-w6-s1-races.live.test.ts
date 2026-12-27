import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { databaseNameOf, openDatabaseSession } from "../src/open-database.js";
import { runPlatformCommand } from "../src/platform-organization.js";
import type {
  PlatformCommand,
  PlatformResult,
  PlatformTarget,
} from "../src/platform-organization.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { spawnPersistenceCli } from "./support/spawn-persistence-cli.js";
import {
  insertOrganization,
  randomSlugSuffix,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

holdSharedTestSchemaLock();

const SUITE_NAME =
  "platform:org races and printed names (live test database, QA)";
const SLUG_MARKER = "m23w6qa-";
const ENVIRONMENT = "test";
/** Shorter than the suite's 30 s test timeout, so a race that was not built says so. */
const WAIT_LIMIT_MS = 15_000;
const POLL_MS = 150;

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * Adversarial QA of M23 W6 S1 on the test database, as the owner. Every write is on an organization this file makes (a
 * slug of its marker, ids from 3). Organizations 1 and 2 are read, by `list` and by a snapshot of their rows, and are never
 * named by a command: a refusal still takes a row lock, and a mutant of the refusal would write.
 *
 * What the author's `platform-organization.live.test.ts` does not: a wait that is PROVEN (the waiting backend is read from
 * `pg_blocking_pids` behind this file's own holder, not guessed from a poll that another suite's backend could satisfy); a
 * holder that renames, deletes, archives or edits the row the command waits on; `xmin` and `ctid` beside the values, so a
 * rewrite that changes nothing is seen; two and six commands that are truly in the lock queue together; a database name
 * that differs in case, in a trailing space or in a byte; and a display name of escape codes and a forged line, through
 * the command line.
 *
 * Not built here, and why: a suspend that waits behind an edit of `kind` or `is_fallback_for_unmapped_hosts`. The
 * partial unique indexes `organizations_one_consumer` and `organizations_one_fallback` are taken by organizations 1 and
 * 2, so no organization of this file can be made one or the other, and organizations 1 and 2 are not to be changed.
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const owner = () => neon(liveTestDatabaseUrl);
  const target: PlatformTarget = {
    connectionUrl: liveTestDatabaseUrl,
    readFrom: "TEST_DATABASE_URL",
    databaseName: databaseNameOf(liveTestDatabaseUrl),
    environment: ENVIRONMENT,
  };
  const run = (
    command: PlatformCommand,
    over: Partial<PlatformTarget> = {},
  ): Promise<PlatformResult> =>
    runPlatformCommand({ target: { ...target, ...over }, command });

  interface Made {
    readonly id: number;
    readonly slug: string;
  }

  async function makeOrganization(label: string): Promise<Made> {
    const slug = `${SLUG_MARKER}${randomSlugSuffix()}-${label}`;
    return { id: await insertOrganization(liveTestDatabaseUrl, slug), slug };
  }

  async function setStatus(id: number, status: string): Promise<void> {
    await owner().query(
      "update organizations set status = $2::text where id = $1::bigint",
      [id, status],
    );
  }

  interface Snapshot {
    readonly row: string;
    readonly xmin: string;
    readonly ctid: string;
  }

  const SNAPSHOT_SQL = `select to_jsonb(o)::text as row, o.xmin::text as xmin, o.ctid::text as ctid
       from organizations o where o.id = $1::bigint`;

  /** The whole row with its version identity: a rewrite that changes no value still moves `xmin` and `ctid`. */
  async function snapshotOf(id: number): Promise<Snapshot | undefined> {
    const [found] = (await owner().query(SNAPSHOT_SQL, [id])) as Snapshot[];
    return found;
  }

  const statusOf = async (id: number): Promise<unknown> =>
    (JSON.parse((await snapshotOf(id))?.row ?? "{}") as { status?: unknown })
      .status;

  let baselineOfOrganizationsOneAndTwo: readonly (Snapshot | undefined)[] = [];

  beforeAll(async () => {
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER);
    baselineOfOrganizationsOneAndTwo = [
      await snapshotOf(1),
      await snapshotOf(2),
    ];
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER);
  });

  // -------------------------------------------------------------------------------------------------------------------
  // A holder session, and the proof that a command waits behind it
  // -------------------------------------------------------------------------------------------------------------------

  interface Holder {
    readonly pid: number;
    query(text: string, values?: unknown[]): Promise<void>;
    /** The row as the holder's own transaction sees it: its own uncommitted version, if it made one. */
    snapshot(id: number): Promise<Snapshot | undefined>;
    close(): Promise<void>;
  }

  async function openHolder(): Promise<Holder> {
    const session = openDatabaseSession(
      liveTestDatabaseUrl,
      "TEST_DATABASE_URL",
    );
    session.on("error", () => undefined);
    await session.connect();
    // Inside the transaction: Neon's pooled address gives a client its backend per transaction, so a pid read before
    // `begin` can name a backend that never holds the lock.
    await session.query("begin");
    const reply = await session.query("select pg_backend_pid() as pid");
    const pid = (reply.rows[0] as { pid: number }).pid;
    return {
      pid,
      query: async (text, values = []) => {
        await session.query(text, values);
      },
      snapshot: async (id) => {
        const seen = await session.query(SNAPSHOT_SQL, [id]);
        return seen.rows[0] as Snapshot | undefined;
      },
      close: async () => {
        await session.query("rollback").catch(() => undefined);
        await session.end().catch(() => undefined);
      },
    };
  }

  /** Polls until `count` backends of this database wait, directly or behind each other, on the holder: a proven overlap. */
  async function untilBlockedBehind(
    holderPid: number,
    count: number,
  ): Promise<void> {
    const limit = Date.now() + WAIT_LIMIT_MS;
    let seen = 0;
    while (Date.now() < limit) {
      const blocked = (await owner().query(
        `with recursive blocked(pid) as (
           select a.pid from pg_stat_activity a
           where a.datname = current_database() and $1::int = any(pg_blocking_pids(a.pid))
           union
           select a.pid from pg_stat_activity a join blocked b on b.pid = any(pg_blocking_pids(a.pid))
           where a.datname = current_database()
         ) select pid from blocked`,
        [holderPid],
      )) as { pid: number }[];
      seen = blocked.length;
      if (seen >= count) return;
      await new Promise((resume) => setTimeout(resume, POLL_MS));
    }
    throw new Error(
      `only ${String(seen)} of ${String(count)} commands ever waited behind the holder: the race was not built`,
    );
  }

  type Settled =
    | { readonly ok: true; readonly result: PlatformResult }
    | { readonly ok: false; readonly failure: unknown };

  const settle = (command: Promise<PlatformResult>): Promise<Settled> =>
    command.then(
      (result): Settled => ({ ok: true, result }),
      (failure: unknown): Settled => ({ ok: false, failure }),
    );

  interface Race {
    readonly settled: readonly Settled[];
    readonly atRelease: Snapshot | undefined;
  }

  /**
   * Holds `hold` uncommitted, starts every command, waits until all of them are in the lock queue behind the holder, then
   * ends the holder's transaction with `release`, and answers what each command reported and the row as the HOLDER saw it
   * just before the release: read after, a waiting command that wrote would already be in it, and `xmin` and `ctid` do not
   * change at a commit, so a row a command left alone is equal to this snapshot and one it rewrote is not.
   */
  async function raceBehindHolder(race: {
    readonly id: number;
    readonly hold: readonly [string, unknown[]];
    readonly release: "commit" | "rollback";
    readonly commands: readonly PlatformCommand[];
  }): Promise<Race> {
    const holder = await openHolder();
    try {
      await holder.query(...race.hold);
      const waiting = race.commands.map((command) => settle(run(command)));
      await untilBlockedBehind(holder.pid, race.commands.length);
      const atRelease = await holder.snapshot(race.id);
      await holder.query(race.release);
      return { settled: await Promise.all(waiting), atRelease };
    } finally {
      await holder.close();
    }
  }

  const resultOf = (settled: Settled | undefined): PlatformResult => {
    if (settled === undefined) throw new Error("the command never settled");
    if (!settled.ok)
      throw new Error("the command threw", { cause: settled.failure });
    return settled.result;
  };

  const lockOnly = (id: number): readonly [string, unknown[]] => [
    "select id from organizations where id = $1::bigint for update",
    [id],
  ];

  // -------------------------------------------------------------------------------------------------------------------
  // A command that waited reports the row it found, not the one it started from
  // -------------------------------------------------------------------------------------------------------------------

  describe("a suspend that waits behind an uncommitted change of the same row", () => {
    it("behind a suspend that commits: answers unchanged, with the status the other left, and writes nothing", async () => {
      const { id, slug } = await makeOrganization("a1");

      const { settled, atRelease } = await raceBehindHolder({
        id,
        hold: [
          "update organizations set status = 'suspended' where id = $1::bigint",
          [id],
        ],
        release: "commit",
        commands: [{ kind: "suspend", slug }],
      });

      expect(resultOf(settled[0])).toMatchObject({
        kind: "unchanged",
        organization: { id, status: "suspended" },
      });
      expect(await snapshotOf(id)).toEqual(atRelease);
    });

    it("behind a suspend that rolls back: finds the row active, changes it and answers active -> suspended", async () => {
      const { id, slug } = await makeOrganization("a2");

      const { settled } = await raceBehindHolder({
        id,
        hold: [
          "update organizations set status = 'suspended' where id = $1::bigint",
          [id],
        ],
        release: "rollback",
        commands: [{ kind: "suspend", slug }],
      });

      expect(resultOf(settled[0])).toMatchObject({
        kind: "changed",
        statusAfter: "suspended",
        organization: { id, status: "active" },
      });
      expect(await statusOf(id)).toBe("suspended");
    });

    it("behind an edit to archived that commits: refuses, names the status it found, and leaves the row as the edit made it", async () => {
      const { id, slug } = await makeOrganization("a3");

      const { settled, atRelease } = await raceBehindHolder({
        id,
        hold: [
          "update organizations set status = 'archived' where id = $1::bigint",
          [id],
        ],
        release: "commit",
        commands: [{ kind: "suspend", slug }],
      });

      expect(resultOf(settled[0])).toMatchObject({
        kind: "refused",
        reason: "unknown-status",
        organization: { id, status: "archived" },
      });
      expect(await snapshotOf(id)).toEqual(atRelease);
    });

    it("behind a rename of the display name: prints the name the row has now, and the edit survives the status write", async () => {
      const { id, slug } = await makeOrganization("a4");

      const { settled } = await raceBehindHolder({
        id,
        hold: [
          "update organizations set display_name = 'Renamed meanwhile' where id = $1::bigint",
          [id],
        ],
        release: "commit",
        commands: [{ kind: "suspend", slug }],
      });

      expect(resultOf(settled[0])).toMatchObject({
        kind: "changed",
        organization: {
          id,
          displayName: "Renamed meanwhile",
          status: "active",
        },
      });
      const after = JSON.parse((await snapshotOf(id))?.row ?? "{}") as Record<
        string,
        unknown
      >;
      expect(after).toMatchObject({
        display_name: "Renamed meanwhile",
        status: "suspended",
      });
    });

    it("behind a rename of its slug: finds no organization of the slug it was given, writes nothing, and the renamed row stays active", async () => {
      const { id, slug } = await makeOrganization("a5");
      const renamed = `${slug}-renamed`;

      const { settled, atRelease } = await raceBehindHolder({
        id,
        hold: [
          "update organizations set slug = $2::text where id = $1::bigint",
          [id, renamed],
        ],
        release: "commit",
        commands: [{ kind: "suspend", slug }],
      });

      expect(resultOf(settled[0])).toMatchObject({
        kind: "refused",
        reason: "unknown-organization",
      });
      expect(await snapshotOf(id)).toEqual(atRelease);
      expect(await statusOf(id)).toBe("active");
    });

    it("behind a delete of the row: finds no organization and writes nothing", async () => {
      const { id, slug } = await makeOrganization("a6");

      const { settled } = await raceBehindHolder({
        id,
        hold: ["delete from organizations where id = $1::bigint", [id]],
        release: "commit",
        commands: [{ kind: "suspend", slug }],
      });

      expect(resultOf(settled[0])).toMatchObject({
        kind: "refused",
        reason: "unknown-organization",
      });
      expect(await snapshotOf(id)).toBeUndefined();
    });
  });

  describe("a reactivate that waits behind an uncommitted change of the same row", () => {
    it("behind a suspend that rolls back: finds the row active and answers that it already is, writing nothing", async () => {
      const { id, slug } = await makeOrganization("b1");
      const before = await snapshotOf(id);

      const { settled } = await raceBehindHolder({
        id,
        hold: [
          "update organizations set status = 'suspended' where id = $1::bigint",
          [id],
        ],
        release: "rollback",
        commands: [{ kind: "reactivate", slug }],
      });

      expect(resultOf(settled[0])).toMatchObject({
        kind: "unchanged",
        action: "reactivate",
        organization: { id, status: "active" },
      });
      expect(await snapshotOf(id)).toEqual(before);
    });

    it("behind an edit to active that commits, on a suspended row: answers that it already is active", async () => {
      const { id, slug } = await makeOrganization("b2");
      await setStatus(id, "suspended");

      const { settled, atRelease } = await raceBehindHolder({
        id,
        hold: [
          "update organizations set status = 'active' where id = $1::bigint",
          [id],
        ],
        release: "commit",
        commands: [{ kind: "reactivate", slug }],
      });

      expect(resultOf(settled[0])).toMatchObject({
        kind: "unchanged",
        organization: { id, status: "active" },
      });
      expect(await snapshotOf(id)).toEqual(atRelease);
    });

    it("a suspend behind that same edit finds the row active and suspends it", async () => {
      const { id, slug } = await makeOrganization("b3");
      await setStatus(id, "suspended");

      const { settled } = await raceBehindHolder({
        id,
        hold: [
          "update organizations set status = 'active' where id = $1::bigint",
          [id],
        ],
        release: "commit",
        commands: [{ kind: "suspend", slug }],
      });

      expect(resultOf(settled[0])).toMatchObject({
        kind: "changed",
        organization: { id, status: "active" },
        statusAfter: "suspended",
      });
      expect(await statusOf(id)).toBe("suspended");
    });
  });

  // -------------------------------------------------------------------------------------------------------------------
  // Commands that are truly together in the lock queue
  // -------------------------------------------------------------------------------------------------------------------

  describe("commands that are in the lock queue together, proven by pg_blocking_pids", () => {
    it("two suspends: one changes the row and one finds it already suspended, each reporting the status it found", async () => {
      const { id, slug } = await makeOrganization("c1");

      const { settled } = await raceBehindHolder({
        id,
        hold: lockOnly(id),
        release: "commit",
        commands: [
          { kind: "suspend", slug },
          { kind: "suspend", slug },
        ],
      });

      const results = settled.map(resultOf);
      const changed = results.filter((result) => result.kind === "changed");
      const unchanged = results.filter((result) => result.kind === "unchanged");
      expect(changed).toHaveLength(1);
      expect(unchanged).toHaveLength(1);
      expect(changed[0]).toMatchObject({ organization: { status: "active" } });
      expect(unchanged[0]).toMatchObject({
        organization: { status: "suspended" },
      });
      expect(await statusOf(id)).toBe("suspended");
    });

    it("a suspend beside a reactivate on an active row: one of the only two serial orders, and the row ends where that order ends", async () => {
      const { id, slug } = await makeOrganization("c2");

      const { settled } = await raceBehindHolder({
        id,
        hold: lockOnly(id),
        release: "commit",
        commands: [
          { kind: "suspend", slug },
          { kind: "reactivate", slug },
        ],
      });

      const [suspend, reactivate] = settled.map(resultOf);
      const finalStatus = await statusOf(id);
      const suspendFirst =
        suspend?.kind === "changed" &&
        reactivate?.kind === "changed" &&
        finalStatus === "active";
      const reactivateFirst =
        reactivate?.kind === "unchanged" &&
        suspend?.kind === "changed" &&
        finalStatus === "suspended";
      expect(suspendFirst || reactivateFirst).toBe(true);
    });

    it("six commands, three suspends and three reactivates: what each reports fits one serial order, which ends at the row's status", async () => {
      const { id, slug } = await makeOrganization("c3");
      const commands: PlatformCommand[] = [
        { kind: "suspend", slug },
        { kind: "reactivate", slug },
        { kind: "reactivate", slug },
        { kind: "suspend", slug },
        { kind: "suspend", slug },
        { kind: "reactivate", slug },
      ];

      const { settled } = await raceBehindHolder({
        id,
        hold: lockOnly(id),
        release: "commit",
        commands,
      });

      const reports = settled.map((one) => {
        const result = resultOf(one);
        if (result.kind !== "changed" && result.kind !== "unchanged")
          throw new Error(`a status command was refused: ${result.kind}`);
        return {
          action: result.action,
          kind: result.kind,
          before: result.organization.status,
        };
      });
      expect(isOneSerialOrder(reports, "active", await statusOf(id))).toBe(
        true,
      );
    });
  });

  interface Report {
    readonly action: "suspend" | "reactivate";
    readonly kind: "changed" | "unchanged";
    readonly before: string;
  }

  /** Whether some order of `reports`, run one after another from `start`, gives each exactly what it reported and ends at `end`. */
  function isOneSerialOrder(
    reports: readonly Report[],
    start: string,
    end: unknown,
  ): boolean {
    const step = (state: string, report: Report): string | undefined => {
      const goal = report.action === "suspend" ? "suspended" : "active";
      if (report.before !== state) return undefined;
      if (report.kind === "unchanged")
        return state === goal ? state : undefined;
      return state === goal ? undefined : goal;
    };
    const search = (state: string, left: readonly Report[]): boolean =>
      left.length === 0
        ? state === end
        : left.some((report, index) => {
            const next = step(state, report);
            return (
              next !== undefined &&
              search(next, [...left.slice(0, index), ...left.slice(index + 1)])
            );
          });
    return search(start, reports);
  }

  // -------------------------------------------------------------------------------------------------------------------
  // What a command may write, and what it may not
  // -------------------------------------------------------------------------------------------------------------------

  describe("what is written", () => {
    it("a change rewrites the row once and only its status: every other column is as it was", async () => {
      const { id, slug } = await makeOrganization("d1");
      const before = JSON.parse((await snapshotOf(id))?.row ?? "{}") as Record<
        string,
        unknown
      >;

      await run({ kind: "suspend", slug });

      const after = JSON.parse((await snapshotOf(id))?.row ?? "{}") as Record<
        string,
        unknown
      >;
      expect({ ...after, status: "x" }).toEqual({ ...before, status: "x" });
      expect(after["status"]).toBe("suspended");
    });

    it.each([
      ["a suspend of a suspended organization", "suspended", "suspend"],
      ["a reactivate of an active organization", "active", "reactivate"],
      ["a suspend of an archived organization", "archived", "suspend"],
      ["a reactivate of an archived organization", "archived", "reactivate"],
    ] as const)(
      "%s leaves the row the same version: no rewrite, so xmin and ctid are unmoved",
      async (_name, status, action) => {
        const { id, slug } = await makeOrganization("d2");
        if (status !== "active") await setStatus(id, status);
        const before = await snapshotOf(id);

        await run({ kind: action, slug });

        expect(await snapshotOf(id)).toEqual(before);
      },
    );

    it("a slug nobody has changes no organization of this file", async () => {
      const first = await makeOrganization("d3");
      const second = await makeOrganization("d4");
      const before = [await snapshotOf(first.id), await snapshotOf(second.id)];

      const result = await run({
        kind: "suspend",
        slug: `${SLUG_MARKER}nobody-${randomSlugSuffix()}`,
      });

      expect(result).toMatchObject({
        kind: "refused",
        reason: "unknown-organization",
      });
      expect([await snapshotOf(first.id), await snapshotOf(second.id)]).toEqual(
        before,
      );
    });

    it("a change of one organization leaves its neighbour's row the same version", async () => {
      const first = await makeOrganization("d5");
      const second = await makeOrganization("d6");
      const neighbour = await snapshotOf(second.id);

      await run({ kind: "suspend", slug: first.slug });
      await run({ kind: "reactivate", slug: first.slug });

      expect(await snapshotOf(second.id)).toEqual(neighbour);
    });
  });

  // -------------------------------------------------------------------------------------------------------------------
  // A database name that is not the one reached writes nothing, whatever the difference
  // -------------------------------------------------------------------------------------------------------------------

  describe("a database name that differs from the one reached", () => {
    const REACHED = databaseNameOf(liveTestDatabaseUrl);
    const DIFFERENT_NAMES: readonly (readonly [string, string])[] = [
      ["in case", REACHED.toUpperCase()],
      ["by a trailing space", `${REACHED} `],
      ["by a leading space", ` ${REACHED}`],
      ["by a trailing newline", `${REACHED}\n`],
      ["by one missing letter", REACHED.slice(0, -1)],
      ["by one added letter", `${REACHED}x`],
      ["by a path slash", `${REACHED}/`],
      ["by a percent sign", `${REACHED}%`],
      ["by being empty", ""],
      ["by being the production database's name", "lemn-conf-v2"],
      ["by being another test database's name", "lemn_conf_m18_test"],
      [
        "by a Cyrillic look-alike of the first letter",
        `\u0435${REACHED.slice(1)}`,
      ],
    ];

    it.each(DIFFERENT_NAMES)(
      "named %s: suspend, reactivate and list refuse, and the row stays the same version",
      async (_how, databaseName) => {
        const suspendable = await makeOrganization("e1");
        const reactivatable = await makeOrganization("e2");
        await setStatus(reactivatable.id, "suspended");
        const before = [
          await snapshotOf(suspendable.id),
          await snapshotOf(reactivatable.id),
        ];

        const results = [
          await run(
            { kind: "suspend", slug: suspendable.slug },
            { databaseName },
          ),
          await run(
            { kind: "reactivate", slug: reactivatable.slug },
            { databaseName },
          ),
          await run({ kind: "list" }, { databaseName }),
        ];

        expect(
          results.map((result) =>
            result.kind === "refused" ? result.reason : result.kind,
          ),
        ).toEqual(["wrong-database", "wrong-database", "wrong-database"]);
        expect([
          await snapshotOf(suspendable.id),
          await snapshotOf(reactivatable.id),
        ]).toEqual(before);
      },
    );

    it("named with a NUL byte: writes nothing, whether it refuses or the server refuses the value", async () => {
      const { id, slug } = await makeOrganization("e3");
      const before = await snapshotOf(id);

      const outcome = await run(
        { kind: "suspend", slug },
        { databaseName: `${REACHED}\u0000` },
      ).catch((failure: unknown) => failure);

      expect(await snapshotOf(id)).toEqual(before);
      const isRefusal =
        typeof outcome === "object" &&
        outcome !== null &&
        "reason" in outcome &&
        outcome.reason === "wrong-database";
      expect(isRefusal || outcome instanceof Error).toBe(true);
    });
  });

  // -------------------------------------------------------------------------------------------------------------------
  // The real command line, with a display name of escape codes and a forged line
  // -------------------------------------------------------------------------------------------------------------------

  describe("a display name a stranger typed, through the real command line", () => {
    const FORGED_PREFIX = `[platform-org] ${databaseNameOf(liveTestDatabaseUrl)}:`;
    const PAYLOADS: readonly (readonly [string, string])[] = [
      [
        "escape codes, a bell, an override, zero-width and C1 characters, line separators and a tag character",
        "\u001b[2J\u001b]0;pwned\u0007\u202eevil\u200b\u009b31m\u2028\u2029\u00a0\u{e0041}\ufeff",
      ],
      [
        "a newline and a forged result line with the real prefix",
        `x\n${FORGED_PREFIX} 1 platform consumer suspended`,
      ],
      ["a carriage return that would overwrite the line", "good\rbad"],
      ["a quote and a backslash", 'say "hi"\\'],
    ];

    const cli = (...args: string[]) =>
      spawnPersistenceCli("src/platform-org.ts", [ENVIRONMENT, ...args], {
        MIGRATION_DATABASE_URL: liveTestDatabaseUrl,
      });

    const NEWLINE = 0x0a;
    const TERMINAL_RANGES: readonly (readonly [number, number])[] = [
      [0x00, 0x1f],
      [0x7f, 0x9f],
      [0xa0, 0xa0],
      [0x2028, 0x2029],
      [0x200b, 0x200f],
      [0x202a, 0x202e],
      [0x2060, 0x2069],
      [0xfeff, 0xfeff],
      [0xe0000, 0xe007f],
    ];

    /** Whether the text holds a character a terminal acts on, hides or reorders; the newline between lines is not one. */
    const holdsATerminalAction = (text: string): boolean =>
      Array.from(text).some((character) => {
        const codePoint = character.codePointAt(0) ?? 0;
        return (
          codePoint !== NEWLINE &&
          TERMINAL_RANGES.some(
            ([low, high]) => codePoint >= low && codePoint <= high,
          )
        );
      });

    it.each(PAYLOADS)(
      "prints %s as one escaped string on its own line, in the listing, after a suspend and after a reactivate",
      async (_name, payload) => {
        const { id, slug } = await makeOrganization("f1");
        await owner().query(
          "update organizations set display_name = $2::text where id = $1::bigint",
          [id, payload],
        );

        const listing = await cli("list");
        const suspended = await cli("suspend", slug);
        const reactivated = await cli("reactivate", slug);

        for (const output of [listing, suspended, reactivated]) {
          expect(output.exitCode).toBe(0);
          expect(output.stderr).toBe("");
          expect(holdsATerminalAction(output.stdout)).toBe(false);
          for (const line of output.stdout.trimEnd().split("\n"))
            expect(line.startsWith(FORGED_PREFIX)).toBe(true);
        }
        const listed = listing.stdout.trimEnd().split("\n");
        const [headline] = listed;
        const count = Number(
          /: (\d+) organizations\.$/.exec(headline ?? "")?.[1],
        );
        expect(listed).toHaveLength(count + 1);
        const mine = listed.find((line) => line.includes(` ${slug} `));
        expect(
          JSON.parse(/ active (".*")$/.exec(mine ?? "")?.[1] ?? "null"),
        ).toBe(payload);
        expect(suspended.stdout.trimEnd().split("\n")).toHaveLength(2);
        expect(reactivated.stdout.trimEnd().split("\n")).toHaveLength(2);
        expect(await statusOf(id)).toBe("active");
      },
    );
  });

  // -------------------------------------------------------------------------------------------------------------------
  // Organizations 1 and 2
  // -------------------------------------------------------------------------------------------------------------------

  describe("organizations 1 and 2", () => {
    it("are the same row versions after every command above: no value, xmin or ctid moved", async () => {
      expect([await snapshotOf(1), await snapshotOf(2)]).toEqual(
        baselineOfOrganizationsOneAndTwo,
      );
    });
  });
});
