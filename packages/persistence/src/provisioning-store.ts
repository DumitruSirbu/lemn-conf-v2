import { requireSha256Digest } from "./sha256-digest.js";
import type { ExecutionOptions } from "./scoped-executor.js";

/** The operation a refused password hash names when provisioning refuses it. */
export const PROVISION_OPERATION = "provision an organization";

export const READ_LINK_OPERATION = "read a link";

/** The route hashes the link's token itself, so any other shape is a caller's mistake and rejects, never a dead link. */
export function requireLinkTokenHash(
  tokenHash: unknown,
  operation: string,
): void {
  requireSha256Digest(tokenHash, "sign-up link token hash", operation);
}

/**
 * What the visitor who followed a verification link is told. The union is closed and each member is named for the
 * answer, never for how the database got there: no member depends on the name of a violated constraint, and the
 * caller never has to tell one failure from another.
 *
 * - `go-to-login`: the organization exists, now or from an earlier submit of the same link. The caller redirects to
 *   `https://<host>/<locale>/account/login`, with no token and no e-mail in the URL.
 * - `address-taken`: the link is live, but its name already exists in the directory, or is the platform's own sign-up
 *   host. Nothing was consumed.
 * - `try-again`: the link is live and nothing was made. The same link may be submitted again. Never "taken".
 * - `link-expired`: the link is expired or unknown.
 */
export type ProvisioningOutcome =
  | {
      readonly kind: "go-to-login";
      readonly host: string;
      readonly locale: string;
    }
  | { readonly kind: "address-taken" }
  | { readonly kind: "try-again" }
  | { readonly kind: "link-expired" };

/** A live link whose address is free: what the password step needs to know before it hashes anything. */
export interface ReadyLink {
  readonly kind: "ready";
  /** The address the link was sent to, as the sign-up row holds it. */
  readonly email: string;
  readonly displayName: string;
  /** The organization's canonical host, `<slug>.<apex>`. */
  readonly host: string;
}

/**
 * What a link's state says, read without making anything: `ready` for a live link whose address is free, and for every
 * other state exactly the outcome the settlement gives. Never `try-again`: that answer belongs to a failed attempt.
 */
export type LinkReading =
  | ReadyLink
  | Exclude<ProvisioningOutcome, { readonly kind: "try-again" }>;

/** What one confirmation hands to provisioning: the link's token hash, the hash of the password chosen with it and the version of the terms accepted. */
export interface ProvisioningRequest {
  readonly tokenHash: string;
  /** Stored as the administrator's password only if this call is the one that commits; a later submit's is dropped. */
  readonly passwordHash: string;
  /** Stored as the version the administrator accepted, with the password of the call that commits; a later submit's is dropped. */
  readonly consentVersion: string;
}

export interface ProvisioningStore {
  /**
   * Makes the organization the sign-up row of this link asks for, in one transaction that also consumes the row, and
   * answers what the visitor is told. A failure of any kind, or a reply that never arrived, is settled by `settleLink`,
   * which reads the directory before the row, so a call never rejects for a reason the visitor could act on.
   *
   * A password hash that is not an argon2id PHC string (`requirePasswordHashShape`), or a consent version that
   * `accounts_privacy_notice_version_shape` refuses (`requirePrivacyNoticeVersionShape`), rejects the call before any
   * statement is sent and whatever the link's state; the error names the rule and never the value. A second submit of
   * a consumed link with another password or version changes nothing and is answered like the first.
   *
   * The batch is sent at most once per call. A repeat is never needed: the row says whether the first send landed, and a
   * repeat after a commit would only be refused by the guard. A live row whose host `<slug>.<apex>` is the platform's
   * own sign-up host is never sent: it is settled as `address-taken`.
   *
   * If the settlement's own read fails too, nothing says what happened, and the call rejects.
   *
   * A store checks its two hosts when it is made, with `requireProvisioningStoreHosts` (`tenant-apex-shape.ts`): the
   * fake does, and the Neon store must call the same one.
   *
   * A token hash that is not a SHA-256 digest (`requireLinkTokenHash`) rejects this call and `readLink` alike, before any
   * read.
   *
   * What the Neon store owes beyond the fake:
   * - `requirePasswordHashShape(passwordHash, PROVISION_OPERATION)` and
   *   `requirePrivacyNoticeVersionShape(consentVersion, PROVISION_OPERATION)` run first, before `allocateOrganizationId()`
   *   and outside the settlement's `try`, so a refused value is never settled as a failed batch.
   * - Only `reducedCauseOf` of a driver error is surfaced or logged: the detail of a check violation on `accounts`
   *   holds the bound hash, the version and the e-mail.
   */
  provisionOrganization(
    request: ProvisioningRequest,
  ): Promise<ProvisioningOutcome>;

