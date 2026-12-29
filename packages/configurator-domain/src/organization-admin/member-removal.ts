import type { Role } from "../account/capabilities.js";

/** One staff account of the organization, as removal judges it. */
export interface OrganizationMember {
  readonly accountId: string;
  readonly role: Role;
  readonly isDisabled: boolean;
  readonly isEmailVerified: boolean;
}

export interface MemberRemovalRequest {
  readonly actorAccountId: string;
  readonly targetAccountId: string;
  /** Every staff account of the one organization, locked and read in the transaction that disables the target. */
  readonly members: readonly OrganizationMember[];
}

export type MemberRemovalJudgement =
  | "allowed"
  | "self"
  | "actor-not-an-active-administrator"
  | "not-a-staff-member";

/**
 * Whether the actor may disable the target. An organization never loses its last administrator this way: the actor
 * is an active administrator and is not the target. That holds under concurrency only if the members are locked
 * before they are read.
 */
export function judgeMemberRemoval(
  request: MemberRemovalRequest,
): MemberRemovalJudgement {
  const { actorAccountId, targetAccountId, members } = request;
  if (actorAccountId === targetAccountId) return "self";
  const actor = members.find((member) => member.accountId === actorAccountId);
  if (actor === undefined || !isActiveAdministrator(actor)) {
    return "actor-not-an-active-administrator";
  }
  const target = members.find((member) => member.accountId === targetAccountId);
  return target !== undefined && isActiveStaff(target)
    ? "allowed"
    : "not-a-staff-member";
}

/** An unconfirmed address holds no capability, so it administers nothing. */
function isActiveAdministrator(member: OrganizationMember): boolean {
  return (
    member.role === "administrator" &&
    member.isEmailVerified &&
    !member.isDisabled
  );
}

function isActiveStaff(member: OrganizationMember): boolean {
  return !member.isDisabled && member.role !== "client";
}
