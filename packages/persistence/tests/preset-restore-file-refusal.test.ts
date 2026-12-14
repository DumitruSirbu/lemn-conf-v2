import { describe, expect, it } from "vitest";

import {
  fileRefusalOfScript,
  numberedLinesOf,
  readRestoreRunbook,
  refusalBlockOfScript,
} from "./support/runbook-file-refusal.js";
import type { FileRefusalOf } from "./support/runbook-file-refusal.js";

/**
 * M18 W7 B2 (D4, C5.4): the presets restore in `docs/runbooks/design-db-restore.md` takes the organization as an argument
 * and refuses the **whole file** when any row names another, before it connects. The refusal is the runbook's own code,
 * extracted from the presets script and run as written, so these are the runbook's behaviour and not a copy of it. The
 * designs script's is covered by `design-restore-file-refusal.test.ts`; the two blocks are asserted to be the same text, so
 * one rule cannot drift from the other.
 */
const runbook = readRestoreRunbook();
const refusalOf = fileRefusalOfScript(
  runbook,
  "restore-presets-from-backup.mts",
);

const A_NAME_THAT_MUST_NOT_LEAK = "Kitchen of Maria Popescu, Str. Exemplu 7";

function aLine(fields: Record<string, unknown>): string {
  return JSON.stringify({
    id: "preset-1",
    typed_name: A_NAME_THAT_MUST_NOT_LEAK,
    ...fields,
  });
}

function fileOf(...lines: readonly string[]) {
  return numberedLinesOf(`${lines.join("\n")}\n`);
}

describe("the presets restore script's whole-file refusal (D4, C5.4)", () => {
  it("is the same text as the designs restore script's, so the two rules cannot drift", () => {
    expect(
      refusalBlockOfScript(runbook, "restore-presets-from-backup.mts"),
    ).toBe(refusalBlockOfScript(runbook, "restore-designs-from-backup.mts"));
  });

  it("accepts a file in which every row names the organization it is restored as", () => {
    const file = fileOf(
      aLine({ id: "a", organization_id: "3" }),
      aLine({ id: "b", organization_id: "3" }),
    );

    expect(refusalOf(file, "3")).toBeUndefined();
  });

  it("refuses the whole file when every row is edited to another organization", () => {
    const file = fileOf(
      aLine({ id: "a", organization_id: "3" }),
      aLine({ id: "b", organization_id: "3" }),
    );

    expect(refusalOf(file, "2")).toContain("2 of 2 rows");
  });

  it("refuses the whole file when one row among valid ones is edited, naming its line and nothing of its content", () => {
    const file = fileOf(
      aLine({ id: "a", organization_id: "2" }),
      aLine({ id: "b", organization_id: "3" }),
      aLine({ id: "c", organization_id: "2" }),
    );

    const refusal = refusalOf(file, "2");

    expect(refusal).toContain("1 of 3 rows");
    expect(refusal).toContain("lines 2)");
    expect(refusal).not.toContain(A_NAME_THAT_MUST_NOT_LEAK);
  });

  it.each([
    ["a padded id", "2 "],
    ["a zero-padded id", "02"],
    ["a number where text belongs", 2],
    ["a null", null],
    ["an empty text", ""],
  ])(
    "refuses a row whose organization_id is %s, as organization 2",
    (_name, organizationId) => {
      const file = fileOf(aLine({ organization_id: organizationId }));

      expect(refusalOf(file, "2")).toContain("1 of 1 rows");
    },
  );

  it("reads a legacy row, one with no organization_id, as organization 2's and no other's", () => {
    const legacy = fileOf(aLine({}));

    expect(refusalOf(legacy, "2")).toBeUndefined();
    expect(refusalOf(legacy, "3")).toContain("1 of 1 rows");
  });

  it("accepts an empty file, the snapshot of an empty table", () => {
    expect(refusalOf(numberedLinesOf("\n"), "3")).toBeUndefined();
  });

  it.each(["", "0", "02", "2 ", "two"])(
    "refuses a file for the organization argument %j, which is not a positive whole number",
    (organization) => {
      expect(
        refusalOf(fileOf(aLine({ organization_id: "2" })), organization),
      ).toMatch(/^the organization argument/);
    },
  );
});

describe("the presets restore script checks the file before it opens the database", () => {
  function presetsScript(markdown: string): string {
    const start = markdown.indexOf("// restore-presets-from-backup.mts\n");
    return markdown.slice(start);
  }

  function orderOf(script: string): number[] {
    return [
      script.indexOf("fileRefusalOf(rows, organization)"),
      script.indexOf('process.env["RESTORE_DATABASE_URL"]'),
      script.indexOf("neon(connectionUrl)"),
      script.indexOf("insert into presets"),
    ];
  }

  it("refuses, then reads the connection string, then connects, then inserts", () => {
    const positions = orderOf(presetsScript(runbook));

    expect(positions.every((position) => position > 0)).toBe(true);
    expect(positions).toEqual(
      [...positions].sort((left, right) => left - right),
    );
  });

  it("is red for a script that connects first (a planted copy of the runbook)", () => {
    const connectsFirst = presetsScript(runbook)
      .replace("const refusal = fileRefusalOf(rows, organization);", "")
      .replace(
        "const sql = neon(connectionUrl);",
        "const sql = neon(connectionUrl);\n  const refusal = fileRefusalOf(rows, organization);",
      );
    const positions = orderOf(connectsFirst);

    expect(positions).not.toEqual(
      [...positions].sort((left, right) => left - right),
    );
  });
});

describe("and the presets refusal can fail", () => {
  function sabotagedRefusal(replacement: [string, string]): FileRefusalOf {
    const block = refusalBlockOfScript(
      runbook,
      "restore-presets-from-backup.mts",
    );
    expect(block).toContain(replacement[0]);
    // The two scripts hold the same block, so the presets script's copy is the one after its own first line.
    const presets = runbook.indexOf("// restore-presets-from-backup.mts\n");
    const planted =
      runbook.slice(0, presets) +
      runbook.slice(presets).replace(block, block.replace(...replacement));
    return fileRefusalOfScript(planted, "restore-presets-from-backup.mts");
  }

  it("when a row of another organization is let through", () => {
    const refusal = sabotagedRefusal([
      "return row.organization_id === organization;",
      "return true;",
    ]);

    expect(
      refusal(fileOf(aLine({ organization_id: "4" })), "3"),
    ).toBeUndefined();
  });

  it("when a row with no organization is accepted for every organization", () => {
    const refusal = sabotagedRefusal([
      "return organization === LEGACY_ORGANIZATION;",
      "return true;",
    ]);

    expect(refusal(fileOf(aLine({})), "3")).toBeUndefined();
  });
});
