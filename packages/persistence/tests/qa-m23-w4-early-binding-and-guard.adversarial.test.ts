import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  isStoredHostShape,
  parseOrganizationId,
} from "../src/organization-directory.js";
import {
  provisioningStatements,
  type ProvisioningInput,
} from "../src/provisioning-batch.js";
import { executableStatementsOf } from "../src/migration-safety.js";
import { readMigrationFiles } from "../src/migration-files.js";
import {
  NEW_ORGANIZATION,
  VALID_INPUT,
  flat,
  theBatchFor,
} from "./support/qa-m23-w4-early-support.js";
import {
  newRecordingExecutor,
  statementsBuiltUnder,
} from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * M23 W4 early statements, adversarial: what reaches a statement as a value and never as text, and what the guard's
 * text says about the row it locks and the row it counts. The guard's behaviour in a database (the lock, the wait, the
 * abort) is probe P6 and is not shown here; this reads the text and models its predicate in three-valued logic.
 */
const HOSTILE_TEXT = [
  "'; drop table organizations; --",
  "x' or '1'='1",
  "$1",
  "?",
  "$$ select 1 $$",
  "\\",
  "\u0000",
  "a\nb",
  "\u202e",
  "%",
  "'",
  "''",
  '"quoted"',
  "lemnaria.md",
  "",
  " ",
  "ß".repeat(300),
  "emoji \u{1F600} apex",
];

const ACCOUNT_OR_VERSION_ID_SHAPE = /^[A-Za-z0-9_-]{21}$/;

function recorded(
  input: ProvisioningInput,
  organization = NEW_ORGANIZATION,
): Promise<RecordedStatement[]> {
  return statementsBuiltUnder(organization, (scope) => [
    ...provisioningStatements(scope, input),
  ]);
}

