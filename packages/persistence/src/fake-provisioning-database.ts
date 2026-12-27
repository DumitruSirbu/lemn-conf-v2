import { PROVISIONING_STEP_ORDER } from "./provisioning-batch.js";
import { rowOfStep, tableOfStep } from "./fake-provisioning-rows.js";
import type { FakeRow, InsertStepName } from "./fake-provisioning-rows.js";

/** A sign-up row as the owner would see it, personal data included. */
export interface FakeSignUpRow {
  readonly id: string;
  readonly tokenHash: string;
  readonly slug: string;
  readonly displayName: string;
  email: string | null;
  emailNormalForm: string | null;
  readonly locales: readonly string[];
  readonly defaultLocale: string;
  readonly expiresAtMs: number;
  consumedAtMs: number | null;
  organizationId: number | null;
}

/** The rows of one organization, by table name. */
export type FakeOrganizationRows = Record<string, FakeRow[]>;

/** What a transaction works on: a copy that replaces the database only if the transaction commits. */
export interface FakeDatabaseState {
  readonly signUps: Map<string, FakeSignUpRow>;
  readonly organizations: Map<number, FakeOrganizationRows>;
}

/** How an injected failure looks to the store: the error codes a real database gives, and one with none. */
export type InjectedFailureKind =
  | "guard-abort"
  | "unique-violation"
  | "network";

/** A failure of the database or the connection. `code` and `constraint` are what a driver reports, when it does. */
export class FakeDatabaseError extends Error {
  readonly code: string | undefined;
  readonly constraint: string | undefined;

  constructor(message: string, code?: string, constraint?: string) {
    super(message);
    this.name = "FakeDatabaseError";
    this.code = code;
    this.constraint = constraint;
  }
}

const FIRST_TEST_ORGANIZATION_ID = 3;

/**
 * The in-memory database the provisioning fakes share: sign-up rows, and every organization's rows by table. It models
 * what a real one gives the two stores: a transaction that commits whole or not at all, a clock, a sequence that leaves
 * gaps, unique slugs and hosts, and the three ways a batch can fail (the guard's abort, a unique violation, a dropped
 * connection) at any statement, plus a commit whose reply never arrives.
 */
export class FakeProvisioningDatabase {
  private state: FakeDatabaseState = {
    signUps: new Map(),
    organizations: new Map(),
  };
  private nextOrganizationId = FIRST_TEST_ORGANIZATION_ID;
  private plannedFailure:
    | { readonly statementIndex: number; readonly kind: InjectedFailureKind }
    | undefined;
  private isNextReplyDropped = false;
  private sentBatches = 0;
  private interleaved: (() => Promise<void>) | undefined;

  constructor(private readonly readClockMs: () => number) {}

  nowMs(): number {
    return this.readClockMs();
  }

  /** The identity sequence: each call takes a number, and a number taken is never given again. */
  allocateOrganizationId(): number {
    const id = this.nextOrganizationId;
    this.nextOrganizationId += 1;
    return id;
  }

  /** Starts a transaction: a copy of everything, which `commit` makes the database and a failure drops. */
  begin(): FakeDatabaseState {
    return structuredClone(this.state);
  }

  commit(transaction: FakeDatabaseState): void {
    this.state = transaction;
  }

  /** The committed state, for the stores' reads outside a transaction. */
  committed(): FakeDatabaseState {
    return this.state;
  }

  recordBatchSent(): void {
    this.sentBatches += 1;
  }

  batchesSent(): number {
    return this.sentBatches;
  }

  /** Makes the batch fail before the statement at this index runs, once. */
  failAtStatement(statementIndex: number, kind: InjectedFailureKind): void {
    this.plannedFailure = { statementIndex, kind };
  }

  /** Makes the next batch commit and then fail to answer, as a dropped connection does. */
  dropNextReply(): void {
    this.isNextReplyDropped = true;
  }

  raiseIfFailureIsPlannedAt(statementIndex: number): void {
    const planned = this.plannedFailure;
    if (planned?.statementIndex !== statementIndex) return;
    this.plannedFailure = undefined;
    throw failureOf(planned.kind);
  }

  /** Arranges that `action` runs once, between the directory read and the row read of the next settlement. */
  interleaveBetweenSettlementReads(action: () => Promise<void>): void {
    this.interleaved = action;
  }

  /** Runs the arranged action, if any, once: a settlement calls this between its two reads, whichever it reads first. */
  async runInterleavedAction(): Promise<void> {
    const action = this.interleaved;
    this.interleaved = undefined;
    await action?.();
  }

  takeDroppedReply(): boolean {
    const wasDropped = this.isNextReplyDropped;
    this.isNextReplyDropped = false;
    return wasDropped;
  }

  /** Writes another organization's rows, every table, as a finished provisioning would, with no sign-up row. */
  plantOrganization(
    slug: string,
    tenantApex: string,
    hostLabel: string = slug,
  ): number {
    const organizationId = this.allocateOrganizationId();
    const tables: FakeOrganizationRows = {};
    const context = {
      organizationId,
      signUp: plantedSignUp(slug),
      accountId: `planted${String(organizationId).padStart(14, "0")}`,
      passwordHash: PLANTED_PASSWORD_HASH,
      consentVersion: PLANTED_CONSENT_VERSION,
      versionId: `plantedVersion${String(organizationId).padStart(7, "0")}`,
      tenantApex,
      nowMs: this.nowMs(),
    };
    for (const step of PLANTED_STEPS) {
      const table = tableOfStep(step);
      tables[table] = [...(tables[table] ?? []), rowOfStep(step, context)];
    }
    const [domain] = tables["organization_domains"] ?? [];
    if (domain !== undefined) {
      tables["organization_domains"] = [
        { ...domain, host: `${hostLabel}.${tenantApex}` },
      ];
    }
    this.state.organizations.set(organizationId, tables);
    return organizationId;
  }
}

const PLANTED_STEPS: readonly InsertStepName[] = PROVISIONING_STEP_ORDER.filter(
  (step): step is InsertStepName => step !== "guard",
);

const PLANTED_CONSENT_VERSION = "planted.1";
const PLANTED_PASSWORD_HASH =
  "$argon2id$v=19$m=1,t=1,p=1$cGxhbnRlZHNhbHRwbGFudGVk$cGxhbnRlZGhhc2hwbGFudGVk";

function plantedSignUp(slug: string) {
  return {
    slug,
    displayName: `Planted ${slug}`,
    email: `owner@${slug}.example.test`,
    emailNormalForm: `owner@${slug}.example.test`,
    locales: ["ro"],
    defaultLocale: "ro",
  };
}

function failureOf(kind: InjectedFailureKind): FakeDatabaseError {
  switch (kind) {
    case "guard-abort":
      return new FakeDatabaseError(
        "zero raised to a negative power is undefined",
        "2201F",
      );
    case "unique-violation":
      return new FakeDatabaseError(
        "duplicate key value",
        "23505",
        "a_constraint_whose_name_no_answer_may_depend_on",
      );
    case "network":
      return new FakeDatabaseError("fetch failed");
  }
}
