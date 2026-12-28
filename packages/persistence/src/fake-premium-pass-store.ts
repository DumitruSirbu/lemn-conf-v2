import { requireAccountIdShape } from "./account-id-shape.js";
import type { OrganizationId } from "./organization-directory.js";
import { NO_PREMIUM_PASS } from "./premium-pass-store.js";
import type {
  PremiumPassReading,
  PremiumPassStore,
} from "./premium-pass-store.js";

/**
 * `account_premium_passes`: one expiry per organization and account, as the table's primary key has it. Stores over one
 * instance share one database. Nothing in production writes a pass, so a test plants one here.
 */
export class FakePremiumPassTables {
  private readonly expiryMsByKey = new Map<string, number>();

  /** Replaces the account's pass, as the table's own checks would refuse a malformed id or an instant that is no date. */
  plant(
    organizationId: OrganizationId,
    accountId: string,
    expiresAt: Date,
  ): void {
    requireAccountIdShape(accountId, "plant a premium pass");
    if (Number.isNaN(expiresAt.getTime())) {
      throw new Error(
        "Refusing to plant a premium pass: its expiry must be a valid date.",
      );
    }
    this.expiryMsByKey.set(
      keyOf(organizationId, accountId),
      expiresAt.getTime(),
    );
  }

  expiryMsOf(
    organizationId: OrganizationId,
    accountId: string,
  ): number | undefined {
    return this.expiryMsByKey.get(keyOf(organizationId, accountId));
  }
}

/** In-memory `PremiumPassStore` for tests that need the port's contract without a database, for one organization. */
export class FakePremiumPassStore implements PremiumPassStore {
  readonly organizationId: OrganizationId;
  private readonly tables: FakePremiumPassTables;

  /** Pass another store's `tables` to be a second organization of the same database. */
  constructor(
    organizationId: OrganizationId,
    tables: FakePremiumPassTables = new FakePremiumPassTables(),
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- a rejected promise for a refusal, as the Neon store gives.
  async expiryOf(accountId: string): Promise<PremiumPassReading> {
    requireAccountIdShape(accountId, "read a premium pass");
    const expiryMs = this.tables.expiryMsOf(this.organizationId, accountId);
    if (expiryMs === undefined) return NO_PREMIUM_PASS;
    return { kind: "expires", expiresAt: new Date(expiryMs) };
  }
}

function keyOf(organizationId: OrganizationId, accountId: string): string {
  return JSON.stringify([organizationId, accountId]);
}
