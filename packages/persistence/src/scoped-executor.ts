import type {
  NeonQueryFunction,
  NeonQueryPromise,
} from "@neondatabase/serverless";

import { reducedCauseOf } from "./migration-errors.js";
import type { ReducedCause } from "./migration-errors.js";
import { isMissingGrantOrTable, isRecord } from "./neon-row-guards.js";
import type { Row } from "./neon-row-guards.js";
import { openApplicationDatabase } from "./open-application-database.js";
import { isNeonDbError } from "./open-database.js";
import { assertOrganizationId } from "./organization-directory.js";
import type { OrganizationId } from "./organization-directory.js";
import type { StatementTag } from "./preset-statements.js";
import { DEFAULT_REPEAT_POLICY, sendRepeatedUnder } from "./repeat-policy.js";
import type { RepeatPolicy } from "./repeat-policy.js";
import type { Attempt } from "./retry-on-transient-failure.js";

/** A statement built and not yet sent: Neon's lazy query, which runs only when a transaction carries it. */
export type NeonStatement = NeonQueryPromise<false, false>;

/** The inside of an executor: the tag that builds a statement and the one call that runs a list of them atomically. */
export interface ScopedDriver<Statement> {
  readonly sql: StatementTag<Statement>;
  transaction(
    statements: Statement[],
    mode?: TransactionMode,
  ): PromiseLike<unknown>;
}

/** The isolation levels a call may ask for; Neon's names, so the mode passes to its driver unchanged. */
export type TransactionIsolation =
  | "ReadCommitted"
  | "RepeatableRead"
  | "Serializable";

/** What the driver is told about one transaction: only an isolation level a call named, so none means the default. */
export interface TransactionMode {
  readonly isolationLevel?: TransactionIsolation;
  readonly fetchOptions?: { readonly signal: AbortSignal };
}

/**
 * What a statement builder is handed: the executor's organization and the tag that builds the statement (ADR 0197
 * decision 7). Exported as a type alone, with `#` fields, so no caller can construct or forge one.
 */
class StatementScope<Statement> {
  readonly #organizationId: OrganizationId;
  readonly #sql: StatementTag<Statement>;
  readonly #isRetry: boolean;

  constructor(
    organizationId: OrganizationId,
    sql: StatementTag<Statement>,
    isRetry: boolean,
  ) {
    this.#organizationId = organizationId;
    this.#sql = sql;
    this.#isRetry = isRetry;
  }

  get organizationId(): OrganizationId {
    return this.#organizationId;
  }

  get sql(): StatementTag<Statement> {
    return this.#sql;
  }

  /** Whether this build is a repeat of a send that failed, so a builder can drop a refusal its first attempt made. */
  get isRetry(): boolean {
    return this.#isRetry;
  }
}

export type { StatementScope };

export type StatementBuilder<Statement> = (
  scope: StatementScope<Statement>,
) => Statement;

export type StatementListBuilder<Statement> = (
  scope: StatementScope<Statement>,
) => readonly Statement[];

/** `unavailable`: table or grant missing (42P01, 42501). `unexpected-answer`: the reply is not the shape asked for. */
export type ScopedExecutionFailure =
  | "unavailable"
  | "unexpected-answer"
  | "database";

/** A constraint's name as Postgres spells one of ours: an identifier of at most 63 characters, never free text. */
const CONSTRAINT_NAME_PATTERN = /^[a-z_][a-z0-9_]{0,62}$/;

export interface ScopedFailureOptions extends ErrorOptions {
  readonly constraint?: string | undefined;
}

/**
 * Its message is fixed text and holds no driver text; its `cause`, when present, is a `ReducedCause` (ADR 0146). The
 * `constraint` is the name of the constraint a statement violated, kept only when it has the shape of an identifier, so
 * a store can tell one check of its table from another.
 */
export class ScopedExecutorError extends Error {
  readonly failure: ScopedExecutionFailure;
  readonly constraint: string | undefined;

  constructor(
    failure: ScopedExecutionFailure,
    { constraint, ...options }: ScopedFailureOptions = {},
  ) {
    super(
      `The scoped executor could not run its statements: ${failure}.`,
      options,
    );
    this.name = "ScopedExecutorError";
    this.failure = failure;
    this.constraint = constraint;
  }
}

/** How one call is sent. `repeat` defaults to ADR 0145's retry; a write that must not land twice names a narrower one. */
export interface ExecutionOptions {
  readonly repeat?: RepeatPolicy;
  /** A store that asked an isolation level before M18 names it here, so moving under the executor keeps it. */
  readonly isolation?: TransactionIsolation;
  /** Aborts the request in flight and any wait before a repeat; an aborted call is never sent again. */
  readonly signal?: AbortSignal;
}

interface SendingRules {
  readonly policy: RepeatPolicy;
  readonly signal: AbortSignal | undefined;
  readonly mode: TransactionMode | undefined;
}

interface OneSend {
  readonly organizationId: OrganizationId;
  readonly mode: TransactionMode | undefined;
}

interface SentTransaction {
  readonly statementCount: number;
  readonly reply: unknown;
}

