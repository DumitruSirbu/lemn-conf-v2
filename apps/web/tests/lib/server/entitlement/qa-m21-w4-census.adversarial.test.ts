// M21 W4, QA. The census the plan's §2.1 table made by hand, repeated by grep and pinned, so that a tenth writer of a
// design row, a second reader of the figure, or a new caller of either store trips a test instead of reading as nothing.
//
// Each census names what it counts and is paired with a control, a snippet it must recognise, so a pattern that matches
// nothing cannot read as green (engineering-conventions, "Three guards that look thorough and cannot fail").
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { isDesignId } from "@lemnaria/configurator-domain";
import { generateDesignId } from "@lemnaria/persistence";
import { describe, expect, it } from "vitest";

import { readSource, sourceFilesMatching } from "../server-source-support";

const PERSISTENCE_SOURCE = join(
  import.meta.dirname,
  "../../../../../../packages/persistence/src",
);

/** A statement that creates or changes a `designs` row, in either of the two spellings. */
const WRITES_A_DESIGN_ROW = /\b(?:insert\s+into|update)\s+designs\b/gi;

function statementWritersOfDesignRows(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const name of readdirSync(PERSISTENCE_SOURCE, { recursive: true }).map(
    String,
  )) {
    if (!name.endsWith(".ts")) continue;
    const text = readFileSync(join(PERSISTENCE_SOURCE, name), "utf8");
    const found = text.match(WRITES_A_DESIGN_ROW)?.length ?? 0;
    if (found > 0) counts[name] = found;
  }
  return counts;
}

describe("every statement that writes a designs row, found by grep", () => {
  it("recognises the two spellings, in any case and across whitespace", () => {
    expect("insert into designs (a)".match(WRITES_A_DESIGN_ROW)).toHaveLength(
      1,
    );
    expect("UPDATE   designs u set".match(WRITES_A_DESIGN_ROW)).toHaveLength(1);
    expect("update design_share_links".match(WRITES_A_DESIGN_ROW)).toBeNull();
  });

  it("is the four files and the counts W4 gated or judged, and no other", () => {
    expect(statementWritersOfDesignRows()).toEqual({
      // rotation, mint (token), mint (account), save by token, save by account, claim
      "configuration-statements.ts": 6,
      // unhide
      "staff-kitchen-actions-statements.ts": 1,
      // rename, copy, hide, delete, sent
      "account-kitchen-statements.ts": 5,
      // behind `requireTestRunner`
      "staff-fixtures-for-tests.ts": 2,
    });
  });
});

describe("who calls the writers the statements sit behind", () => {
  it("lets only the mint route, the staff working copy and the browser's own client call a method named mint", () => {
    expect(sourceFilesMatching(/\.mint\(/).sort()).toEqual([
      "app/api/designs/route.ts",
      "lib/server/staff/staff-preset-working-copy.ts",
      // `this.mint()`: the browser's `POST /api/designs`, not a repository
      "persistence/fetch-configuration-repository.ts",
    ]);
  });

  it("lets only the save route replace a document", () => {
    expect(sourceFilesMatching(/\.saveAuthorized\(/)).toEqual([
      "app/api/designs/[id]/route.ts",
    ]);
  });

  it("lets only the account copy create a row from another row, and the kitchen card's button ask for one", () => {
    expect(sourceFilesMatching(/\.duplicate\(/).sort()).toEqual([
      // `actions.duplicate(kitchen, name)`: the browser's call of the route
      "account/kitchens/kitchen-card.tsx",
      "lib/server/account/kitchen-mutations.ts",
    ]);
  });

  it("gives every row the mint and the copy make, through the one generator both call, the id shape the save check's guard does not answer 403 to", () => {
    for (let made = 0; made < 3000; made += 1) {
      expect(isDesignId(generateDesignId())).toBe(true);
    }
  });
});

describe("who may ask the two entitlement stores and the figure", () => {
  it("asks the allowance and pass stores only from request-entitlements", () => {
    expect(
      sourceFilesMatching(/\bget(?:DailyAllowance|PremiumPass)Store\(/).sort(),
    ).toEqual([
      "lib/server/entitlement/daily-allowance-store-instance.ts",
      "lib/server/entitlement/premium-pass-store-instance.ts",
      "lib/server/entitlement/request-entitlements.ts",
    ]);
  });

  it("reads the figure's variable in one file and passes the environment to its reader in two", () => {
    expect(sourceFilesMatching(/CONSUMER_FREE_NEW_KITCHENS_PER_DAY/)).toEqual([
      "lib/server/entitlement/free-allowance-figure.ts",
    ]);
    expect(
      sourceFilesMatching(/\bfreeNewKitchensPerDayOf\(\s*process\.env/).sort(),
    ).toEqual([
      "lib/server/entitlement/premium-save-check.ts",
      "lib/server/entitlement/request-entitlements.ts",
    ]);
  });

  it("never reads process.env anywhere else in the entitlement directory", () => {
    const readers = sourceFilesMatching(/process\.env/).filter((file) =>
      file.startsWith("lib/server/entitlement/"),
    );

    expect(readers.sort()).toEqual([
      "lib/server/entitlement/premium-save-check.ts",
      "lib/server/entitlement/request-entitlements.ts",
    ]);
  });

  it("writes to no console from the entitlement directory or the unplaced-kind failure", () => {
    const writers = sourceFilesMatching(/\bconsole\s*\./).filter(
      (file) =>
        file.startsWith("lib/server/entitlement/") ||
        file === "lib/server/organization/unplaced-kind-failure.ts",
    );

    expect(writers).toEqual([]);
  });
});

describe("the kind is placed, never compared", () => {
  it("names no consumer-or-not comparison on an organization's kind in any source file", () => {
    const comparisons = sourceFilesMatching(
      /\b(?:organizationKind|kind)\s*[!=]==\s*["'](?:consumer|manufacturer)["']|["'](?:consumer|manufacturer)["']\s*[!=]==\s*(?:organizationKind|kind)\b/,
    );

    expect(comparisons).toEqual([]);
  });

  it.each([
    "app/api/designs/route.ts",
    "app/api/designs/[id]/route.ts",
    "lib/server/account/kitchen-mutations.ts",
  ])(
    "%s places both kinds and refuses any other with the unplaced-kind failure",
    (file) => {
      const text = readSource(file);

      expect(text).toMatch(/case "consumer":/);
      expect(text).toMatch(/case "manufacturer":/);
      expect(text).toMatch(
        /default:\s*return[\s\S]{0,80}unplacedKindFailure\(/,
      );
    },
  );
});

describe("a consumer path never reads a store failure as 'signed out'", () => {
  it.each([
    "lib/server/entitlement/consumer-mint.ts",
    "lib/server/entitlement/premium-save-check.ts",
  ])("%s reads the session with the throwing reader only", (file) => {
    const text = readSource(file);

    expect(text).toMatch(/readCurrentSessionOrThrow\(/);
    expect(text).not.toMatch(/\breadCurrentSession\s*\(/);
  });
});

describe("one clock read for each request that judges an allowance or a pass", () => {
  it.each([
    ["lib/server/entitlement/consumer-mint.ts", 1],
    ["lib/server/account/kitchen-mutations.ts", 1],
    ["lib/server/entitlement/premium-save-check.ts", 1],
    ["lib/server/entitlement/request-entitlements.ts", 0],
  ])("%s reads Date.now() %i time(s)", (file, reads) => {
    expect(
      readSource(file).match(/Date\.now\(\)|new Date\(\)/g)?.length ?? 0,
    ).toBe(reads);
  });
});
