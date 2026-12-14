import "server-only";

import { unstable_rethrow } from "next/navigation";

import {
  UNRESOLVED_ORGANIZATION,
  type LoggedOrganization,
} from "@/lib/server/organization/log-organization";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";

/**
 * The organization a line is about, for a line written where no organization is held: a route that fails or refuses
 * before, or without, resolving one. It is read from the request **only when the line is about to be written**, so the
 * order of the route's own steps is unchanged. The resolution is deterministic for one request (the same headers and
 * directory), so it names the organization the route would have run under. A resolution that itself fails, `notFound`
 * included, is `UNRESOLVED_ORGANIZATION`: the line is then written because the organization could not be told.
 */
export async function organizationOfFailedRequest(): Promise<LoggedOrganization> {
  try {
    return (await resolveRequestOrganization()).id;
  } catch {
    return UNRESOLVED_ORGANIZATION;
  }
}

/**
 * `organizationOfFailedRequest` for a page that absorbs a store's failure and answers "unavailable": the framework's own
 * control flow from the resolution (`notFound` for a host that names no organization, a redirect) still reaches the
 * framework, so the visitor sees what an unmapped host always shows and no line is written for a store that was never
 * asked; any other failure of the resolution is `UNRESOLVED_ORGANIZATION`, and the page still answers "unavailable".
 */
export async function organizationOfAbsorbedFailure(): Promise<LoggedOrganization> {
  try {
    return (await resolveRequestOrganization()).id;
  } catch (failure) {
    unstable_rethrow(failure);
    return UNRESOLVED_ORGANIZATION;
  }
}
