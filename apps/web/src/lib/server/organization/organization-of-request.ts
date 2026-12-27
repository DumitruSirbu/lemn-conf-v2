import "server-only";

import type { HostResolution, Organization } from "@lemnaria/persistence";
import { isStoredHostShape, isUnmappedHost } from "@lemnaria/persistence";

import { hostNormalForm } from "@/lib/server/organization/host-normal-form";
import { selectHostSource } from "@/lib/server/organization/host-source";
import {
  admissionForHost,
  type HostLookupDirectory,
  type HostLookupRequest,
} from "@/lib/server/organization/host-miss-allowance";
import type {
  HostEnvironment,
  HostSource,
  TRUSTED_HOST_SOURCE_VARIABLE,
} from "@/lib/server/organization/host-source";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";
import { isSignUpHost } from "@/lib/server/signup/signup-surface";

/** Only these two statuses are told apart; any other is refused like an unmapped host. The match is exact. */
const ACTIVE_STATUS = "active";
const SUSPENDED_STATUS = "suspended";

/** Asked of the directory under no host source: it maps nothing, so the fallback organization answers. */
const NO_SOURCE_LOOKUP_HOST = "";

/** What a string that is no stored-shape host becomes: it maps nothing, so only the fallback can answer it. */
const MALFORMED_HOST = "";

export type RequestOrganization =
  | { readonly status: "resolved"; readonly organization: Organization }
  | { readonly status: "suspended" }
  | { readonly status: "not-found" }
  | {
      readonly status: "misconfigured";
      readonly variable: typeof TRUSTED_HOST_SOURCE_VARIABLE;
    };

export interface HostResolutionContext {
  readonly environment: HostEnvironment;
  readonly directory: HostLookupDirectory;
}

const NOT_FOUND: RequestOrganization = Object.freeze({ status: "not-found" });
const SUSPENDED: RequestOrganization = Object.freeze({ status: "suspended" });

/**
 * The organization a request belongs to, from the host the owner's `TRUSTED_HOST_SOURCE` names and from nothing else:
 * no other header, path, query or body is read. Misconfigured is answered before the directory is asked. A host the
 * source cannot supply as a string, an unmapped host with no fallback, and an organization whose status is neither
 * `active` nor `suspended` are all `not-found`; a suspended organization is `suspended`, and is never the fallback's
 * answer. The sign-up host is `not-found` with no directory asked, so the fallback never answers it on a path the proxy
 * does not see. Only a failure of the directory throws.
 */
export async function resolveOrganizationOfRequest(
  headers: HeaderReader,
  { environment, directory }: HostResolutionContext,
): Promise<RequestOrganization> {
  const source = selectHostSource(environment);
  if (source.kind === "misconfigured") {
    return { status: "misconfigured", variable: source.variable };
  }
  if (isSignUpHost({ environment, headers })) return NOT_FOUND;
  const host = hostOf(source, headers);
  if (host === undefined) return NOT_FOUND;
  return outcomeOf(
    await resolutionOfHost(host, directory, { headers, environment }),
  );
}

/**
 * A host under the tenant apex is handed to the directory with the gate of the miss path, which keeps the fallback
 * organization from answering it; every other host is asked with the host alone, as it always was.
 */
function resolutionOfHost(
  host: string,
  directory: HostLookupDirectory,
  request: HostLookupRequest,
): Promise<HostResolution> {
  const admission = admissionForHost(host, request);
  return admission === undefined
    ? directory.resolveHost(host)
    : directory.resolveHost(host, admission);
}

function hostOf(
  source: Exclude<HostSource, { kind: "misconfigured" }>,
  headers: HeaderReader,
): string | undefined {
  return source.kind === "none"
    ? NO_SOURCE_LOOKUP_HOST
    : normalizedHostOrUndefined(headers.get(source.header));
}

function outcomeOf(resolution: HostResolution): RequestOrganization {
  if (isUnmappedHost(resolution)) return NOT_FOUND;
  if (resolution.status === SUSPENDED_STATUS) return SUSPENDED;
  if (resolution.status !== ACTIVE_STATUS) return NOT_FOUND;
  return { status: "resolved", organization: frozenCopyOf(resolution) };
}

/** The directory's answer may be shared between requests, so no caller can edit what the next one is handed. */
function frozenCopyOf(organization: Organization): Organization {
  return Object.freeze({ ...organization });
}

/**
 * The shape the directory stores: lower case, no port, no trailing dot, internationalized names in punycode. A value
 * that is not a string has no host (`undefined`); a string that is no domain name, or whose normal form is not a
 * stored-shape host, becomes `MALFORMED_HOST`.
 */
export function normalizedHostOrUndefined(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const host = hostNormalForm(value);
  return isStoredHostShape(host) ? host : MALFORMED_HOST;
}
