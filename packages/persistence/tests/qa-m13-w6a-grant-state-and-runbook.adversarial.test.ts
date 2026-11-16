import { readFileSync } from "node:fs";

import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { presetsDeleteGrantStateOf } from "./support/presets-delete-grant.js";
import {
  GRANT,
  REVOKE,
  RUNBOOK,
  theSection,
} from "./support/presets-delete-grant-runbook.js";
import {
  grantStatementsOf,
  privilegeStatementsOf,
} from "./support/privilege-statements.js";
import { TABLE_PRIVILEGES_EVERY_SERVER_KNOWS } from "./support/table-privileges.js";

/** The grant-state picker swept over every set of table privileges, and the order of the runbook section's steps. */
const MAINTAIN_ON_SERVER_17 = "MAINTAIN";
const EVERY_PRIVILEGE = [
  ...TABLE_PRIVILEGES_EVERY_SERVER_KNOWS,
  MAINTAIN_ON_SERVER_17,
];

function everySubsetOf(privileges: readonly string[]): string[][] {
  return Array.from({ length: 2 ** privileges.length }, (_none, mask) =>
    privileges.filter((_privilege, bit) => (mask >> bit) & 1),
  );
}

function expectedStateOf(held: readonly string[]): string {
  const sorted = [...held].sort().join(",");
  if (sorted === "SELECT") return "not-granted";
  if (sorted === "DELETE,SELECT") return "granted";
  return "refused";
}

function stateOrRefusal(held: readonly string[]): string {
  try {
    return presetsDeleteGrantStateOf(held);
  } catch {
    return "refused";
  }
}

describe("presetsDeleteGrantStateOf, swept over every set of table privileges", () => {
  const subsets = everySubsetOf(EVERY_PRIVILEGE);

  it("sweeps all 256 sets of the eight privileges, so the sweep is not a sample", () => {
    expect(subsets).toHaveLength(256);
    expect(new Set(subsets.map((held) => held.join(","))).size).toBe(256);
  });

  it("accepts exactly SELECT and exactly DELETE with SELECT and refuses the other 254 sets", () => {
    const answers = subsets.map(stateOrRefusal);

    expect(answers.filter((answer) => answer === "not-granted")).toHaveLength(
      1,
    );
    expect(answers.filter((answer) => answer === "granted")).toHaveLength(1);
    expect(answers.filter((answer) => answer === "refused")).toHaveLength(254);
    for (const held of subsets) {
      expect(stateOrRefusal(held), `[${held.join(", ")}]`).toBe(
        expectedStateOf(held),
      );
    }
  });

  it("gives the same answer whatever order the catalog lists the privileges in", () => {
    fc.assert(
      fc.property(
        fc.shuffledSubarray(EVERY_PRIVILEGE, { minLength: 0 }),
        (held) => {
          expect(stateOrRefusal(held)).toBe(expectedStateOf(held));
        },
      ),
      { numRuns: 500 },
    );
  });

  it("refuses a list that repeats a privilege, even when its distinct members are an accepted set", () => {
    for (const held of [
      ["SELECT", "SELECT"],
      ["DELETE", "SELECT", "SELECT"],
      ["DELETE", "DELETE", "SELECT"],
      ["SELECT", "DELETE", "SELECT", "DELETE"],
    ]) {
      expect(stateOrRefusal(held), held.join(",")).toBe("refused");
    }
  });

  it("refuses a privilege spelled in another case, so a lower-case catalog row is not read as the grant", () => {
    expect(stateOrRefusal(["select"])).toBe("refused");
    expect(stateOrRefusal(["delete", "select"])).toBe("refused");
    expect(stateOrRefusal(["Delete", "Select"])).toBe("refused");
  });

  it("names every privilege that was held in the message, in sorted order, for a refused set", () => {
    for (const held of subsets.filter(
      (set) => expectedStateOf(set) === "refused",
    )) {
      expect(() => presetsDeleteGrantStateOf(held)).toThrow(
        `[${[...held].sort().join(", ")}]`,
      );
    }
  });
});

function atWhich(text: string, needle: string): number {
  const found = text.indexOf(needle);
  expect(found, `the section holds: ${needle}`).toBeGreaterThan(-1);
  return found;
}

describe("the runbook section, in the order the owner reads it", () => {
  const section = theSection().replace(/[ \t]+/g, " ");

  it("shows the pre-grant probes before the grant, the post-grant reading after it, and the rollback last", () => {
    const probes = atWhich(
      section,
      "has_table_privilege('app_designs', 'public.presets', 'DELETE')",
    );
    const grant = atWhich(section, GRANT);
    const afterGrant = atWhich(section, "again after step 4");
    const privilegeTestRun = atWhich(section, "Steps 5 to 7, as `app_designs`");
    const revoke = atWhich(section, REVOKE);

    expect(probes).toBeLessThan(grant);
    expect(grant).toBeLessThan(privilegeTestRun);
    expect(privilegeTestRun).toBeLessThan(revoke);
    expect(grant).toBeLessThan(revoke);
    expect(afterGrant).toBeGreaterThan(probes);
  });

  it("reads pg_default_acl before it asks for the grant", () => {
    expect(atWhich(section, "read `pg_default_acl`")).toBeLessThan(
      atWhich(section, GRANT),
    );
  });

  it("keeps the GRANT out of every other section of the runbook and out of the restore runbook", () => {
    const restore = readFileSync(
      new URL("../../../docs/runbooks/design-db-restore.md", import.meta.url),
      "utf8",
    );
    const deleteGrants = (text: string) =>
      grantStatementsOf(text).filter(
        (statement) =>
          /\bdelete\b/i.test(statement) && /\bpresets\b/i.test(statement),
      );

    expect(deleteGrants(RUNBOOK)).toEqual([GRANT]);
    expect(deleteGrants(restore)).toEqual([]);
  });

  it("holds each of the two statements once, in a sql fence, and nothing else that would give or take a privilege", () => {
    const fenced = [...theSection().matchAll(/```sql\n([\s\S]*?)```/g)].map(
      (match) => match[1] ?? "",
    );
    const privilegeFences = fenced.filter(
      (fence) => privilegeStatementsOf(fence).length > 0,
    );

    expect(
      privilegeFences.map((fence) => privilegeStatementsOf(fence)),
    ).toEqual([[GRANT], [REVOKE]]);
    expect(theSection()).not.toMatch(/WITH GRANT OPTION;/);
    expect(theSection()).not.toMatch(/\bTO PUBLIC\b/i);
  });

  it("states the three probes in one query whose rows are the three the plan names, and expects every one false before the grant", () => {
    const probeFence = [...theSection().matchAll(/```sql\n([\s\S]*?)```/g)]
      .map((match) => match[1] ?? "")
      .find((fence) => fence.includes("has_table_privilege"));

    expect(probeFence).toBeDefined();
    const rows = [
      ...(probeFence ?? "").matchAll(
        /'(delete on presets|truncate on presets|delete on preset_working_copies)'/g,
      ),
    ];
    expect(rows.map((row) => row[1])).toEqual([
      "delete on presets",
      "truncate on presets",
      "delete on preset_working_copies",
    ]);
    expect(probeFence).toContain("'public.presets', 'DELETE'");
    expect(probeFence).toContain("'public.presets', 'TRUNCATE'");
    expect(probeFence).toContain("'public.preset_working_copies', 'DELETE'");
  });
});
