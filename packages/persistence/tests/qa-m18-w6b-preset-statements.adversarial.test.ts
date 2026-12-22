import { isDeepStrictEqual } from "node:util";

import { presetRoomOf } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { presetRowPageStatement } from "../src/preset-row-source.js";
import {
  insertUnlessHeldStatement,
  selectPublishedImageStatement,
  selectPublishedNearStatement,
  selectPublishedStatement,
} from "../src/preset-statements.js";
import type { StatementBuilder } from "../src/scoped-executor.js";
import {
  bindWorkingCopyStatement,
  bindingOfStatement,
  deleteAndClearStatement,
  listLiveStatement,
  loadLiveContentStatement,
  loadLiveImageStatement,
  lockLivePresetsStatement,
  moveSettleStatement,
  moveShiftStatement,
  recordFromKitchenStatement,
  replaceContentStatement,
  setVisibilityStatement,
} from "../src/staff-preset-statements.js";
import {
  madeFromKitchenEntryOf,
  planKitchenPreset,
  planReplacement,
} from "../src/staff-preset-store.js";
import { organizationPositionsOf } from "./support/organization-bound-positions.js";
import {
  tenantReferenceCount,
  tenantTablesWithoutOrganization,
} from "./support/organization-predicate-check.js";
import { aPresetIn, neighbourhoodOf } from "./support/preset-order-model.js";
import { builtStatement } from "./support/preset-library-bound-support.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
import {
  A_PNG,
  IDLE_LIFETIMES,
  designInRoomOf,
} from "./support/staff-preset-fixtures.js";

/**
 * M18 W6b-10, adversarially. Two sweeps over every builder of Table A's preset half:
 *
 * 1. The text never holds the organization: built under two organizations the statement is the same words, and the two
 *    parameter lists differ exactly where the text names the organization: in every predicate and every inserted
 *    organization column, and nowhere else (so it is bound, never spliced, and a position bound to a constant shows).
 * 2. Every organization predicate is load-bearing: take out each one alone (or the organization column of each insert)
 *    and the statement rule's check must name a table. A predicate whose removal goes unnoticed is either redundant or a
 *    blind spot of the check; both are findings.
 */
const ORGANIZATION_ONE = parseOrganizationId(1_000_003);
const ORGANIZATION_TWO = parseOrganizationId(1_000_004);
const SESSION = {
  sessionTokenHash: "a".repeat(64),
  idleLifetimeSeconds: IDLE_LIFETIMES,
};
const ID = "P".repeat(21);
const OTHER_ID = "Q".repeat(21);
const AUDIT = {
  eventId: "E".repeat(21),
  entry: { action: "preset-edited" as const, detail: { presetId: ID } },
};
const ROOM = { shape: "L" as const, walls: { aMm: 3200, bMm: 2400 } };

function aKitchenPreset() {
  const design = designInRoomOf("L");
  const { shape, walls, heightMm } = presetRoomOf(design);
  return {
    shape,
    walls,
    heightMm,
    design,
    thumbnail: A_PNG,
    thumbnailType: "image/png" as const,
  };
}

const BUILDERS: readonly (readonly [
  string,
  StatementBuilder<RecordedStatement>,
])[] = [
  [
    "insertUnlessHeldStatement",
    (scope) =>
      insertUnlessHeldStatement(scope, {
        id: ID,
        preset: aPresetIn(ROOM),
        documentJson: "{}",
        finishJson: null,
      }),
  ],
  [
    "selectPublishedNearStatement",
    (scope) =>
      selectPublishedNearStatement(scope, neighbourhoodOf(ROOM, 100, 8)),
  ],
  ["selectPublishedStatement", (scope) => selectPublishedStatement(scope, ID)],
  [
    "selectPublishedImageStatement",
    (scope) => selectPublishedImageStatement(scope, ID),
  ],
  [
    "presetRowPageStatement, first page",
    (scope) => presetRowPageStatement(scope, { pageSize: 5 }),
  ],
  [
    "presetRowPageStatement, after an id",
    (scope) => presetRowPageStatement(scope, { afterId: ID, pageSize: 5 }),
  ],
  ["listLiveStatement", (scope) => listLiveStatement(scope)],
  ["loadLiveImageStatement", (scope) => loadLiveImageStatement(scope, ID)],
  ["loadLiveContentStatement", (scope) => loadLiveContentStatement(scope, ID)],
  ["lockLivePresetsStatement", (scope) => lockLivePresetsStatement(scope)],
  ["bindingOfStatement", (scope) => bindingOfStatement(scope, ID)],
  [
    "setVisibilityStatement",
    (scope) =>
      setVisibilityStatement(scope, {
        session: SESSION,
        presetId: ID,
        status: "hidden",
        audit: AUDIT,
      }),
  ],
  [
    "moveShiftStatement",
    (scope) =>
      moveShiftStatement(scope, {
        session: SESSION,
        expectedOrder: [ID, OTHER_ID],
        nextOrder: [OTHER_ID, ID],
        audit: AUDIT,
      }),
  ],
  [
    "moveSettleStatement",
    (scope) =>
      moveSettleStatement(scope, {
        session: SESSION,
        nextOrder: [OTHER_ID, ID],
        eventId: AUDIT.eventId,
      }),
  ],
  [
    "deleteAndClearStatement",
    (scope) =>
      deleteAndClearStatement(scope, {
        session: SESSION,
        presetId: ID,
        expectedOrder: [ID, OTHER_ID],
        remaining: [OTHER_ID],
        audit: AUDIT,
      }),
  ],
  [
    "replaceContentStatement",
    (scope) =>
      replaceContentStatement(scope, {
        plan: planReplacement({
          session: SESSION,
          presetId: ID,
          expectedRevision: 1,
          design: designInRoomOf("L"),
          thumbnail: A_PNG,
          thumbnailType: "image/png",
        }),
        audit: AUDIT,
      }),
  ],
  [
    "recordFromKitchenStatement",
    (scope) => {
      const plan = planKitchenPreset({
        session: SESSION,
        preset: aKitchenPreset(),
        kitchen: { designId: OTHER_ID, subjectAccountId: null },
      });
      return recordFromKitchenStatement(scope, {
        session: plan.session,
        presetId: ID,
        preset: plan.preset,
        documentJson: plan.documentJson,
        finishJson: plan.finishJson,
        kitchen: plan.kitchen,
        audit: { eventId: AUDIT.eventId, entry: madeFromKitchenEntryOf(ID) },
      });
    },
  ],
  [
    "bindWorkingCopyStatement",
    (scope) =>
      bindWorkingCopyStatement(scope, {
        session: SESSION,
        designId: OTHER_ID,
        presetId: ID,
      }),
  ],
];

