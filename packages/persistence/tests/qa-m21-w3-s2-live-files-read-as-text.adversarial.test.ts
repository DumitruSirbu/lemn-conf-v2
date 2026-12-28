import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * M21 W3 slice S4a, adversarial (no database): the live files cannot be run until `0061` and `0062` are frozen by their
 * first apply, so what can be decided from their text is decided here. Every case reads the files and nothing else, and a
 * mutant case shows each check finds what it claims to. A case that is red here is a defect in a live file, to be fixed
 * before the coordinator's live run and not found by it.
 */
const TESTS_DIRECTORY = fileURLToPath(new URL(".", import.meta.url));
const OWNER_LIVE_FILES = [
  "neon-daily-allowance-store.live.test.ts",
  "neon-premium-pass-store.live.test.ts",
  "daily-allowance-concurrency.live.test.ts",
  "daily-allowance-prune.live.test.ts",
];
const NEW_LIVE_FILES = [
  ...OWNER_LIVE_FILES,
  "migration-0061-0062.live.test.ts",
  "daily-allowance-store.application-role.test.ts",
];
const FILES_THAT_CREATE_ORGANIZATIONS = [
  ...OWNER_LIVE_FILES,
  "daily-allowance-store.application-role.test.ts",
];
const ENTITLEMENT_TABLES = ["daily_allowance_usage", "account_premium_passes"];
const WINDOW_AFTER_DELETE = 220;
/** The name the test-database gate exports, spelled in two halves so this file is not itself read as a gate user. */
const OWNERS_URL_NAME = new RegExp(["live", "TestDatabaseUrl"].join(""));
const OWNERS_URL_ARGUMENT = new RegExp(`${OWNERS_URL_NAME.source},?$`);

describe("a live file does not depend on the order two concurrent inserts happen to take", () => {
  // `createTestOrganizations` inserts the pair with `Promise.all`, as two separate HTTP requests: nothing orders the ids
  // they receive, so `a < b` holds on most runs and not on all. Two repairs are accepted: insert one after the other, or
  // order the expected rows by id in the file that reads them. Reads that expect one row (`rowsAsRole` of one
  // organization's context) are not affected even where they say `order by organization_id`.
  const PAIR_HELPER = join("support", "test-organizations.ts");

  it("either creates the pair one after the other, or no file expects rows in organization a, b order from an `order by organization_id` without sorting them", () => {
    const helper = readTest(PAIR_HELPER);
    const creator = helper.slice(
      helper.indexOf("export async function createTestOrganizations"),
    );
    const body = creator.slice(0, creator.indexOf("\n}\n"));
    const isSequential = !body.includes("Promise.all(");

    const offenders = NEW_LIVE_FILES.flatMap((file) => {
      const text = readTest(file);
      const sortsItsExpectation =
        /organization_id[^\n]*\.sort\(|\.sort\([^\n]*organization_id/.test(
          text,
        );
      return sortsItsExpectation
        ? []
        : linesMatching(text, /order by organization_id/).map(
            (line) => `${file}:${String(line)}`,
          );
    });

    expect(isSequential ? [] : offenders).toEqual([]);
  });

  it("bites: the check finds an order by on the organization and ignores one on another column", () => {
    expect(
      linesMatching(
        "select 1\n order by organization_id`",
        /order by organization_id/,
      ),
    ).toEqual([2]);
    expect(
      linesMatching("select 1 order by used desc", /order by organization_id/),
    ).toEqual([]);
  });

  it("bites: a creator that awaits each insert in turn is read as sequential, and one that fans them out is not", () => {
    const sequential =
      "export async function createTestOrganizations() {\n  const a = await insert();\n  const b = await insert();\n}\n";
    const fanned =
      "export async function createTestOrganizations() {\n  const [a, b] = await Promise.all(x);\n}\n";

    expect(sequential.includes("Promise.all(")).toBe(false);
    expect(fanned.includes("Promise.all(")).toBe(true);
  });
});

describe("a live file removes only the rows of the organizations it made", () => {
  it.each([...OWNER_LIVE_FILES, "migration-0061-0062.live.test.ts"])(
    "%s writes no delete that is not bounded by an organization id",
    (file) => {
      const text = readTest(file);
      const deletes = [...text.matchAll(/delete from (\w+|\$\{[^}]+\})/g)];

      for (const found of deletes) {
        const after = text.slice(
          found.index,
          found.index + WINDOW_AFTER_DELETE,
        );
        expect(after, `${file}: ${found[0]}`).toMatch(/organization_id/);
      }
    },
  );

  it("bites: a delete with no organization in reach is found", () => {
    const text =
      "await q(`delete from daily_allowance_usage where day < $1`);" +
      " ".repeat(300) +
      "organization_id";

    const [found] = [...text.matchAll(/delete from (\w+)/g)];
    expect(
      text.slice(found?.index, (found?.index ?? 0) + WINDOW_AFTER_DELETE),
    ).not.toMatch(/organization_id/);
  });

  it.each(FILES_THAT_CREATE_ORGANIZATIONS)(
    "%s makes its organizations under a marker of its own that no other marker in the package starts with, and removes them with the entitlement tables",
    (file) => {
      const text = readTest(file);
      const marker = /SLUG_MARKER = "([^"]+)"/.exec(text)?.[1];

      expect(marker, `${file} names no slug marker`).toBeDefined();
      expect(text).toMatch(/createTestOrganizations\(/);
      expect(text).toMatch(/removeEntitlementTestOrganizations\(/);
      const others = allMarkers().filter((other) => other.file !== file);
      for (const other of others) {
        expect(
          other.marker.startsWith(marker ?? "\u0000") ||
            (marker ?? "").startsWith(other.marker),
          `${file}'s marker ${marker ?? ""} and ${other.file}'s ${other.marker} share a prefix`,
        ).toBe(false);
      }
    },
  );

  it.each(OWNER_LIVE_FILES)(
    "%s passes its organizations to the planters and stores as ids of test organizations, never a literal 1 or 2",
    (file) => {
      const text = readTest(file);

      expect(text).not.toMatch(/organizationId:\s*[12]\b/);
      expect(text).not.toMatch(/organization_id\s*=\s*[12]\b(?!\d)/);
      expect(text).not.toMatch(
        /organization_id in \([^)]*(?<![$\w])[12](?![\w:])[^)]*\)/,
      );
    },
  );
});

