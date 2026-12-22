import { Client } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive, as the census requires of a file that names a schema alteration: everything here happens in a private
// schema inside a transaction that is always rolled back, but the file reads the catalogue and is not one to run beside others.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "migration 0056, the host and id checks, read from the file (live test database)";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * Migration `0056` against a real Postgres (M23 W1 S1, backlog 384; the plan's section 9, rows S1): what the text test
 * cannot show, that the table refuses what the directory cannot match and accepts what it can. `0036` then `0056` are
 * applied to private tables in a scratch schema inside one transaction that is always rolled back, so `public` is never
 * written and nothing is left behind. A refusal is asserted by its SQLSTATE **and its constraint name**, because the
 * checks of `0036` raise the same code.
 */
const SCRATCH_SCHEMA = "m23_w1_s1_scratch";
const CHECK_VIOLATION = "23514";
const UNIQUE_VIOLATION = "23505";
const HOST_ALPHABET = "organization_domains_host_alphabet";
const ID_IS_POSITIVE = "organizations_id_is_positive";
const ONE_CANONICAL = "organization_domains_one_canonical";
const TEST_TIMEOUT_MS = 60_000;

const INSERT_DOMAIN =
  "insert into organization_domains (host, organization_id, kind) values ($1, 2, 'custom')";
const INSERT_ORGANIZATION =
  "insert into organizations (id, slug, kind, display_name) values ($1, $2, 'manufacturer', 'qa')";

interface Refusal {
  readonly code: string | undefined;
  readonly constraint: string | undefined;
}

function migrationNamed(prefix: string): string {
  const found = readMigrationFiles().find(({ fileName }) =>
    fileName.startsWith(prefix),
  );
  if (found === undefined)
    throw new Error(`no migration starts with ${prefix}`);
  return found.sql;
}

const ORGANIZATIONS_SQL = migrationNamed("0036_");
const HOST_AND_ID_CHECKS_SQL = migrationNamed("0056_");

/** Runs `work` on one session in a transaction that is always rolled back, with a private schema first on the path. */
async function inScratchSchema<Result>(
  work: (client: Client) => Promise<Result>,
): Promise<Result> {
  const client = new Client(liveTestDatabaseUrl);
  client.on("error", () => undefined);
  await client.connect();
  try {
    await client.query("begin");
    await client.query(`create schema ${SCRATCH_SCHEMA}`);
    await client.query(`set local search_path to ${SCRATCH_SCHEMA}`);
    return await work(client);
  } finally {
    await client.query("rollback").catch(() => undefined);
    await client.end().catch(() => undefined);
  }
}

async function withBothApplied<Result>(
  work: (client: Client) => Promise<Result>,
): Promise<Result> {
  return inScratchSchema(async (client) => {
    await client.query(ORGANIZATIONS_SQL);
    await client.query(HOST_AND_ID_CHECKS_SQL);
    return work(client);
  });
}

/** How a statement is refused, or `undefined` when it is accepted; either way nothing is kept. */
async function refusalOf(
  client: Client,
  statement: string,
  values: unknown[] = [],
): Promise<Refusal | undefined> {
  await client.query("savepoint probe");
  try {
    await client.query(statement, values);
    return undefined;
  } catch (failure) {
    const { code, constraint } = failure as Refusal;
    return { code, constraint };
  } finally {
    await client.query("rollback to savepoint probe");
  }
}

async function countOf(client: Client, statement: string): Promise<number> {
  const { rows } = await client.query<{ n: number }>(statement);
  return rows[0]?.n ?? Number.NaN;
}

