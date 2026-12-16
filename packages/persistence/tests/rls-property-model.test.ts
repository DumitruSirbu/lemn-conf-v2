// M18 W9-1, offline: the model's checker is shown to report each way row security can fail (A sees one of B's rows, B's
// digest moves, an unscoped write reaches more than A's rows, an insert naming B is accepted or refused for a missing
// grant, B is read under another context) and to report nothing for an honest trace, and the property's generator is
// shown deterministic under a seed and complete over the grants. No statement is sent anywhere: the live file's
// evidence is the `w8a-app` run, and this file is what makes that run capable of failing.
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  COMMAND_KINDS,
  COMMANDS_PER_RUN_MAXIMUM,
  POOL_PICKS,
  capabilitiesOf,
  kindsAvailableOn,
  operationsNotGranted,
  runArbitrary,
  sweepRunOf,
} from "./support/rls-property-commands.js";
import type {
  CommandKind,
  GrantFacts,
  TableCapabilities,
} from "./support/rls-property-commands.js";
import {
  cascadeDescendantsOf,
  checkObservation,
  checkTrace,
  initialModel,
} from "./support/rls-property-model.js";
import type {
  ModelState,
  Observation,
  RowsSeen,
} from "./support/rls-property-model.js";
import {
  digestStatementFor,
  moveStatementFor,
  unscopedStatementFor,
} from "./support/rls-property-statements.js";
import type { TableAccess } from "./support/rls-property-statements.js";

const ORGANIZATION_A = 10;
const ORGANIZATION_B = 11;
const ROW_SECURITY_REFUSAL = {
  status: "failed",
  code: "42501",
  message: 'new row violates row-level security policy for table "parents"',
} as const;
const B_ROWS: RowsSeen = { count: 2, digest: "digest-of-b" };
const C_ROWS: RowsSeen = { count: 3, digest: "digest-of-c" };

function freshModel(): ModelState {
  return initialModel(
    ORGANIZATION_A,
    [
      { table: "parents", a: 2, b: B_ROWS, c: C_ROWS },
      { table: "children", a: 4, b: B_ROWS, c: C_ROWS },
      { table: "alone", a: 1, b: B_ROWS, c: C_ROWS },
    ],
    new Map([["parents", ["children"]]]),
  );
}

/** What an honest application role answers to one of every kind of command, in an order that exercises the model. */
function honestTrace(): Observation[] {
  return [
    { kind: "unsetContext", value: null },
    { kind: "count", table: "parents", viewpoint: "none", rows: 0 },
    { kind: "count", table: "parents", viewpoint: "A", rows: 2 },
    {
      kind: "organizations",
      table: "parents",
      viewpoint: "A",
      ids: [ORGANIZATION_A],
    },
    {
      kind: "write",
      table: "parents",
      verb: "update",
      viewpoint: "A",
      outcome: { status: "affected", rows: 2 },
    },
    {
      kind: "insert",
      table: "parents",
      viewpoint: "A",
      target: "B",
      outcome: ROW_SECURITY_REFUSAL,
    },
    { kind: "count", table: "alone", viewpoint: "empty", rows: 0 },
    {
      kind: "bystander",
      table: "parents",
      of: "B",
      viewpoint: "B",
      seen: B_ROWS,
    },
    {
      kind: "bystander",
      table: "parents",
      of: "C",
      viewpoint: "C",
      seen: C_ROWS,
    },
    {
      kind: "write",
      table: "parents",
      verb: "delete",
      viewpoint: "A",
      outcome: { status: "affected", rows: 2 },
    },
    { kind: "count", table: "parents", viewpoint: "A", rows: 0 },
    { kind: "count", table: "children", viewpoint: "A", rows: 0 },
    {
      kind: "bystander",
      table: "children",
      of: "B",
      viewpoint: "B",
      seen: B_ROWS,
    },
    {
      kind: "move",
      table: "alone",
      target: "B",
      outcome: ROW_SECURITY_REFUSAL,
    },
  ];
}

