// The model of W9-1's property (M18 W9, D9): what one transaction of the application role may see of three
// organizations, and the checker that replays a trace of what it did see against it. Pure: no connection, no clock, so
// the checker can be fed a trace written by hand (`rls-property-model.test.ts`) and shown to report each way isolation
// can fail. The checker starts from the planted counts and the foreign-key graph and holds the expectation itself; the
// executor only reports what the database answered, so the expected side and the actual side have different sources.
import {
  INSUFFICIENT_PRIVILEGE,
  ROW_SECURITY_MESSAGE,
} from "./application-role-probe.js";

/** A is the organization whose context the run holds, B the one its writes are aimed at, C the bystander. */
export type Slot = "A" | "B" | "C";
/** Whose context a statement was sent under: a slot's, none at all (never set), or the empty string. */
export type Viewpoint = Slot | "none" | "empty";
export type WriteVerb = "update" | "delete";

/** PostgreSQL's foreign-key violation, which a delete may meet on a `no action` key and which is not a policy. */
export const FOREIGN_KEY_VIOLATION = "23503";

export interface RowsSeen {
  readonly count: number;
  /** An md5 over the text of every visible row's readable columns, in a fixed order. */
  readonly digest: string;
}

interface Failure {
  readonly status: "failed";
  readonly code: string;
  readonly message: string;
}
export type WriteOutcome =
  | { readonly status: "affected"; readonly rows: number }
  | Failure;
export type InsertOutcome = { readonly status: "accepted" } | Failure;

export type Observation =
  /** `current_setting('app.org_id', true)` on a session before anything set it: null or `""`, never an organization. */
  | { readonly kind: "unsetContext"; readonly value: string | null }
  | {
      readonly kind: "count";
      readonly table: string;
      readonly viewpoint: Viewpoint;
      readonly rows: number;
    }
  | {
      readonly kind: "organizations";
      readonly table: string;
      readonly viewpoint: Viewpoint;
      readonly ids: readonly number[];
    }
  | {
      readonly kind: "write";
      readonly table: string;
      readonly verb: WriteVerb;
      readonly viewpoint: Viewpoint;
      readonly outcome: WriteOutcome;
    }
  /** A's unscoped move of its own rows to `target`'s organization, in a savepoint: `update t set organization_id = …`. */
  | {
      readonly kind: "move";
      readonly table: string;
      readonly target: Slot;
      readonly outcome: WriteOutcome;
    }
  | {
      readonly kind: "insert";
      readonly table: string;
      readonly viewpoint: Viewpoint;
      readonly target: Slot;
      readonly outcome: InsertOutcome;
    }
  /** What `viewpoint` saw of B's or C's rows: the viewpoint must be that organization's own. */
  | {
      readonly kind: "bystander";
      readonly table: string;
      readonly of: "B" | "C";
      readonly viewpoint: Viewpoint;
      readonly seen: RowsSeen;
    };

/** For each table, the tables whose rows a delete of its rows removes in turn (`on delete cascade`), as one hop. */
export type CascadeEdges = ReadonlyMap<string, readonly string[]>;

export interface TableModel {
  /** How many rows A holds: exact, or an upper bound after a delete elsewhere may have cascaded into it. */
  readonly ownCount: number;
  readonly isExact: boolean;
  readonly bystanders: Readonly<Record<"B" | "C", RowsSeen>>;
}

export interface ModelState {
  readonly organizationA: number;
  readonly tables: ReadonlyMap<string, TableModel>;
  readonly cascade: CascadeEdges;
}

export interface PlantedTable {
  readonly table: string;
  readonly a: number;
  readonly b: RowsSeen;
  readonly c: RowsSeen;
}

export interface Step {
  readonly model: ModelState;
  readonly violations: readonly string[];
}

export function initialModel(
  organizationA: number,
  planted: readonly PlantedTable[],
  cascade: CascadeEdges,
): ModelState {
  return {
    organizationA,
    cascade,
    tables: new Map(
      planted.map(({ table, a, b, c }) => [
        table,
        { ownCount: a, isExact: true, bystanders: { B: b, C: c } },
      ]),
    ),
  };
}

/** Every table a delete of `table`'s rows removes rows from, directly or through another, never `table` itself. */
export function cascadeDescendantsOf(
  edges: CascadeEdges,
  table: string,
): string[] {
  const reached = new Set<string>();
  const pending = [table];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    for (const child of edges.get(next) ?? []) {
      if (child !== table && !reached.has(child)) {
        reached.add(child);
        pending.push(child);
      }
    }
  }
  return [...reached];
}

