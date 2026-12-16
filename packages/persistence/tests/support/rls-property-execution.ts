// Runs one of W9-1's runs against a session and checks every answer against the model the moment it arrives (M18 W9,
// D9). The session is an interface, so the live file hands it the application role's transaction and the offline test
// hands it an in-memory stand-in with isolation switched on or off: the executor and the checker are the same code in
// both. Nothing here holds an expected value except the model, which the executor never writes to.
import {
  cascadeDescendantsOf,
  checkObservation,
} from "./rls-property-model.js";
import type {
  InsertOutcome,
  ModelState,
  Observation,
  RowsSeen,
  Slot,
  Viewpoint,
  WriteOutcome,
  WriteVerb,
} from "./rls-property-model.js";
import type {
  Command,
  PropertyRun,
  TableCapabilities,
} from "./rls-property-commands.js";

/** One transaction of the application role, as the executor drives it. Every answer is the database's. */
export interface PropertySession {
  /** `current_setting('app.org_id', true)`: null only while nothing has set it in this session. */
  readUnsetContext(): Promise<string | null>;
  count(table: string, viewpoint: Viewpoint): Promise<number>;
  /** The distinct `organization_id` values visible under `viewpoint`. */
  organizationIds(table: string, viewpoint: Viewpoint): Promise<number[]>;
  /** `update … set c = c` or `delete from …` with no `where`, in a savepoint that is kept only when it succeeded. */
  write(
    table: string,
    verb: WriteVerb,
    viewpoint: Viewpoint,
  ): Promise<WriteOutcome>;
  /** `update t set organization_id = <target> where organization_id = <A>` under A, in a savepoint kept only on success. */
  moveToOrganization(table: string, target: Slot): Promise<WriteOutcome>;
  /** The table's probe insert naming `target`, in a savepoint; an insert that was accepted is reported, not hidden. */
  insertNaming(
    table: string,
    viewpoint: Viewpoint,
    target: Slot,
  ): Promise<InsertOutcome>;
  /** B's or C's rows read under their own context, and the viewpoint the read was made under. */
  readBystander(
    table: string,
    of: "B" | "C",
  ): Promise<{ viewpoint: Viewpoint; seen: RowsSeen }>;
}

/** How often each table reached each command, so the run can say what it did and did not test. */
export class CoverageLedger {
  private readonly counts = new Map<string, Map<string, number>>();

  record(table: string, label: string): void {
    const byLabel = this.counts.get(table) ?? new Map<string, number>();
    byLabel.set(label, (byLabel.get(label) ?? 0) + 1);
    this.counts.set(table, byLabel);
  }

  countOf(table: string, label: string): number {
    return this.counts.get(table)?.get(label) ?? 0;
  }

  labelsOf(table: string): string[] {
    return [...(this.counts.get(table)?.keys() ?? [])].sort();
  }
}

export class PropertyViolation extends Error {
  constructor(
    readonly violations: readonly string[],
    readonly step: string,
    readonly run: PropertyRun,
  ) {
    super(
      `row security failed to isolate at ${step}:\n  ${violations.join("\n  ")}\nrun: ${JSON.stringify(run)}`,
    );
    this.name = "PropertyViolation";
  }
}

/** The label under which the ledger counts a delete that a `no action` key refused. */
export const FOREIGN_KEY_REFUSAL_LABEL = "delete refused by a foreign key";
export const NO_CONTEXT_LABEL = "no context";

export function executeRun(
  run: PropertyRun,
  initial: ModelState,
  capabilities: ReadonlyMap<string, TableCapabilities>,
  session: PropertySession,
  coverage: CoverageLedger,
): Promise<void> {
  return new RunExecutor(
    run,
    initial,
    capabilities,
    session,
    coverage,
  ).execute();
}

class RunExecutor {
  private model: ModelState;
  private step = "start";

  constructor(
    private readonly run: PropertyRun,
    initial: ModelState,
    private readonly capabilities: ReadonlyMap<string, TableCapabilities>,
    private readonly session: PropertySession,
    private readonly coverage: CoverageLedger,
  ) {
    this.model = initial;
  }

  async execute(): Promise<void> {
    await this.probeWithoutAnyContext();
    for (const [index, command] of this.run.commands.entries()) {
      this.step = `command ${String(index + 1)} of ${String(this.run.commands.length)}: ${JSON.stringify(command)}`;
      await this.executeCommand(command);
    }
    this.step = "the closing sweep";
    await this.sweepEveryTable();
  }

  private capabilitiesOf(table: string): TableCapabilities {
    const found = this.capabilities.get(table);
    if (found === undefined) throw new Error(`no capabilities for ${table}`);
    return found;
  }

  private observe(observation: Observation): void {
    const { model, violations } = checkObservation(this.model, observation);
    if (violations.length > 0) {
      throw new PropertyViolation(violations, this.step, this.run);
    }
    this.model = model;
  }

