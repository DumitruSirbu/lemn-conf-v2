import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { builtOnAttempt } from "./support/built-statements.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import { unscopedReferencesIn } from "./support/organization-scoping.js";
import {
  normalisedSqlOf,
  organizationPredicatesIn,
  unscopedInBlocks,
  withPredicateDeleted,
} from "./support/qa-m18-w4b-block-scoping.js";
import { W4B_BUILDERS } from "./support/qa-m18-w4b-builder-catalogue.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * M18 W4b adversarial pass over the statement text, beside `account-statements.test.ts` and its siblings. Their shared
 * guard (`unscopedReferencesIn`) counts scopings per alias over the whole statement, and names only the three account
 * tables. This file reads each parenthesised block on its own, over seven tenant tables, over every builder the wave
 * converted, on a first send and on a repeat, and proves the reading can fail by deleting every organization
 * comparison, one at a time.
 */
const SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

interface BuiltCase {
  readonly name: string;
  readonly isRetry: boolean;
  readonly statements: readonly RecordedStatement[];
}

/** The values bound where a statement compares or inserts an organization (not any other `?::bigint`, a byte bound say). */
function organizationComparisonValues(statement: RecordedStatement): unknown[] {
  const found: unknown[] = [];
  const parts = statement.text.split("?");
  parts.slice(0, -1).forEach((before, position) => {
    const after = parts[position + 1] ?? "";
    const isOrganization =
      /organization_id\s*=\s*$/.test(before) ||
      (/\bselect\s+$/i.test(before) && after.startsWith("::bigint,"));
    if (isOrganization) found.push(statement.values[position]);
  });
  return found;
}

async function builtCases(
  organization = FAKE_ORGANIZATION_A,
): Promise<BuiltCase[]> {
  const cases: BuiltCase[] = [];
  for (const { name, build } of W4B_BUILDERS) {
    for (const isRetry of [false, true]) {
      const { statements } = await builtOnAttempt(organization, build, {
        isRetry,
      });
      cases.push({ name, isRetry, statements });
    }
  }
  return cases;
}

