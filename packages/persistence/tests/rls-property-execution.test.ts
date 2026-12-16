// M18 W9-1, offline: the executor and the checker, driven over an in-memory stand-in for the application role. With
// isolation honoured, every generated run and the fixed sweep pass and every table meets every command it is granted;
// with isolation broken in one named way, the same runs fail with the finding that names it. This is the evidence
// that the live file can fail: the live run's own evidence is the `w8a-app` run.
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  FakeApplicationSession,
  digestOf,
} from "./support/fake-property-session.js";
import type { Fault, FakeWorld } from "./support/fake-property-session.js";
import {
  capabilitiesOf,
  kindsAvailableOn,
  runArbitrary,
  sweepRunOf,
} from "./support/rls-property-commands.js";
import type {
  GrantFacts,
  PropertyRun,
  TableCapabilities,
} from "./support/rls-property-commands.js";
import {
  CoverageLedger,
  FOREIGN_KEY_REFUSAL_LABEL,
  PropertyViolation,
  executeRun,
} from "./support/rls-property-execution.js";
import { initialModel } from "./support/rls-property-model.js";
import type { PlantedTable } from "./support/rls-property-model.js";

const ORGANIZATIONS = { A: 10, B: 11, C: 12 } as const;
const ROWS_PER_TABLE: Readonly<
  Record<string, readonly [number, number, number]>
> = {
  design_notes: [4, 2, 3],
  designs: [2, 2, 3],
  designs_grandchild: [2, 1, 1],
  accounts: [1, 2, 2],
};
const CHILDREN_FIRST = [
  "designs_grandchild",
  "design_notes",
  "designs",
  "accounts",
];
const CASCADE = new Map([
  ["designs", ["design_notes", "designs_grandchild"]],
  ["design_notes", ["designs_grandchild"]],
]);

const GRANTS: GrantFacts[] = Object.keys(ROWS_PER_TABLE).map((table) => ({
  table,
  canSelect: true,
  canSelectOrganization: true,
  canInsert: true,
  canDelete: true,
  updatableColumn: "status",
  canMoveBetweenOrganizations: table === "designs" || table === "accounts",
}));
const CAPABILITIES: TableCapabilities[] = GRANTS.map(capabilitiesOf);
const CAPABILITIES_BY_TABLE = new Map(
  CAPABILITIES.map((entry) => [entry.table, entry]),
);

function freshWorld(foreignKeyRefusals: readonly string[] = []): FakeWorld {
  const rows = new Map(
    Object.entries(ROWS_PER_TABLE).map(([table, counts]) => [
      table,
      (["A", "B", "C"] as const).flatMap((slot, index) =>
        Array.from({ length: counts[index] ?? 0 }, (_, row) => ({
          organization: ORGANIZATIONS[slot],
          text: `${table}:${String(ORGANIZATIONS[slot])}:${String(row)}`,
        })),
      ),
    ]),
  );
  return {
    organizations: ORGANIZATIONS,
    rows,
    cascade: CASCADE,
    foreignKeyRefusals: new Set(foreignKeyRefusals),
  };
}

function plantedOf(world: FakeWorld): PlantedTable[] {
  return [...world.rows.keys()].map((table) => {
    const seen = (organization: number) => {
      const texts = (world.rows.get(table) ?? [])
        .filter((row) => row.organization === organization)
        .map((row) => row.text);
      return { count: texts.length, digest: digestOf(texts) };
    };
    return {
      table,
      a: seen(ORGANIZATIONS.A).count,
      b: seen(ORGANIZATIONS.B),
      c: seen(ORGANIZATIONS.C),
    };
  });
}

async function executeOnFreshWorld(
  run: PropertyRun,
  fault: Fault,
  coverage: CoverageLedger,
  foreignKeyRefusals: readonly string[] = [],
): Promise<void> {
  const world = freshWorld(foreignKeyRefusals);
  await executeRun(
    run,
    initialModel(ORGANIZATIONS.A, plantedOf(world), CASCADE),
    CAPABILITIES_BY_TABLE,
    new FakeApplicationSession(world, fault),
    coverage,
  );
}