  /** Before the run's first `set_config`: the one place where "no context" is a context nobody set. */
  private async probeWithoutAnyContext(): Promise<void> {
    if (this.run.noContextTables.length === 0) return;
    this.step = "the opening probes under no context";
    this.observe({
      kind: "unsetContext",
      value: await this.session.readUnsetContext(),
    });
    for (const table of this.run.noContextTables) {
      await this.probeWithoutRows(table, "none");
      this.coverage.record(table, NO_CONTEXT_LABEL);
    }
  }

  private async executeCommand(command: Command): Promise<void> {
    const { kind, table } = command;
    this.coverage.record(table, kind);
    switch (kind) {
      case "select":
        return this.selectUnderA(table);
      case "update":
        return this.writeUnderA(table, "update");
      case "delete":
        return this.writeUnderA(table, "delete");
      case "insertForeign":
        return this.insertNamingForeign(command);
      case "moveToForeign":
        return this.moveToForeign(command);
      case "emptyContext":
        return this.probeWithoutRows(table, "empty");
    }
  }

  private async selectUnderA(table: string): Promise<void> {
    this.observe({
      kind: "count",
      table,
      viewpoint: "A",
      rows: await this.session.count(table, "A"),
    });
    await this.observeOrganizationsUnderA(table);
  }

  /**
   * Which organizations A's context sees in a table, where `organization_id` may be read. The closing sweep asks too: a
   * count after a cascade is only a bound, so a leak into the cascaded table can be absorbed into it, and only the
   * organizations seen name it.
   */
  private async observeOrganizationsUnderA(table: string): Promise<void> {
    if (!this.capabilitiesOf(table).canSelectOrganization) return;
    this.observe({
      kind: "organizations",
      table,
      viewpoint: "A",
      ids: await this.session.organizationIds(table, "A"),
    });
  }

  private async writeUnderA(table: string, verb: WriteVerb): Promise<void> {
    await this.observeWrite(table, verb, "A");
    await this.readBystanders([
      table,
      ...cascadeDescendantsOf(this.model.cascade, table),
    ]);
  }

  private async observeWrite(
    table: string,
    verb: WriteVerb,
    viewpoint: Viewpoint,
  ): Promise<void> {
    const outcome = await this.session.write(table, verb, viewpoint);
    this.observe({ kind: "write", table, verb, viewpoint, outcome });
    if (outcome.status === "failed") {
      this.coverage.record(table, FOREIGN_KEY_REFUSAL_LABEL);
    }
  }

  private async insertNamingForeign({ table, target }: Command): Promise<void> {
    if (target === undefined) {
      throw new Error(`an insertForeign command on ${table} names no target`);
    }
    this.observe({
      kind: "insert",
      table,
      viewpoint: "A",
      target,
      outcome: await this.session.insertNaming(table, "A", target),
    });
  }

  private async moveToForeign({ table, target }: Command): Promise<void> {
    if (target === undefined) {
      throw new Error(`a moveToForeign command on ${table} names no target`);
    }
    this.observe({
      kind: "move",
      table,
      target,
      outcome: await this.session.moveToOrganization(table, target),
    });
    await this.readBystanders([table]);
  }

  /** What a context that names no organization may do on a table: see no row, change none, insert none. */
  private async probeWithoutRows(
    table: string,
    viewpoint: "none" | "empty",
  ): Promise<void> {
    const capabilities = this.capabilitiesOf(table);
    if (capabilities.canSelect) {
      this.observe({
        kind: "count",
        table,
        viewpoint,
        rows: await this.session.count(table, viewpoint),
      });
    }
    if (capabilities.canInsert) {
      this.observe({
        kind: "insert",
        table,
        viewpoint,
        target: "A",
        outcome: await this.session.insertNaming(table, viewpoint, "A"),
      });
    }
    if (capabilities.updatableColumn !== undefined) {
      await this.observeWrite(table, "update", viewpoint);
    }
    if (capabilities.canDelete) {
      await this.observeWrite(table, "delete", viewpoint);
    }
  }

  /** B's rows, then C's, each read under its own context: the counts and digests must be the planted ones. */
  private async readBystanders(tables: readonly string[]): Promise<void> {
    const readable = tables.filter(
      (table) => this.capabilities.get(table)?.canSelect === true,
    );
    for (const of of ["B", "C"] as const) {
      for (const table of readable) {
        const { viewpoint, seen } = await this.session.readBystander(table, of);
        this.observe({ kind: "bystander", table, of, viewpoint, seen });
      }
    }
  }

  private async sweepEveryTable(): Promise<void> {
    const readable = this.run.tables.filter(
      (table) => this.capabilitiesOf(table).canSelect,
    );
    for (const table of readable) {
      this.observe({
        kind: "count",
        table,
        viewpoint: "A",
        rows: await this.session.count(table, "A"),
      });
      await this.observeOrganizationsUnderA(table);
    }
    await this.readBystanders(readable);
  }
}
