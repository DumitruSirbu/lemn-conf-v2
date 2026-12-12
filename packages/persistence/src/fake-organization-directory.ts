import {
  UNMAPPED_HOST,
  isAdmittedBy,
  isStoredHostShape,
} from "./organization-directory.js";
import type {
  HostResolution,
  Organization,
  OrganizationDirectory,
  OrganizationFilter,
} from "./organization-directory.js";

/** What a fake directory is told: the organizations, and which host names which of them by id. */
export interface FakeOrganizationDirectoryContents {
  readonly organizations: readonly FakeOrganization[];
  readonly domains: readonly FakeDomain[];
}

export interface FakeOrganization extends Organization {
  readonly isFallbackForUnmappedHosts: boolean;
}

export interface FakeDomain {
  readonly host: string;
  readonly organizationId: Organization["id"];
}

/**
 * In-memory `OrganizationDirectory`: the same answers as `NeonOrganizationDirectory` for the same two tables, and it
 * refuses to be made with contents the tables would refuse: a second consumer or fallback organization, a duplicate id,
 * slug or host, and a host mapped to an organization that does not exist.
 */
export class FakeOrganizationDirectory implements OrganizationDirectory {
  private readonly organizations: readonly FakeOrganization[];
  private readonly organizationIdByHost: ReadonlyMap<
    string,
    Organization["id"]
  >;

  constructor(contents: FakeOrganizationDirectoryContents) {
    requireContentsTheTablesWouldHold(contents);
    this.organizations = contents.organizations;
    this.organizationIdByHost = new Map(
      contents.domains.map(({ host, organizationId }) => [
        host,
        organizationId,
      ]),
    );
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- the Neon directory's promise, with nothing to wait for.
  async resolveHost(host: string): Promise<HostResolution> {
    const mapped = isStoredHostShape(host)
      ? this.organizationMappedTo(host)
      : undefined;
    return mapped ?? this.fallbackOrganization() ?? UNMAPPED_HOST;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- the Neon directory's promise, with nothing to wait for.
  async listOrganizations(
    filter: OrganizationFilter,
  ): Promise<readonly Organization[]> {
    return this.organizations
      .filter((organization) => isAdmittedBy(filter, organization))
      .map(publicFieldsOf)
      .sort((left, right) => left.id - right.id);
  }

  private organizationMappedTo(host: string): Organization | undefined {
    const organizationId = this.organizationIdByHost.get(host);
    const found = this.organizations.find(({ id }) => id === organizationId);
    return found === undefined ? undefined : publicFieldsOf(found);
  }

  private fallbackOrganization(): Organization | undefined {
    const found = this.organizations.find(
      ({ isFallbackForUnmappedHosts }) => isFallbackForUnmappedHosts,
    );
    return found === undefined ? undefined : publicFieldsOf(found);
  }
}

function publicFieldsOf({
  id,
  slug,
  kind,
  displayName,
  status,
}: FakeOrganization): Organization {
  return { id, slug, kind, displayName, status };
}

function requireContentsTheTablesWouldHold({
  organizations,
  domains,
}: FakeOrganizationDirectoryContents): void {
  requireAtMostOne(
    organizations.filter(({ kind }) => kind === "consumer"),
    "consumer organization",
  );
  requireAtMostOne(
    organizations.filter(
      ({ isFallbackForUnmappedHosts }) => isFallbackForUnmappedHosts,
    ),
    "fallback for unmapped hosts",
  );
  requireNoDuplicate(
    organizations.map(({ id }) => id),
    "organization id",
  );
  requireNoDuplicate(
    organizations.map(({ slug }) => slug),
    "organization slug",
  );
  requireNoDuplicate(
    domains.map(({ host }) => host),
    "host",
  );
  const knownIds = new Set(organizations.map(({ id }) => id));
  if (domains.some(({ organizationId }) => !knownIds.has(organizationId))) {
    throw refusal("a host may only be mapped to an organization that exists");
  }
}

function requireAtMostOne(found: readonly unknown[], what: string): void {
  if (found.length > 1) throw refusal(`at most one ${what} is allowed`);
}

function requireNoDuplicate(values: readonly unknown[], what: string): void {
  if (new Set(values).size !== values.length) {
    throw refusal(`a ${what} may appear only once`);
  }
}

function refusal(reason: string): Error {
  return new Error(
    `Refusing to make a fake organization directory: ${reason}.`,
  );
}
