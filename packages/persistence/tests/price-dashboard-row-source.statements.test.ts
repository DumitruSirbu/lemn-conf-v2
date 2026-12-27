import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import { createNeonPriceDashboardRowSource } from "../src/price-dashboard-row-source.js";
import {
  availabilityHeadStatement,
  translationDraftStatement,
  translationVersionPageStatement,
  unauditedTranslationVersionsStatement,
  versionPageStatement,
} from "../src/price-dashboard-row-statements.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import { statementsSentThroughTheExecutor } from "./support/executor-sent-statements.js";
import {
  CHANGE_COLUMNS,
  DEFAULTS_COLUMNS,
  HEAD_COLUMNS,
  SETTINGS_COLUMNS,
  VERSION_COLUMNS,
} from "./support/price-dashboard-export-columns.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  queryDriver,
  resetQueryDriver,
  type SentQuery,
} from "./support/mocked-neon-query-driver.js";
import {
  expectStatementNamesTheOrganization,
  organizationValuesNeededBy,
} from "./support/organization-predicate-census.js";
import { orderByNamesOfAnOutputColumn } from "./support/order-by-output-aliases.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

const PAGE_SIZE = 7;
const AFTER_SEQUENCE_NUMBER = "41";
const AFTER_REVISION = "9007199254740993";

interface Statement {
  readonly name: string;
  readonly table: string;
  readonly columns: readonly string[];
  readonly send: () => Promise<unknown>;
}

// Distinct from every other number a statement binds (the page size is 7), so a count of it is a count of the organization.
const ORGANIZATION = parseOrganizationId(11);

const source = () =>
  createNeonPriceDashboardRowSource(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
  );

const FIRST_VERSION_PAGE: Statement = {
  name: "the first page of versions",
  table: "price_book_versions",
  columns: VERSION_COLUMNS,
  send: () => source().fetchVersionPage({ pageSize: PAGE_SIZE }),
};
const LATER_VERSION_PAGE: Statement = {
  name: "a later page of versions",
  table: "price_book_versions",
  columns: VERSION_COLUMNS,
  send: () =>
    source().fetchVersionPage({
      afterSequenceNumber: AFTER_SEQUENCE_NUMBER,
      pageSize: PAGE_SIZE,
    }),
};
const FIRST_CHANGE_PAGE: Statement = {
  name: "the first page of the availability log",
  table: "catalogue_availability_changes",
  columns: CHANGE_COLUMNS,
  send: () => source().fetchAvailabilityChangePage({ pageSize: PAGE_SIZE }),
};
const LATER_CHANGE_PAGE: Statement = {
  name: "a later page of the availability log",
  table: "catalogue_availability_changes",
  columns: CHANGE_COLUMNS,
  send: () =>
    source().fetchAvailabilityChangePage({
      afterRevision: AFTER_REVISION,
      pageSize: PAGE_SIZE,
    }),
};

const PAGED_STATEMENTS: readonly Statement[] = [
  FIRST_VERSION_PAGE,
  LATER_VERSION_PAGE,
  FIRST_CHANGE_PAGE,
  LATER_CHANGE_PAGE,
];

const SINGLE_ROW_STATEMENTS: readonly Statement[] = [
  {
    name: "the availability head",
    table: "catalogue_availability_head",
    columns: HEAD_COLUMNS,
    send: () => source().fetchAvailabilityHead(),
  },
  {
    name: "the kitchen defaults",
    table: "kitchen_defaults",
    columns: DEFAULTS_COLUMNS,
    send: () => source().fetchKitchenDefaults(),
  },
];

const EVERY_STATEMENT = [...PAGED_STATEMENTS, ...SINGLE_ROW_STATEMENTS];

function normalised(statement: SentQuery): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

function selectedColumnsOf(statement: SentQuery): string[] {
  const text = normalised(statement);
  const listed = text.slice("select ".length, text.indexOf(" from "));
  return listed.split(",").map((item) => {
    const name = item.trim().split(/ as /).at(-1) ?? "";
    return name.replace(/^[a-z]\./, "");
  });
}

