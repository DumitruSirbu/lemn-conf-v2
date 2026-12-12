import { fc } from "@fast-check/vitest";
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
  tenantReferenceCount,
  tenantTablesWithoutOrganization,
} from "./support/organization-predicate-check.js";
import { builtStatement } from "./support/preset-library-bound-support.js";
import {
  aPresetIn,
  anyRoomOf,
  neighbourhoodOf,
} from "./support/preset-order-model.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * M18 W6b-10 for the public preset builders: whatever the inputs and whatever the executor's organization, every tenant
 * table a statement names is tied to that organization by a parameter that holds it. The check is read off the
 * statement's text by `organization-predicate-check.ts`; the last block shows the check can fail.
 */
const SEED = 20261212;
const RUNS = 120;
const WALL_LENGTHS_MM = [2400, 3200, 4000];
const THE_BIGGEST_ORGANIZATION_ID = 2 ** 31;

const anyOrganization = fc
  .integer({ min: 1, max: THE_BIGGEST_ORGANIZATION_ID })
  .map(parseOrganizationId);
const anyId = fc.string({ minLength: 1, maxLength: 21 });
const anyRoom = anyRoomOf(WALL_LENGTHS_MM);

interface PublicBuilder {
  readonly name: string;
  readonly inputs: fc.Arbitrary<StatementBuilder<RecordedStatement>>;
  /** The tenant table references the statement is known to hold, so a check that finds none cannot pass. */
  readonly referenceCount: number;
}

const PUBLIC_BUILDERS: readonly PublicBuilder[] = [
  {
    name: "insertUnlessHeldStatement",
    referenceCount: 4,
    inputs: fc
      .record({ room: anyRoom, id: anyId, documentJson: fc.json() })
      .map(
        ({ room, id, documentJson }) =>
          (scope) =>
            insertUnlessHeldStatement(scope, {
              id,
              preset: aPresetIn(room),
              documentJson,
              finishJson: null,
            }),
      ),
  },
  {
    name: "selectPublishedNearStatement",
    referenceCount: 1,
    inputs: fc
      .record({
        room: anyRoom,
        windowMm: fc.nat({ max: 100_000 }),
        limit: fc.integer({ min: 1, max: 12 }),
      })
      .map(
        ({ room, windowMm, limit }) =>
          (scope) =>
            selectPublishedNearStatement(
              scope,
              neighbourhoodOf(room, windowMm, limit),
            ),
      ),
  },
  {
    name: "selectPublishedStatement",
    referenceCount: 1,
    inputs: anyId.map((id) => (scope) => selectPublishedStatement(scope, id)),
  },
  {
    name: "selectPublishedImageStatement",
    referenceCount: 1,
    inputs: anyId.map(
      (id) => (scope) => selectPublishedImageStatement(scope, id),
    ),
  },
  {
    name: "presetRowPageStatement, first page",
    referenceCount: 1,
    inputs: fc
      .integer({ min: 1, max: 500 })
      .map(
        (pageSize) => (scope) => presetRowPageStatement(scope, { pageSize }),
      ),
  },
  {
    name: "presetRowPageStatement, a later page",
    referenceCount: 1,
    inputs: fc
      .record({ afterId: anyId, pageSize: fc.integer({ min: 1, max: 500 }) })
      .map((query) => (scope) => presetRowPageStatement(scope, query)),
  },
];

describe.each(PUBLIC_BUILDERS)("$name", ({ inputs, referenceCount }) => {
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

describe("the organization check can fail", () => {
  const ORGANIZATION = parseOrganizationId(7);
  const OTHER_ORGANIZATION = parseOrganizationId(8);
  const ID = "x".repeat(21);

  async function problemsOf(
    build: StatementBuilder<RecordedStatement>,
    organization: OrganizationId = ORGANIZATION,
  ): Promise<string[]> {
    return tenantTablesWithoutOrganization(
      await builtStatement(build, organization),
      organization,
    );
  }

  it("finds nothing wrong with the public load as written", async () => {
    expect(
      await problemsOf((scope) => selectPublishedStatement(scope, ID)),
    ).toEqual([]);
  });

  it("names a read that leaves the organization out", async () => {
    const problems = await problemsOf(
      ({ sql }) => sql`
      select id from presets where id = ${ID} and status = 'published'
    `,
    );

    expect(problems).toEqual(["from presets"]);
  });

  it("names the one sub-select that leaves it out while the others carry it", async () => {
    const problems = await problemsOf(
      ({ sql, organizationId }) => sql`
        select (
          exists (select 1 from presets where organization_id = ${organizationId}::bigint and id = ${ID})
          and not exists (select 1 from presets where id = ${ID})
        ) as is_recorded
      `,
    );

    expect(problems).toEqual(["from presets"]);
  });

  it("names an outer read whose only predicate sits in a sub-select of its own", async () => {
    const problems = await problemsOf(
      ({ sql, organizationId }) => sql`
        select id from presets where id = ${ID}
          and exists (select 1 from presets where organization_id = ${organizationId}::bigint)
      `,
    );

    expect(problems).toEqual(["from presets"]);
  });

  it("names a predicate bound to a value that is not the organization", async () => {
    const problems = await problemsOf(
      ({ sql }) => sql`
        select id from presets where organization_id = ${OTHER_ORGANIZATION}::bigint and id = ${ID}
      `,
    );

    expect(problems).toEqual(["from presets"]);
  });

  it("names an aliased table whose predicate is on another alias", async () => {
    const problems = await problemsOf(
      ({ sql, organizationId }) => sql`
        select p.id from presets p join preset_working_copies b on b.preset_id = p.id
        where p.organization_id = ${organizationId}::bigint and b.design_id = ${ID}
      `,
    );

    expect(problems).toEqual(["join preset_working_copies b"]);
  });

  it("names an insert whose column list leaves the organization out", async () => {
    const problems = await problemsOf(
      ({ sql }) => sql`
        insert into presets (id, shape) values (${ID}, 'L')
      `,
    );

    expect(problems).toEqual(["into presets"]);
  });

  it("ignores a table that is not a tenant table", async () => {
    const statement = await builtStatement(
      ({ sql }) => sql`select slug from organizations where id = ${ID}`,
    );

    expect(tenantReferenceCount(statement)).toBe(0);
  });
});