/**
 * One transaction per call, under this organization (ADR 0197 decision 7): `set_config('app.org_id', …)` first, then
 * the statements. A transient failure re-sends the whole transaction, so what a caller sends must be safe to repeat,
 * or the call names a narrower `repeat` policy.
 */
export class ScopedExecutor<Statement> {
  readonly organizationId: OrganizationId;
  private readonly driver: ScopedDriver<Statement>;

  constructor(organizationId: OrganizationId, driver: ScopedDriver<Statement>) {
    this.organizationId = assertOrganizationId(organizationId);
    this.driver = driver;
  }

  /** The rows of the one statement `build` returns. */
  async queryOne(
    build: StatementBuilder<Statement>,
    options?: ExecutionOptions,
  ): Promise<readonly Row[]> {
    const [rows] = await this.queryAll((scope) => [build(scope)], options);
    // One statement was sent, so `rows` is present; the check narrows it under noUncheckedIndexedAccess.
    if (rows === undefined) throw new ScopedExecutorError("unexpected-answer");
    return rows;
  }

  /** The rows of each statement `build` returns, in order, without the context statement's. */
  async queryAll(
    build: StatementListBuilder<Statement>,
    options?: ExecutionOptions,
  ): Promise<readonly (readonly Row[])[]> {
    const { statementCount, reply } = await this.sendUnderPolicy(build, {
      policy: options?.repeat ?? DEFAULT_REPEAT_POLICY,
      signal: options?.signal,
      mode: modeOf(options),
    });
    return resultsOf(reply, statementCount);
  }

  private async sendUnderPolicy(
    build: StatementListBuilder<Statement>,
    { policy, signal, mode }: SendingRules,
  ): Promise<SentTransaction> {
    const organizationId = this.organizationId;
    try {
      return await sendRepeatedUnder({ policy, signal }, (attempt) =>
        this.send({ organizationId, mode }, build, attempt),
      );
    } catch (failure) {
      throw failureFrom(failure);
    }
  }

  /** The id is read once per call, so the context and the builder's statements cannot name different organizations. */
  private async send(
    { organizationId, mode }: OneSend,
    build: StatementListBuilder<Statement>,
    { isRetry }: Attempt,
  ): Promise<SentTransaction> {
    const statements = build(
      new StatementScope(organizationId, this.driver.sql, isRetry),
    );
    const reply = await this.driver.transaction(
      [this.setOrganizationStatement(organizationId), ...statements],
      mode,
    );
    return { statementCount: statements.length, reply };
  }

  private setOrganizationStatement(organizationId: OrganizationId): Statement {
    return this.driver
      .sql`select set_config('app.org_id', ${organizationId}::text, true)`;
  }
}

/** The executor for one organization over the application's connection; a live test passes its own `connectionUrl`. */
export function openScopedExecutor(
  organizationId: OrganizationId,
  connectionUrl?: string,
): ScopedExecutor<NeonStatement> {
  return scopedExecutorOver(
    organizationId,
    openApplicationDatabase(connectionUrl),
  );
}

/** The executor for one organization over a connection the caller has already opened and vetted. */
export function scopedExecutorOver(
  organizationId: OrganizationId,
  sql: NeonQueryFunction<false, false>,
): ScopedExecutor<NeonStatement> {
  return new ScopedExecutor(organizationId, {
    sql: (strings, ...values) => sql(strings, ...values),
    transaction: (statements, mode) => sql.transaction(statements, mode),
  });
}

function resultsOf(
  reply: unknown,
  statementCount: number,
): readonly (readonly Row[])[] {
  if (!Array.isArray(reply) || reply.length !== statementCount + 1) {
    throw new ScopedExecutorError("unexpected-answer");
  }
  const [, ...results] = reply as unknown[];
  return results.map(rowsOf);
}

function rowsOf(result: unknown): readonly Row[] {
  if (!Array.isArray(result) || !result.every(isRecord)) {
    throw new ScopedExecutorError("unexpected-answer");
  }
  return result.map((row) => ({ ...row }));
}

function failureFrom(failure: unknown): ScopedExecutorError {
  const options = reducedCauseOf(failure);
  const code = (options.cause as ReducedCause | undefined)?.code;
  const kind = isMissingGrantOrTable(code) ? "unavailable" : "database";
  return new ScopedExecutorError(kind, {
    ...options,
    constraint: constraintOf(failure),
  });
}

function constraintOf(failure: unknown): string | undefined {
  if (!isNeonDbError(failure)) return undefined;
  const { constraint } = failure;
  return typeof constraint === "string" &&
    CONSTRAINT_NAME_PATTERN.test(constraint)
    ? constraint
    : undefined;
}

function modeOf(
  options: ExecutionOptions | undefined,
): TransactionMode | undefined {
  const isolation = options?.isolation;
  const signal = options?.signal;
  if (isolation === undefined && signal === undefined) return undefined;
  return {
    ...(isolation === undefined ? {} : { isolationLevel: isolation }),
    ...(signal === undefined ? {} : { fetchOptions: { signal } }),
  };
}
