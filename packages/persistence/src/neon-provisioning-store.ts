import { generateAccountId } from "./generate-account-id.js";
import type { LiveNameDirectory } from "./live-name-directory.js";
import { isRecord } from "./neon-row-guards.js";
import type { Row } from "./neon-row-guards.js";
import { openProvisioningDatabase } from "./open-provisioning-database.js";
import { parseOrganizationId } from "./organization-directory.js";
import type { OrganizationId } from "./organization-directory.js";
import { requirePasswordHashShape } from "./password-hash-shape.js";
import { requirePrivacyNoticeVersionShape } from "./privacy-notice-version-shape.js";
import { provisioningStatements } from "./provisioning-batch.js";
import {
  allocateOrganizationIdStatement,
  signUpRowOfLinkStatement,
  slugOfLinkStatement,
} from "./provisioning-link-statements.js";
import {
  ATTEMPT_DEADLINE_MS,
  AttemptDeadlineError,
  SETTLEMENT_DEADLINE_MS,
  SettlementDeadlineError,
  requireDeadlineMilliseconds,
  runWithinDeadline,
} from "./provisioning-deadline.js";
import type { Deadline } from "./provisioning-deadline.js";
import { requireProvisioningRole } from "./provisioning-role.js";
import {
  ProvisioningStoreError,
  isProvisioningStoreError,
  reducedCauseKeepingCodeOf,
} from "./provisioning-store-error.js";
import {
  PROVISIONING_SEND_OPTIONS,
  PROVISION_OPERATION,
  READ_LINK_OPERATION,
  readingOfLink,
  requireLinkTokenHash,
  settleLink,
} from "./provisioning-store.js";
import type {
  LinkReading,
  ProvisioningOutcome,
  ProvisioningRequest,
  ProvisioningStore,
  SettlementReads,
  SignUpRowState,
} from "./provisioning-store.js";
import { sendRepeatedUnder } from "./repeat-policy.js";
import { scopedExecutorOver } from "./scoped-executor.js";
import type { NeonStatement } from "./scoped-executor.js";
import { requireProvisioningStoreHosts } from "./tenant-apex-shape.js";

export {
  ProvisioningDatabaseMismatchError,
  ProvisioningDatabaseUrlMissingError,
  isProvisioningConnectionConfigured,
  provisioningConnectionState,
} from "./open-provisioning-database.js";
export type { ProvisioningConnectionState } from "./open-provisioning-database.js";

type ProvisioningSql = ReturnType<typeof openProvisioningDatabase>;
type StatementOf = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => NeonStatement;

const ALLOCATE_OPERATION = "draw an organization id";
const READ_ROW_OPERATION = "read a link's row";
const SETTLE_OPERATION = "settle a link";

/** Organizations 1 and 2 exist before any sign-up (ADR 0151: every later one is 3 or more), so no batch opens under them. */
const FIRST_NEW_ORGANIZATION_ID = 3;

/** Where an attempt to make the organization stopped: reading the link's row, drawing the id, or sending the batch. */
export type AttemptStage = "read" | "draw" | "send";

/**
 * What an operator may learn from an attempt that failed and was then settled as "try again": where it stopped, the type
 * name of the error and its SQLSTATE, the two things `reducedCauseOf` keeps. Never the error, the link, the sign-up, the
 * name, the address or the organization's id.
 */
export interface AttemptFailureFact {
  readonly stage: AttemptStage;
  readonly errorType: string;
  readonly sqlState: string | undefined;
}

