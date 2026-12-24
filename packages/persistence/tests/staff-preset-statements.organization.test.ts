import { fc } from "@fast-check/vitest";
import { presetRoomOf } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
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
import type { PresetAuditInput } from "../src/staff-preset-statements.js";
import {
  madeFromKitchenEntryOf,
  planKitchenPreset,
  planReplacement,
} from "../src/staff-preset-store.js";
import type { StatementBuilder } from "../src/scoped-executor.js";
import {
  tenantReferenceCount,
  tenantTablesWithoutOrganization,
} from "./support/organization-predicate-check.js";
import { builtStatement } from "./support/preset-library-bound-support.js";
import { validId } from "./support/qa-m13-w5c-id-candidates.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
import {
  A_PNG,
  IDLE_LIFETIMES,
  designInRoomOf,
} from "./support/staff-preset-fixtures.js";

/**
 * M18 W6b-10 for the staff preset builders: whatever the inputs and whatever the executor's organization, every tenant
 * table a statement names (the presets, the bindings, the audit rows, and the session and account the actor is taken
 * from) is tied to that organization by a parameter that holds it. The check is read off the statement's text by
 * `organization-predicate-check.ts`; the last block shows the check can fail on these statements' own words.
 */
const SEED = 20261213;
const RUNS = 120;
const THE_BIGGEST_ORGANIZATION_ID = 2 ** 31;

const anyOrganization = fc
  .integer({ min: 1, max: THE_BIGGEST_ORGANIZATION_ID })
  .map(parseOrganizationId);
const HEX_DIGITS = [
  "0",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "a",
  "b",
  "c",
  "d",
  "e",
  "f",
];
const anySession = fc
  .array(fc.constantFrom(...HEX_DIGITS), {
    minLength: 64,
    maxLength: 64,
  })
  .map((digits) => ({
    sessionTokenHash: digits.join(""),
    idleLifetimeSeconds: IDLE_LIFETIMES,
  }));
const anyOrder = fc.array(validId, { minLength: 1, maxLength: 5 });

function anAudit(action: "preset-edited", presetId: string): PresetAuditInput {
  return {
    eventId: "E".repeat(21),
    entry: { action, detail: { presetId } },
  };
}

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

interface StaffBuilder {
  readonly name: string;
  readonly inputs: fc.Arbitrary<StatementBuilder<RecordedStatement>>;
  /** The tenant table references the statement is known to hold, so a check that finds none cannot pass. */
  readonly referenceCount: number;
}

const STAFF_BUILDERS: readonly StaffBuilder[] = [
  {
    name: "listLiveStatement",
    referenceCount: 1,
    inputs: fc.constant((scope) => listLiveStatement(scope)),
  },
  {
    name: "loadLiveImageStatement",
    referenceCount: 1,
    inputs: validId.map((id) => (scope) => loadLiveImageStatement(scope, id)),
  },
  {
    name: "loadLiveContentStatement",
    referenceCount: 2,
    inputs: validId.map((id) => (scope) => loadLiveContentStatement(scope, id)),
  },
  {
    name: "lockLivePresetsStatement",
    referenceCount: 1,
    inputs: fc.constant((scope) => lockLivePresetsStatement(scope)),
  },
  {
    name: "bindingOfStatement",
    referenceCount: 2,
    inputs: validId.map((id) => (scope) => bindingOfStatement(scope, id)),
  },
  {
    name: "setVisibilityStatement",
    referenceCount: 5,
    inputs: fc
      .record({
        session: anySession,
        presetId: validId,
        status: fc.constantFrom("published" as const, "hidden" as const),
      })
      .map(
        ({ session, presetId, status }) =>
          (scope) =>
            setVisibilityStatement(scope, {
              session,
              presetId,
              status,
              audit: anAudit("preset-edited", presetId),
            }),
      ),
  },
  {
    name: "moveShiftStatement",
    referenceCount: 5,
    inputs: fc.record({ session: anySession, order: anyOrder }).map(
      ({ session, order }) =>
        (scope) =>
          moveShiftStatement(scope, {
            session,
            expectedOrder: order,
            nextOrder: [...order].reverse(),
            audit: anAudit("preset-edited", order[0] ?? ""),
          }),
    ),
  },
  {
    name: "moveSettleStatement",
    referenceCount: 4,
    inputs: fc.record({ session: anySession, order: anyOrder }).map(
      ({ session, order }) =>
        (scope) =>
          moveSettleStatement(scope, {
            session,
            nextOrder: order,
            eventId: "E".repeat(21),
          }),
    ),
  },
  {
    name: "deleteAndClearStatement",
    referenceCount: 7,
    inputs: fc
      .record({ session: anySession, presetId: validId, order: anyOrder })
      .map(
        ({ session, presetId, order }) =>
          (scope) =>
            deleteAndClearStatement(scope, {
              session,
              presetId,
              expectedOrder: [presetId, ...order],
              remaining: order,
              audit: anAudit("preset-edited", presetId),
            }),
      ),
  },
  {
    name: "replaceContentStatement",
    referenceCount: 7,
    inputs: fc.record({ session: anySession, presetId: validId }).map(
      ({ session, presetId }) =>
        (scope) =>
          replaceContentStatement(scope, {
            plan: planReplacement({
              session,
              presetId,
              expectedRevision: 1,
              design: designInRoomOf("L"),
              thumbnail: A_PNG,
              thumbnailType: "image/png",
            }),
            audit: anAudit("preset-edited", presetId),
          }),
    ),
  },
  {
    name: "recordFromKitchenStatement",
    referenceCount: 6,
    inputs: fc
      .record({ session: anySession, presetId: validId, designId: validId })
      .map(({ session, presetId, designId }) => (scope) => {
        const plan = planKitchenPreset({
          session,
          preset: aKitchenPreset(),
          kitchen: { designId, subjectAccountId: null },
        });
        return recordFromKitchenStatement(scope, {
          session: plan.session,
          presetId,
          preset: plan.preset,
          documentJson: plan.documentJson,
          finishJson: plan.finishJson,
          kitchen: plan.kitchen,
          audit: {
            eventId: "E".repeat(21),
            entry: madeFromKitchenEntryOf(presetId),
          },
        });
      }),
  },
  {
    name: "bindWorkingCopyStatement",
    referenceCount: 5,
    inputs: fc
      .record({ session: anySession, presetId: validId, designId: validId })
      .map(
        ({ session, presetId, designId }) =>
          (scope) =>
            bindWorkingCopyStatement(scope, { session, presetId, designId }),
      ),
  },
];

