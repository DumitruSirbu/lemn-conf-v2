import "server-only";

import { judgeSubdomain } from "@lemnaria/configurator-domain";
import type {
  HostResolution,
  OrganizationDirectory,
} from "@lemnaria/persistence";

import {
  readPlatformSignupHost,
  readTenantApex,
} from "@/lib/server/organization/platform-host-variables";
import { judgeTenantSubdomainHost } from "@/lib/server/organization/tenant-subdomain-host";
import type {
  HeaderReader,
  NetworkEnvironment,
} from "@/lib/server/rate-limit/network-source";

/**
 * How long the miss path waits for its count of the store. Spelled again here because this module imports none of the
 * limiter statically; a test holds it equal to `RATE_LIMIT_READ_DEADLINE_MS` (plan D18).
 */
export const HOST_LOOKUP_ADMISSION_DEADLINE_MS = 300;

/** What the limiter's ceiling for a host lookup is chosen by, and how its hits are counted: once per network block. */
const DIRECTORY_MISS_PURPOSE = "directory-miss-by-block";

/**
 * The miss path's gate: asked by the snapshot only for a host it does not hold, and answered `true` only when a lookup
 * may be made. Anything else, a refusal, a counter that is down or late, or a throw, is `false`, so no lookup is made.
 */
export interface HostLookupAdmission {
  allowsLookup(): Promise<boolean>;
}

/**
 * An organization directory that can look one host up when its snapshot does not hold it. The admission is the
 * resolver's signal that the host sits under the tenant apex: with one, an unmapped host is never answered by the
 * fallback organization; without one the answer is the directory's own. Only the snapshot keeps this promise: a
 * directory that takes a host alone also fits this type, and ignores the admission.
 */
export interface HostLookupDirectory extends OrganizationDirectory {
  resolveHost(
    host: string,
    admission?: HostLookupAdmission,
  ): Promise<HostResolution>;
}

/** What the gate needs of the request: its headers, for the client's network block, and the environment. */
export interface HostLookupRequest {
  readonly headers: HeaderReader;
  readonly environment: NetworkEnvironment;
}

/** For a host that is under the apex and may never be looked up: it is answered as not found, and nothing is counted. */
export const REFUSES_EVERY_LOOKUP: HostLookupAdmission = Object.freeze({
  allowsLookup: () => Promise.resolve(false),
});

/**
 * The admission of a request's host, or none when the host is no business of the miss path: with no configured tenant
 * apex, or for a host that is not one label under it (the apex itself, a deeper host, another domain, a label that is no
 * subdomain shape), the directory answers as it always did. A one-label host under the apex is refused outright when its
 * label is a reserved word or the host is the platform's sign-up host, and is otherwise counted per network block. The
 * resolver answers the sign-up host before it asks for an admission; the refusal here is a second guard.
 */
export function admissionForHost(
  host: string,
  request: HostLookupRequest,
): HostLookupAdmission | undefined {
  const apex = readTenantApex(request.environment);
  if (apex.kind !== "configured") return undefined;
  const judgement = judgeTenantSubdomainHost(host, apex.host);
  if (judgement.kind !== "candidate") return undefined;
  if (isReservedLabel(judgement.label)) return REFUSES_EVERY_LOOKUP;
  if (isPlatformSignupHost(host, request.environment)) {
    return REFUSES_EVERY_LOOKUP;
  }
  return countedAdmission(request);
}

function isReservedLabel(label: string): boolean {
  const judgement = judgeSubdomain(label);
  return !judgement.ok && judgement.code === "reserved";
}

function isPlatformSignupHost(
  host: string,
  environment: NetworkEnvironment,
): boolean {
  const signupHost = readPlatformSignupHost(environment);
  return signupHost.kind === "configured" && signupHost.host === host;
}

function countedAdmission(request: HostLookupRequest): HostLookupAdmission {
  return { allowsLookup: () => isHitWithinCeiling(request) };
}

/**
 * Counts one hit in the request's network block and says whether it is within the ceiling; a failure of any kind is
 * `false`. The count's own deadline is the limiter's, applied to the store alone: loading the limiter happens once for
 * a process and is no wait on a store, so a cold process is not refused for it. The limiter is loaded here and not by
 * this module's importers, so a limiter that cannot load costs a lookup and never a mapped host's answer.
 */
async function isHitWithinCeiling(
  request: HostLookupRequest,
): Promise<boolean> {
  try {
    return await isCountedWithinCeiling(await loadedLimiter(), request);
  } catch {
    return false;
  }
}

async function isCountedWithinCeiling(
  limiter: Awaited<ReturnType<typeof loadedLimiter>>,
  { headers, environment }: HostLookupRequest,
): Promise<boolean> {
  const choice = limiter.choosePlatformCeiling(
    environment,
    DIRECTORY_MISS_PURPOSE,
  );
  if (choice.status !== "chosen") return false;
  const network = limiter.identifyClientNetwork(
    limiter.selectNetworkSource(environment),
    headers,
  );
  if (network.status !== "known") return false;
  const decision = await limiter.enforcePlatformCeiling({
    subject: limiter.subjectOfNetworkBlock(network.block),
    digester: limiter.readDigester(environment),
    ceiling: choice.ceiling,
    store: limiter.getPlatformRateLimitStore(),
    instant: new Date(),
    deadlineMs: HOST_LOOKUP_ADMISSION_DEADLINE_MS,
  });
  return decision.kind === "allow";
}

async function loadedLimiter() {
  const [policy, enforcement, subjects, network, digest, store] =
    await Promise.all([
      import("@/lib/server/rate-limit/limit-policy"),
      import("@/lib/server/rate-limit/enforce-platform-ceiling"),
      import("@/lib/server/rate-limit/bucket-subject"),
      import("@/lib/server/rate-limit/network-source"),
      import("@/lib/server/digest/digest-secret"),
      import("@/lib/server/rate-limit/platform-rate-limit-store-instance"),
    ]);
  return {
    choosePlatformCeiling: policy.choosePlatformCeiling,
    enforcePlatformCeiling: enforcement.enforcePlatformCeiling,
    subjectOfNetworkBlock: subjects.subjectOfNetworkBlock,
    identifyClientNetwork: network.identifyClientNetwork,
    selectNetworkSource: network.selectNetworkSource,
    readDigester: digest.readDigester,
    getPlatformRateLimitStore: store.getPlatformRateLimitStore,
  };
}