describe("hostile values reach the statements as values and never as text", () => {
  it.each(HOSTILE_TEXT)(
    "a sign-up id of %j leaves every statement's text as it was, and is bound",
    async (hostile) => {
      const plain = await recorded(VALID_INPUT);
      const hostileBatch = await recorded({
        ...VALID_INPUT,
        signUpId: hostile,
      });

      expect(hostileBatch.map(({ text }) => text)).toEqual(
        plain.map(({ text }) => text),
      );
      expect(hostileBatch.flatMap(({ values }) => values)).toContain(hostile);
      for (const { text } of hostileBatch) {
        if (hostile.length > 2) expect(text).not.toContain(hostile);
      }
    },
  );

  it("holds for any string at all in the sign-up id, and for any valid apex, over a thousand draws", async () => {
    const plain = (await recorded(VALID_INPUT)).map(({ text }) => text);

    await fc.assert(
      fc.asyncProperty(
        fc.string({ unit: "binary", maxLength: 80 }),
        fc.domain().filter(isStoredHostShape),
        async (signUpId, tenantApex) => {
          const batch = await recorded({
            ...VALID_INPUT,
            signUpId,
            tenantApex,
          });

          expect(batch.map(({ text }) => text)).toEqual(plain);
          const signUpUses = batch.filter(({ values }) =>
            values.includes(signUpId),
          );
          expect(signUpUses.length).toBeGreaterThanOrEqual(5);
          expect(
            batch.filter(({ text }) => text.includes("tenant")).length,
          ).toBe(0);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("binds the sign-up id in the guard, in each of the four copies and in the consume that ends the batch, and the apex in the domain statement only", async () => {
    const batch = await recorded({
      ...VALID_INPUT,
      signUpId: "SIGN-UP-SENTINEL-0001",
      tenantApex: "apex-sentinel.test",
    });

    const named = (sentinel: string) =>
      batch.flatMap(({ values }, index) =>
        values.includes(sentinel) ? [index] : [],
      );
    expect(named("SIGN-UP-SENTINEL-0001")).toEqual([
      0,
      1,
      2,
      3,
      4,
      batch.length - 1,
    ]);
    expect(named("apex-sentinel.test")).toEqual([2]);
  });

  it("numbers the placeholders from one in order, one value for each, and gives every one a cast", async () => {
    for (const statement of await theBatchFor()) {
      const numbers = [...statement.numberedText.matchAll(/\$(\d+)/g)].map(
        (found) => Number(found[1]),
      );

      expect(numbers).toEqual(
        statement.values.map((_value, index) => index + 1),
      );
      for (const found of statement.text.matchAll(/\?/g)) {
        const at = found.index;
        expect(statement.text.slice(at + 1, at + 3)).toBe("::");
      }
    }
  });

  it("writes the organization's id as a bound bigint in every statement but the guard, and makes the same text for any id", async () => {
    const reference = await recorded(VALID_INPUT);

    for (const raw of [
      1,
      2,
      3,
      99,
      2 ** 31,
      2 ** 40,
      Number.MAX_SAFE_INTEGER,
    ]) {
      const organization = parseOrganizationId(raw);
      const batch = await recorded(VALID_INPUT, organization);

      expect(batch.map(({ text }) => text)).toEqual(
        reference.map(({ text }) => text),
      );
      expect(batch[0]?.values).toEqual([VALID_INPUT.signUpId]);
      for (const { values } of batch.slice(1)) {
        expect(values).toContain(organization);
      }
    }
  });
});

describe("the ids the process draws are refused unless they are the 21 characters the tables check", () => {
  const CORPUS = [
    "",
    "short",
    "a".repeat(20),
    "a".repeat(22),
    `${"a".repeat(21)}\n`,
    `\n${"a".repeat(21)}`,
    `${"a".repeat(20)}\u0663`,
    `${"a".repeat(20)}\uFF21`,
    `${"a".repeat(20)}\u0000`,
    `${"a".repeat(20)} `,
    `${"a".repeat(20)}.`,
    `${"a".repeat(20)}'`,
    "__proto__".padEnd(21, "_"),
    "a".repeat(21),
    "A".repeat(10) + "-_0123456789",
  ];

  it.each(CORPUS)(
    "an account id of %j is accepted exactly when the table's own pattern accepts it",
    async (id) => {
      const attempt = recorded({ ...VALID_INPUT, accountId: id });

      if (ACCOUNT_OR_VERSION_ID_SHAPE.test(id)) {
        const batch = await attempt;
        expect(batch.flatMap(({ values }) => values)).toContain(id);
      } else {
        await expect(attempt).rejects.toThrow();
      }
    },
  );

  it.each(CORPUS)(
    "a version id of %j is accepted exactly when the table's own pattern accepts it",
    async (id) => {
      const attempt = recorded({ ...VALID_INPUT, versionId: id });

      if (ACCOUNT_OR_VERSION_ID_SHAPE.test(id)) {
        const batch = await attempt;
        expect(batch.flatMap(({ values }) => values)).toContain(id);
      } else {
        await expect(attempt).rejects.toThrow();
      }
    },
  );

  it("agrees with the pattern for any string of up to 30 characters, in both ids, over two thousand draws", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ unit: "binary", maxLength: 30 }),
        fc.constantFrom("accountId", "versionId"),
        async (id, which) => {
          const attempt = recorded({ ...VALID_INPUT, [which]: id });

          if (ACCOUNT_OR_VERSION_ID_SHAPE.test(id)) await attempt;
          else await expect(attempt).rejects.toThrow();
        },
      ),
      { numRuns: 2000 },
    );
  });

  it("accepts every 21-character string over the table's alphabet, and binds it unchanged", async () => {
    const alphabet = Array.from(
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-",
    );
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom(...alphabet), {
          minLength: 21,
          maxLength: 21,
        }),
        async (characters) => {
          const id = characters.join("");
          const batch = await recorded({
            ...VALID_INPUT,
            accountId: id,
            versionId: id,
          });

          expect(
            batch.flatMap(({ values }) => values).filter((v) => v === id)
              .length,
          ).toBeGreaterThanOrEqual(2);
        },
      ),
      { numRuns: 500 },
    );
  });

  it("builds the whole list or none of it: an id refused anywhere stops the batch before the executor is handed a statement", async () => {
    const { executor, transactions } = newRecordingExecutor(NEW_ORGANIZATION);

    await expect(
      executor.queryAll(
        (scope) => [
          ...provisioningStatements(scope, {
            ...VALID_INPUT,
            versionId: "bad",
          }),
        ],
        { repeat: "never" },
      ),
    ).rejects.toThrow();
    expect(transactions).toEqual([]);
  });

  it("uses the one version id for the book's row, the book's own `version` and the draft's base, so the draft starts from the row written", async () => {
    const batch = await recorded(VALID_INPUT);
    const versionRow = batch.find(({ text }) =>
      text.includes("insert into price_book_versions"),
    );
    const draft = batch.find(({ text }) =>
      text.includes("insert into price_book_draft"),
    );

    const book = JSON.parse(String(versionRow?.values[4])) as {
      version: string;
    };
    expect(versionRow?.values[1]).toBe(VALID_INPUT.versionId);
    expect(book.version).toBe(VALID_INPUT.versionId);
    expect(draft?.values.at(-1)).toBe(VALID_INPUT.versionId);
    expect(versionRow?.values.at(-1)).toBe(VALID_INPUT.accountId);
  });
});

// --- The guard ---------------------------------------------------------------------------------------------------

interface SignUpRow {
  readonly id: string;
  readonly consumedAt: number | null;
  readonly expiresAt: number | null;
}

const NOW = 1_000;
const GUARD_PATTERN =
  /^with (\w+) as \( select id from organization_signups where (.+?) for update \) select power\(case when \(select count\(\*\) from \1\) = 1 then 1 else 0 end, -1\) as is_sign_up_live$/;