describe.each(STAFF_BUILDERS)("$name", ({ inputs, referenceCount }) => {
  it("names the executor's organization on every tenant table it reads or writes, for any input and any organization", async () => {
    await fc.assert(
      fc.asyncProperty(anyOrganization, inputs, async (organization, build) => {
        const statement = await builtStatement(build, organization);

        expect(tenantReferenceCount(statement)).toBe(referenceCount);
        expect(
          tenantTablesWithoutOrganization(statement, organization),
        ).toEqual([]);
        expect(statement.values).toContain(organization);
      }),
      { seed: SEED, numRuns: RUNS },
    );
  });
});

describe("the organization check can fail on the staff statements' own words", () => {
  const ORGANIZATION = parseOrganizationId(7);
  const PRESET_ID = "P".repeat(21);
  const SESSION = {
    sessionTokenHash: "a".repeat(64),
    idleLifetimeSeconds: IDLE_LIFETIMES,
  };

  async function problemsOf(
    build: StatementBuilder<RecordedStatement>,
    organization: OrganizationId = ORGANIZATION,
  ): Promise<string[]> {
    return tenantTablesWithoutOrganization(
      await builtStatement(build, organization),
      organization,
    );
  }

  async function visibilityWithout(
    removed: string,
  ): Promise<RecordedStatement> {
    const statement = await builtStatement(
      (scope) =>
        setVisibilityStatement(scope, {
          session: SESSION,
          presetId: PRESET_ID,
          status: "hidden",
          audit: anAudit("preset-edited", PRESET_ID),
        }),
      ORGANIZATION,
    );
    const numbered = statement.numberedText.replace(removed, "");
    expect(numbered).not.toBe(statement.numberedText);
    return { ...statement, numberedText: numbered };
  }

  it("finds nothing wrong with the visibility change as written", async () => {
    expect(
      await problemsOf((scope) =>
        setVisibilityStatement(scope, {
          session: SESSION,
          presetId: PRESET_ID,
          status: "hidden",
          audit: anAudit("preset-edited", PRESET_ID),
        }),
      ),
    ).toEqual([]);
  });

  it("names the session of the actor when its predicate is taken out", async () => {
    const statement = await visibilityWithout("and s.organization_id = $");

    expect(tenantTablesWithoutOrganization(statement, ORGANIZATION)).toContain(
      "from account_sessions s",
    );
  });

  it("names the account of the actor when only its predicate is taken out", async () => {
    const statement = await visibilityWithout("and a.organization_id = $");
    const problems = tenantTablesWithoutOrganization(statement, ORGANIZATION);

    expect(problems).toContain("join accounts a");
    expect(problems).not.toContain("from account_sessions s");
  });

  it("names the presets update when its predicate is taken out", async () => {
    const statement = await builtStatement(
      (scope) =>
        setVisibilityStatement(scope, {
          session: SESSION,
          presetId: PRESET_ID,
          status: "hidden",
          audit: anAudit("preset-edited", PRESET_ID),
        }),
      ORGANIZATION,
    );
    const withoutUpdatePredicate = {
      ...statement,
      numberedText: statement.numberedText.replace(
        /and status in \('published','hidden'\)\s+and organization_id = \$\d+::bigint/,
        "and status in ('published','hidden')",
      ),
    };

    expect(withoutUpdatePredicate.numberedText).not.toBe(
      statement.numberedText,
    );
    expect(
      tenantTablesWithoutOrganization(withoutUpdatePredicate, ORGANIZATION),
    ).toEqual(["update presets"]);
  });

  it("names the audit insert whose column list leaves the organization out", async () => {
    const statement = await builtStatement(
      (scope) =>
        setVisibilityStatement(scope, {
          session: SESSION,
          presetId: PRESET_ID,
          status: "hidden",
          audit: anAudit("preset-edited", PRESET_ID),
        }),
      ORGANIZATION,
    );
    const withoutColumn = {
      ...statement,
      numberedText: statement.numberedText.replace(
        "detail, organization_id)",
        "detail)",
      ),
    };

    expect(withoutColumn.numberedText).not.toBe(statement.numberedText);
    expect(
      tenantTablesWithoutOrganization(withoutColumn, ORGANIZATION),
    ).toEqual(["into staff_audit_events"]);
  });

  it("names the join of the binding read whose predicate is on the other table", async () => {
    const statement = await builtStatement(
      (scope) => bindingOfStatement(scope, PRESET_ID),
      ORGANIZATION,
    );
    const withoutJoinPredicate = {
      ...statement,
      numberedText: statement.numberedText.replace(
        /and p\.organization_id = \$\d+::bigint/,
        "",
      ),
    };

    expect(withoutJoinPredicate.numberedText).not.toBe(statement.numberedText);
    expect(
      tenantTablesWithoutOrganization(withoutJoinPredicate, ORGANIZATION),
    ).toEqual(["join presets p"]);
  });
});
