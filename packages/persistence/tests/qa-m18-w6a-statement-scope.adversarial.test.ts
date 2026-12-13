import { describe, expect, it } from "vitest";

import { appendPriceVersionStatement } from "../src/append-price-version-for-tests.js";
import {
  readAvailabilityAtStatement,
  readCurrentAvailabilityStatement,
  setItemActiveStatement,
} from "../src/catalogue-availability-statements.js";
import {
  readKitchenDefaultsStatement,
  saveKitchenDefaultsStatement,
} from "../src/kitchen-defaults-statements.js";
import {
  countDesignsChoosingTierStatement,
  countDesignsPlacingBodiesStatement,
  readDesignPageStatement,
} from "../src/kitchen-usage-statements.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import {
  deletedItemsJsonOf,
  listVersionsStatement,
  publishStatement,
  readActiveVersionStatement,
  readDraftStatement,
  readVersionStatement,
  seedPriceBookStatement,
  writeDraftStatement,
} from "../src/price-book-statements.js";
import {
  availabilityHeadStatement,
  changePageStatement,
  kitchenDefaultsExportStatement,
  translationDraftStatement,
  translationVersionPageStatement,
  unauditedTranslationVersionsStatement,
  versionPageStatement,
} from "../src/price-dashboard-row-statements.js";
import {
  isMarkerHeldStatement,
  readAcknowledgedStatement,
  recordAcknowledgedStatement,
  recordIfAbsentStatement,
} from "../src/price-notice-statements.js";
import { prepareStaffAuditRecord } from "../src/staff-audit-store.js";
import { referencesWithoutAnOrganizationPredicate } from "./support/organization-predicate-census.js";
import { scopeProblemsIn } from "./support/qa-m18-w6a-scope-census.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * W6a-2, read a second way (plan section 8, risk 1: "QA attacks W6a-2's census first"). The implementers' census
 * counts predicates over a statement's whole text and is fed ten price-book builders; the availability, defaults and
 * notice builders are checked by `toContain` alone. This file runs EVERY builder of the family through a census that
 * asks each table reference for a predicate of its own scope, bound to the scope's organization, and proves that census
 * refuses the shapes a wrong statement would take.
 *
 * The organization is 7919, a number no page size, limit or revision here equals.
 */
const ORGANIZATION = parseOrganizationId(7919);
const DESIGN_ID = "D".repeat(21);
const VERSION_ID = "V".repeat(21);
const LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};

function anAudit() {
  return prepareStaffAuditRecord({
    sessionTokenHash: "a".repeat(64),
    idleLifetimeSeconds: LIFETIMES,
    entry: {
      action: "price-draft-changed",
      detail: { changeKind: "depth-rule" },
    } as never,
    designId: null,
    subjectAccountId: null,
  });
}

const PUBLISH_INPUT = {
  expectedDraftRevision: "3",
  expectedActiveSequence: "4",
  expectedAvailabilityRevision: "7",
  versionId: VERSION_ID,
  label: "L",
  note: "",
  bookJson: "{}",
  changeSummaryJson: "[]",
  changeCount: 0,
  createdItemKinds: ["hardware", "accessory"],
  createdItemIds: ["premium-plus", "plinth-light"],
  detailJson: "{}",
};

function deletedItemsJson(): string {
  return deletedItemsJsonOf([
    { item: { kind: "material", tierId: "pal" } },
    { item: { kind: "accessory", accessoryId: "handle-x" }, buildIds: ["b1"] },
  ] as never);
}

/** Every builder of the family's seven statement modules, with a name. */
async function everyBuilder(): Promise<
  readonly (readonly [string, RecordedStatement])[]