const NAMED_OBJECTS_COUNT = `select (
    (select count(*) from pg_constraint
      where conname in ('${HOST_ALPHABET}', '${ID_IS_POSITIVE}')
        and conrelid in ('${SCRATCH_SCHEMA}.organization_domains'::regclass, '${SCRATCH_SCHEMA}.organizations'::regclass))
  + (select count(*) from pg_indexes where schemaname = '${SCRATCH_SCHEMA}' and indexname = '${ONE_CANONICAL}')
  )::int as n`;

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  describe("a host", () => {
    it.each([
      ["a space", "north example"],
      ["a slash", "north/example"],
      ["an at sign", "user@north.example"],
      ["a non-ASCII letter", "nörth.example"],
      ["a trailing newline", "north.example\n"],
      ["an embedded newline", "north\n.example"],
    ])(
      "is refused by the alphabet check, and by no other, with %s",
      async (_name, host) => {
        await withBothApplied(async (client) => {
          expect(await refusalOf(client, INSERT_DOMAIN, [host])).toEqual({
            code: CHECK_VIOLATION,
            constraint: HOST_ALPHABET,
          });
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      ["a plain name", "north.example"],
      ["an underscore and a hyphen", "a_b-c.example"],
      ["digits only", "127"],
      ["the longest host, 253 characters", "a".repeat(253)],
    ])(
      "is accepted when it is of the stored alphabet: %s",
      async (_name, host) => {
        await withBothApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_DOMAIN, [host]),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("an organization id", () => {
    it.each([0, -1])(
      "of %i is refused by the positive-id check",
      async (id) => {
        await withBothApplied(async (client) => {
          expect(
            await refusalOf(client, INSERT_ORGANIZATION, [id, "zero-or-less"]),
          ).toEqual({ code: CHECK_VIOLATION, constraint: ID_IS_POSITIVE });
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "of 1 is accepted, once the seeded row of that id is gone, and so is a larger one",
      async () => {
        await withBothApplied(async (client) => {
          await client.query("delete from organizations where id = 1");

          expect(
            await refusalOf(client, INSERT_ORGANIZATION, [1, "platform-again"]),
          ).toBeUndefined();
          expect(
            await refusalOf(client, INSERT_ORGANIZATION, [9, "nine"]),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("the canonical host", () => {
    const INSERT_CANONICAL =
      "insert into organization_domains (host, organization_id, kind, is_canonical) values ($1, $2, 'custom', true)";

    it(
      "is refused a second time for one organization, and accepted for another organization and as one of two hosts",
      async () => {
        await withBothApplied(async (client) => {
          await client.query(INSERT_ORGANIZATION, [9, "nine"]);

          expect(
            await refusalOf(client, INSERT_DOMAIN, ["plain.example"]),
          ).toBeUndefined();
          expect(
            await refusalOf(client, INSERT_CANONICAL, ["one.example", 2]),
          ).toBeUndefined();
          await client.query(INSERT_CANONICAL, ["one.example", 2]);

          expect(
            await refusalOf(client, INSERT_CANONICAL, ["two.example", 2]),
          ).toEqual({
            code: UNIQUE_VIOLATION,
            constraint: ONE_CANONICAL,
          });
          expect(
            await refusalOf(client, INSERT_DOMAIN, ["plain.example"]),
          ).toBeUndefined();
          expect(
            await refusalOf(client, INSERT_CANONICAL, ["nine.example", 9]),
          ).toBeUndefined();
        });
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe("applied", () => {
    it(
      "over the seeded rows of 0036, adds both constraints and the index, once each",
      async () => {
        await withBothApplied(async (client) => {
          expect(await countOf(client, NAMED_OBJECTS_COUNT)).toBe(3);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "a second time, or with its constraints present and no ledger row, changes nothing",
      async () => {
        await withBothApplied(async (client) => {
          await client.query(HOST_AND_ID_CHECKS_SQL);
          await client.query(HOST_AND_ID_CHECKS_SQL);

          expect(await countOf(client, NAMED_OBJECTS_COUNT)).toBe(3);
        });
      },
      TEST_TIMEOUT_MS,
    );

    it.each([
      [
        "a host outside the alphabet",
        [INSERT_DOMAIN, ["a b"]],
        { code: CHECK_VIOLATION, constraint: HOST_ALPHABET },
      ],
      [
        "an organization of id 0",
        [INSERT_ORGANIZATION, [0, "zero"]],
        { code: CHECK_VIOLATION, constraint: ID_IS_POSITIVE },
      ],
      [
        "two canonical hosts of one organization",
        [
          "insert into organization_domains (host, organization_id, kind, is_canonical) values ('a.example', 2, 'custom', true), ('b.example', 2, 'custom', true)",
          [],
        ],
        { code: UNIQUE_VIOLATION, constraint: ONE_CANONICAL },
      ],
    ] as const)(
      "is refused by a database holding %s, naming the rule it broke: the owner's read-only preflight finds these rows first",
      async (_name, [statement, values], expected) => {
        await inScratchSchema(async (client) => {
          await client.query(ORGANIZATIONS_SQL);
          await client.query(statement, [...values]);

          expect(await refusalOf(client, HOST_AND_ID_CHECKS_SQL)).toEqual(
            expected,
          );
        });
      },
      TEST_TIMEOUT_MS,
    );
  });
});