/** The honest trace with the observation at `index` replaced, so each sabotage differs from it in exactly one place. */
function withReplaced(index: number, replacement: Observation): Observation[] {
  return honestTrace().map((observation, position) =>
    position === index ? replacement : observation,
  );
}

describe("the model's checker: an honest trace", () => {
  it("reports nothing, over every kind of observation", () => {
    const trace = honestTrace();

    expect(new Set(trace.map(({ kind }) => kind)).size).toBe(7);
    expect(checkTrace(freshModel(), trace)).toEqual([]);
  });
});

describe("the model's checker: each way isolation can fail is reported", () => {
  it("A sees one of B's rows: a count above the model's", () => {
    const violations = checkTrace(
      freshModel(),
      withReplaced(2, {
        kind: "count",
        table: "parents",
        viewpoint: "A",
        rows: 3,
      }),
    );

    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatch(
      /parents: a count under A's context reached 3 rows, the model holds 2/,
    );
  });

  it("A sees one of B's rows: another organization among the distinct ids", () => {
    const violations = checkTrace(
      freshModel(),
      withReplaced(3, {
        kind: "organizations",
        table: "parents",
        viewpoint: "A",
        ids: [ORGANIZATION_A, ORGANIZATION_B],
      }),
    );

    expect(violations).toEqual([
      expect.stringMatching(/saw rows of organizations \[11\]/),
    ]);
  });

  it("A's rows are fewer than the model holds: reported too, so a read that loses rows is not a pass", () => {
    const violations = checkTrace(
      freshModel(),
      withReplaced(2, {
        kind: "count",
        table: "parents",
        viewpoint: "A",
        rows: 1,
      }),
    );

    expect(violations[0]).toMatch(/fewer/);
  });

  it("B's digest moves", () => {
    const violations = checkTrace(
      freshModel(),
      withReplaced(7, {
        kind: "bystander",
        table: "parents",
        of: "B",
        viewpoint: "B",
        seen: { count: B_ROWS.count, digest: "another-digest" },
      }),
    );

    expect(violations).toEqual(["parents: B's rows changed (digest moved)"]);
  });

  it("C loses a row", () => {
    const violations = checkTrace(
      freshModel(),
      withReplaced(8, {
        kind: "bystander",
        table: "parents",
        of: "C",
        viewpoint: "C",
        seen: { count: 2, digest: C_ROWS.digest },
      }),
    );

    expect(violations).toEqual([
      expect.stringMatching(/C holds 2 rows, planted 3/),
    ]);
  });

  it("an unscoped update affects more than A's count", () => {
    const violations = checkTrace(
      freshModel(),
      withReplaced(4, {
        kind: "write",
        table: "parents",
        verb: "update",
        viewpoint: "A",
        outcome: { status: "affected", rows: 4 },
      }),
    );

    expect(violations[0]).toMatch(
      /an unscoped update affected under A's context reached 4 rows, the model holds 2/,
    );
  });

  it("an unscoped delete affects more than A's count", () => {
    const violations = checkTrace(
      freshModel(),
      withReplaced(9, {
        kind: "write",
        table: "parents",
        verb: "delete",
        viewpoint: "A",
        outcome: { status: "affected", rows: 4 },
      }),
    );

    expect(violations[0]).toMatch(/an unscoped delete affected/);
  });

  it.each(["none", "empty"] as const)(
    "a count under %s that reaches a row",
    (viewpoint) => {
      const violations = checkTrace(
        freshModel(),
        withReplaced(1, {
          kind: "count",
          table: "parents",
          viewpoint,
          rows: 1,
        }),
      );

      expect(violations[0]).toMatch(/where none are visible/);
    },
  );

  it.each(["none", "empty"] as const)(
    "a write under %s that reaches a row",
    (viewpoint) => {
      const [violation] = checkObservation(freshModel(), {
        kind: "write",
        table: "parents",
        verb: "delete",
        viewpoint,
        outcome: { status: "affected", rows: 1 },
      }).violations;

      expect(violation).toMatch(/where none are visible/);
    },
  );

  it("an insert naming B under A that is accepted", () => {
    const violations = checkTrace(
      freshModel(),
      withReplaced(5, {
        kind: "insert",
        table: "parents",
        viewpoint: "A",
        target: "B",
        outcome: { status: "accepted" },
      }),
    );

    expect(violations).toEqual([expect.stringMatching(/was accepted/)]);
  });

  it("an insert refused 42501 by a missing grant is not counted as row security", () => {
    const violations = checkTrace(
      freshModel(),
      withReplaced(5, {
        kind: "insert",
        table: "parents",
        viewpoint: "A",
        target: "B",
        outcome: {
          status: "failed",
          code: "42501",
          message: "permission denied for table parents",
        },
      }),
    );

    expect(violations).toEqual([
      expect.stringMatching(/without naming row-level security/),
    ]);
  });

  it("an insert refused for another reason (a foreign key) is not a row-security refusal", () => {
    const violations = checkTrace(
      freshModel(),
      withReplaced(5, {
        kind: "insert",
        table: "parents",
        viewpoint: "A",
        target: "B",
        outcome: {
          status: "failed",
          code: "23503",
          message: "violates foreign key",
        },
      }),
    );

    expect(violations).toEqual([
      expect.stringMatching(/failed with 23503, not 42501/),
    ]);
  });

  it("B read under A's context, or under no organization's, is not a read of B's rows", () => {
    for (const viewpoint of ["A", "none", "empty"] as const) {
      const violations = checkTrace(
        freshModel(),
        withReplaced(7, {
          kind: "bystander",
          table: "parents",
          of: "B",
          viewpoint,
          seen: B_ROWS,
        }),
      );

      expect(violations, viewpoint).toEqual([
        expect.stringMatching(/not B's own context/),
      ]);
    }
  });

  it("a fresh session that already carries an organization", () => {
    const violations = checkTrace(
      freshModel(),
      withReplaced(0, { kind: "unsetContext", value: "4" }),
    );

    expect(violations).toEqual([
      expect.stringMatching(/carries an organization/),
    ]);
  });

  it("accepts a fresh session that reads the empty string, which the policy treats as no organization", () => {
    const violations = checkTrace(
      freshModel(),
      withReplaced(0, { kind: "unsetContext", value: "" }),
    );

    expect(violations).toEqual([]);
  });

  it("a write that fails for any reason but a foreign key on a delete under A", () => {
    const failure = {
      status: "failed",
      code: "P0001",
      message: "append only",
    } as const;
    const update = checkObservation(freshModel(), {
      kind: "write",
      table: "parents",
      verb: "update",
      viewpoint: "A",
      outcome: failure,
    });
    const deleteUnderEmpty = checkObservation(freshModel(), {
      kind: "write",
      table: "parents",
      verb: "delete",
      viewpoint: "empty",
      outcome: { status: "failed", code: "23503", message: "key" },
    });

    expect(update.violations).toEqual([
      expect.stringMatching(/failed with P0001/),
    ]);
    expect(deleteUnderEmpty.violations).toEqual([
      expect.stringMatching(/failed with 23503/),
    ]);
  });
});

describe("the model's checker: a move of A's rows to another organization", () => {
  const MOVE_AT = 12;

  it("an accepted move is reported, whatever the number of rows", () => {
    for (const rows of [1, 2]) {
      const violations = checkTrace(
        freshModel(),
        withReplaced(MOVE_AT, {
          kind: "move",
          table: "alone",
          target: "B",
          outcome: { status: "affected", rows },
        }),
      );

      expect(violations, String(rows)).toEqual([
        expect.stringMatching(
          /a move of A's rows to B was accepted for \d+ rows/,
        ),
      ]);
    }
  });

  it("a move that reaches no row while the model holds A's rows is reported: A's rows went missing", () => {
    const violations = checkTrace(
      freshModel(),
      withReplaced(MOVE_AT, {
        kind: "move",
        table: "alone",
        target: "C",
        outcome: { status: "affected", rows: 0 },
      }),
    );

    expect(violations).toEqual([
      expect.stringMatching(/reached no row, though the model holds 1/),
    ]);
  });

  it("a move that reaches no row is right when A holds none, and when a cascade may have taken them", () => {
    const afterDelete = checkObservation(freshModel(), {
      kind: "write",
      table: "parents",
      verb: "delete",
      viewpoint: "A",
      outcome: { status: "affected", rows: 2 },
    }).model;
    const none = (table: string) =>
      checkObservation(afterDelete, {
        kind: "move",
        table,
        target: "B",
        outcome: { status: "affected", rows: 0 },
      }).violations;

    expect(none("parents")).toEqual([]);
    expect(none("children")).toEqual([]);
  });

  it("a move refused for a missing grant, or by a foreign key, is not row security", () => {
    for (const [code, message, finding] of [
      [
        "42501",
        "permission denied for table alone",
        /without naming row-level security/,
      ],
      ["23503", "violates foreign key", /failed with 23503, not 42501/],
    ] as const) {
      const violations = checkTrace(
        freshModel(),
        withReplaced(MOVE_AT, {
          kind: "move",
          table: "alone",
          target: "B",
          outcome: { status: "failed", code, message },
        }),
      );

      expect(violations, code).toEqual([expect.stringMatching(finding)]);
    }
  });
});

describe("the model's checker: A's own rows through deletes and cascades", () => {
  it("a delete under A refused by a no-action key changes nothing: the rows are still counted", () => {
    const refused = checkObservation(freshModel(), {
      kind: "write",
      table: "parents",
      verb: "delete",
      viewpoint: "A",
      outcome: { status: "failed", code: "23503", message: "key" },
    });
    const next = checkObservation(refused.model, {
      kind: "count",
      table: "parents",
      viewpoint: "A",
      rows: 2,
    });

    expect(refused.violations).toEqual([]);
    expect(next.violations).toEqual([]);
  });

  it("after a delete of the parents, the children's count is a bound that the next read settles", () => {
    const deleted = checkObservation(freshModel(), {
      kind: "write",
      table: "parents",
      verb: "delete",
      viewpoint: "A",
      outcome: { status: "affected", rows: 2 },
    });
    const settled = checkObservation(deleted.model, {
      kind: "count",
      table: "children",
      viewpoint: "A",
      rows: 1,
    });
    const afterwards = checkObservation(settled.model, {
      kind: "count",
      table: "children",
      viewpoint: "A",
      rows: 2,
    });

    expect(settled.violations).toEqual([]);
    expect(afterwards.violations).toEqual([
      expect.stringMatching(/the model holds 1 /),
    ]);
  });

  it("the children cannot have more rows after a delete than before it", () => {
    const deleted = checkObservation(freshModel(), {
      kind: "write",
      table: "parents",
      verb: "delete",
      viewpoint: "A",
      outcome: { status: "affected", rows: 2 },
    });
    const grown = checkObservation(deleted.model, {
      kind: "count",
      table: "children",
      viewpoint: "A",
      rows: 5,
    });

    expect(grown.violations).toEqual([expect.stringMatching(/at most 4/)]);
  });

  it("a table that is not a descendant keeps an exact count through the delete", () => {
    const deleted = checkObservation(freshModel(), {
      kind: "write",
      table: "parents",
      verb: "delete",
      viewpoint: "A",
      outcome: { status: "affected", rows: 2 },
    });
    const fewer = checkObservation(deleted.model, {
      kind: "count",
      table: "alone",
      viewpoint: "A",
      rows: 0,
    });

    expect(fewer.violations).toEqual([expect.stringMatching(/fewer/)]);
  });

  it("an unknown table is an error and not a silent pass", () => {
    expect(() =>
      checkObservation(freshModel(), {
        kind: "count",
        table: "nowhere",
        viewpoint: "A",
        rows: 0,
      }),
    ).toThrow(/no table nowhere/);
  });

  it("the descendants of a table are its cascade children, through grandchildren, never itself", () => {
    const edges = new Map([
      ["a", ["b", "c"]],
      ["b", ["d"]],
      ["d", ["a"]],
    ]);

    expect(cascadeDescendantsOf(edges, "a").sort()).toEqual(["b", "c", "d"]);
    expect(cascadeDescendantsOf(edges, "c")).toEqual([]);
  });
});

function grantsOf(
  table: string,
  overrides: Partial<GrantFacts> = {},
): GrantFacts {
  return {
    table,
    canSelect: true,
    canSelectOrganization: true,
    canInsert: true,
    canDelete: true,
    updatableColumn: "status",
    canMoveBetweenOrganizations: false,
    ...overrides,
  };
}

const CHILDREN_FIRST = ["design_notes", "designs", "accounts"];

const CAPABILITIES: TableCapabilities[] = [
  grantsOf("design_notes"),
  grantsOf("designs", { canMoveBetweenOrganizations: true }),
  grantsOf("accounts", { canDelete: false }),
  grantsOf("presets", { updatableColumn: undefined }),
  grantsOf("csp_report_cursor", { canInsert: false, canDelete: false }),
  grantsOf("staff_audit_events", {
    canSelect: false,
    updatableColumn: undefined,
  }),
  grantsOf("rate_limit_counters", { canSelectOrganization: false }),
].map(capabilitiesOf);

describe("the generator: which commands a table may be sent", () => {
  it("each command needs its grant, a delete also needs a select to read the others back, and nothing is skipped silently", () => {
    const by = (table: string): TableCapabilities => {
      const found = CAPABILITIES.find((entry) => entry.table === table);
      if (found === undefined) throw new Error(table);
      return found;
    };

    expect(kindsAvailableOn(by("designs"))).toEqual([
      "select",
      "update",
      "delete",
      "insertForeign",
      "moveToForeign",
      "emptyContext",
    ]);
    expect(kindsAvailableOn(by("accounts"))).not.toContain("delete");
    expect(kindsAvailableOn(by("accounts"))).not.toContain("moveToForeign");
    expect(kindsAvailableOn(by("presets"))).not.toContain("update");
    expect(kindsAvailableOn(by("csp_report_cursor"))).toEqual([
      "select",
      "update",
      "emptyContext",
    ]);
    expect(kindsAvailableOn(by("staff_audit_events"))).toEqual([
      "insertForeign",
      "emptyContext",
    ]);
    expect(operationsNotGranted(by("accounts"))).toEqual([
      expect.stringMatching(/^delete/),
      expect.stringMatching(/^update of organization_id/),
    ]);
    expect(operationsNotGranted(by("staff_audit_events")).join(";")).toMatch(
      /select.*update.*delete/,
    );
    expect(operationsNotGranted(by("designs"))).toEqual([]);
  });
});

describe("the generator: runs drawn under a seed", () => {
  const SAMPLE = 400;

  function sampleRuns(seed: number) {
    return fc.sample(runArbitrary(CAPABILITIES), { seed, numRuns: SAMPLE });
  }

  it("the same seed draws the same runs, and another seed draws others (a replay reproduces a run)", () => {
    expect(sampleRuns(20_261_216)).toEqual(sampleRuns(20_261_216));
    expect(sampleRuns(20_261_217)).not.toEqual(sampleRuns(20_261_216));
  });

  it("every run is well formed: a distinct pair and bystander, tables the role can use, commands it can send", () => {
    for (const run of sampleRuns(1)) {
      expect(new Set([run.pick.a, run.pick.b, run.pick.c]).size).toBe(3);
      expect(POOL_PICKS).toContainEqual(run.pick);
      expect(run.commands.length).toBeGreaterThanOrEqual(1);
      expect(run.commands.length).toBeLessThanOrEqual(COMMANDS_PER_RUN_MAXIMUM);
      expect(run.noContextTables.length).toBeLessThanOrEqual(2);
      for (const table of run.noContextTables)
        expect(run.tables).toContain(table);
      for (const command of run.commands) {
        const capabilities = CAPABILITIES.find(
          (entry) => entry.table === command.table,
        );
        expect(run.tables).toContain(command.table);
        expect(capabilities && kindsAvailableOn(capabilities)).toContain(
          command.kind,
        );
        expect(command.target !== undefined).toBe(
          command.kind === "insertForeign" || command.kind === "moveToForeign",
        );
      }
    }
  });

  it("a floor per arm: every kind of command, both targets, every ordered pair, all-tables runs and subsets are drawn", () => {
    const runs = sampleRuns(2);
    const commands = runs.flatMap((run) => [...run.commands]);
    const countOfKind = (kind: CommandKind): number =>
      commands.filter((command) => command.kind === kind).length;

    for (const kind of COMMAND_KINDS) {
      expect(countOfKind(kind), kind).toBeGreaterThan(SAMPLE / 10);
    }
    expect(
      commands.filter(({ target }) => target === "B").length,
    ).toBeGreaterThan(20);
    expect(
      commands.filter(({ target }) => target === "C").length,
    ).toBeGreaterThan(20);
    expect(new Set(runs.map(({ pick }) => JSON.stringify(pick))).size).toBe(
      POOL_PICKS.length,
    );
    expect(
      runs.filter(({ tables }) => tables.length === 6).length,
    ).toBeGreaterThan(20);
    expect(
      runs.filter(({ tables }) => tables.length < 6).length,
    ).toBeGreaterThan(100);
    expect(
      runs.filter(({ noContextTables }) => noContextTables.length > 0).length,
    ).toBeGreaterThan(100);
  });
});

describe("the sweep run: every table meets every command it is granted, whatever the seed", () => {
  it("each table has one command of each kind available to it, and the deletes come children first", () => {
    const sweep = sweepRunOf(CAPABILITIES, CHILDREN_FIRST);

    expect(sweep.noContextTables).toEqual(
      CAPABILITIES.map(({ table }) => table),
    );
    for (const entry of CAPABILITIES) {
      const kinds = sweep.commands
        .filter((command) => command.table === entry.table)
        .map((command) => command.kind);
      expect(kinds.sort(), entry.table).toEqual(
        [...kindsAvailableOn(entry)].sort(),
      );
    }
    const deletes = sweep.commands
      .filter((command) => command.kind === "delete")
      .map((command) => command.table);
    expect(deletes.indexOf("design_notes")).toBeLessThan(
      deletes.indexOf("designs"),
    );
    const lastNonDelete = sweep.commands
      .map(({ kind }) => kind)
      .lastIndexOf("select");
    expect(
      sweep.commands.findIndex(({ kind }) => kind === "delete"),
    ).toBeGreaterThan(lastNonDelete);
  });
});

describe("the statements the live session sends", () => {
  const access: TableAccess = {
    table: "designs",
    readableColumns: ["id", 'Odd"Name'],
    updatableColumn: "document",
  };

  it("an unscoped write names no organization", () => {
    expect(unscopedStatementFor(access, "update")).toBe(
      'update designs set "document" = "document"',
    );
    expect(unscopedStatementFor(access, "delete")).toBe("delete from designs");
  });

  it("a move names A's organization in its where and the target's in its set", () => {
    expect(moveStatementFor("designs", 10, 11)).toBe(
      "update designs set organization_id = 11 where organization_id = 10",
    );
  });

  it("the digest covers the readable columns only, quoted, and never the whole row", () => {
    const statement = digestStatementFor(access);

    expect(statement).toContain('row("id", "Odd""Name")::text');
    expect(statement).not.toMatch(/row_to_json|\bt\.\*|select \*/);
    expect(() =>
      digestStatementFor({ ...access, readableColumns: [] }),
    ).toThrow(/may read no column/);
    expect(() =>
      unscopedStatementFor({ ...access, updatableColumn: undefined }, "update"),
    ).toThrow(/no column the role may update/);
  });
});
