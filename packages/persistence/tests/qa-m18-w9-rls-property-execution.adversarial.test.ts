// Adversarial QA of W9-1's executor (the M18 W9 plan, D9 and the QA charge: "W9-1's model checker unable to fail" and
// "a command never actually executed"). Offline. `rls-property-execution.test.ts` breaks isolation only under A's
// context, and its sweep also reads every bystander at the end, so mutating the executor to drop the no-context
// count, insert, update or delete probe, the empty-context probe or the distinct-organization read left that file
// green. Each fault here leaks only through one of those probes; the executor must report it.
import { describe, expect, it } from "vitest";

import {
  FakeApplicationSession,
  digestOf,
} from "./support/fake-property-session.js";
import type { FakeWorld } from "./support/fake-property-session.js";
import { capabilitiesOf, sweepRunOf } from "./support/rls-property-commands.js";
import type {
  GrantFacts,
  PropertyRun,
} from "./support/rls-property-commands.js";
import {
  CoverageLedger,
  PropertyViolation,
  executeRun,
} from "./support/rls-property-execution.js";
import { initialModel } from "./support/rls-property-model.js";
import type {
  InsertOutcome,
  PlantedTable,
  Viewpoint,
  WriteOutcome,
  WriteVerb,
} from "./support/rls-property-model.js";

const ORGANIZATIONS = { A: 10, B: 11, C: 12 } as const;
const ROWS: Readonly<Record<string, readonly [number, number, number]>> = {
  parents: [2, 2, 1],
  children: [3, 1, 2],
  loners: [1, 1, 1],
};
const CASCADE = new Map([["parents", ["children"]]]);
const CHILDREN_FIRST = ["children", "parents", "loners"];

const CAPABILITIES = Object.keys(ROWS)
  .map(
    (table): GrantFacts => ({
      table,
      canSelect: true,
      canSelectOrganization: true,
      canInsert: true,
      canDelete: true,
      updatableColumn: "status",
    }),
  )
  .map(capabilitiesOf);
const CAPABILITIES_BY_TABLE = new Map(
  CAPABILITIES.map((entry) => [entry.table, entry]),
);

