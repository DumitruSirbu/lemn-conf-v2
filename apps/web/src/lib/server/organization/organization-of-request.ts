import "server-only";

import type {
  HostResolution,
  Organization,
  OrganizationDirectory,
} from "@lemnaria/persistence";
import { isStoredHostShape, isUnmappedHost } from "@lemnaria/persistence";
import { domainToASCII } from "node:url";

import { cachedResolutionOfHost } from "@/lib/server/organization/host-resolution-cache";
import { selectHostSource } from "@/lib/server/organization/host-source";
import type {
  HostEnvironment,
  HostSource,
  TRUSTED_HOST_SOURCE_VARIABLE,
} from "@/lib/server/organization/host-source";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";

/** Only an active organization resolves; any other status is refused like an unmapped host. */
const ACTIVE_STATUS = "active";

/** Asked of the directory under no host source: it maps nothing, so the fallback organization answers. */
const NO_SOURCE_LOOKUP_HOST = "";

/** What a string that is no stored-shape host becomes: it maps nothing, so only the fallback can answer it. */
const MALFORMED_HOST = "";

const PORT_SUFFIX = /:\d*$/;

export type RequestOrganization =
  | { readonly status: "resolved"; readonly organization: Organization }
  | { readonly status: "not-found" }
  | {
      readonly status: "misconfigured";
      readonly variable: typeof TRUSTED_HOST_SOURCE_VARIABLE;
    };

export interface HostResolutionContext {
  readonly environment: HostEnvironment;
  readonly directory: OrganizationDirectory;
}

const NOT_FOUND: RequestOrganization = Object.freeze({ status: "not-found" });

/**
 * The organization a request belongs to, from the host the owner's `TRUSTED_HOST_SOURCE` names and from nothing else:
 * no other header, path, query or body is read. Misconfigured is answered before the directory is asked. A host the
 * source cannot supply as a string, an unmapped host with no fallback, and an organization that is not active are
 * all `not-found`. Only a failure of the directory throws.
 */
export async function resolveOrganizationOfRequest(
  headers: HeaderReader,
  { environment, directory }: HostResolutionContext,
): Promise<RequestOrganization> {
  const source = selectHostSource(environment);
  if (source.kind === "misconfigured") {
    return { status: "misconfigured", variable: source.variable };
  }
  const host = hostOf(source, headers);
  if (host === undefined) return NOT_FOUND;
  return organizationIfActive(await cachedResolutionOfHost(directory, host));
}

function hostOf(
  source: Exclude<HostSource, { kind: "misconfigured" }>,
  headers: HeaderReader,
): string | undefined {
  return source.kind === "none"
    ? NO_SOURCE_LOOKUP_HOST
    : normalizedHostOrUndefined(headers.get(source.header));
}

function organizationIfActive(resolution: HostResolution): RequestOrganization {
  if (isUnmappedHost(resolution) || resolution.status !== ACTIVE_STATUS) {
    return NOT_FOUND;
  }
  return { status: "resolved", organization: resolution };
}

/**
 * The shape the directory stores: lower case, no port, no trailing dot, internationalized names in punycode. A value
 * that is not a string has no host (`undefined`); a string that is no domain name, or whose normal form is not a
 * stored-shape host, becomes `MALFORMED_HOST`.
 */
export function normalizedHostOrUndefined(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const withoutPort = value.toLowerCase().replace(PORT_SUFFIX, "");
  const host = withoutTrailingDot(domainToASCII(withoutPort));
  return isStoredHostShape(host) ? host : MALFORMED_HOST;
}

function withoutTrailingDot(host: string): string {
  return host.endsWith(".") ? host.slice(0, -1) : host;
}