export interface NeonProvisioningStoreOptions {
  readonly tenantApex: string;
  /** The platform's own sign-up host: a sign-up whose `<slug>.<apex>` is this host is told "taken" and creates nothing. */
  readonly platformSignUpHost: string;
  /**
   * The directory as it stands now, read over the application's own connection: the provisioning role has no grant on
   * the columns a settlement must read. Never the snapshot, and never an answer that falls back to another organization.
   */
  readonly directory: LiveNameDirectory;
  /** Draws the 21-character ids of the administrator and of the first price book version. Defaults to a random id. */
  readonly mintId?: () => string;
  /** The provisioning role's connection string; defaults to `PROVISIONING_DATABASE_URL`. Only the live tests pass one. */
  readonly connectionUrl?: string;
  /**
   * Told, at most once for a provisioning call and after the call is settled, that an attempt to make the organization
   * failed (reading the link's row, drawing the id, or sending the batch). It fires in exactly two cases: the visitor is
   * answered "try again", or the settlement itself rejects (and the call then rejects with the settlement's own error, as
   * it would have without the hook). It is silent for every other outcome (the login, "taken", expired), whatever the
   * attempt did. It is the only way a lasting fault (a lost grant, a missing variable, a connection that is not the
   * provisioning role) is seen, since the visitor's answer is the same as for a passing one.
   *
   * The fact is a fresh object of a stage, an error type name and a SQLSTATE. A throw or a rejected promise from the hook
   * is dropped and cannot change the outcome. A rejected `readLink` makes no report: it is the caller's to log.
   */
  readonly onAttemptFailure?: (fact: AttemptFailureFact) => void;
  /**
   * Told, at most once for a provisioning call, that a live link whose host is the platform's own sign-up host reached
   * the attempt: the hold refuses such a name, so a link for it means the hold was bypassed or changed. Nothing is sent
   * for it and the visitor is told "taken". Called with nothing, so there is nothing of the link to leak. A throw or a
   * rejected promise from the hook is dropped, as `onAttemptFailure`'s is. `readLink` makes no report.
   *
   * Silent when the attempt fails before it has read the row and the settlement then answers "taken": rare, and the next
   * submit of the link reports it.
   */
  readonly onPlatformHostLink?: () => void;
  /** How long the attempt (read the row, draw the id, send the batch) may take. Defaults to `ATTEMPT_DEADLINE_MS`. */
  readonly attemptDeadlineMs?: number;
  /** How long the settlement, or a `readLink`, may take, from its own start. Defaults to `SETTLEMENT_DEADLINE_MS`. */
  readonly settlementDeadlineMs?: number;
}

/**
 * What one read of a link's row says: its state as `settleLink` reads it and, when the row exists, its own id, which the
 * batch locks and consumes.
 */
interface LinkRow {
  readonly signUpId: string | undefined;
  readonly state: SignUpRowState;
}

/** Where the attempt has got to, written by the attempt and read when its deadline passes or a step fails. */
interface AttemptProgress {
  stage: AttemptStage;
}

interface AttemptRun {
  readonly signal: AbortSignal;
  readonly progress: AttemptProgress;
}

/**
 * `ProvisioningStore` on Neon Postgres, as `app_provisioning` (ADR 0201): the one module that opens that role's
 * connection. It sends the batch of `provisioningStatements` once, as one transaction, and answers every outcome from
 * the sign-up row through `settleLink`: success, a guard abort, a unique violation, a lost reply and any other failure
 * look alike to the visitor, so none is read for what it was.
 *
 * The connection is opened on first use and inside the failure handling, so a missing `PROVISIONING_DATABASE_URL` is the
 * typed error of the call and never a throw at construction. Every failure that leaves the store is a
 * `ProvisioningStoreError` holding nothing of the link, the address or the password, and only the reduced cause of a
 * driver's error (its type name and code): a check violation's detail on `accounts` holds the bound hash and version.
 *
 * A failure before the batch is sent (the first read of the row, or the draw of the id) sent nothing and changed
 * nothing, so it is settled like any other: the row is read again and says what is true, which is "try again" for a live
 * link. If that read fails too, the call rejects. The reads and the draw of the id are repeated after a cold start or an
 * empty reply (a repeat of the draw only skips a number); the batch is never repeated.
 *
 * Its connection, its options and its steps are `#private`, so nothing outside the class can reach the connection string
 * or the connection. The attempt and the settlement each have a deadline and each their own `AbortSignal` (see
 * `runWithinDeadline`): a deadline that ends the attempt is reported as a stage and an `AttemptDeadlineError` and the
 * link is then settled from the row, so a batch that committed anyway is the login; one that ends the settlement rejects
 * the call, since the row has not been read. Neither deadline is raced from outside the store, where it could end a
 * settlement after a commit. The role the connection is, is checked by the draw of the id, which reads `current_user` and
 * `session_user` (a draw-stage failure of `ProvisioningRoleError`, with no batch sent), and not when the store is made.
 * When the connection comes from `PROVISIONING_DATABASE_URL`, opening it also checks that it names the application's
 * database (`ProvisioningDatabaseMismatchError`, a read-stage failure with nothing sent).
 */