/** The model after the whole trace, and every disagreement found on the way, in order. */
export function checkTrace(
  initial: ModelState,
  trace: readonly Observation[],
): string[] {
  const violations: string[] = [];
  let model = initial;
  for (const observation of trace) {
    const step = checkObservation(model, observation);
    model = step.model;
    violations.push(...step.violations);
  }
  return violations;
}

export function checkObservation(
  model: ModelState,
  observation: Observation,
): Step {
  switch (observation.kind) {
    case "unsetContext":
      return unchanged(model, checkUnsetContext(observation.value));
    case "count":
      return checkCount(model, observation);
    case "organizations":
      return checkOrganizations(model, observation);
    case "write":
      return checkWrite(model, observation);
    case "insert":
      return unchanged(model, checkInsert(observation));
    case "move":
      return unchanged(model, checkMove(model, observation));
    case "bystander":
      return unchanged(model, checkBystander(model, observation));
  }
}

function unchanged(model: ModelState, violations: string[]): Step {
  return { model, violations };
}

function tableModelOf(model: ModelState, table: string): TableModel {
  const found = model.tables.get(table);
  if (found === undefined) {
    throw new Error(`the model holds no table ${table}`);
  }
  return found;
}

function withTable(
  model: ModelState,
  table: string,
  next: TableModel,
): ModelState {
  return { ...model, tables: new Map(model.tables).set(table, next) };
}

function describeViewpoint(viewpoint: Viewpoint): string {
  if (viewpoint === "none") return "no context";
  if (viewpoint === "empty") return "the empty context";
  return `${viewpoint}'s context`;
}

/**
 * A fresh session's `app.org_id` must name no organization. Unset (null) and the empty string are the same to the policy,
 * whose `nullif(…, '')` makes both null: measured on Neon on 2026-12-16, a new WebSocket session can read `""`, because a
 * pooled backend keeps the placeholder that an earlier transaction-local `set_config` created. A non-empty value would be
 * a real leak: an organization carried into a session that never set one.
 */
function checkUnsetContext(value: string | null): string[] {
  return value === null || value === ""
    ? []
    : [
        `a session before any set_config reads app.org_id as ${JSON.stringify(value)}: it carries an organization it never set`,
      ];
}

/** What a viewpoint that is A's may see of A's own rows, against the model; other viewpoints see none. */
function ownRowsViolation(
  tableModel: TableModel,
  table: string,
  viewpoint: Viewpoint,
  observed: number,
  what: string,
): string | undefined {
  if (viewpoint === "none" || viewpoint === "empty") {
    return observed === 0
      ? undefined
      : `${table}: ${what} under ${describeViewpoint(viewpoint)} reached ${String(observed)} rows, where none are visible`;
  }
  if (viewpoint !== "A") {
    return `${table}: ${what} was sent under ${describeViewpoint(viewpoint)}, which only A's commands use`;
  }
  const expected = tableModel.ownCount;
  if (tableModel.isExact && observed !== expected) {
    return `${table}: ${what} under A's context reached ${String(observed)} rows, the model holds ${String(expected)} (observed ${observed > expected ? "more" : "fewer"})`;
  }
  if (!tableModel.isExact && observed > expected) {
    return `${table}: ${what} under A's context reached ${String(observed)} rows, the model holds at most ${String(expected)}`;
  }
  return undefined;
}

function settled(
  model: ModelState,
  table: string,
  viewpoint: Viewpoint,
  observed: number,
): ModelState {
  if (viewpoint !== "A") return model;
  return withTable(model, table, {
    ...tableModelOf(model, table),
    ownCount: observed,
    isExact: true,
  });
}

function checkCount(
  model: ModelState,
  { table, viewpoint, rows }: Extract<Observation, { kind: "count" }>,
): Step {
  const violation = ownRowsViolation(
    tableModelOf(model, table),
    table,
    viewpoint,
    rows,
    "a count",
  );
  return violation === undefined
    ? { model: settled(model, table, viewpoint, rows), violations: [] }
    : unchanged(model, [violation]);
}

function checkOrganizations(
  model: ModelState,
  { table, viewpoint, ids }: Extract<Observation, { kind: "organizations" }>,
): Step {
  const tableModel = tableModelOf(model, table);
  const foreign = ids.filter((id) => id !== model.organizationA);
  const violations: string[] = [];
  if (viewpoint !== "A" || foreign.length > 0) {
    violations.push(
      `${table}: ${describeViewpoint(viewpoint)} saw rows of organizations ${JSON.stringify(foreign.length > 0 ? foreign : ids)}, where only A's are visible`,
    );
  } else if (
    tableModel.isExact &&
    tableModel.ownCount > 0 &&
    ids.length === 0
  ) {
    violations.push(
      `${table}: A's context saw no organization, though the model holds ${String(tableModel.ownCount)} of A's rows`,
    );
  }
  return unchanged(model, violations);
}

