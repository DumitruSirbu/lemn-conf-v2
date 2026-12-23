import type {
  FakeDatabaseState,
  FakeProvisioningDatabase,
} from "./fake-provisioning-database.js";
import {
  CONSUMED_SIGN_UP_KEPT_HOURS,
  SIGN_UP_LIFETIME_HOURS,
  SignUpStoreError,
} from "./provisioning-sign-up-store.js";
import type {
  HoldNameOutcome,
  NewSignUp,
  PublicSignUpStore,
} from "./provisioning-sign-up-store.js";
import { rulesBrokenBy } from "./sign-up-row-rules.js";

const MS_PER_HOUR = 3_600_000;

type SignUpRows = FakeDatabaseState["signUps"];

/**
 * In-memory `PublicSignUpStore` over the shared fake database: the same answers the statements give, and, like the
 * application's role, nothing that reads an e-mail, a hash or a token hash back.
 *
 * A hold is one batch, so it runs on a copy of the database and the copy replaces the database only when the insert
 * has not been refused: a refused insert leaves the expired row its delete would have removed. A refusal is a
 * `SignUpStoreError` that names the operation and no value.
 *
 * The `protected` methods are the places a real defect would sit; a test subclass plants one in each.
 */
export class FakeProvisioningSignUpStore implements PublicSignUpStore {
  constructor(protected readonly database: FakeProvisioningDatabase) {}

  // eslint-disable-next-line @typescript-eslint/require-await -- a rejected promise for a refusal, as the Neon store gives.
  async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    if (this.isRefusedByTheTable(signUp)) throw refusal();
    const transaction = this.database.begin();
    const nowMs = this.database.nowMs();
    deleteExpiredOfSlug(transaction.signUps, signUp.slug, nowMs);
    if (isHeld(transaction.signUps, signUp.slug, nowMs)) {
      this.database.commit(transaction);
      return "already-held";
    }
    if (this.isKeyTaken(transaction.signUps, signUp)) throw refusal();
    transaction.signUps.set(signUp.id, {
      id: signUp.id,
      tokenHash: signUp.tokenHash,
      slug: signUp.slug,
      displayName: signUp.displayName,
      email: signUp.email,
      emailNormalForm: signUp.emailNormalForm,
      passwordHash: signUp.passwordHash,
      locales: [...signUp.locales],
      defaultLocale: signUp.defaultLocale,
      consentVersion: signUp.consentVersion,
      expiresAtMs: nowMs + SIGN_UP_LIFETIME_HOURS * MS_PER_HOUR,
      consumedAtMs: null,
      organizationId: null,
    });
    this.database.commit(transaction);
    return "held";
  }

  /** Whether the table's checks, which `sign-up-row-rules.ts` states, would refuse the row. */
  protected isRefusedByTheTable(signUp: NewSignUp): boolean {
    return rulesBrokenBy(signUp).length > 0;
  }

  /** Whether the row's id or its token hash is already a row's: the table's primary key and its unique token hash. */
  protected isKeyTaken(signUps: SignUpRows, signUp: NewSignUp): boolean {
    return [...signUps.values()].some(
      (row) => row.id === signUp.id || row.tokenHash === signUp.tokenHash,
    );
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see holdName.
  async isNameHeld(slug: string): Promise<boolean> {
    return isHeld(
      this.database.committed().signUps,
      slug,
      this.database.nowMs(),
    );
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see holdName.
  async pruneExpired(): Promise<number> {
    const { signUps } = this.database.committed();
    const nowMs = this.database.nowMs();
    const keptMs = CONSUMED_SIGN_UP_KEPT_HOURS * MS_PER_HOUR;
    let removed = 0;
    for (const [id, row] of signUps) {
      const isPastItsTime =
        row.consumedAtMs === null
          ? row.expiresAtMs <= nowMs
          : row.consumedAtMs <= nowMs - keptMs;
      if (!isPastItsTime) continue;
      signUps.delete(id);
      removed += 1;
    }
    return removed;
  }
}

function refusal(): SignUpStoreError {
  return new SignUpStoreError("hold a name");
}

function deleteExpiredOfSlug(
  signUps: SignUpRows,
  slug: string,
  nowMs: number,
): void {
  for (const [id, row] of signUps) {
    const isExpiredOfSlug =
      row.slug === slug &&
      row.consumedAtMs === null &&
      row.expiresAtMs <= nowMs;
    if (isExpiredOfSlug) signUps.delete(id);
  }
}

function isHeld(signUps: SignUpRows, slug: string, nowMs: number): boolean {
  return [...signUps.values()].some(
    (row) =>
      row.slug === slug && row.consumedAtMs === null && row.expiresAtMs > nowMs,
  );
}
