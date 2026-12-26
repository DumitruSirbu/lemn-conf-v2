import { FakeDatabaseError } from "./fake-provisioning-database.js";
import type {
  FakeDatabaseState,
  FakeProvisioningDatabase,
  FakeSignUpRow,
} from "./fake-provisioning-database.js";
import { rowOfStep, tableOfStep } from "./fake-provisioning-rows.js";
import type { InsertStepName } from "./fake-provisioning-rows.js";
import { PROVISIONING_STEP_ORDER } from "./provisioning-batch.js";
import { requireProvisioningStoreHosts } from "./tenant-apex-shape.js";
import { requirePasswordHashShape } from "./password-hash-shape.js";
import { requirePrivacyNoticeVersionShape } from "./privacy-notice-version-shape.js";
import {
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
  SignUpState,
} from "./provisioning-store.js";

/** The batch's statements in the order they are sent: the steps, then the one that consumes the sign-up row. */
export const FAKE_BATCH_STATEMENTS = [
  ...PROVISIONING_STEP_ORDER,
  "consume-and-erase",
] as const;

/** What one batch is made under: the organization's id, and the hash and terms version the committing call carried. */
interface BatchIdentity {
  readonly organizationId: number;
  readonly passwordHash: string;
  readonly consentVersion: string;
}

const GUARD_ABORT_MESSAGE = "zero raised to a negative power is undefined";

export interface FakeProvisioningStoreOptions {
  readonly tenantApex: string;
  /** The platform's own sign-up host: a sign-up whose `<slug>.<apex>` is this host is told "taken" and creates nothing. */
  readonly platformSignUpHost: string;
  /** Draws the 21-character ids of the administrator and of the first price book version. */
  readonly mintId: () => string;
}

/**
 * In-memory `ProvisioningStore`. It applies the batch's statements, in the batch's order, to a copy of the database, and
 * the copy replaces the database only if every statement ran: a failure at any statement leaves nothing. A failure of
 * any kind, and a lost reply, is settled by reading the sign-up row again, so no answer depends on what went wrong.
 *
 * The `protected` methods are the places a real defect would sit; a test subclass plants one in each to show the
 * contract suite fails on it.
 */
export class FakeProvisioningStore implements ProvisioningStore {
  constructor(
    protected readonly database: FakeProvisioningDatabase,
    protected readonly options: FakeProvisioningStoreOptions,
  ) {
    requireProvisioningStoreHosts(options);
  }

  async provisionOrganization({
    tokenHash,
    passwordHash,
    consentVersion,
  }: ProvisioningRequest): Promise<ProvisioningOutcome> {
    requirePasswordHashShape(passwordHash, PROVISION_OPERATION);
    requirePrivacyNoticeVersionShape(consentVersion, PROVISION_OPERATION);
    requireLinkTokenHash(tokenHash, PROVISION_OPERATION);
    const row = this.findByTokenHash(tokenHash);
    if (row === undefined) return this.settle(tokenHash);
    if (this.isLive(row) && this.isPlatformSignUpHost(row.slug)) {
      return this.settle(tokenHash);
    }
    try {
      this.sendBatch(row, { passwordHash, consentVersion });
    } catch {
      return this.settleAfterFailure(tokenHash);
    }
    return this.settle(tokenHash);
  }

  /** What the visitor is told when the batch failed or its reply was lost. */
  protected settleAfterFailure(
    tokenHash: string,
  ): Promise<ProvisioningOutcome> {
    return this.settle(tokenHash);
  }

  /** Whether `<slug>.<apex>` is the platform's own sign-up host, which no organization may take. */
  protected isPlatformSignUpHost(slug: string): boolean {
    return (
      `${slug}.${this.options.tenantApex}` === this.options.platformSignUpHost
    );
  }

  /** Whether the guard lets the batch go on: exactly one live row. */
  protected isLive(row: FakeSignUpRow | undefined): boolean {
    return (
      row !== undefined &&
      row.consumedAtMs === null &&
      row.expiresAtMs > this.database.nowMs()
    );
  }

  /* eslint-disable @typescript-eslint/no-unused-vars -- the honest store ignores what a planted defect uses. */
  /** The slug of the organization the row makes. */
  protected slugOf(row: FakeSignUpRow, _organizationId: number): string {
    return row.slug;
  }

  /** The last statement: consumed, linked, and the address erased. */
  protected consume(row: FakeSignUpRow, organizationId: number): void {
    row.consumedAtMs = this.database.nowMs();
    row.organizationId = organizationId;
    row.email = null;
    row.emailNormalForm = null;
  }

  /** What becomes of the copy when a statement fails: dropped, so nothing of the batch remains. */
  protected finishFailed(_transaction: FakeDatabaseState): void {
    // The transaction rolls back.
  }

  /** Called with the committed state; a defect that reaches beyond the new organization would act here. */
  protected afterCommit(
    _committed: FakeDatabaseState,
    _organizationId: number,
  ): void {
    // A correct batch touches nothing else.
  }

  /* eslint-enable @typescript-eslint/no-unused-vars */

  private sendBatch(
    row: FakeSignUpRow,
    carried: Omit<BatchIdentity, "organizationId">,
  ): void {
    this.database.recordBatchSent();
    const organizationId = this.database.allocateOrganizationId();
    const transaction = this.database.begin();
    try {
      this.runStatements(transaction, row, { organizationId, ...carried });
    } catch (failure) {
      this.finishFailed(transaction);
      throw failure;
    }
    this.database.commit(transaction);
    this.afterCommit(transaction, organizationId);
    if (this.database.takeDroppedReply()) {
      throw new FakeDatabaseError("the reply never arrived");
    }
  }

