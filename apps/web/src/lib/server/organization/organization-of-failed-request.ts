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
 * order of the route's own steps is unchanged. It names the organization the request's host names when the line is
 * written, which is usually the one the route ran under. In a page's render it is that one, as the answer is kept; in a
 * route handler a remap or a suspension between the two resolutions can name another organization, or none. A resolution that
 * itself fails, `notFound` included, is `UNRESOLVED_ORGANIZATION`: the line is then written because the organization
 * could not be told. A caller that holds its admitted organization passes that one instead.
 */
export function organizationOfFailedRequest(): Promise<LoggedOrganization> {
  return resolvedOrganizationOrUnresolved(() => undefined);
}

/**
 * `organizationOfFailedRequest` for a page that absorbs a store's failure and answers "unavailable": the framework's own
 * control flow from the resolution (`notFound` for a host that names no organization, a redirect) still reaches the
 * framework, so the visitor sees what an unmapped host always shows and no line is written for a store that was never
 * asked; any other failure of the resolution is `UNRESOLVED_ORGANIZATION`, and the page still answers "unavailable".
 */
export function organizationOfAbsorbedFailure(): Promise<LoggedOrganization> {
  return resolvedOrganizationOrUnresolved((failure) => {
    unstable_rethrow(failure);
  });
}

/** `beforeUnresolved` sees the resolution's failure first and may rethrow it. */
async function resolvedOrganizationOrUnresolved(
  beforeUnresolved: (failure: unknown) => void,
): Promise<LoggedOrganization> {
  try {
    return (await resolveRequestOrganization()).id;
  } catch (failure) {
    beforeUnresolved(failure);
    return UNRESOLVED_ORGANIZATION;
  }
}
