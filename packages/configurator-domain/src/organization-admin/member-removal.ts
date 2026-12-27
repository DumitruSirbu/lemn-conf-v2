import type { Role } from "../account/capabilities.js";

/** One account of the organization, as removal judges it. */
export interface OrganizationMember {
  readonly accountId: string;
  readonly role: Role;
  readonly isDisabled: boolean;
}

export interface MemberRemovalRequest {
  readonly actorAccountId: string;
  readonly targetAccountId: string;
  /** Every account of the one organization, read in the transaction that disables the target. */
  readonly members: readonly OrganizationMember[];
}

export type MemberRemovalJudgement =
  | "allowed"
  | "self"
  | "not-a-staff-member"
  | "last-administrator";

/**
 * Whether the actor may disable the target. The rule holds under concurrency only if the caller locks the
 * organization's administrators before reading them.
 */
export function judgeMemberRemoval(
  request: MemberRemovalRequest,
): MemberRemovalJudgement {
  const { actorAccountId, targetAccountId, members } = request;
  if (actorAccountId === targetAccountId) return "self";
  const target = members.find((member) => member.accountId === targetAccountId);
  if (target === undefined || !isActiveStaff(target))
    return "not-a-staff-member";
  return isLastAdministrator(target, members)
    ? "last-administrator"
    : "allowed";
}

function isActiveStaff(member: OrganizationMember): boolean {
  return !member.isDisabled && member.role !== "client";
}

function isLastAdministrator(
  target: OrganizationMember,
  members: readonly OrganizationMember[],
): boolean {
  if (target.role !== "administrator") return false;
  return !members.some(
    (member) =>
      member.accountId !== target.accountId &&
      member.role === "administrator" &&
      !member.isDisabled,
  );
}