export class NeonProvisioningStore implements ProvisioningStore {
  readonly #options: NeonProvisioningStoreOptions;
  readonly #attemptDeadline: Deadline;
  readonly #settlementDeadline: Deadline;
  #sql: ProvisioningSql | undefined;

  constructor(options: NeonProvisioningStoreOptions) {
    requireProvisioningStoreHosts(options);
    this.#options = options;
    this.#attemptDeadline = {
      milliseconds: requireDeadlineMilliseconds(
        "attemptDeadlineMs",
        options.attemptDeadlineMs ?? ATTEMPT_DEADLINE_MS,
      ),
      expiredWith: () => new AttemptDeadlineError(),
    };
    this.#settlementDeadline = {
      milliseconds: requireDeadlineMilliseconds(
        "settlementDeadlineMs",
        options.settlementDeadlineMs ?? SETTLEMENT_DEADLINE_MS,
      ),
      expiredWith: () => new SettlementDeadlineError(),
    };
  }

  async provisionOrganization({
    tokenHash,
    passwordHash,
    consentVersion,
  }: ProvisioningRequest): Promise<ProvisioningOutcome> {
    requirePasswordHashShape(passwordHash, PROVISION_OPERATION);
    requirePrivacyNoticeVersionShape(consentVersion, PROVISION_OPERATION);
    requireLinkTokenHash(tokenHash, PROVISION_OPERATION);
    const failed = await this.#attemptBatch({
      tokenHash,
      passwordHash,
      consentVersion,
    });
    return this.#settleAndReport(tokenHash, failed);
  }

  async readLink(tokenHash: string): Promise<LinkReading> {
    requireLinkTokenHash(tokenHash, READ_LINK_OPERATION);
    return this.#withinSettlementDeadline(READ_LINK_OPERATION, (signal) =>
      readingOfLink(
        this.#settlementReadsOf(tokenHash, signal),
        this.#options.tenantApex,
      ),
    );
  }

  /**
   * Sends the batch for a live link, once, and never reports why it did not land: the row says whether it did. Nothing
   * is sent for a link that is absent, consumed or expired, or whose host is the platform's own. A failure, the
   * attempt's deadline included, is not thrown but handed back as a fact, for `provisionOrganization` to report if the
   * visitor is then told "try again".
   */
  async #attemptBatch(
    request: ProvisioningRequest,
  ): Promise<AttemptFailureFact | undefined> {
    const progress: AttemptProgress = { stage: "read" };
    try {
      await runWithinDeadline(this.#attemptDeadline, (signal) =>
        this.#runAttempt(request, { signal, progress }),
      );
    } catch (failure) {
      return attemptFailureFactOf(progress.stage, failure);
    }
  }

  /**
   * The attempt's three steps. Each looks at the signal before it goes on, the batch's send included: when the deadline
   * has passed and an earlier step's transport did not stop, the answer that comes late must not draw an id or send a
   * batch.
   */
  async #runAttempt(
    request: ProvisioningRequest,
    { signal, progress }: AttemptRun,
  ): Promise<void> {
    const { signUpId, state } = await this.#readLinkRow(
      request.tokenHash,
      signal,
    );
    signal.throwIfAborted();
    if (signUpId === undefined || state.kind !== "live") return;
    if (this.#isPlatformHost(state.slug)) {
      this.#reportPlatformHostLink();
      return;
    }
    progress.stage = "draw";
    const organizationId = await this.#allocateOrganizationId(signal);
    signal.throwIfAborted();
    progress.stage = "send";
    await this.#sendBatch(signUpId, organizationId, { request, signal });
  }

  /** The next id of `organizations`, as its own statement: the executor needs an id before it can be built. */
  async #allocateOrganizationId(signal: AbortSignal): Promise<OrganizationId> {
    const rows = await this.#rowsOf(
      ALLOCATE_OPERATION,
      (tag) => allocateOrganizationIdStatement(tag),
      signal,
    );
    const row = onlyRowOf(ALLOCATE_OPERATION, rows);
    requireProvisioningRole(row["connected_role"]);
    requireProvisioningRole(row["session_role"]);
    const id = parseOrganizationId(row["organization_id"]);
    if (id < FIRST_NEW_ORGANIZATION_ID) {
      throw new ProvisioningStoreError(ALLOCATE_OPERATION);
    }
    return id;
  }

  /**
   * The settlement, then the report of an attempt that failed: told when the visitor is answered "try again" and when the
   * settlement rejects, which is then rejected unchanged. The report comes after the settlement so that a call that is
   * settled as anything else (the login, "taken", expired) stays silent.
   */
  async #settleAndReport(
    tokenHash: string,
    failed: AttemptFailureFact | undefined,
  ): Promise<ProvisioningOutcome> {
    let outcome: ProvisioningOutcome;
    try {
      outcome = await this.#settle(tokenHash);
    } catch (rejection: unknown) {
      if (failed !== undefined) this.#reportAttemptFailure(failed);
      throw rejection;
    }
    if (failed !== undefined && outcome.kind === "try-again") {
      this.#reportAttemptFailure(failed);
    }
    return outcome;
  }

  #reportAttemptFailure(fact: AttemptFailureFact): void {
    callHookSafely(this.#options.onAttemptFailure, { ...fact });
  }

  #reportPlatformHostLink(): void {
    callHookSafely(this.#options.onPlatformHostLink);
  }

  #isPlatformHost(slug: string): boolean {
    return (
      hostOf(slug, this.#options.tenantApex) ===
      this.#options.platformSignUpHost
    );
  }

  async #sendBatch(
    signUpId: string,
    organizationId: OrganizationId,
    { request, signal }: { request: ProvisioningRequest; signal: AbortSignal },
  ): Promise<void> {
    const { passwordHash, consentVersion } = request;
    const mintId = this.#options.mintId ?? generateAccountId;
    const input = {
      signUpId,
      accountId: mintId(),
      versionId: mintId(),
      passwordHash,
      consentVersion,
      tenantApex: this.#options.tenantApex,
    };
    await scopedExecutorOver(organizationId, this.#connection()).queryAll(
      (scope) => provisioningStatements(scope, input),
      { ...PROVISIONING_SEND_OPTIONS, signal },
    );
  }

  /** The settlement: the slug, then the directory, then the row last, in the order `settleLink` makes them. */
  #settle(tokenHash: string): Promise<ProvisioningOutcome> {
    return this.#withinSettlementDeadline(SETTLE_OPERATION, (signal) =>
      settleLink(
        this.#settlementReadsOf(tokenHash, signal),
        this.#options.tenantApex,
      ),
    );
  }

  /**
   * Answers what `answerFrom` answers, in a deadline of its own that starts now, and rejects with the store's own error
   * for any failure, the deadline's included. The settlement is never answered from the attempt's signal.
   */
  async #withinSettlementDeadline<Answer>(
    operation: string,
    answerFrom: (signal: AbortSignal) => Promise<Answer>,
  ): Promise<Answer> {
    try {
      return await runWithinDeadline(this.#settlementDeadline, answerFrom);
    } catch (failure) {
      throw storeFailureFrom(operation, failure);
    }
  }

  #settlementReadsOf(tokenHash: string, signal: AbortSignal): SettlementReads {
    return {
      slugOfLink: () => this.#slugOfLink(tokenHash, signal),
      directoryHolds: (slug) => this.#directoryHolds(slug, signal),
      signUpRow: async () => (await this.#readLinkRow(tokenHash, signal)).state,
    };
  }

  async #slugOfLink(
    tokenHash: string,
    signal: AbortSignal,
  ): Promise<string | undefined> {
    const rows = await this.#rowsOf(
      READ_ROW_OPERATION,
      (tag) => slugOfLinkStatement(tag, tokenHash),
      signal,
    );
    if (rows.length === 0) return undefined;
    return textOf(
      READ_ROW_OPERATION,
      onlyRowOf(READ_ROW_OPERATION, rows)["slug"],
    );
  }

  /** The directory takes no signal: the settlement's deadline is raced against it, and a late answer is not used. */
  #directoryHolds(slug: string, signal: AbortSignal): Promise<boolean> {
    signal.throwIfAborted();
    const host = hostOf(slug, this.#options.tenantApex);
    if (host === this.#options.platformSignUpHost) return Promise.resolve(true);
    return this.#options.directory.holdsSlugOrHost({ slug, host });
  }

  async #readLinkRow(tokenHash: string, signal: AbortSignal): Promise<LinkRow> {
    const rows = await this.#rowsOf(
      READ_ROW_OPERATION,
      (tag) => signUpRowOfLinkStatement(tag, tokenHash),
      signal,
    );
    return linkRowOf(rows);
  }

  /** Nothing is sent once `signal` has aborted, and a send in flight, or waiting to be repeated, is ended by it. */
  async #rowsOf(
    operation: string,
    build: (tag: StatementOf) => NeonStatement,
    signal: AbortSignal,
  ): Promise<readonly Row[]> {
    signal.throwIfAborted();
    const sql = this.#connection();
    const send = async (): Promise<unknown> => {
      const statement = build((strings, ...values) => sql(strings, ...values));
      statement.opts = { fetchOptions: { signal } };
      const rows: unknown = await statement;
      return rows;
    };
    const reply = await sendRepeatedUnder(
      { policy: "any-transient", signal },
      send,
    );
    return rowsOfReply(operation, reply);
  }

  #connection(): ProvisioningSql {
    this.#sql ??= openProvisioningDatabase(this.#options.connectionUrl);
    return this.#sql;
  }
}

