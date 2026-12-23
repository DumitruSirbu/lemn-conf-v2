import type { ExecutionOptions } from "./scoped-executor.js";

/**
 * What the visitor who followed a verification link is told. The union is closed and each member is named for the
 * answer, never for how the database got there: no member depends on the name of a violated constraint, and the
 * caller never has to tell one failure from another.
 *
 * - `go-to-login`: the organization exists, now or from an earlier submit of the same link. The caller redirects to
 *   `https://<host>/<locale>/account/login`, with no token and no e-mail in the URL.
 * - `address-taken`: the link is live, but its name already exists in the directory. Nothing was consumed.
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
   * answers what the visitor is told. A failure of any kind, or a reply that never arrived, is settled by reading the
   * row again (`settledOutcomeOf`), so a call never rejects for a reason the visitor could act on.
   *
   * The batch is sent at most once per call. A repeat is never needed: the row says whether the first send landed, and a
   * repeat after a commit would only be refused by the guard.
   *
   * If the settlement's own read fails too, nothing says what happened, and the call rejects.
   */
  provisionOrganization(tokenHash: string): Promise<ProvisioningOutcome>;
}

/** The batch is never sent again after a failure: its outcome is read from the sign-up row instead. */
export const PROVISIONING_SEND_OPTIONS = {
  repeat: "never",
} as const satisfies ExecutionOptions;

/** What a read of the link's sign-up row says, and the one fact it cannot say alone: whether the name exists elsewhere. */
export type SignUpState =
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
      readonly nameExistsInDirectory: boolean;
    };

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