type Truth = true | false | null;

/** The three conjuncts the guard's text has, read in SQL's three-valued logic: a comparison with null is unknown. */
function conjunctTruth(
  conjunct: string,
  row: SignUpRow,
  signUpId: string,
): Truth {
  switch (conjunct) {
    case "id = ?::text":
      return row.id === signUpId;
    case "consumed_at is null":
      return row.consumedAt === null;
    case "expires_at > now()":
      return row.expiresAt === null ? null : row.expiresAt > NOW;
    default:
      throw new Error(
        `the guard holds a condition this model does not know: ${conjunct}`,
      );
  }
}

function guardAdmits(
  predicate: string,
  rows: readonly SignUpRow[],
  signUpId: string,
): number {
  const conjuncts = predicate.split(" and ");
  return rows.filter((row) =>
    conjuncts.every(
      (conjunct) => conjunctTruth(conjunct, row, signUpId) === true,
    ),
  ).length;
}

/** `power(x, -1)` as Postgres evaluates it: an error for zero (`2201F`), the reciprocal otherwise. */
function abortsOnCount(count: number): boolean {
  const base = count === 1 ? 1 : 0;
  return base === 0;
}

async function theGuardText(): Promise<string> {
  const [guard] = await theBatchFor();
  if (guard === undefined) throw new Error("no guard");
  return flat(guard);
}

describe("the guard locks the row it counts, and counts it exactly", () => {
  it("locks, inside the one WITH query that the aborting select counts, and in no other way", async () => {
    const found = GUARD_PATTERN.exec(await theGuardText());

    expect(found).not.toBeNull();
    expect(found?.[2]).toBe(
      "id = ?::text and consumed_at is null and expires_at > now()",
    );
  });

  it("carries nothing that would let the lock skip, wait less or count a different set: no nowait, skip locked, limit, distinct, order, offset, not materialized, or second table", async () => {
    const text = await theGuardText();

    expect(text).not.toMatch(
      /\b(nowait|skip locked|limit|distinct|order by|offset|not materialized|join|union|group by|having)\b/,
    );
    expect(text.match(/organization_signups/g)).toHaveLength(1);
    expect(text.match(/\bfor update\b/g)).toHaveLength(1);
  });

  it("is a select with no from of its own, so the count is evaluated once and the only table is the locked one", async () => {
    const text = await theGuardText();

    const outer = text.slice(text.lastIndexOf(") select ") + 2);
    expect(outer.match(/\bfrom\b/g)).toHaveLength(1);
  });

  describe("read in three-valued logic, over the shapes a sign-up row can take", () => {
    const SIGN_UP_ID = "the-sign-up";
    const predicate = async () =>
      GUARD_PATTERN.exec(await theGuardText())?.[2] ?? "";
    const row = (change: Partial<SignUpRow>): SignUpRow => ({
      id: SIGN_UP_ID,
      consumedAt: null,
      expiresAt: NOW + 1,
      ...change,
    });

    it.each([
      ["no row at all", [], true],
      ["one live row", [row({})], false],
      ["one consumed row", [row({ consumedAt: NOW - 5 })], true],
      [
        "one row consumed at the very instant",
        [row({ consumedAt: NOW })],
        true,
      ],
      ["one expired row", [row({ expiresAt: NOW - 1 })], true],
      [
        "one row that expires exactly now (strictly later is live)",
        [row({ expiresAt: NOW })],
        true,
      ],
      [
        "one row whose expiry is null (unknown is not live)",
        [row({ expiresAt: null })],
        true,
      ],
      ["a live row of another sign-up only", [row({ id: "other" })], true],
      [
        "two live rows of one id (a table with no key on it would give this)",
        [row({}), row({})],
        true,
      ],
      [
        "one live row among consumed and expired ones",
        [row({ consumedAt: NOW - 1 }), row({}), row({ expiresAt: 0 })],
        false,
      ],
    ] as const)("%s: aborts is %s", async (_name, rows, aborts) => {
      const count = guardAdmits(await predicate(), rows, SIGN_UP_ID);

      expect(abortsOnCount(count)).toBe(aborts);
    });

    it("sweeps expiry and consumption around the instant: live exactly when unconsumed and strictly unexpired", async () => {
      const text = await predicate();

      fc.assert(
        fc.property(
          fc.option(fc.integer({ min: NOW - 3, max: NOW + 3 }), { nil: null }),
          fc.option(fc.integer({ min: NOW - 3, max: NOW + 3 }), { nil: null }),
          (consumedAt, expiresAt) => {
            const live =
              guardAdmits(
                text,
                [row({ consumedAt, expiresAt })],
                SIGN_UP_ID,
              ) === 1;

            expect(live).toBe(
              consumedAt === null && expiresAt !== null && expiresAt > NOW,
            );
          },
        ),
        { numRuns: 400 },
      );
    });
  });
});

