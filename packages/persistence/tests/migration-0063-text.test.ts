import { readFileSync } from "node:fs";

import { normalisePhoneNumber } from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { ATTENDED_MIGRATIONS } from "../src/attended-migrations.js";
import { readMigrationFiles } from "../src/migration-files.js";
import {
  executableStatementsOf,
  unattendedMigrationRefusals,
  unattendedPipelineRefusals,
} from "../src/migration-safety.js";

/**
 * Migration `0063` read as text, with no database: the two settings columns, each with its check inline. What the table
 * refuses is the application-role live file's to show.
 */
const FILE_NAME = "0063_organization_settings_revision_and_shop_phone.sql";

const STATEMENT =
  "alter table organization_settings add column if not exists revision bigint not null default 1 " +
  "constraint organization_settings_revision_positive check (revision >= 1), " +
  "add column if not exists shop_phone_e164 text " +
  "constraint organization_settings_shop_phone_e164_shape check ( " +
  "shop_phone_e164 ~ '^[+][1-9][0-9]{6,14}$' and shop_phone_e164 <> '+37300000000')";

const migrations = readMigrationFiles();
const migration = migrations.find(
  (candidate) => candidate.fileName === FILE_NAME,
);
if (migration === undefined) throw new Error(`no migration named ${FILE_NAME}`);

describe(FILE_NAME, () => {
  // Inline, so a second apply skips each column with its check; an `add constraint` would be refused the second time.
  it("is one statement that adds both columns if absent, each with its check inline", () => {
    expect(executableStatementsOf(migration.sql)).toEqual([
      STATEMENT.toLowerCase(),
    ]);
  });

  it("is refused by the unattended screen and listed as attended", () => {
    expect(unattendedMigrationRefusals([migration])).toHaveLength(1);
    expect(ATTENDED_MIGRATIONS).toContain(FILE_NAME);
    expect(unattendedPipelineRefusals(migrations, ATTENDED_MIGRATIONS)).toEqual(
      [],
    );
  });
});

/** The pattern the phone check holds, read from the file. It uses nothing a JavaScript pattern reads otherwise. */
const phonePattern = new RegExp(
  /shop_phone_e164 ~ '([^']+)'/.exec(migration.sql)?.[1] ?? "(?!)",
);

/** The columns decision D2 of the M20 W4 plan grants, written out here and not read from the repository. */
const GRANTED_COLUMNS = [
  "locales",
  "default_locale",
  "display_name",
  "notification_address",
  "shop_phone_e164",
  "revision",
];

const DIGITS = Array.from({ length: 10 }, (_unused, digit) => String(digit));
const phoneCharacter = fc.constantFrom(...DIGITS, "+", " ", "-", "(", ")");
const typedPhone = fc.oneof(
  fc.string({ unit: phoneCharacter, maxLength: 24, size: "max" }),
  fc
    .tuple(
      fc.constantFrom("+", "+373", "0"),
      fc.string({
        unit: fc.constantFrom(...DIGITS),
        maxLength: 18,
        size: "max",
      }),
    )
    .map((parts) => parts.join("")),
);

describe("the phone check against the phone rule the save will use", () => {
  // The file is frozen once applied, so a number the rule saves and the table refuses could not be mended in place.
  it("holds the pattern that the table's refusals are judged by", () => {
    expect(phonePattern.source).toBe("^[+][1-9][0-9]{6,14}$");
  });

  it("matches every normal form the phone rule gives, whatever is typed", () => {
    fc.assert(
      fc.property(typedPhone, (entered) => {
        const result = normalisePhoneNumber(entered);
        fc.pre(result.ok);
        expect(result.normalForm).toMatch(phonePattern);
      }),
      { numRuns: 2_000, maxSkipsPerRun: 1_000 },
    );
  });

  it.each(["+1234567", "+123456789012345", "+373 69 123 456", "069123456"])(
    "matches the normal form of %s",
    (entered) => {
      const result = normalisePhoneNumber(entered);

      expect(result.ok && phonePattern.test(result.normalForm)).toBe(true);
    },
  );
});

describe("the runbook's grant for the two columns", () => {
  const runbook = readFileSync(
    new URL(
      "../../../docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md",
      import.meta.url,
    ),
    "utf8",
  );
  const start = runbook.indexOf(`## For \`${FILE_NAME}\``);
  const end = runbook.indexOf("\n## ", start + 1);
  const section = runbook.slice(start, end);

  it("is one statement, and grants app_designs update of exactly the six columns of decision D2", () => {
    expect(start).toBeGreaterThan(-1);
    expect(section.match(/^GRANT .*$/gm)).toEqual([
      `GRANT UPDATE (${GRANTED_COLUMNS.join(", ")}) ON public.organization_settings TO app_designs;`,
    ]);
  });
});