describe("every W4b statement scopes every tenant table it reads or writes, block by block", () => {
  it("builds all 35 builders, so the scan below reads real statements", async () => {
    const cases = await builtCases();

    expect(W4B_BUILDERS).toHaveLength(35);
    expect(cases.every(({ statements }) => statements.length > 0)).toBe(true);
  });

  it("leaves no reference of any of seven tenant tables unscoped within its own block, on either send", async () => {
    const problems: string[] = [];
    for (const { name, isRetry, statements } of await builtCases()) {
      statements.forEach((statement, index) => {
        for (const problem of unscopedInBlocks(statement.text)) {
          problems.push(
            `${name} #${String(index)} retry=${String(isRetry)}: ${problem}`,
          );
        }
      });
    }

    expect(problems).toEqual([]);
  });

  it("binds only the executor's organization to every organization comparison, for two different organizations", async () => {
    for (const organization of [FAKE_ORGANIZATION_A, FAKE_ORGANIZATION_B]) {
      for (const { name, isRetry, statements } of await builtCases(
        organization,
      )) {
        for (const statement of statements) {
          const bound = organizationComparisonValues(statement);
          expect(
            bound.every((value) => value === organization),
            `${name} retry=${String(isRetry)} binds ${JSON.stringify(bound)} under ${String(organization)}`,
          ).toBe(true);
        }
      }
    }
  });

  it("writes no organization into the text: no digit, no organization 2 and no literal after organization_id", async () => {
    for (const { name, statements } of await builtCases()) {
      for (const statement of statements) {
        const text = normalisedSqlOf(statement.text);
        expect(text, name).not.toMatch(
          /organization_id\s*(=|,|<>|in)\s*\(?\s*\d/,
        );
        expect(text, name).not.toMatch(/organization_id\s*=\s*'/);
        expect(text, name).not.toContain("app.org_id");
        expect(text, name).not.toMatch(/current_setting/);
      }
    }
  });

  it("states each of the seven tenant tables at least once across the wave, so no table is outside the scan", async () => {
    const all = (await builtCases())
      .flatMap(({ statements }) => statements)
      .map(({ text }) => normalisedSqlOf(text))
      .join("\n");

    for (const table of [
      "accounts",
      "account_email_tokens",
      "account_sessions",
      "designs",
      "design_share_links",
      "design_thumbnails",
      "design_notes",
    ]) {
      expect(all, table).toMatch(
        new RegExp(`(from|join|update|into|delete from) ${table}\\b`),
      );
    }
  });
});

describe("the block-by-block reading can fail: deleting any one organization comparison is caught", () => {
  it("flags every one of the mutants made by replacing one comparison with true, in every statement of every builder", async () => {
    const survivors: string[] = [];
    let mutants = 0;
    for (const { name, isRetry, statements } of await builtCases()) {
      statements.forEach((statement, index) => {
        const count = organizationPredicatesIn(statement.text).length;
        for (let occurrence = 0; occurrence < count; occurrence += 1) {
          mutants += 1;
          const mutant = withPredicateDeleted(statement.text, occurrence);
          if (unscopedInBlocks(mutant).length === 0) {
            survivors.push(
              `${name} #${String(index)} retry=${String(isRetry)} comparison ${String(occurrence)}`,
            );
          }
        }
      });
    }

    expect(mutants).toBeGreaterThan(200);
    expect(survivors).toEqual([]);
  });

  it("is stricter than the shared count: a missing alias scoping offset by a duplicate one elsewhere is flagged", () => {
    const offset =
      "select 1 from accounts a where a.organization_id = ?::bigint and a.id = ? " +
      "and exists (select 1 from accounts a where a.id = ? and a.organization_id = ?::bigint and a.organization_id = ?::bigint) " +
      "and exists (select 1 from accounts a where a.id = ?)";

    expect(unscopedInBlocks(offset)).toEqual([
      expect.stringContaining("read 1 time(s), scoped 0"),
    ]);
    expect(
      unscopedReferencesIn({ text: offset, numberedText: "", values: [] }),
    ).toEqual([]);
  });
});

describe("the shared count-based guard (tests/support/organization-scoping.ts) is blind to a suffix alias", () => {
  const AN_UNSCOPED_ALIAS_R =
    "select 1 from account_email_tokens r where r.token_hash = ? " +
    "and not exists (select 1 from accounts holder where holder.organization_id = ?::bigint and holder.id = ?)";

  it("flags an alias whose own scoping is missing when another alias merely ends in the same letter", () => {
    // `countOf("r.organization_id = ?::bigint")` finds the tail of `holder.organization_id = ?::bigint`, so the
    // unscoped `r` reads as scoped. Test support only: the production statement scopes `r` (the live retry-arm file).
    const problems = unscopedReferencesIn({
      text: AN_UNSCOPED_ALIAS_R,
      numberedText: "",
      values: [],
    });

    expect(problems).not.toEqual([]);
  });

  it("is not blind in the block-by-block reading of the same text", () => {
    expect(unscopedInBlocks(AN_UNSCOPED_ALIAS_R)).not.toEqual([]);
  });

  it("misses exactly these mutants of the account family (the others it misses are tables it does not list)", async () => {
    const missed: string[] = [];
    for (const { name, isRetry, statements } of await builtCases()) {
      if (!/^[AES]/.test(name)) continue;
      statements.forEach((statement, index) => {
        const count = organizationPredicatesIn(statement.text).length;
        for (let occurrence = 0; occurrence < count; occurrence += 1) {
          const mutant = {
            ...statement,
            text: withPredicateDeleted(statement.text, occurrence),
          };
          if (unscopedReferencesIn(mutant).length === 0) {
            missed.push(
              `${name} #${String(index)} comparison ${String(occurrence)} retry=${String(isRetry)}`,
            );
          }
        }
      });
    }

    expect(missed.sort()).toEqual([
      "A7 createUnverified #0 comparison 0 retry=false",
      "A7 createUnverified #0 comparison 0 retry=true",
      "E3 confirmEmailChange #1 comparison 7 retry=false",
      "E3 confirmEmailChange #1 comparison 7 retry=true",
    ]);
  });
});

describe("no W4b statement or store can write over a row, whatever its organization (F-8)", () => {
  const STATEMENT_FILES = [
    "account-statements.ts",
    "account-email-change-statements.ts",
    "session-statements.ts",
    "account-kitchen-statements.ts",
    "account-kitchen-notes-statement.ts",
  ];

  it("introduces no do update clause in any builder's text, on either send", async () => {
    for (const { name, statements } of await builtCases()) {
      for (const statement of statements) {
        expect(normalisedSqlOf(statement.text), name).not.toContain(
          "do update",
        );
      }
    }
  });

  it("names only a token hash or a design id as a conflict target, or none (the keys that stay global)", async () => {
    const targets = new Set<string>();
    for (const { statements } of await builtCases()) {
      for (const statement of statements) {
        const text = normalisedSqlOf(statement.text);
        for (const match of text.matchAll(
          /on conflict( \([^)]*\))? do nothing/g,
        )) {
          targets.add(match[1]?.trim() ?? "(none)");
        }
        expect(text.match(/on conflict/g)?.length ?? 0).toBe(
          [...text.matchAll(/on conflict( \([^)]*\))? do nothing/g)].length,
        );
      }
    }

    expect([...targets].sort()).toEqual(["(id)", "(none)", "(token_hash)"]);
  });

  it("reads no NeonDbError, raw opener or driver import in a converted store or statement file", () => {
    const files = [
      ...STATEMENT_FILES,
      "neon-account-store.ts",
      "neon-account-email-change.ts",
      "neon-session-store.ts",
      "neon-account-kitchen-store.ts",
    ];
    for (const file of files) {
      const source = readFileSync(join(SOURCE, file), "utf8");
      const code = source
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      expect(code, file).not.toMatch(/NeonDbError|isNeonDbError/);
      expect(code, file).not.toMatch(
        /openApplicationDatabase|openDatabase|@neondatabase/,
      );
    }
  });

  it("never lets a store pass its own organization literal: no store file names a numeric organization", () => {
    for (const file of [
      "neon-account-store.ts",
      "neon-account-email-change.ts",
      "neon-session-store.ts",
      "neon-account-kitchen-store.ts",
    ]) {
      const code = readFileSync(join(SOURCE, file), "utf8");
      expect(code, file).not.toMatch(/parseOrganizationId\(\s*\d/);
      expect(code, file).not.toMatch(/LEMNARIA_ORGANIZATION/);
    }
  });
});