  /**
   * Reads a link's state without sending a batch or changing anything, so a caller learns that a link is worth a
   * password (and which address the password rules need) before it hashes one. It reads in the order of `settleLink`
   * (directory, then row) and answers with the settlement's own rules: only a live link with a free address is `ready`.
   *
   * Advice only: the guard of `provisionOrganization` still decides, so a `ready` can still end as another outcome.
   * A failed read rejects; it is never answered as a state.
   */
  readLink(tokenHash: string): Promise<LinkReading>;
}

/** The batch is never sent again after a failure: its outcome is read from the sign-up row instead. */
export const PROVISIONING_SEND_OPTIONS = {
  repeat: "never",
} as const satisfies ExecutionOptions;

/** What one read of the link's sign-up row says, apart from the directory. */
export type SignUpRowState =
  | { readonly kind: "absent" }
  | { readonly kind: "expired" }
  | {
      readonly kind: "consumed";
      readonly slug: string;
      readonly defaultLocale: string;
    }
  | {
      readonly kind: "live";
      readonly slug: string;
      readonly email: string;
      readonly displayName: string;
    };

/**
 * What the settlement concludes: the row's state and, for a live row, the one fact it cannot say alone, whether the name
 * exists elsewhere. That fact is only true of the row if the directory was read BEFORE the row: read after, a lost reply
 * would find the visitor's own new organization in the directory beside a row it read as still live, and tell them
 * "taken". `SettlementReads` and `settleLink` are the one way to ask, and they ask in that order.
 */
export type SignUpState =
  | Exclude<SignUpRowState, { readonly kind: "live" }>
  | (Extract<SignUpRowState, { readonly kind: "live" }> & {
      readonly nameExistsInDirectory: boolean;
    });

/**
 * The three reads of a settlement, which `settleLink` makes in the order they are listed here and no other: the slug,
 * then the directory, then the row last. A store implements them over its connections and never orders them itself.
 */
export interface SettlementReads {
  /** First: the slug of the row this link names, whatever its state, or `undefined` when no row has the link. */
  slugOfLink(): Promise<string | undefined>;
  /** Second: whether the directory holds `slug` or its host `<slug>.<apex>`, or that host is the platform's sign-up host. */
  directoryHolds(slug: string): Promise<boolean>;
  /** Last: the state of the link's row, read after the directory. */
  signUpRow(): Promise<SignUpRowState>;
}

/** The visitor's answer for a link, from the three reads of `SettlementReads` made in their order. */
export async function settleLink(
  reads: SettlementReads,
  tenantApex: string,
): Promise<ProvisioningOutcome> {
  return settledOutcomeOf(await stateOfLink(reads), tenantApex);
}

/** What `readLink` answers for a link, from the same three reads in the same order as `settleLink`. */
export async function readingOfLink(
  reads: SettlementReads,
  tenantApex: string,
): Promise<LinkReading> {
  return readingOfState(await stateOfLink(reads), tenantApex);
}

async function stateOfLink(reads: SettlementReads): Promise<SignUpState> {
  const slug = await reads.slugOfLink();
  if (slug === undefined) return { kind: "absent" };
  const nameExistsInDirectory = await reads.directoryHolds(slug);
  const row = await reads.signUpRow();
  return row.kind === "live" ? { ...row, nameExistsInDirectory } : row;
}

function readingOfState(state: SignUpState, tenantApex: string): LinkReading {
  if (state.kind === "live" && !state.nameExistsInDirectory) {
    return {
      kind: "ready",
      email: state.email,
      displayName: state.displayName,
      host: hostOf(state.slug, tenantApex),
    };
  }
  const outcome = settledOutcomeOf(state, tenantApex);
  if (outcome.kind === "try-again") {
    throw new Error(
      "Only a live link with a free address settles as try-again.",
    );
  }
  return outcome;
}

function hostOf(slug: string, tenantApex: string): string {
  return `${slug}.${tenantApex}`;
}

/**
 * The visitor's answer for what the sign-up row says after an attempt, whatever the attempt did: after a lost reply, a
 * guard abort, a unique violation or a double submit.
 *
 * | The row says                         | The visitor is told          |
 * | ------------------------------------ | ---------------------------- |
 * | consumed, with an organization       | `go-to-login`                |
 * | live, and the name exists elsewhere  | `address-taken`              |
 * | live, and it does not                | `try-again`                  |
 * | expired or absent                    | `link-expired`               |
 *
 * A consumed row is always success: a lost reply, a second submit and a later replay look the same in the database,
 * so they get one answer, and the redirect holds no secret.
 */
export function settledOutcomeOf(
  state: SignUpState,
  tenantApex: string,
): ProvisioningOutcome {
  switch (state.kind) {
    case "consumed":
      return {
        kind: "go-to-login",
        host: hostOf(state.slug, tenantApex),
        locale: state.defaultLocale,
      };
    case "live":
      return state.nameExistsInDirectory
        ? { kind: "address-taken" }
        : { kind: "try-again" };
    case "expired":
    case "absent":
      return { kind: "link-expired" };
  }
}
