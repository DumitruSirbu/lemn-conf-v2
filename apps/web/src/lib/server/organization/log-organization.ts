import type { OrganizationId } from "@lemnaria/persistence";

/** The `organizationId` of a line written because the organization could not be told, as the resolver's own failure. */
export const UNRESOLVED_ORGANIZATION = "unresolved";

export type LoggedOrganization =
  | OrganizationId
  | typeof UNRESOLVED_ORGANIZATION;

/**
 * What every structured line's input extends: a call that names no organization does not compile, so no line is written
 * without one. Never an optional member, and never read from ambient request state.
 */
export interface LineOrganization {
  readonly organizationId: LoggedOrganization;
}
