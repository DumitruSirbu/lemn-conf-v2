import { isMintedId } from "./dashboard-store-shapes.js";
import type { FakeProvisioningDatabase } from "./fake-provisioning-database.js";
import {
  CONSUMED_SIGN_UP_KEPT_DAYS,
  SIGN_UP_LIFETIME_HOURS,
  SignUpStoreError,
} from "./provisioning-sign-up-store.js";
import type {
  HoldNameOutcome,
  NewSignUp,
  PublicSignUpStore,
} from "./provisioning-sign-up-store.js";

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

/**
 * In-memory `PublicSignUpStore` over the shared fake database: the same answers the statements give, and, like the
 * application's role, nothing that reads an e-mail, a hash or a token hash back.
 */
export class FakeProvisioningSignUpStore implements PublicSignUpStore {
  constructor(private readonly database: FakeProvisioningDatabase) {}

  // eslint-disable-next-line @typescript-eslint/require-await -- a rejected promise for a refusal, as the Neon store gives.
  async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    if (!isMintedId(signUp.id)) throw new SignUpStoreError("hold a name");
    const { signUps } = this.database.committed();
    const nowMs = this.database.nowMs();
    for (const [id, row] of signUps) {
      const isExpiredOfSlug =
        row.slug === signUp.slug &&
        row.consumedAtMs === null &&
        row.expiresAtMs <= nowMs;
      if (isExpiredOfSlug) signUps.delete(id);
    }
    if (isHeld(this.database, signUp.slug)) return "already-held";
    if (signUps.has(signUp.id)) throw new SignUpStoreError("hold a name");
    signUps.set(signUp.id, {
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
    return "held";
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see holdName.
  async isNameHeld(slug: string): Promise<boolean> {
    return isHeld(this.database, slug);
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see holdName.
  async pruneExpired(): Promise<number> {
    const { signUps } = this.database.committed();
    const nowMs = this.database.nowMs();
    const keptMs = CONSUMED_SIGN_UP_KEPT_DAYS * MS_PER_DAY;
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

function isHeld(database: FakeProvisioningDatabase, slug: string): boolean {
  const nowMs = database.nowMs();
  return [...database.committed().signUps.values()].some(
    (row) =>
      row.slug === slug && row.consumedAtMs === null && row.expiresAtMs > nowMs,
  );
}