describe("a copy step finds the row it was told to, or no row, or two", () => {
  it("copies only `where s.id = ?::text and s.consumed_at is null and s.expires_at > now()`, with no limit, ordering or second branch, so a missing or a spent row inserts nothing and two rows insert two", async () => {
    const copies = (await theBatchFor())
      .map(flat)
      .filter((text) => text.includes("from organization_signups s"));

    expect(copies).toHaveLength(4);
    for (const text of copies) {
      expect(
        text.endsWith(
          "from organization_signups s where s.id = ?::text and s.consumed_at is null and s.expires_at > now()",
        ),
      ).toBe(true);
      expect(text).not.toMatch(/\b(limit|order by|distinct|or|union|offset)\b/);
    }
  });

  it("relies on a foreign key to organizations in every table it writes, so a missing sign-up row cannot leave rows behind an organization that was not made", () => {
    const text = executableStatementsOf(
      readMigrationFiles()
        .map(({ sql }) => sql)
        .join(";\n"),
    ).join("\n");
    const referencing = [
      "organization_domains",
      "accounts",
      "organization_settings",
      "csp_report_cursor",
      "catalogue_availability_head",
      "kitchen_defaults",
      "translation_versions",
      "translation_draft",
      "price_book_versions",
      "price_book_draft",
    ];

    for (const table of referencing) {
      const named = new RegExp(
        `${table}_organization_id_fkey foreign key \\(organization_id\\) references organizations \\(id\\)`,
      ).test(text);
      const inline = new RegExp(
        `create table if not exists ${table} \\([^;]*organization_id bigint not null[^,]*references organizations \\(id\\)`,
      ).test(text);
      expect(
        named || inline,
        `${table} has no foreign key to organizations`,
      ).toBe(true);
    }
  });
});

describe("the host the batch composes, read as the migrations and the directory's own shape read it", () => {
  /** The five checks of `organization_domains`, as the migrations state them. */
  function refusedByTheTable(host: string): string[] {
    const refusals: string[] = [];
    if (host.length < 1 || host.length > 253) refusals.push("length");
    if (host !== host.toLowerCase()) refusals.push("lower case");
    if (host.includes(":")) refusals.push("port");
    if (/[.]$/.test(host)) refusals.push("trailing dot");
    if (!/^[a-z0-9_.-]+$/.test(host)) refusals.push("alphabet");
    return refusals;
  }

  it("states those five checks in the migrations, so the model above is read from them", () => {
    const text = executableStatementsOf(
      readMigrationFiles()
        .map(({ sql }) => sql)
        .join(";\n"),
    ).join("\n");

    for (const name of [
      "organization_domains_host_length",
      "organization_domains_host_is_lower_case",
      "organization_domains_host_has_no_port",
      "organization_domains_host_has_no_trailing_dot",
      "organization_domains_host_alphabet",
    ]) {
      expect(text, name).toContain(name);
    }
  });

  it.each([
    ["a leading dot", ".tenants.example.test", "acme..tenants.example.test"],
    ["a doubled dot", "a..b", "acme.a..b"],
    ["a leading hyphen label", "-x.test", "acme.-x.test"],
    ["an underscore label", "_x.test", "acme._x.test"],
  ])(
    "an apex with %s becomes a host that the table and the directory's shape both accept",
    (_name, tenantApex, expectedHost) => {
      const host = `acme.${tenantApex}`;

      expect(host).toBe(expectedHost);
      expect(refusedByTheTable(host)).toEqual([]);
      expect(isStoredHostShape(host)).toBe(true);
    },
  );

  it.each([
    ["an upper-case apex", "Tenants.example.test", ["lower case", "alphabet"]],
    ["an apex with a port", "tenants.example.test:8080", ["port", "alphabet"]],
    ["an apex with a trailing dot", "tenants.example.test.", ["trailing dot"]],
    ["an empty apex", "", ["trailing dot"]],
    ["an apex with a slash", "tenants.example.test/x", ["alphabet"]],
  ])(
    "%s becomes a host that the table refuses, so the batch would abort and nothing is made",
    (_name, tenantApex, refusals) => {
      expect(refusedByTheTable(`acme.${tenantApex}`)).toEqual(refusals);
      expect(isStoredHostShape(`acme.${tenantApex}`)).toBe(false);
    },
  );

  it("takes any well-formed apex: the builder checks its shape alone, so it is the store's to refuse the platform's own host", async () => {
    const batch = await recorded({
      ...VALID_INPUT,
      tenantApex: "lemnaria.example.test",
    });

    expect(batch[2]?.values[0]).toBe("lemnaria.example.test");
  });
});
