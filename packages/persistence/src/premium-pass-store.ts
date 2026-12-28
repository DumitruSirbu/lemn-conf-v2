export type PremiumPassOperation = "read a premium pass";

/** The account has no pass: a value in its own right, so a caller never tests for `null`. */
export interface NoPremiumPass {
  readonly kind: "none";
}

/** The pass lasts until `expiresAt`. A stored pass may already have ended; judging that is the caller's, from its clock. */
export interface ExpiringPremiumPass {
  readonly kind: "expires";
  readonly expiresAt: Date;
}

export type PremiumPassReading = NoPremiumPass | ExpiringPremiumPass;

export const NO_PREMIUM_PASS: NoPremiumPass = Object.freeze({ kind: "none" });

export interface PremiumPassStore {
  /** The pass this organization holds for the account. Rejects with `PremiumPassStoreError` when the database gives no
   *  trustworthy answer. A fresh `Date` on every call. */
  expiryOf(accountId: string): Promise<PremiumPassReading>;
}

/** The database did not give a pass reading: it refused the statement, did not answer, or answered with something that
 *  is not an instant. Its `cause`, when present, is a `ReducedCause`, never the driver's own error. */
export class PremiumPassStoreError extends Error {
  readonly operation: PremiumPassOperation;

  constructor(operation: PremiumPassOperation, options?: ErrorOptions) {
    super(
      `The premium-pass store could not ${operation}: the database gave no trustworthy answer, so no pass was read.`,
      options,
    );
    this.name = "PremiumPassStoreError";
    this.operation = operation;
  }
}
