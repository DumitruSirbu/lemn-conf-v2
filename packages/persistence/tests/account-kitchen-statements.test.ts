import { describe, expect, it } from "vitest";

import { exportedKitchenNotesStatement } from "../src/account-kitchen-notes-statement.js";
import {
  countListedStatement,
  deleteKitchenStatement,
  duplicateStatement,
  exportAllStatement,
  hideKitchenStatement,
  listFirstPageStatement,
  listPageAfterStatement,
  lockKitchenStatement,
  markSentStatement,
  measureExportStatement,
  renameStatement,
} from "../src/account-kitchen-statements.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import type { StatementListBuilder } from "../src/scoped-executor.js";
import { organizationPositionsOf } from "./support/organization-bound-positions.js";
import { tenantTablesWithoutOrganization } from "./support/organization-predicate-check.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * Every account-kitchen builder, built under one organization and then under another by the recording executor: each
 * statement binds the organization it was built under at every place it names one, and never the other.
 * The ids are far above any figure a statement binds (a limit, a bound), so a value equal to one is the organization.
 */
const ORGANIZATION_ONE = parseOrganizationId(9_000_001);
const ORGANIZATION_TWO = parseOrganizationId(9_000_002);
const ACCOUNT_ID = "A".repeat(21);
const DESIGN_ID = "D".repeat(21);
const COPY_ID = "C".repeat(21);
const CURSOR = { updatedAt: "2026-10-19T09:30:00.123456Z", id: "cursor-id" };

const BUILDERS: readonly (readonly [
  string,
  StatementListBuilder<RecordedStatement>,
])[] = [
  [
    "the first page",
    (scope) => [
      listFirstPageStatement(scope, { accountId: ACCOUNT_ID, limit: 12 }),
    ],
  ],
  [
    "the page after a cursor",
    (scope) => [
      listPageAfterStatement(scope, {
        accountId: ACCOUNT_ID,
        limit: 12,
        after: CURSOR,
      }),
    ],
  ],
  [
    "the count",
    (scope) => [countListedStatement(scope, { accountId: ACCOUNT_ID })],
  ],
  [
    "the measure",
    (scope) => [measureExportStatement(scope, { accountId: ACCOUNT_ID })],
  ],
  [
    "the export",
    (scope) => [exportAllStatement(scope, { accountId: ACCOUNT_ID })],
  ],
  [
    "the export's notes",
    (scope) => [
      exportedKitchenNotesStatement(scope, {
        accountId: ACCOUNT_ID,
        kitchenIds: [DESIGN_ID],
      }),
    ],
  ],
  [
    "the rename",
    (scope) => [
      renameStatement(scope, {
        accountId: ACCOUNT_ID,
        designId: DESIGN_ID,
        name: "Nou",
      }),
    ],
  ],
  [
    "the duplicate",
    (scope) => [
      duplicateStatement(scope, {
        accountId: ACCOUNT_ID,
        designId: DESIGN_ID,
        name: "Copie",
        copyId: COPY_ID,
      }),
    ],
  ],
  [
    "the lock",
    (scope) => [
      lockKitchenStatement(scope, {
        accountId: ACCOUNT_ID,
        designId: DESIGN_ID,
      }),
    ],
  ],
  [
    "the hide",
    (scope) => [
      hideKitchenStatement(scope, {
        accountId: ACCOUNT_ID,
        designId: DESIGN_ID,
      }),
    ],
  ],
  [
    "the delete",
    (scope) => [
      deleteKitchenStatement(scope, {
        accountId: ACCOUNT_ID,
        designId: DESIGN_ID,
      }),
    ],
  ],
  ["the sent mark", (scope) => [markSentStatement(scope, DESIGN_ID)]],
];

describe("the account-kitchen statement builders", () => {
  it.each(BUILDERS)(
    "%s binds the organization it was built under, and no other",
    async (_label, build) => {
      const [underOne] = await statementsBuiltUnder(ORGANIZATION_ONE, build);
      const [underTwo] = await statementsBuiltUnder(ORGANIZATION_TWO, build);

      expect(underOne?.values).toContain(ORGANIZATION_ONE);
      expect(underOne?.values).not.toContain(ORGANIZATION_TWO);
      expect(underTwo?.values).toContain(ORGANIZATION_TWO);
      expect(underTwo?.values).not.toContain(ORGANIZATION_ONE);
      expect(underTwo?.text).toBe(underOne?.text);
      expectEveryOrganizationPositionHolds(underOne, ORGANIZATION_ONE);
      expectEveryOrganizationPositionHolds(underTwo, ORGANIZATION_TWO);
    },
  );

  it.each([
    ["the hide", hideKitchenStatement],
    ["the delete", deleteKitchenStatement],
  ] as const)(
    "%s binds the retry flag false on the executor's first build",
    async (_label, statementOf) => {
      const [mark] = await statementsBuiltUnder(ORGANIZATION_ONE, (scope) => [
        statementOf(scope, { accountId: ACCOUNT_ID, designId: DESIGN_ID }),
      ]);

      expect(mark?.values).toContain(false);
      expect(mark?.values).not.toContain(true);
    },
  );
});

/** "And no other": each position the text names as the organization holds it, and each tenant table is tied to it. */
function expectEveryOrganizationPositionHolds(
  statement: RecordedStatement | undefined,
  organization: OrganizationId,
): void {
  if (statement === undefined) throw new Error("the builder made no statement");
  const positions = organizationPositionsOf(statement.numberedText);

  expect(positions.length).toBeGreaterThan(0);
  expect(positions.map((position) => statement.values[position])).toEqual(
    positions.map(() => organization),
  );
  expect(tenantTablesWithoutOrganization(statement, organization)).toEqual([]);
}