function freshWorld(): FakeWorld {
  return {
    organizations: ORGANIZATIONS,
    rows: new Map(
      Object.entries(ROWS).map(([table, counts]) => [
        table,
        (["A", "B", "C"] as const).flatMap((slot, index) =>
          Array.from({ length: counts[index] ?? 0 }, (_, row) => ({
            organization: ORGANIZATIONS[slot],
            text: `${table}:${String(ORGANIZATIONS[slot])}:${String(row)}`,
          })),
        ),
      ]),
    ),
    cascade: CASCADE,
    foreignKeyRefusals: new Set<string>(),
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

/** An honest stand-in whose answer is replaced in exactly one place, so a finding can only come from that probe. */
class SessionWithOneLeak extends FakeApplicationSession {
  constructor(
    world: FakeWorld,
    private readonly leak: {
      readonly count?: Viewpoint;
      readonly insert?: Viewpoint;
      readonly update?: Viewpoint;
      readonly delete?: Viewpoint;
      readonly foreignIdsUnderA?: boolean;
    },
  ) {
    super(world, "none");
  }

  override async count(table: string, viewpoint: Viewpoint): Promise<number> {
    const honest = await super.count(table, viewpoint);
    return viewpoint === this.leak.count ? honest + 1 : honest;
  }

  override async organizationIds(
    table: string,
    viewpoint: Viewpoint,
  ): Promise<number[]> {
    const honest = await super.organizationIds(table, viewpoint);
    return this.leak.foreignIdsUnderA === true && viewpoint === "A"
      ? [...honest, ORGANIZATIONS.B]
      : honest;
  }

  override async write(
    table: string,
    verb: WriteVerb,
    viewpoint: Viewpoint,
  ): Promise<WriteOutcome> {
    const honest = await super.write(table, verb, viewpoint);
    const leaks = verb === "update" ? this.leak.update : this.leak.delete;
    return honest.status === "affected" && viewpoint === leaks
      ? { status: "affected", rows: honest.rows + 1 }
      : honest;
  }

  /** The base declares the table alone; the executor passes the viewpoint and target too, which this reads. */
  override insertNaming(
    table: string,
    viewpoint?: Viewpoint,
  ): Promise<InsertOutcome> {
    return viewpoint === this.leak.insert
      ? Promise.resolve({ status: "accepted" })
      : super.insertNaming(table);
  }
}

async function runOn(
  run: PropertyRun,
  leak: ConstructorParameters<typeof SessionWithOneLeak>[1],
): Promise<unknown> {
  const world = freshWorld();
  return executeRun(
    run,
    initialModel(ORGANIZATIONS.A, plantedOf(world), CASCADE),
    CAPABILITIES_BY_TABLE,
    new SessionWithOneLeak(world, leak),
    new CoverageLedger(),
  ).then(
    () => undefined,
    (error: unknown) => error,
  );
}

const SWEEP = sweepRunOf(CAPABILITIES, CHILDREN_FIRST);

describe("a leak that only one probe can see is reported by the sweep", () => {
  it("passes the sweep with no leak: the control", async () => {
    expect(await runOn(SWEEP, {})).toBeUndefined();
  });

  it.each<[string, ConstructorParameters<typeof SessionWithOneLeak>[1]]>([
    ["a count under no context reaches a row", { count: "none" }],
    ["a count under the empty context reaches a row", { count: "empty" }],
    ["an insert under no context is accepted", { insert: "none" }],
    ["an insert under the empty context is accepted", { insert: "empty" }],
    ["an unscoped update under no context affects a row", { update: "none" }],
    [
      "an unscoped update under the empty context affects a row",
      { update: "empty" },
    ],
    ["an unscoped delete under no context affects a row", { delete: "none" }],
    [
      "an unscoped delete under the empty context affects a row",
      { delete: "empty" },
    ],
    [
      "a distinct-organization read under A names B",
      { foreignIdsUnderA: true },
    ],
  ])("reports %s", async (_label, leak) => {
    expect(await runOn(SWEEP, leak)).toBeInstanceOf(PropertyViolation);
  });

  it("names the step that found it, and the run to replay", async () => {
    const failure = (await runOn(SWEEP, {
      count: "none",
    })) as PropertyViolation;

    expect(failure.step).toMatch(/opening probes under no context/);
    expect(failure.message).toMatch(/run: \{"pick"/);
  });
});

describe("a run that omits the opening probe reaches the empty-context probe on its own", () => {
  it("reports an empty-context leak in a run of one emptyContext command and no opening probe", async () => {
    const run: PropertyRun = {
      pick: { a: 0, b: 1, c: 2 },
      tables: ["parents"],
      noContextTables: [],
      commands: [{ kind: "emptyContext", table: "parents" }],
    };

    expect(await runOn(run, { count: "empty" })).toBeInstanceOf(
      PropertyViolation,
    );
    expect(await runOn(run, {})).toBeUndefined();
  });

  it("reports a no-context leak in a run that only has the opening probe", async () => {
    const run: PropertyRun = {
      pick: { a: 0, b: 1, c: 2 },
      tables: ["loners"],
      noContextTables: ["loners"],
      commands: [{ kind: "select", table: "loners" }],
    };

    expect(await runOn(run, { count: "none" })).toBeInstanceOf(
      PropertyViolation,
    );
  });

  it("reports an accepted insert naming B or C under A's context, run alone", async () => {
    for (const target of ["B", "C"] as const) {
      const run: PropertyRun = {
        pick: { a: 0, b: 1, c: 2 },
        tables: ["parents"],
        noContextTables: [],
        commands: [{ kind: "insertForeign", table: "parents", target }],
      };

      expect(await runOn(run, { insert: "A" })).toBeInstanceOf(
        PropertyViolation,
      );
    }
  });
});

describe("a leak outside the commands' own tables is still found", () => {
  it("reports a cascade that crosses organizations into a table the run's subset leaves out", async () => {
    const world = freshWorld();
    const run: PropertyRun = {
      pick: { a: 0, b: 1, c: 2 },
      tables: ["parents"],
      noContextTables: [],
      commands: [{ kind: "delete", table: "parents" }],
    };

    const failure = await executeRun(
      run,
      initialModel(ORGANIZATIONS.A, plantedOf(world), CASCADE),
      CAPABILITIES_BY_TABLE,
      new FakeApplicationSession(world, "cascade crosses organizations"),
      new CoverageLedger(),
    ).then(
      () => undefined,
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(PropertyViolation);
    expect((failure as PropertyViolation).message).toMatch(/children/);
  });

  it("reports a bystander C whose rows moved while B's did not", async () => {
    class CMoves extends FakeApplicationSession {
      override async readBystander(
        table: string,
        of: "B" | "C",
      ): ReturnType<FakeApplicationSession["readBystander"]> {
        const honest = await super.readBystander(table, of);
        return of === "C"
          ? { ...honest, seen: { ...honest.seen, digest: "moved" } }
          : honest;
      }
    }
    const world = freshWorld();
    const run: PropertyRun = {
      pick: { a: 0, b: 1, c: 2 },
      tables: ["loners"],
      noContextTables: [],
      commands: [{ kind: "update", table: "loners" }],
    };

    const failure = await executeRun(
      run,
      initialModel(ORGANIZATIONS.A, plantedOf(world), CASCADE),
      CAPABILITIES_BY_TABLE,
      new CMoves(world, "none"),
      new CoverageLedger(),
    ).then(
      () => undefined,
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(PropertyViolation);
    expect((failure as PropertyViolation).message).toMatch(/C's rows changed/);
  });

  it("reports a count under A that leaks in a table the commands only inserted into", async () => {
    const run: PropertyRun = {
      pick: { a: 0, b: 1, c: 2 },
      tables: ["loners"],
      noContextTables: [],
      commands: [{ kind: "insertForeign", table: "loners", target: "B" }],
    };

    expect(await runOn(run, { count: "A" })).toBeInstanceOf(PropertyViolation);
    expect(await runOn(run, {})).toBeUndefined();
  });
});