describe("a live file reaches the database it was told to, in the shape it was written for", () => {
  it.each(OWNER_LIVE_FILES)(
    "%s hands the owner's test URL to every executor and opens none of its own",
    (file) => {
      const text = readTest(file);
      const executors = [
        ...text.matchAll(/open(?:Job)?ScopedExecutor\(([^)]*)\)/g),
      ];

      expect(executors.length).toBeGreaterThan(0);
      for (const executor of executors) {
        expect(collapse(executor[1] ?? ""), file).toMatch(OWNERS_URL_ARGUMENT);
      }
      expect(text).not.toMatch(/process\.env\[/);
      expect(text).not.toMatch(/\bDATABASE_URL\b/);
    },
  );

  it("opens, in the application-role file, no executor on the owner's URL and no plant on the application URL", () => {
    const text = readTest("daily-allowance-store.application-role.test.ts");
    const executors = [
      ...text.matchAll(/open(?:Job)?ScopedExecutor\(([^)]*)\)/gs),
    ];

    expect(executors).toHaveLength(3);
    for (const executor of executors) {
      expect(collapse(executor[1] ?? "")).toMatch(
        /connections\.applicationUrl,?$/,
      );
    }
    for (const planter of text.matchAll(/plant\w+\(\s*([^,)]+)/g)) {
      if (planter[1]?.startsWith("{")) continue;
      expect(planter[1]?.trim()).not.toBe("connections.applicationUrl");
    }
    expect(text).not.toMatch(OWNERS_URL_NAME);
    expect(text).not.toMatch(/from "[^"]*live-test-database/);
  });

  it("does not import the live-test-database module in the application-role file or in either planter, which the application shape refuses to resolve", () => {
    for (const file of [
      "daily-allowance-store.application-role.test.ts",
      join("support", "plant-premium-pass.ts"),
      join("support", "entitlement-test-rows.ts"),
    ]) {
      expect(readTest(file), file).not.toMatch(/from "[^"]*live-test-database/);
    }
  });

  it.each(NEW_LIVE_FILES.filter((file) => !file.includes("application-role")))(
    "%s runs its migrations before it creates any organization",
    (file) => {
      const text = readTest(file);
      if (!text.includes("runMigrations(")) return;

      expect(text.indexOf("runMigrations(")).toBeLessThan(
        text.indexOf("createTestOrganizations("),
      );
    },
  );
});

describe("a live file shows the two Lemnaria organizations untouched, not merely unchanged", () => {
  it.each(OWNER_LIVE_FILES)(
    "%s reads their rows before and after, and compares the two readings",
    (file) => {
      const text = readTest(file);

      expect(
        [...text.matchAll(/lemnariaEntitlementRowCounts\(/g)].length,
      ).toBeGreaterThanOrEqual(2);
      expect(text).toMatch(/toEqual\(\s*lemnariaBefore/);
    },
  );

  it.each(ENTITLEMENT_TABLES)(
    "the helper that reads them names %s, so a row in either table of organizations 1 and 2 would show",
    (table) => {
      expect(readTest(join("support", "entitlement-test-rows.ts"))).toContain(
        table,
      );
    },
  );

  it("cannot pass on a reading that is missing or not zero (W3-11): a file asserts the zeros, or the helper refuses a non-zero reading, and no unread count falls back to NaN", () => {
    const helper = readTest(join("support", "entitlement-test-rows.ts"));
    const isAssertedInAFile = NEW_LIVE_FILES.some((file) =>
      /usage:\s*0,\s*passes:\s*0/.test(readTest(file)),
    );
    const helperRefusesNonZero =
      /lemnaria\w*[\s\S]{0,700}throw new Error/i.test(helper);
    const fallsBackToNaN = /\?\?\s*Number\.NaN/.test(helper);

    expect(isAssertedInAFile || helperRefusesNonZero).toBe(true);
    expect(fallsBackToNaN).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------

function readTest(relativePath: string): string {
  return readFileSync(join(TESTS_DIRECTORY, relativePath), "utf8");
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function linesMatching(text: string, pattern: RegExp): number[] {
  return text
    .split("\n")
    .flatMap((line, index) => (pattern.test(line) ? [index + 1] : []));
}

function allMarkers(): { file: string; marker: string }[] {
  return readdirSync(TESTS_DIRECTORY)
    .filter((name) => name.endsWith(".ts"))
    .flatMap((file) => {
      const marker = /\bSLUG_MARKER\s*=\s*"([^"]+)"/.exec(readTest(file))?.[1];
      return marker === undefined ? [] : [{ file, marker }];
    });
}
