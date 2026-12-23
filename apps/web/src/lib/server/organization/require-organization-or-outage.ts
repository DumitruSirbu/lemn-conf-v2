import "server-only";

import type { Organization } from "@lemnaria/persistence";

import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import { isDirectoryOutage } from "@/lib/server/translations/effective-messages";

/**
 * What a text-only page awaits in its body, before it renders anything: the page shows words and no organization's data,
 * yet it must still end for a request whose organization the host does not name, and never show another's. It asks for
 * the organization of the request and returns nothing. A suspended organization, an unmapped host, a misconfigured host
 * source and a row the directory cannot read (`unexpected-answer`) are thrown as they are. Only an outage of the
 * directory lets the page render, the one case the request config answers with the deploy's files (`isDirectoryOutage`,
 * the same rule, ADR 0188 D3 step 4).
 */
export async function requireOrganizationOrOutage(): Promise<void> {
  await resolveRequestOrganizationOrOutage();
}

/**
 * The organization of the request, or nothing when the directory cannot say which it is: the one outage the request
 * config answers with the deploy's files, and so the one a page may render through. Anything else the resolver throws
 * is thrown as it is.
 */
export async function resolveRequestOrganizationOrOutage(): Promise<
  Organization | undefined
> {
  try {
    return await resolveRequestOrganization();
  } catch (failure) {
    if (isDirectoryOutage(failure)) return undefined;
    throw failure;
  }
}
