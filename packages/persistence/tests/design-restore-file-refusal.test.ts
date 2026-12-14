import { describe, expect, it } from "vitest";

import {
  fileRefusalOfRunbook,
  numberedLinesOf,
  readRestoreRunbook,
} from "./support/runbook-file-refusal.js";
import type { FileRefusalOf } from "./support/runbook-file-refusal.js";

/**
 * M18 W7 D4 and C5.1: the restore in `docs/runbooks/design-db-restore.md` takes the organization as an argument and
 * refuses the **whole file** when any row names another. The refusal is the runbook's own code, extracted and run by
 * `support/runbook-file-refusal.ts`, so these are the runbook's behaviour and not a copy of it. The live round trip
 * (`backup-restore-round-trip.adversarial.test.ts`) shows the database never sees a refused file.
 */
const runbook = readRestoreRunbook();
const refusalOf = fileRefusalOfRunbook(runbook);

const A_NAME_THAT_MUST_NOT_LEAK = "Maria Popescu kitchen, Str. Exemplu 7";

function aLine(fields: Record<string, unknown>): string {
  return JSON.stringify({
    id: "design-1",
    schema_version: 3,
    name: A_NAME_THAT_MUST_NOT_LEAK,
    ...fields,
  });
}

function fileOf(...lines: readonly string[]) {
  return numberedLinesOf(`${lines.join("\n")}\n`);
}

describe("the restore script's whole-file refusal (D4, C5.1)", () => {
  it("accepts a file in which every row names the organization it is restored as", () => {
    const file = fileOf(
      aLine({ id: "a", organization_id: "3" }),
      aLine({ id: "b", organization_id: "3" }),
    );

    expect(refusalOf(file, "3")).toBeUndefined();
  });

  it("refuses the whole file when one row among many names another organization, naming its line and nothing of its content", () => {
    const file = fileOf(
      aLine({ id: "a", organization_id: "3" }),
      aLine({ id: "b", organization_id: "4" }),
      aLine({ id: "c", organization_id: "3" }),
    );

    const refusal = refusalOf(file, "3");

    expect(refusal).toContain("1 of 3 rows");
    expect(refusal).toContain("lines 2)");
    expect(refusal).not.toContain(A_NAME_THAT_MUST_NOT_LEAK);
    expect(refusal).not.toContain('"b"');
  });

  it.each([
    ["a padded id", "2 "],
    ["a zero-padded id", "02"],
    ["a number where text belongs", 2],
    ["a null", null],
    ["an empty text", ""],
    ["another organization", "3"],
  ])(
    "refuses a row whose organization_id is %s, as organization 2",
    (_name, organizationId) => {
      const file = fileOf(aLine({ organization_id: organizationId }));

      expect(refusalOf(file, "2")).toContain("1 of 1 rows");
    },
  );

  it.each([
    ["null", "null"],
    ["a number", "5"],
    ["a text", '"organization_id"'],
    ["an array", '["2"]'],
  ])("refuses a line that is %s, not a row", (_name, line) => {
    expect(refusalOf(fileOf(line), "2")).toContain("1 of 1 rows");
  });

  it("accepts a legacy row, one with no organization_id, as organization 2 and no other", () => {
    const legacy = fileOf(aLine({}));

    expect(refusalOf(legacy, "2")).toBeUndefined();
    expect(refusalOf(legacy, "3")).toContain("1 of 1 rows");
  });

  it("refuses a file that mixes a legacy row with another organization's, whichever way it is restored", () => {
    const file = fileOf(aLine({}), aLine({ id: "b", organization_id: "3" }));

    expect(refusalOf(file, "2")).toContain("lines 2)");
    expect(refusalOf(file, "3")).toContain("lines 1)");
  });

  it("accepts an empty file, the snapshot of an empty table: it restores nothing, correctly", () => {
    expect(refusalOf(numberedLinesOf("\n"), "3")).toBeUndefined();
  });

  it.each(["", "0", "02", "2 ", " 2", "-2", "2.0", "two", "2n", "1e1"])(
    "refuses a file for the organization argument %j, which is not a positive whole number",
    (organization) => {
      expect(
        refusalOf(fileOf(aLine({ organization_id: "2" })), organization),
      ).toMatch(/^the organization argument/);
    },
  );

  it("names at most twenty line numbers however many rows are foreign", () => {
    const foreign = Array.from({ length: 30 }, (_, index) =>
      aLine({ id: `row-${String(index)}`, organization_id: "4" }),
    );

    const refusal = refusalOf(fileOf(...foreign), "3") ?? "";

    expect(refusal).toContain("30 of 30 rows");
    expect(refusal).toContain(", and more)");
    expect(refusal.match(/\d+(?=[,)])/g)?.length).toBeLessThanOrEqual(23);
  });
});

describe("the restore script checks the file before it opens the database", () => {
  function orderOf(markdown: string): number[] {
    return [
      markdown.indexOf("fileRefusalOf(rows, organization)"),
      markdown.indexOf('process.env["RESTORE_DATABASE_URL"]'),
      markdown.indexOf("neon(connectionUrl)"),
      markdown.indexOf("insert into designs"),
    ];
  }

  it("refuses, then reads the connection string, then connects, then inserts", () => {
    const positions = orderOf(runbook);

    expect(positions.every((position) => position > 0)).toBe(true);
    expect(positions).toEqual(
      [...positions].sort((left, right) => left - right),
    );
  });

  it("is red for a script that connects first (a planted copy of the runbook)", () => {
    const connectsFirst = runbook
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

describe("and the refusal can fail", () => {
  function sabotagedRefusal(replacement: [string, string]): FileRefusalOf {
    expect(runbook).toContain(replacement[0]);
    return fileRefusalOfRunbook(runbook.replace(...replacement));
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

  it("when the id is compared loosely, so a number or a padded text passes for organization 2", () => {
    const refusal = sabotagedRefusal([
      "return row.organization_id === organization;",
      "return String(row.organization_id).trim() == organization;",
    ]);

    expect(
      refusal(fileOf(aLine({ organization_id: "2 " })), "2"),
    ).toBeUndefined();
    expect(refusal(fileOf(aLine({ organization_id: 2 })), "2")).toBeUndefined();
  });

  it("when a non-numeric argument is accepted", () => {
    const refusal = sabotagedRefusal([
      "if (!ORGANIZATION_ID_TEXT.test(organization)) {",
      "if (false) {",
    ]);

    expect(
      refusal(fileOf(aLine({ organization_id: "02" })), "02"),
    ).toBeUndefined();
  });
});
