import type { ExecutionOptions } from "./scoped-executor.js";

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

export interface ProvisioningStore {
  /**
   * Makes the organization the sign-up row of this link asks for, in one transaction that also consumes the row, and
   * answers what the visitor is told. A failure of any kind, or a reply that never arrived, is settled by `settleLink`,
   * which reads the directory before the row, so a call never rejects for a reason the visitor could act on.
   *
   * The batch is sent at most once per call. A repeat is never needed: the row says whether the first send landed, and a
   * repeat after a commit would only be refused by the guard. A live row whose host `<slug>.<apex>` is the platform's
   * own sign-up host is never sent: it is settled as `address-taken`.
   *
   * If the settlement's own read fails too, nothing says what happened, and the call rejects.
   *
   * A store checks its two hosts when it is made, with `requireProvisioningStoreHosts` (`tenant-apex-shape.ts`): the
   * fake does, and the Neon store must call the same one.
   */
  provisionOrganization(tokenHash: string): Promise<ProvisioningOutcome>;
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
  | { readonly kind: "live"; readonly slug: string };

/**
 * What the settlement concludes: the row's state and, for a live row, the one fact it cannot say alone, whether the name
 * exists elsewhere. That fact is only true of the row if the directory was read BEFORE the row: read after, a lost reply
 * would find the visitor's own new organization in the directory beside a row it read as still live, and tell them
 * "taken". `SettlementReads` and `settleLink` are the one way to ask, and they ask in that order.
 */
export type SignUpState =
  | Exclude<SignUpRowState, { readonly kind: "live" }>
  | {
      readonly kind: "live";
      readonly slug: string;
      readonly nameExistsInDirectory: boolean;
    };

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
  const slug = await reads.slugOfLink();
  if (slug === undefined)
    return settledOutcomeOf({ kind: "absent" }, tenantApex);
  const nameExistsInDirectory = await reads.directoryHolds(slug);
  const row = await reads.signUpRow();
  const state: SignUpState =
    row.kind === "live" ? { ...row, nameExistsInDirectory } : row;
  return settledOutcomeOf(state, tenantApex);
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
        host: `${state.slug}.${tenantApex}`,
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
