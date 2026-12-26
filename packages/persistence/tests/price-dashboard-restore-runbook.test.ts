import { describe, expect, it } from "vitest";

import { SETTINGS_COLUMNS } from "./support/price-dashboard-export-columns.js";
import {
  collapseWhitespace,
  fencedBlocksOf,
  readRepositoryFile,
  textBetween,
} from "./support/m18-runbook-text.js";

/**
 * The settings step of the price-dashboard restore, read as text from `docs/runbooks/design-db-restore.md` (M23 W2 S8,
 * W2-7): the one statement that brings an organization's settings back names that organization and no other, runs as the
 * owner, and the runbook says what the deploy order and the e-mail in the file imply. Nothing here runs SQL; that a
 * restore round-trips on a database is the live file's (slice I).
 */
const RUNBOOK = readRepositoryFile("docs/runbooks/design-db-restore.md");
const STEP_BLOCK = textBetween(
  RUNBOOK,
  "<!-- begin settings-restore -->",
  "<!-- end settings-restore -->",
);
const STEP = collapseWhitespace(
  fencedBlocksOf(STEP_BLOCK)
    .join("\n")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n"),
);
const SECTION = collapseWhitespace(
  textBetween(
    RUNBOOK,
    "## Restoring the price-dashboard export",
    "## Restoring the `presets` table",
  ),
);

describe("the settings restore step of the price-dashboard runbook", () => {
  it("is begin, the context, and one update of organization_settings, and the block ends no transaction itself", () => {
    expect(fencedBlocksOf(STEP_BLOCK)).toHaveLength(1);
    expect(STEP.match(/;/g)).toHaveLength(3);
    expect(STEP).toMatch(
      /^begin; select set_config\('app\.org_id', '<organization id>', true\); update organization_settings set /,
    );
    expect(STEP).not.toMatch(
      /\b(commit|rollback|end|insert|delete|truncate|drop|alter)\b/i,
    );
  });

  it("names the organization in its where clause and compares the record's own table and organization beside it, the last things it says", () => {
    expect(STEP).toMatch(
      / where organization_settings\.organization_id = current_setting\('app\.org_id'\)::bigint and file\.source_table = 'organization_settings' and jsonb_typeof\(file\.saved -> 'notification_address'\) is not null and file\.saved ->> 'organization_id' = organization_settings\.organization_id::text;$/,
    );
    expect(STEP.match(/\bwhere\b/g)).toHaveLength(1);
  });

  it("writes every column of the table the export carries, and organization_id is the predicate and never a value", () => {
    const setClause = STEP.slice(
      STEP.indexOf(" set ") + " set ".length,
      STEP.indexOf(" from (select "),
    );
    const written = setClause
      .split(/,\s(?=[a-z_]+ = )/)
      .map((assignment) => assignment.split(" = ")[0]);

    expect(written).toEqual(
      SETTINGS_COLUMNS.filter((column) => column !== "organization_id"),
    );
  });

  it("takes the locales from the record's JSON array, and the whole record line once, as base64", () => {
    expect(STEP).toContain(
      "locales = array(select jsonb_array_elements_text(file.saved -> 'locales'))",
    );
    expect(STEP).toContain(
      "from (select line ->> 'table' as source_table, line -> 'row' as saved from (select convert_from(decode('<record line as base64>', 'base64'), 'UTF8')::jsonb as line) as decoded) as file",
    );
  });
});

describe("what the runbook says about the seventh table", () => {
  it("says the step runs as the owner role, takes the line as base64 and never pasted, and refuses a file whose organization differs", () => {
    expect(SECTION).toContain("line **as base64**, once");
    expect(SECTION).toContain("never paste the line itself");
    expect(SECTION).not.toContain("quote doubled");
    expect(SECTION).toContain("Run as the owner role");
    expect(SECTION).toContain(
      "Refuse the **whole file** first when the record's `organization_id` differs",
    );
  });

  it("puts the migration and the grant before the code, and says the whole export fails without them", () => {
    expect(SECTION).toContain(
      "migration `0057` and the application role's `SELECT` grant on `organization_settings` first, then the code",
    );
    expect(SECTION).toContain("`42P01`");
    expect(SECTION).toContain("`42501`");
    expect(SECTION).toContain("`export-failed`, HTTP 503, rotation skipped");
    expect(SECTION).toContain("never skips the table");
  });

  it("calls the notification address personal data and gives the storage and retention it sits under", () => {
    expect(SECTION).toContain("The notification address is personal data");
    expect(SECTION).toContain('`access: "private"`');
    expect(SECTION).toContain("14 days (at most 30)");
  });

  it("no longer says the export holds no e-mail", () => {
    expect(SECTION).not.toContain("no names or e-mails");
    expect(SECTION).toContain("one e-mail address per organization");
  });
});
