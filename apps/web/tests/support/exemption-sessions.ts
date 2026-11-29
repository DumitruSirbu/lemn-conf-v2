import {
  currentAccountWorld,
  seedSession,
  seedUnverifiedAccount,
  seedVerifiedAccount,
} from "./account-world";

/**
 * The sessions a limit-exemption test needs, and the exemption's own lookup as the account world records it: a live
 * session of a confirmed address, one nobody may be exempt by (revoked, demoted, unconfirmed), and a lookup that fails
 * or answers late. The account world must be fresh (`freshAccountWorld()` in `beforeEach`).
 */

/** The session-store call only the exemption makes: the other reads of a session are `sessions.findLive`. */
export const EXEMPTION_LOOKUP = "sessions.findLiveWithoutRetry";

export type StaffRole = "operator" | "administrator";

export async function seedConfirmedSession(
  role: "client" | StaffRole,
  label: string = role,
) {
  const account = await seedVerifiedAccount({
    email: `${label}@example.test`,
    role,
  });
  return { account, ...(await seedSession(account)) };
}

/** A staff role on an address nobody has confirmed. */
export async function seedUnconfirmedSession(role: StaffRole) {
  const account = await seedUnverifiedAccount(
    `unconfirmed-${role}@example.test`,
  );
  currentAccountWorld().accounts.setRoleOf(account.id, role);
  return { account, ...(await seedSession(account)) };
}

export async function seedRevokedOperatorSession() {
  const session = await seedConfirmedSession("operator", "revoked");
  await currentAccountWorld().sessions.revoke(session.tokenHash);
  return session;
}

/** An operator's session that outlived the operator's role. */
export async function seedDemotedOperatorSession() {
  const session = await seedConfirmedSession("operator", "demoted");
  currentAccountWorld().accounts.setRoleOf(session.account.id, "client");
  return session;
}

export function exemptionLookupCount(): number {
  return currentAccountWorld().calls.filter((call) => call === EXEMPTION_LOOKUP)
    .length;
}

export function makeTheExemptionLookupFail(): void {
  currentAccountWorld().failOn(EXEMPTION_LOOKUP);
}

export function makeTheExemptionLookupNeverAnswer(): void {
  currentAccountWorld().intercept(
    EXEMPTION_LOOKUP,
    () => new Promise(() => undefined),
  );
}

/** The lookup finds the live session, but only `milliseconds` later by the timers the test has faked. */
export function makeTheExemptionLookupAnswerAfter(milliseconds: number): void {
  currentAccountWorld().intercept(EXEMPTION_LOOKUP, (real) =>
    real().then(
      (found) =>
        new Promise((resolve) =>
          setTimeout(() => {
            resolve(found);
          }, milliseconds),
        ),
    ),
  );
}
