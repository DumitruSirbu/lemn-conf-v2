import "server-only";

import type { Organization } from "@lemnaria/persistence";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";

import { getOrganizationDirectory } from "@/lib/server/organization/organization-directory-instance";
import { resolveOrganizationOfRequest } from "@/lib/server/organization/organization-of-request";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";

/** A deployment whose `TRUSTED_HOST_SOURCE` holds anything but a known source name: the request is refused as a
 *  server error, never resolved to the fallback. Its message names the variable and never its value. */
export class HostSourceMisconfiguredError extends Error {
  constructor() {
    super("TRUSTED_HOST_SOURCE is set to a value that names no host source.");
    this.name = "HostSourceMisconfiguredError";
  }
}

/** The host names an organization that is suspended: a temporary refusal, never a `404` (which tells a search engine
 *  the shop is gone) and never the fallback organization. The proxy answers `503` for it; behind the proxy, a route
 *  answers its own `503` and a page ends in the framework's server error. Its message holds
 *  no host, slug or id, and it is deliberately not an `OrganizationDirectoryError`: the directory answered. */
export class OrganizationSuspendedError extends Error {
  constructor() {
    super("The organization the request's host names is suspended.");
    this.name = "OrganizationSuspendedError";
  }
}

/**
 * The organization of the request being served: what every route and page calls itself, so nothing relies on the
 * proxy alone (ADR 0197 decision 6). An unmapped host with no fallback, a missing host, the platform's sign-up host and
 * an organization whose status is neither `active` nor `suspended` are `notFound()`; a suspended one throws `OrganizationSuspendedError`; a
 * misconfigured source throws `HostSourceMisconfiguredError`.
 *
 * Asked once per render, a failure kept as an answer is: the request config, the layout and the page each ask, and in an
 * outage each new ask would wait out the directory's whole deadline again (M23 W1, D7). Outside a render `cache` keeps
 * nothing, and a route handler asks each time.
 */
export const resolveRequestOrganization = cache(
  async (): Promise<Organization> => organizationOfHeaders(await headers()),
);

/** The same answer for headers already in hand: the one place the outcome becomes an organization, a `404` or a throw. */
export async function organizationOfHeaders(
  requestHeaders: HeaderReader,
): Promise<Organization> {
  const outcome = await resolveOrganizationOfRequest(requestHeaders, {
    environment: process.env,
    directory: getOrganizationDirectory(),
  });
  if (outcome.status === "resolved") return outcome.organization;
  if (outcome.status === "misconfigured")
    throw new HostSourceMisconfiguredError();
  if (outcome.status === "suspended") throw new OrganizationSuspendedError();
  return notFound();
}
