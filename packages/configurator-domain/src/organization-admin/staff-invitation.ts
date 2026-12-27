import type { Role } from "../account/capabilities.js";

/** The roles an administrator may invite. A client is never invited. */
export const INVITABLE_ROLES = [
  "operator",
  "administrator",
] as const satisfies readonly Role[];
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export const STAFF_INVITATION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export function isInvitableRole(
  candidate: unknown,
): candidate is InvitableRole {
  return INVITABLE_ROLES.some((role) => role === candidate);
}

/** The moments, in epoch milliseconds, that decide whether an invitation can still be accepted. */
export interface StaffInvitationMoments {
  readonly expiresAtMs: number;
  readonly acceptedAtMs: number | undefined;
  readonly revokedAtMs: number | undefined;
}

export type StaffInvitationState = "live" | "accepted" | "revoked" | "expired";

/** An invitation is live only before its expiry; a moment that is no finite number is expired, never live. */
export function staffInvitationStateAt(
  invitation: StaffInvitationMoments,
  nowMs: number,
): StaffInvitationState {
  if (invitation.acceptedAtMs !== undefined) return "accepted";
  if (invitation.revokedAtMs !== undefined) return "revoked";
  const { expiresAtMs } = invitation;
  const isBeforeExpiry =
    Number.isFinite(nowMs) &&
    Number.isFinite(expiresAtMs) &&
    nowMs < expiresAtMs;
  return isBeforeExpiry ? "live" : "expired";
}