describe("W9-1's executor over an honest stand-in for the application role", () => {
  it("the fixed sweep passes, and every table meets each command it is granted at least once", async () => {
    const coverage = new CoverageLedger();

    await executeOnFreshWorld(
      sweepRunOf(CAPABILITIES, CHILDREN_FIRST),
      "none",
      coverage,
    );

    for (const entry of CAPABILITIES) {
      for (const kind of kindsAvailableOn(entry)) {
        expect(
          coverage.countOf(entry.table, kind),
          `${entry.table} ${kind}`,
        ).toBeGreaterThanOrEqual(1);
      }
      expect(coverage.countOf(entry.table, "no context"), entry.table).toBe(1);
    }
  });

  it("a hundred generated runs pass, deletes cascading through the model and a no-action key refusing one", async () => {
    const coverage = new CoverageLedger();
    const runs = fc.sample(runArbitrary(CAPABILITIES), {
      seed: 7,
      numRuns: 100,
    });

    for (const run of runs) {
      await executeOnFreshWorld(run, "none", coverage, ["design_notes"]);
    }

    expect(coverage.countOf("designs", "delete")).toBeGreaterThan(0);
    expect(
      coverage.countOf("design_notes", FOREIGN_KEY_REFUSAL_LABEL),
    ).toBeGreaterThan(0);
  });
});

describe("W9-1's executor over a stand-in that breaks isolation in one way", () => {
  const FAULTS: readonly (readonly [Exclude<Fault, "none">, RegExp])[] = [
    ["A sees B's rows", /reached \d+ rows|saw rows of organizations \[/],
    [
      "update reaches B",
      /an unscoped update affected under A's context reached/,
    ],
    [
      "delete reaches B",
      /an unscoped delete affected under A's context reached/,
    ],
    ["insert accepted", /was accepted/],
    ["move accepted", /a move of A's rows to [BC] was accepted for \d+ rows/],
    ["move refused by a missing grant", /without naming row-level security/],
    ["insert refused by a missing grant", /without naming row-level security/],
    ["a fresh session carries an organization", /carries an organization/],
    ["bystander read under A", /not B's own context|not C's own context/],
    [
      "cascade crosses organizations",
      /holds \d+ rows, planted \d+|digest moved/,
    ],
  ];

  it.each(FAULTS)(
    "%s is reported, with the step and the run to replay",
    async (fault, finding) => {
      const failure = await executeOnFreshWorld(
        sweepRunOf(CAPABILITIES, CHILDREN_FIRST),
        fault,
        new CoverageLedger(),
      ).then(
        () => undefined,
        (error: unknown) => error,
      );

      expect(failure).toBeInstanceOf(PropertyViolation);
      expect((failure as PropertyViolation).message).toMatch(finding);
      expect((failure as PropertyViolation).message).toMatch(/run: \{"pick"/);
      expect((failure as PropertyViolation).step).toMatch(
        /command \d+ of \d+|opening probes|closing sweep/,
      );
    },
  );

  /**
   * A deletes its designs, which cascades into its notes and leaves the model with only a bound on them (A held four).
   * A leak that then shows A B's two notes fits under the bound, an update reaches them and settles the count at two, and
   * the closing count agrees: only the organizations A sees name the leak, so the closing sweep must ask for them.
   */
  it("a leak absorbed under a cascade's bound is still reported by the closing sweep", async () => {
    const run: PropertyRun = {
      pick: { a: 0, b: 1, c: 2 },
      tables: ["design_notes"],
      noContextTables: [],
      commands: [
        { kind: "delete", table: "designs" },
        { kind: "update", table: "design_notes" },
      ],
    };

    const failure = await executeOnFreshWorld(
      run,
      "A sees B's rows once it has deleted",
      new CoverageLedger(),
    ).then(
      () => undefined,
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(PropertyViolation);
    expect((failure as PropertyViolation).step).toBe("the closing sweep");
    expect((failure as PropertyViolation).message).toMatch(
      /design_notes: A's context saw rows of organizations \[11\]/,
    );
  });

  it("the honest stand-in is the only one the same sweep passes", async () => {
    await expect(
      executeOnFreshWorld(
        sweepRunOf(CAPABILITIES, CHILDREN_FIRST),
        "none",
        new CoverageLedger(),
      ),
    ).resolves.toBeUndefined();
  });
});