> {
  const statements = await statementsBuiltUnder(ORGANIZATION, (scope) => [
    readActiveVersionStatement(scope),
    readVersionStatement(scope, VERSION_ID),
    listVersionsStatement(scope, { offset: 0, limit: 20 }),
    readDraftStatement(scope),
    writeDraftStatement(scope, {
      expectedRevision: "3",
      changesJson: "[]",
      detailJson: "{}",
      audit: anAudit(),
    }),
    publishStatement(scope, {
      ...PUBLISH_INPUT,
      deletedItemsJson: deletedItemsJson(),
      audit: anAudit(),
    }),
    publishStatement(scope, {
      ...PUBLISH_INPUT,
      createdItemKinds: [],
      createdItemIds: [],
      deletedItemsJson: "[]",
      audit: anAudit(),
    }),
    seedPriceBookStatement(scope, {
      versionId: VERSION_ID,
      label: "L",
      note: "",
      bookJson: "{}",
      ownerAccountId: "o".repeat(21),
    }),
    readCurrentAvailabilityStatement(scope),
    readAvailabilityAtStatement(scope, "5"),
    setItemActiveStatement(scope, {
      expectedRevision: "3",
      itemKind: "hardware",
      itemId: "premium-plus",
      active: false,
      detailJson: "{}",
      audit: anAudit(),
    }),
    readKitchenDefaultsStatement(scope),
    saveKitchenDefaultsStatement(scope, {
      expectedRevision: "3",
      expectedAvailabilityRevision: "7",
      defaultsJson: "{}",
      detailJson: "{}",
      audit: anAudit(),
    }),
    readAcknowledgedStatement(scope, DESIGN_ID),
    recordIfAbsentStatement(scope, {
      designId: DESIGN_ID,
      versionId: VERSION_ID,
      availabilityRevision: "7",
    }),
    isMarkerHeldStatement(scope, DESIGN_ID),
    recordAcknowledgedStatement(scope, {
      designId: DESIGN_ID,
      versionId: VERSION_ID,
      availabilityRevision: "7",
    }),
    countDesignsChoosingTierStatement(scope, {
      settingKey: "materialTierId",
      tierId: "pal",
      isFallback: true,
    }),
    countDesignsPlacingBodiesStatement(scope, ["base", "wall"]),
    readDesignPageStatement(scope, { afterId: "", pageSize: 11 }),
    versionPageStatement(scope, { pageSize: 2 }),
    versionPageStatement(scope, { afterSequenceNumber: "4", pageSize: 2 }),
    changePageStatement(scope, { pageSize: 13 }),
    changePageStatement(scope, { afterRevision: "9", pageSize: 13 }),
    availabilityHeadStatement(scope),
    kitchenDefaultsExportStatement(scope),
    translationVersionPageStatement(scope, { pageSize: 2 }),
    translationVersionPageStatement(scope, {
      afterSequenceNumber: "4",
      pageSize: 2,
    }),
    translationDraftStatement(scope),
    unauditedTranslationVersionsStatement(scope),
  ]);
  return statements.map((statement, index) => [NAMES[index] ?? "?", statement]);
}

const NAMES = [
  "readActiveVersion",
  "readVersion",
  "listVersions",
  "readDraft",
  "writeDraft",
  "publish (created and deleted items)",
  "publish (nothing created or deleted)",
  "seedPriceBook",
  "readCurrentAvailability",
  "readAvailabilityAt",
  "setItemActive",
  "readKitchenDefaults",
  "saveKitchenDefaults",
  "readAcknowledged",
  "recordIfAbsent",
  "isMarkerHeld",
  "recordAcknowledged",
  "countDesignsChoosingTier",
  "countDesignsPlacingBodies",
  "readDesignPage",
  "versionPage (first)",
  "versionPage (keyset)",
  "changePage (first)",
  "changePage (keyset)",
  "availabilityHead",
  "kitchenDefaultsExport",
  "translationVersionPage (first)",
  "translationVersionPage (keyset)",
  "translationDraft",
  "unauditedTranslationVersions",
];

