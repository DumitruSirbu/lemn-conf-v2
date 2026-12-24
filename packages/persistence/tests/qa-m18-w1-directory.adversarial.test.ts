// Adversarial, no database: edge inputs to the organization id parser and host shape, the directory's statement as text no host can alter, and controls showing the unattended screen refuses what it should.
import { fc, test as propertyTest } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import type { MigrationFile } from "../src/migration-files.js";
import { unattendedMigrationRefusals } from "../src/migration-safety.js";
import { NeonOrganizationDirectory } from "../src/neon-organization-directory.js";
import {
  InvalidOrganizationIdError,
  isStoredHostShape,
  parseOrganizationId,
} from "../src/organization-directory.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("parseOrganizationId at its edges", () => {
  propertyTest.prop([
    fc.bigInt({ min: BigInt(Number.MAX_SAFE_INTEGER) + 1n, max: 2n ** 70n }),
  ])(
    "refuses the decimal text of a bigint above the safe range, which would round",
    (value) => {
      expect(() => parseOrganizationId(value.toString())).toThrow(
        InvalidOrganizationIdError,
      );
    },
  );

  propertyTest.prop([fc.bigInt({ min: -(2n ** 63n), max: 0n })])(
    "refuses the decimal text of zero and of any negative bigint",
    (value) => {
      expect(() => parseOrganizationId(value.toString())).toThrow(
        InvalidOrganizationIdError,
      );
    },
  );
});

describe("isStoredHostShape against the rule written out", () => {
  /** 1 to 253 characters of a-z, 0-9, underscore, dot and hyphen, not ending in a dot. */
  function isHostOfTheStoredAlphabet(host: string): boolean {
    return (
      host.length >= 1 &&
      host.length <= 253 &&
      Array.from(host).every((character) => /[a-z0-9_.-]/.test(character)) &&
      !host.endsWith(".")
    );
  }

  propertyTest.prop(
    [
      fc.oneof(
        fc.string({
          unit: fc.constantFrom(...Array.from("ab09-_.:AZ \n\t/@[]\0é")),
          maxLength: 260,
        }),
        fc
          .tuple(
            fc.integer({ min: 250, max: 256 }),
            fc.constantFrom("a", ".", "-"),
          )
          .map(([length, character]) => character.repeat(length)),
        fc.string({ unit: "binary", maxLength: 30 }),
      ),
    ],
    { numRuns: 500 },
  )(
    "admits a host exactly when it is of the stored alphabet and length",
    (host) => {
      expect(isStoredHostShape(host)).toBe(isHostOfTheStoredAlphabet(host));
    },
  );
});

describe("the statement the directory sends is text no host can alter", () => {
  const NORTH_ROW = {
    id: "3",
    slug: "north",
    kind: "manufacturer",
    display_name: "North",
    status: "active",
  };

  async function sentFor(host: string) {
    resetQueryDriver();
    answerQueryWith([NORTH_ROW]);
    await new NeonOrganizationDirectory(
      WELL_FORMED_UNREACHABLE_VALUE,
    ).resolveHost(host);
    const [statement, ...others] = queryDriver.statements;
    expect(others).toEqual([]);
    return statement;
  }

  const hostLike = fc.oneof(
    fc.string({
      unit: fc.constantFrom(...Array.from("ab09-_.:AZ '\";\n\\%$?/*")),
      maxLength: 60,
    }),
    fc.string({ unit: "binary", maxLength: 100 }),
  );

  propertyTest.prop([hostLike], { numRuns: 200 })(
    "is one of two constant texts, whatever the host, and the host is never part of the text",
    async (host) => {
      const statement = await sentFor(host);
      const reference = await sentFor(
        isStoredHostShape(host) ? "reference.example" : "",
      );

      expect(statement?.text).toBe(reference?.text);
      expect(statement?.values).toEqual(isStoredHostShape(host) ? [host] : []);
    },
  );

  it("sends a quote-bearing, comment-bearing or semicolon-bearing host as no value at all", async () => {
    for (const host of [
      "x' or '1'='1",
      "a;drop table organizations",
      "a--b c",
      "a/*b*/",
      '"; select 1; --',
    ]) {
      const statement = await sentFor(host);

      expect(statement?.values, host).toEqual([]);
      expect(statement?.text, host).not.toContain(host);
    }
  });
});

describe("the unattended screen on each of 0036 to 0042", () => {
  const w1Files = readMigrationFiles().filter(
    ({ version }) => version >= 36 && version <= 42,
  );

  function withSql(file: MigrationFile, sql: string): MigrationFile {
    return { ...file, sql };
  }

  it("covers the seven files 0036 to 0042 and nothing else", () => {
    expect(w1Files.map(({ version }) => version)).toEqual([
      36, 37, 38, 39, 40, 41, 42,
    ]);
  });

  it.each(w1Files.map((file) => [file.fileName, file] as const))(
    "refuses nothing in %s taken alone",
    (_name, file) => {
      expect(unattendedMigrationRefusals([file])).toEqual([]);
    },
  );

  it("refuses what the plan says it refuses, so a clean verdict is not blindness (a foreign key in a column, a drop, a changed default, a policy)", () => {
    const [, base] = w1Files;
    expect(base?.version).toBe(37);
    if (base === undefined) return;
    const attempts = [
      "alter table designs add column if not exists organization_id bigint not null default 2 references organizations (id);",
      "alter table designs drop column organization_id;",
      "alter table designs alter column organization_id drop default;",
      "alter table designs enable row level security;",
      "create index concurrently if not exists x on designs (organization_id);",
      "alter table designs add column if not exists organization_id bigint not null default (select 2);",
      "update designs set organization_id = 2;",
      "grant select on organizations to public;",
      "create schema app;",
    ];

    for (const sql of attempts) {
      expect(
        unattendedMigrationRefusals([withSql(base, sql)]),
        sql,
      ).not.toEqual([]);
    }
  });
});
