import { reducedCauseOf } from "./migration-errors.js";

/**
 * The public side's view of the sign-up table (`organization_signups`): what the application's own role may do with it.
 * That role can insert a row, read only a row's `slug`, `expires_at` and `consumed_at`, and delete. So nothing in this
 * interface returns an e-mail or a token hash: they go in and are never read back by the public side. The provisioning
 * role reads them, inside its own transaction. The row holds no password: its hash is an input of provisioning.
 */

/** A sign-up row lives this long before it stops holding its name and may be deleted. */
export const SIGN_UP_LIFETIME_HOURS = 24;

/** A consumed row keeps its slug and organization this long, so an old link still leads to the login. A proposal: no
 *  rule requires the figure. */
export const CONSUMED_SIGN_UP_KEPT_DAYS = 7;

/** The same figure in hours, which is what the prune binds: `interval '1 day'` is a calendar day in the session's time
 *  zone, and `interval '1 hour'` is an hour (the lifetime above is counted the same way). */
export const CONSUMED_SIGN_UP_KEPT_HOURS = CONSUMED_SIGN_UP_KEPT_DAYS * 24;

/** What a visitor typed and the process derived, as the insert takes it. Nothing here is read back. */
export interface NewSignUp {
  /** The 21 URL-safe characters a row is given, made by the process. */
  readonly id: string;
  readonly tokenHash: string;
  readonly slug: string;
  readonly displayName: string;
  readonly email: string;
  readonly emailNormalForm: string;
  readonly locales: readonly string[];
  readonly defaultLocale: string;
}

/**
 * `held`: the row is stored and its slug is held for `SIGN_UP_LIFETIME_HOURS`. `already-held`: another live, unconsumed
 * row holds the slug and nothing was stored.
 */
export type HoldNameOutcome = "held" | "already-held";

export interface PublicSignUpStore {
  /**
   * Holds a name by storing the row. In the same batch and before the insert, an expired, unconsumed row with the same
   * slug is deleted: an index cannot test the clock, so without this an expired sign-up would hold its name until the
   * prune.
   *
   * A hold whose reply is lost may have been stored. The public role cannot read the id or the token hash back, so a
   * second send of the same row answers `already-held` for the visitor's own name, and nothing here can tell the two
   * apart. The call must not be sent again once it may have landed (a lost or empty reply); what the visitor is then told is an open
   * question. A refusal that says nothing ran, such as a cold-start refusal, may be sent again.
   */
  holdName(signUp: NewSignUp): Promise<HoldNameOutcome>;

  /** Whether a live, unconsumed row holds the slug. A consumed row's name is the organization's, and the directory says so. */
  isNameHeld(slug: string): Promise<boolean>;

  /** Deletes unconsumed rows past their time and consumed rows kept longer than `CONSUMED_SIGN_UP_KEPT_DAYS`. Returns how many;
   *  a repeat after a lost reply can answer fewer than were deleted, as the first send's rows are already gone. */
  pruneExpired(): Promise<number>;
}

/**
 * A sign-up store call that failed, naming what it was doing and never a value of the row. `failure`, when given, is
 * the driver's error: only its type name and its code are kept, as a `ReducedCause`, because a driver echoes its input.
 */
export class SignUpStoreError extends Error {
  readonly operation: string;

  constructor(operation: string, failure?: unknown) {
    super(
      `The sign-up store could not ${operation}.`,
      failure === undefined ? undefined : reducedCauseOf(failure),
    );
    this.name = "SignUpStoreError";
    this.operation = operation;
  }
}