describe("every builder of the price-dashboard family names the scope's organization in each scope it reads or writes (W6a-2)", () => {
  it("meets the scope-aware census on all of them, under an organization no other bound number equals", async () => {
    const built = await everyBuilder();

    expect(built).toHaveLength(NAMES.length);
    for (const [name, statement] of built) {
      expect(scopeProblemsIn(statement, ORGANIZATION), name).toEqual([]);
    }
  });

  it("binds no organization other than the scope's, and binds it at least once in every statement", async () => {
    const built = await everyBuilder();

    for (const [name, statement] of built) {
      const organizations = statement.values.filter(
        (value) => value === ORGANIZATION,
      );
      expect(organizations.length, name).toBeGreaterThan(0);
      expect(statement.values, name).not.toContain(7920);
    }
  });

  it("lists organization_id in every insert, whatever the statement's other inserts are", async () => {
    const built = await everyBuilder();
    const insertCount = (text: string) =>
      [...text.toLowerCase().matchAll(/insert into/g)].length;
    const listedCount = (text: string) =>
      [
        ...text
          .toLowerCase()
          .replace(/\s+/g, " ")
          .matchAll(
            /insert into [a-z_]+(?: as [a-z_]+)? \(\s*organization_id,/g,
          ),
      ].length;

    for (const [name, statement] of built) {
      expect(listedCount(statement.text), name).toBe(
        insertCount(statement.text),
      );
    }
  });

  it("holds the append helper to one ruled exception: its whole-table max, and nothing else unscoped", async () => {
    const statements = await statementsBuiltUnder(ORGANIZATION, (scope) => [
      appendPriceVersionStatement(scope, {
        versionId: VERSION_ID,
        bookJson: "{}",
        publishedByAccountId: "p".repeat(21),
      }),
    ]);

    expect(statements).toHaveLength(1);
    expect(
      statements.flatMap((statement) =>
        scopeProblemsIn(statement, ORGANIZATION),
      ),
    ).toEqual(["price_book_versions: no predicate in its own scope"]);
  });
});

describe("every predicate of every builder is load-bearing: the census goes red when any one of them is removed", () => {
  const PREDICATE = /(?:[a-z_]+\.)?organization_id = \$\d+::bigint/g;
  const LISTED_FIRST = /\(\s*organization_id,\s*/;

  it("names a problem for each single predicate removed from each builder's statement", async () => {
    const built = await everyBuilder();
    let removals = 0;

    for (const [name, statement] of built) {
      const occurrences = [...statement.numberedText.matchAll(PREDICATE)];
      for (const occurrence of occurrences) {
        const mutated = {
          ...statement,
          numberedText:
            statement.numberedText.slice(0, occurrence.index) +
            "true" +
            statement.numberedText.slice(
              occurrence.index + occurrence[0].length,
            ),
        };
        removals += 1;

        expect(
          scopeProblemsIn(mutated, ORGANIZATION),
          `${name}: with \`${occurrence[0]}\` removed`,
        ).not.toEqual([]);
      }
    }

    expect(removals).toBeGreaterThan(60);
  });

  it("names a problem for each insert whose column list loses organization_id", async () => {
    const built = await everyBuilder();
    let removals = 0;

    for (const [name, statement] of built) {
      if (!LISTED_FIRST.test(statement.numberedText)) continue;
      removals += 1;
      const mutated = {
        ...statement,
        numberedText: statement.numberedText.replace(LISTED_FIRST, "(  "),
      };

      expect(scopeProblemsIn(mutated, ORGANIZATION), name).not.toEqual([]);
    }

    expect(removals).toBeGreaterThan(5);
  });
});

describe("the census refuses the statements a wrong builder would write", () => {
  const ORG = ORGANIZATION;
  const statementOf = (text: string, values: unknown[] = [ORG, ORG, ORG]) => ({
    numberedText: text,
    values,
  });
  const refused = (text: string, values?: unknown[]) =>
    scopeProblemsIn(statementOf(text, values), ORG);

  it("passes a statement that is whole, so the refusals below are the shapes and not the harness", () => {
    expect(
      refused(
        "select v.id from price_book_versions v where v.organization_id = $1::bigint and v.id = $2::text",
      ),
    ).toEqual([]);
  });

  it("refuses a reference with no predicate", () => {
    expect(
      refused("select v.id from price_book_versions v where v.id = $2::text"),
    ).toHaveLength(1);
  });

  it("refuses a predicate that stands in a sub-select the reference does not own", () => {
    const problems = refused(
      "select v.id from price_book_versions v where v.id = $2::text and exists (select 1 from accounts a where a.organization_id = $1::bigint and v.organization_id = $1::bigint)",
    );

    expect(problems.join(" ")).toContain("price_book_versions v");
  });

  it("refuses a predicate that belongs to a sibling CTE", () => {
    const problems = refused(
      "with a as (select 1 from designs d where d.organization_id = $1::bigint), b as (select d.id from designs d where d.id = $2::text) select 1",
    );

    expect(problems).toEqual(["designs d: no predicate in its own scope"]);
  });

  it("refuses a predicate qualified by another table's alias", () => {
    expect(
      refused(
        "select 1 from price_book_versions v join accounts a on a.id = v.published_by_account_id where a.organization_id = $1::bigint",
      ),
    ).toEqual(["price_book_versions v: no predicate in its own scope"]);
  });

  it("refuses a bare predicate when two references share the scope, because it could be either's", () => {
    expect(
      refused(
        "select 1 from price_book_versions join accounts on accounts.id = price_book_versions.published_by_account_id where organization_id = $1::bigint",
      ),
    ).toHaveLength(2);
  });

  it("refuses a predicate that is one side of an or", () => {
    expect(
      refused(
        "select v.id from price_book_versions v where v.organization_id = $1::bigint or v.id = $2::text",
      ),
    ).toEqual(["price_book_versions v: its scope holds an or"]);
  });

  it("refuses a predicate bound to another number", () => {
    expect(
      refused(
        "select v.id from price_book_versions v where v.organization_id = $1::bigint",
        [2],
      ),
    ).toEqual([
      "price_book_versions v: predicate is not bound to the organization",
    ]);
  });

  it("refuses a comma join and a using clause, which the reference reader cannot see", () => {
    expect(
      refused(
        "select 1 from accounts a, designs where a.organization_id = $1::bigint",
      ),
    ).toEqual(["designs: named where no reference is read"]);
    expect(
      refused(
        "delete from price_book_versions using designs where designs.id = $1",
      ).length,
    ).toBeGreaterThan(0);
  });

  it("refuses an insert that lists the column second, omits it, or takes another number first", () => {
    expect(
      refused(
        "insert into design_price_notices (design_id, organization_id) select $2::text, $1::bigint",
      ),
    ).toEqual([
      "insert into design_price_notices: organization_id is not listed first",
    ]);
    expect(
      refused(
        "insert into design_price_notices as n (design_id) values ($2::text)",
      ),
    ).toHaveLength(1);
    expect(
      refused(
        "insert into design_price_notices (organization_id, design_id) select $1::bigint, $2::text",
        [2, "x"],
      ),
    ).toEqual([
      "insert into design_price_notices: its first value is not the organization",
    ]);
  });

  it("reads an insert with an alias, as the notice upsert writes one", () => {
    expect(
      refused(
        "insert into design_price_notices as notice (organization_id, design_id) select $1::bigint, $2::text on conflict (design_id) do update set x = 1",
        [ORG, "x"],
      ),
    ).toEqual([]);
  });
});

describe("the implementers' census (organization-predicate-census.ts), attacked in its own words", () => {
  it("names the second table of `from t join u x` when the first has no alias, and its predicate is missing", () => {
    const omitted =
      "select 1 from price_book_versions join accounts a on a.id = price_book_versions.published_by_account_id where organization_id = ?::bigint";

    expect(referencesWithoutAnOrganizationPredicate(omitted)).toEqual([
      "accounts a",
    ]);
  });

  it("names the unfiltered one of two references that share an alias", () => {
    const sibling =
      "with a as (select 1 from designs d where d.organization_id = ?::bigint), b as (select d.id from designs d where d.id = ?::text) select 1";

    expect(referencesWithoutAnOrganizationPredicate(sibling)).toEqual([
      "designs d",
    ]);
  });
});