  private runStatements(
    transaction: FakeDatabaseState,
    row: FakeSignUpRow,
    { organizationId, passwordHash, consentVersion }: BatchIdentity,
  ): void {
    const inTransaction = transaction.signUps.get(row.id);
    const accountId = this.options.mintId();
    const versionId = this.options.mintId();
    const tables: Record<string, Record<string, unknown>[]> = {};
    FAKE_BATCH_STATEMENTS.forEach((statement, index) => {
      this.database.raiseIfFailureIsPlannedAt(index);
      if (statement === "guard") {
        if (!this.isLive(inTransaction))
          throw new FakeDatabaseError(GUARD_ABORT_MESSAGE, "2201F");
        return;
      }
      if (inTransaction === undefined)
        throw new FakeDatabaseError("no sign-up row");
      if (statement === "consume-and-erase") {
        this.consume(inTransaction, organizationId);
        return;
      }
      this.insert(transaction, tables, statement, {
        organizationId,
        signUp: {
          ...inTransaction,
          slug: this.slugOf(inTransaction, organizationId),
        },
        accountId,
        passwordHash,
        consentVersion,
        versionId,
      });
    });
  }

  private insert(
    transaction: FakeDatabaseState,
    tables: Record<string, Record<string, unknown>[]>,
    step: InsertStepName,
    parts: {
      readonly organizationId: number;
      readonly signUp: FakeSignUpRow;
      readonly accountId: string;
      readonly passwordHash: string;
      readonly consentVersion: string;
      readonly versionId: string;
    },
  ): void {
    const table = tableOfStep(step);
    transaction.organizations.set(parts.organizationId, tables);
    const written = rowOfStep(step, {
      ...parts,
      tenantApex: this.options.tenantApex,
      nowMs: this.database.nowMs(),
    });
    requireUnique(transaction, table, written);
    tables[table] = [...(tables[table] ?? []), { ...written }];
  }

  private findByTokenHash(tokenHash: string): FakeSignUpRow | undefined {
    return [...this.database.committed().signUps.values()].find(
      (row) => row.tokenHash === tokenHash,
    );
  }

  /** Reads a link's state in the settlement's order and with its rules; it sends no batch and writes nothing. */
  async readLink(tokenHash: string): Promise<LinkReading> {
    requireLinkTokenHash(tokenHash, READ_LINK_OPERATION);
    return readingOfLink(this.readsOf(tokenHash), this.options.tenantApex);
  }

  /** The settlement: the slug, then the directory, then the row last, in the order `settleLink` makes them. */
  protected settle(tokenHash: string): Promise<ProvisioningOutcome> {
    return settleLink(this.readsOf(tokenHash), this.options.tenantApex);
  }

  private readsOf(tokenHash: string): SettlementReads {
    return {
      slugOfLink: () => Promise.resolve(this.findByTokenHash(tokenHash)?.slug),
      directoryHolds: (slug) => Promise.resolve(this.directoryHolds(slug)),
      signUpRow: async () => {
        await this.database.runInterleavedAction();
        return rowStateOf(this.stateOf(tokenHash));
      },
    };
  }

  /**
   * Reads the link's sign-up row. A live row also carries the directory's answer as it stands now; the settlement does
   * not use that answer, because it reads the directory first (`settleLink`).
   */
  protected stateOf(tokenHash: string): SignUpState {
    const row = this.findByTokenHash(tokenHash);
    if (row === undefined) return { kind: "absent" };
    if (row.consumedAtMs !== null) {
      return {
        kind: "consumed",
        slug: row.slug,
        defaultLocale: row.defaultLocale,
      };
    }
    if (row.expiresAtMs <= this.database.nowMs()) return { kind: "expired" };
    return {
      kind: "live",
      slug: row.slug,
      email: liveEmailOf(row),
      displayName: row.displayName,
      nameExistsInDirectory: this.directoryHolds(row.slug),
    };
  }

  protected directoryHolds(slug: string): boolean {
    const host = `${slug}.${this.options.tenantApex}`;
    if (host === this.options.platformSignUpHost) return true;
    return [...this.database.committed().organizations.values()].some(
      (tables) =>
        (tables["organizations"] ?? []).some(
          (organization) => organization["slug"] === slug,
        ) ||
        (tables["organization_domains"] ?? []).some(
          (domain) => domain["host"] === host,
        ),
    );
  }
}

function rowStateOf(state: SignUpState): SignUpRowState {
  if (state.kind !== "live") return state;
  const { slug, email, displayName } = state;
  return { kind: "live", slug, email, displayName };
}

/** A row that is not consumed still holds its address: the consume is what erases it. */
function liveEmailOf(row: FakeSignUpRow): string {
  if (row.email === null) {
    throw new Error("A live sign-up row holds its address.");
  }
  return row.email;
}

/** A name is one organization's: a second organization row or host with the same value is a unique violation. */
function requireUnique(
  transaction: FakeDatabaseState,
  table: string,
  row: Record<string, unknown>,
): void {
  const uniqueColumn =
    table === "organizations"
      ? "slug"
      : table === "organization_domains"
        ? "host"
        : undefined;
  if (uniqueColumn === undefined) return;
  const isTaken = [...transaction.organizations.values()].some((tables) =>
    (tables[table] ?? []).some(
      (held) => held[uniqueColumn] === row[uniqueColumn],
    ),
  );
  if (isTaken) {
    throw new FakeDatabaseError(
      "duplicate key value",
      "23505",
      `${table}_${uniqueColumn}_key`,
    );
  }
}