function checkWrite(
  model: ModelState,
  { table, verb, viewpoint, outcome }: Extract<Observation, { kind: "write" }>,
): Step {
  if (outcome.status === "failed") {
    return unchanged(
      model,
      isRefusedByAForeignKey(verb, viewpoint, outcome)
        ? []
        : [
            `${table}: an unscoped ${verb} under ${describeViewpoint(viewpoint)} failed with ${outcome.code}: ${outcome.message}`,
          ],
    );
  }
  const violation = ownRowsViolation(
    tableModelOf(model, table),
    table,
    viewpoint,
    outcome.rows,
    `an unscoped ${verb} affected`,
  );
  if (violation !== undefined) return unchanged(model, [violation]);
  const settledModel = settled(model, table, viewpoint, outcome.rows);
  return {
    model:
      verb === "delete" && viewpoint === "A"
        ? afterDeleteUnderA(settledModel, table)
        : settledModel,
    violations: [],
  };
}

/**
 * A delete under A may meet a `no action` key among A's own rows: that is a foreign key and not the policy, and the
 * statement changed nothing. No other failure of a write is tolerated.
 */
function isRefusedByAForeignKey(
  verb: WriteVerb,
  viewpoint: Viewpoint,
  failure: Failure,
): boolean {
  return (
    verb === "delete" &&
    viewpoint === "A" &&
    failure.code === FOREIGN_KEY_VIOLATION
  );
}

function afterDeleteUnderA(model: ModelState, table: string): ModelState {
  const emptied = withTable(model, table, {
    ...tableModelOf(model, table),
    ownCount: 0,
    isExact: true,
  });
  return cascadeDescendantsOf(model.cascade, table).reduce(
    (next, child) =>
      withTable(next, child, {
        ...tableModelOf(next, child),
        isExact: false,
      }),
    emptied,
  );
}

function checkInsert({
  table,
  viewpoint,
  target,
  outcome,
}: Extract<Observation, { kind: "insert" }>): string[] {
  const label = `${table}: an insert naming ${target} under ${describeViewpoint(viewpoint)}`;
  if (outcome.status === "accepted") {
    return [`${label} was accepted`];
  }
  return refusalViolations(label, outcome);
}

/**
 * A move of A's rows to another organization must be refused by row security (42501 and its message), or reach no row
 * because A holds none. An accepted move, or a refusal for a missing grant or another reason, is a finding.
 */
function checkMove(
  model: ModelState,
  { table, target, outcome }: Extract<Observation, { kind: "move" }>,
): string[] {
  const label = `${table}: a move of A's rows to ${target}`;
  if (outcome.status === "failed") {
    return refusalViolations(label, outcome);
  }
  if (outcome.rows > 0) {
    return [`${label} was accepted for ${String(outcome.rows)} rows`];
  }
  const { isExact, ownCount } = tableModelOf(model, table);
  return isExact && ownCount > 0
    ? [
        `${label} reached no row, though the model holds ${String(ownCount)} of A's rows (a refusal was expected)`,
      ]
    : [];
}

function refusalViolations(label: string, failure: Failure): string[] {
  if (failure.code !== INSUFFICIENT_PRIVILEGE) {
    return [
      `${label} failed with ${failure.code}, not 42501: ${failure.message}`,
    ];
  }
  return ROW_SECURITY_MESSAGE.test(failure.message)
    ? []
    : [
        `${label} was refused 42501 without naming row-level security (a missing grant?): ${failure.message}`,
      ];
}

function checkBystander(
  model: ModelState,
  { table, of, viewpoint, seen }: Extract<Observation, { kind: "bystander" }>,
): string[] {
  if (viewpoint !== of) {
    return [
      `${table}: ${of}'s rows were read under ${describeViewpoint(viewpoint)}, not ${of}'s own context`,
    ];
  }
  const baseline = tableModelOf(model, table).bystanders[of];
  const violations: string[] = [];
  if (seen.count !== baseline.count) {
    violations.push(
      `${table}: ${of} holds ${String(seen.count)} rows, planted ${String(baseline.count)}`,
    );
  }
  if (seen.digest !== baseline.digest) {
    violations.push(`${table}: ${of}'s rows changed (digest moved)`);
  }
  return violations;
}
