import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  FakeOrganization,
  HostResolution,
  OrganizationDirectory,
  OrganizationId,
  OrganizationKind,
} from "@lemnaria/persistence";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

export const LEMNARIA = organization(LEMNARIA_ORGANIZATION_ID, "lemnaria", {
  isFallback: true,
});
/** Organization 1, the one `consumer` organization of the directory. */
export const CONSUMER = organization(1, "consumer", { kind: "consumer" });
export const ACME = organization(3, "acme");
export const BETA = organization(4, "beta");
export const SUSPENDED = organization(5, "suspended", { status: "suspended" });

export const CONSUMER_HOST = "consumer.example";
export const ACME_HOST = "acme.example";
export const BETA_HOST = "beta.example";
export const SUSPENDED_HOST = "suspended.example";
export const IDN_HOST_AS_WRITTEN = "bücher.example";
export const IDN_HOST_STORED = "xn--bcher-kva.example";

function organization(
  id: number,
  slug: string,
  {
    isFallback = false,
    status = "active",
    kind = "manufacturer" as OrganizationKind,
  } = {},
): FakeOrganization {
  return {
    id: id as OrganizationId,
    slug,
    kind,
    displayName: slug,
    status,
    isFallbackForUnmappedHosts: isFallback,
  };
}

function domain(host: string, { id }: FakeOrganization) {
  return { host, organizationId: id };
}

/** Lemnaria is the fallback; acme, beta, suspended and one internationalized host are mapped. */
export function directoryWithFallback(): OrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [LEMNARIA, ACME, BETA, SUSPENDED],
    domains: [
      domain(ACME_HOST, ACME),
      domain(BETA_HOST, BETA),
      domain(SUSPENDED_HOST, SUSPENDED),
      domain(IDN_HOST_STORED, BETA),
    ],
  });
}

/** Lemnaria is the fallback and the consumer organization is mapped; no other organization exists. A suite that lists
 *  every organization uses `directoryWithFallback`, which holds no consumer. */
export function directoryWithConsumer(): OrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [LEMNARIA, CONSUMER],
    domains: [domain(CONSUMER_HOST, CONSUMER)],
  });
}

/** Lemnaria alone, as the fallback: a suite that is about one organization's night or request. */
export function directoryOfLemnariaAlone(): OrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [LEMNARIA],
    domains: [],
  });
}

/** The same mapping with no fallback: an unmapped host maps nothing. */
export function directoryWithoutFallback(): OrganizationDirectory {
  const withoutFallback = { ...LEMNARIA, isFallbackForUnmappedHosts: false };
  return new FakeOrganizationDirectory({
    organizations: [withoutFallback, ACME, BETA, SUSPENDED],
    domains: [
      domain(ACME_HOST, ACME),
      domain(BETA_HOST, BETA),
      domain(SUSPENDED_HOST, SUSPENDED),
    ],
  });
}

export interface CountingDirectory extends OrganizationDirectory {
  readonly askedHosts: readonly string[];
}

export function countingDirectory(
  inner: OrganizationDirectory,
): CountingDirectory {
  const askedHosts: string[] = [];
  return {
    askedHosts,
    resolveHost(host: string): Promise<HostResolution> {
      askedHosts.push(host);
      return inner.resolveHost(host);
    },
    listOrganizations: (filter) => inner.listOrganizations(filter),
  };
}

export function publicFieldsOf({
  id,
  slug,
  kind,
  displayName,
  status,
}: FakeOrganization) {
  return { id, slug, kind, displayName, status };
}