function hostOf(slug: string, tenantApex: string): string {
  return `${slug}.${tenantApex}`;
}

function linkRowOf(rows: readonly Row[]): LinkRow {
  if (rows.length === 0)
    return { signUpId: undefined, state: { kind: "absent" } };
  return linkRowFrom(onlyRowOf(READ_ROW_OPERATION, rows));
}

function linkRowFrom(row: Row): LinkRow {
  const signUpId = textOf(READ_ROW_OPERATION, row["id"]);
  return { signUpId, state: stateOf(row) };
}

/** Consumed is tested before expired, and a consumed row must name its organization, as the table's check says. */
function stateOf(row: Row): SignUpRowState {
  const slug = textOf(READ_ROW_OPERATION, row["slug"]);
  const isConsumed = row["is_consumed"];
  if (typeof isConsumed !== "boolean") {
    throw new ProvisioningStoreError(READ_ROW_OPERATION);
  }
  if (isConsumed) {
    textOf(READ_ROW_OPERATION, row["organization_id"]);
    return {
      kind: "consumed",
      slug,
      defaultLocale: textOf(READ_ROW_OPERATION, row["default_locale"]),
    };
  }
  if (row["is_expired"] === true) return { kind: "expired" };
  if (row["is_expired"] !== false)
    throw new ProvisioningStoreError(READ_ROW_OPERATION);
  return {
    kind: "live",
    slug,
    email: textOf(READ_ROW_OPERATION, row["email"]),
    displayName: textOf(READ_ROW_OPERATION, row["display_name"]),
  };
}