async function sentBy(
  statement: Statement,
  reply: unknown = [],
): Promise<SentQuery> {
  resetQueryDriver();
  answerQueryWith(reply);
  await statement.send().catch(() => undefined);
  expect(queryDriver.statements).toHaveLength(0);
  return statementsSentThroughTheExecutor()[0] ?? { text: "", values: [] };
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("the price dashboard export's statements", () => {
  it.each(EVERY_STATEMENT)(
    "$name selects exactly the table's columns",
    async (statement) => {
      expect(selectedColumnsOf(await sentBy(statement))).toEqual(
        statement.columns,
      );
    },
  );

  it.each(EVERY_STATEMENT)(
    "$name names its own table and no other: no join, no designs, no contact table",
    async (statement) => {
      const text = normalised(await sentBy(statement));

      expect(text.match(/\b(?:from|join) ([a-z_]+)/g)).toEqual([
        `from ${statement.table}`,
      ]);
      expect(text).not.toMatch(/designs|contact|draft/);
    },
  );

  it.each(EVERY_STATEMENT)(
    "$name names its columns: no star, nothing computed beyond the text of a bigint",
    async (statement) => {
      const sent = await sentBy(statement);
      const withoutBigintText = normalised(sent).replaceAll("::text", "");

      expect(sent.text).not.toContain("*");
      expect(withoutBigintText).not.toMatch(/\w\(/);
    },
  );

  it.each(EVERY_STATEMENT)(
    "$name reads every row of the organization: its predicates are the organization and, on a later page, the keyset bound (plan section 5.1)",
    async (statement) => {
      const sent = await sentBy(statement);
      const text = normalised(sent);

      expect(text).not.toMatch(/\bis (?:not )?null\b/);
      expect(text.match(/\bwhere\b/g)).toHaveLength(1);
      expect(text).toMatch(/\bwhere [a-z]\.organization_id = \?::bigint\b/);
      expect(text.match(/ and /g) ?? []).toHaveLength(
        text.includes(" > ?") ? 1 : 0,
      );
      expect(sent.values[0]).toBe(ORGANIZATION);
    },
  );

  it.each(EVERY_STATEMENT)(
    "$name leaves no reference to a tenant table without its organization predicate, and binds the executor's organization once for each",
    async (statement) => {
      expectStatementNamesTheOrganization(
        await sentBy(statement),
        ORGANIZATION,
      );
    },
  );

  it.each(EVERY_STATEMENT)(
    "$name selects the organization as text, so a file says whose rows it holds (M18 W7 D4)",
    async (statement) => {
      expect(normalised(await sentBy(statement))).toMatch(
        /\b[a-z]\.organization_id::text as organization_id\b/,
      );
    },
  );

  it.each(PAGED_STATEMENTS)(
    "$name sorts by the column, never by the text output of the same name",
    async (statement) => {
      const text = normalised(await sentBy(statement));

      expect(orderByNamesOfAnOutputColumn(text)).toEqual([]);
      expect(text).toMatch(/ order by [a-z]\.(?:sequence_number|revision) /);
    },
  );

  it("pages versions by keyset on sequence_number, as a bigint compared with the text of the last one", async () => {
    const firstSent = await sentBy(FIRST_VERSION_PAGE);
    const laterSent = await sentBy(LATER_VERSION_PAGE);

    expect(firstSent.values).toEqual([ORGANIZATION, PAGE_SIZE]);
    expect(laterSent.values).toEqual([
      ORGANIZATION,
      AFTER_SEQUENCE_NUMBER,
      PAGE_SIZE,
    ]);
    expect(normalised(laterSent)).toMatch(
      /where v\.organization_id = \?::bigint and v\.sequence_number > \?::bigint order by v\.sequence_number limit \?$/,
    );
  });

  it("pages the availability log by keyset on revision, without losing digits past 2^53", async () => {
    const firstSent = await sentBy(FIRST_CHANGE_PAGE);
    const laterSent = await sentBy(LATER_CHANGE_PAGE);

    expect(firstSent.values).toEqual([ORGANIZATION, PAGE_SIZE]);
    expect(laterSent.values).toEqual([ORGANIZATION, AFTER_REVISION, PAGE_SIZE]);
    expect(normalised(laterSent)).toMatch(
      /where c\.organization_id = \?::bigint and c\.revision > \?::bigint order by c\.revision limit \?$/,
    );
  });

  it("hands the rows back as the database gave them, nulls included", async () => {
    const defaults = {
      revision: "3",
      defaults: { any: "thing" },
      saved_at: "2026-01-01T00:00:00.000Z",
      saved_by_account_id: null,
    };
    resetQueryDriver();
    answerQueryWith([defaults]);

    expect(await source().fetchKitchenDefaults()).toEqual(defaults);
  });

  it.each(SINGLE_ROW_STATEMENTS)(
    "$name fails the export when the singleton row is absent, instead of exporting nothing",
    async (statement) => {
      resetQueryDriver();
      answerQueryWith([]);

      await expect(statement.send()).rejects.toThrow(/found 0 rows/);
    },
  );

  it.each(SINGLE_ROW_STATEMENTS)(
    "$name fails the export when the singleton holds more than one row",
    async (statement) => {
      resetQueryDriver();
      answerQueryWith([{ revision: "1" }, { revision: "2" }]);

      await expect(statement.send()).rejects.toThrow(/found 2 rows/);
    },
  );
});

describe("the settings read (M23 W2 S8)", () => {
  const SETTINGS: Statement = {
    name: "the organization settings",
    table: "organization_settings",
    columns: SETTINGS_COLUMNS,
    send: () => source().fetchOrganizationSettings(),
  };

  it("selects exactly the table's columns, the organization as text and the locales as jsonb", async () => {
    const text = normalised(await sentBy(SETTINGS));

    expect(selectedColumnsOf(await sentBy(SETTINGS))).toEqual(SETTINGS.columns);
    expect(text).toMatch(/\bs\.organization_id::text as organization_id\b/);
    expect(text).toMatch(/\bto_jsonb\(s\.locales\) as locales\b/);
  });

  it("names its own table and no other, names no star, and calls no function but the one that types the locales", async () => {
    const sent = await sentBy(SETTINGS);
    const text = normalised(sent);

    expect(text.match(/\b(?:from|join) ([a-z_]+)/g)).toEqual([
      "from organization_settings",
    ]);
    expect(sent.text).not.toContain("*");
    expect(text.replace("to_jsonb(", "").replaceAll("::text", "")).not.toMatch(
      /\w\(/,
    );
  });

  it("reads the organization's one row: a single predicate, the organization, bound once and first", async () => {
    const sent = await sentBy(SETTINGS);
    const text = normalised(sent);

    expect(text.match(/\bwhere\b/g)).toHaveLength(1);
    expect(text).toMatch(/\bwhere s\.organization_id = \?::bigint$/);
    expect(sent.values).toEqual([ORGANIZATION]);
    expectStatementNamesTheOrganization(sent, ORGANIZATION);
  });

  it("hands the row back as the database gave it, a null address included", async () => {
    const row = {
      organization_id: String(ORGANIZATION),
      locales: ["ro", "ru"],
      default_locale: "ro",
      display_name: "Lemnaria",
      notification_address: null,
      uses_deployment_notification_address: true,
      uses_deployment_shop_phone: true,
      uses_deployment_origin: true,
    };
    resetQueryDriver();
    answerQueryWith([row]);

    expect(await source().fetchOrganizationSettings()).toEqual(row);
  });

  it.each([
    ["absent", [], /organization_settings.*found 0 rows/],
    ["held twice", [{ locales: [] }, { locales: [] }], /found 2 rows/],
  ])(
    "fails the export when the row is %s, naming the table, instead of exporting no settings",
    async (_name, reply, message) => {
      resetQueryDriver();
      answerQueryWith(reply);

      await expect(SETTINGS.send()).rejects.toThrow(message);
    },
  );
});

describe("the translation reads and the cross-check (W6a-1, W6a-2)", () => {
  const BUILT = statementsBuiltUnder(ORGANIZATION, (scope) => [
    translationVersionPageStatement(scope, { pageSize: PAGE_SIZE }),
    translationVersionPageStatement(scope, {
      afterSequenceNumber: AFTER_SEQUENCE_NUMBER,
      pageSize: PAGE_SIZE,
    }),
    translationDraftStatement(scope),
    unauditedTranslationVersionsStatement(scope),
  ]);

  it("names the organization on every table each one reads, the audit log of the cross-check included, and binds the executor's alone", async () => {
    const built = await BUILT;

    expect(built).toHaveLength(4);
    for (const statement of built) {
      expectStatementNamesTheOrganization(statement, ORGANIZATION);
    }
    const [, , , crossCheck] = built;
    expect(normalised(crossCheck as SentQuery)).toContain(
      "from staff_audit_events e where e.organization_id = ?::bigint",
    );
    expect(organizationValuesNeededBy(crossCheck?.text ?? "")).toBe(2);
  });

  it("selects the organization as text on the translation reads too, and not on the cross-check, whose answer never enters the file", async () => {
    const [versions, laterVersions, draft, crossCheck] = (await BUILT).map(
      normalised,
    );
    const exportsItsOrganization =
      /\b[a-z]\.organization_id::text as organization_id\b/;

    expect(versions).toMatch(exportsItsOrganization);
    expect(laterVersions).toMatch(exportsItsOrganization);
    expect(draft).toMatch(exportsItsOrganization);
    expect(crossCheck).not.toMatch(exportsItsOrganization);
  });

  it("takes the organization from the scope alone: a second organization handed to a builder does not compile", async () => {
    await statementsBuiltUnder(ORGANIZATION, (scope) => [
      // @ts-expect-error a builder reads its organization from its scope, and takes no other
      availabilityHeadStatement(scope, parseOrganizationId(12)),
      // @ts-expect-error a builder reads its organization from its scope, and takes no other
      versionPageStatement(scope, { pageSize: 1 }, parseOrganizationId(12)),
    ]);
  });
});