const ORGANIZATION_PREDICATE =
  /(?:\b[a-z]+\.)?organization_id = \$(\d+)::bigint/g;
const INSERT_COLUMN_LIST = new RegExp(
  `\\binto (${TENANT_TABLES.join("|")}) \\(([^)]*)\\)`,
  "g",
);

describe.each(BUILDERS)("%s", (_name, build) => {
  it("builds the same text under two organizations", async () => {
    const one = await builtStatement(build, ORGANIZATION_ONE);
    const two = await builtStatement(build, ORGANIZATION_TWO);

    expect(two.numberedText).toBe(one.numberedText);
    expect(two.text).toBe(one.text);
    expect(one.numberedText).not.toContain(String(ORGANIZATION_ONE));
  });

  it("differs in parameters exactly where the organization stands", async () => {
    const one = await builtStatement(build, ORGANIZATION_ONE);
    const two = await builtStatement(build, ORGANIZATION_TWO);

    expect(two.values).toHaveLength(one.values.length);
    const differing = one.values.flatMap((value, index) =>
      isDeepStrictEqual(value, two.values[index]) ? [] : [index],
    );
    expect(differing.length).toBeGreaterThan(0);
    expect(differing).toEqual(organizationPositionsOf(one.numberedText));
    for (const index of differing) {
      expect(one.values[index]).toBe(ORGANIZATION_ONE);
      expect(two.values[index]).toBe(ORGANIZATION_TWO);
    }
  });

  it("names a table when any one organization predicate, or any inserted organization column, is taken out", async () => {
    const statement = await builtStatement(build, ORGANIZATION_ONE);
    const mutants = mutantsOf(statement, ORGANIZATION_ONE);

    expect(mutants.length).toBeGreaterThan(0);
    const unnoticed = mutants
      .filter(
        ({ mutated }) =>
          tenantTablesWithoutOrganization(mutated, ORGANIZATION_ONE).length ===
          0,
      )
      .map(({ removed }) => removed);
    expect(unnoticed).toEqual([]);
  });

  it("ties every tenant table to the organization in the statement as built", async () => {
    const statement = await builtStatement(build, ORGANIZATION_ONE);

    expect(tenantReferenceCount(statement)).toBeGreaterThan(0);
    expect(
      tenantTablesWithoutOrganization(statement, ORGANIZATION_ONE),
    ).toEqual([]);
  });
});

interface Mutant {
  readonly removed: string;
  readonly mutated: RecordedStatement;
}

function mutantsOf(
  statement: RecordedStatement,
  organization: OrganizationId,
): Mutant[] {
  const text = statement.numberedText;
  const predicates = [...text.matchAll(ORGANIZATION_PREDICATE)]
    .filter(
      ([, parameter]) =>
        statement.values[Number(parameter) - 1] === organization,
    )
    .map((match) => ({
      removed: `${match[0]} at ${String(match.index)}`,
      numberedText:
        text.slice(0, match.index) +
        "true" +
        text.slice(match.index + match[0].length),
    }));
  const columns = [...text.matchAll(INSERT_COLUMN_LIST)].map((match) => {
    const list = (match[2] ?? "")
      .split(",")
      .map((column) => column.trim())
      .filter((column) => column !== "organization_id")
      .join(", ");
    return {
      removed: `organization_id column of ${match[1] ?? ""}`,
      numberedText: text.replace(match[0], `into ${match[1] ?? ""} (${list})`),
    };
  });
  return [...predicates, ...columns].map(({ removed, numberedText }) => ({
    removed,
    mutated: { ...statement, numberedText },
  }));
}