function onlyRowOf(operation: string, rows: readonly Row[]): Row {
  const [row, ...others] = rows;
  if (row === undefined || others.length > 0) {
    throw new ProvisioningStoreError(operation);
  }
  return row;
}

function textOf(operation: string, value: unknown): string {
  if (typeof value !== "string") throw new ProvisioningStoreError(operation);
  return value;
}

function rowsOfReply(operation: string, reply: unknown): readonly Row[] {
  if (!Array.isArray(reply) || !reply.every(isRecord)) {
    throw new ProvisioningStoreError(operation);
  }
  return reply.map((row) => ({ ...row }));
}

function storeFailureFrom(
  operation: string,
  failure: unknown,
): ProvisioningStoreError {
  return isProvisioningStoreError(failure)
    ? failure
    : new ProvisioningStoreError(operation, failure);
}

/** The fact an operator is told of a failure: a fresh object of the three reduced values, never the failure. */
function attemptFailureFactOf(
  stage: AttemptStage,
  failure: unknown,
): AttemptFailureFact {
  const { name, code } = reducedCauseKeepingCodeOf(failure);
  return { stage, errorType: name, sqlState: code };
}

/**
 * Calls an operator's hook so that nothing it does reaches the caller: a throw is dropped, and so is the rejection of a
 * promise it returns (a hook written as `async`), which must not escape unhandled. A hook that fails cannot change what
 * the visitor is told.
 */
function callHookSafely<Arguments extends unknown[]>(
  hook: ((...parameters: Arguments) => unknown) | undefined,
  ...parameters: Arguments
): void {
  if (hook === undefined) return;
  try {
    // Typed as returning anything: a hook written as `async` returns a promise.
    const returned = hook(...parameters);
    if (isPromiseLike(returned)) {
      Promise.resolve(returned).catch(() => undefined);
    }
  } catch {
    // Dropped on purpose, see above.
  }
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  );
}
