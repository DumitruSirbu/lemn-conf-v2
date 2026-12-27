import {
  OrganizationDirectoryError,
  UNMAPPED_HOST,
  hostDirectoryEntryOf,
  isAdmittedBy,
  isStoredHostShape,
  readableOrganizationOf,
} from "./organization-directory.js";
import type {
  HostDirectory,
  HostDirectoryEntry,
  HostDirectorySource,
  HostResolution,
  Organization,
  OrganizationDirectory,
  OrganizationFilter,
  UnmappedHost,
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
  /** The organization's canonical host, as `is_canonical` says it; at most one for an organization. Default `false`. */
  readonly isCanonical?: boolean;
}

/**
 * In-memory `OrganizationDirectory` and `HostDirectorySource`: the same answers as `NeonOrganizationDirectory` for the
 * same two tables, and it refuses to be made with contents the tables would refuse: a second consumer or fallback
 * organization, a duplicate id, slug or host, and a host mapped to an organization that does not exist.
 *
 * It reads an organization with the rule the Neon directory reads a row by, so a test plants an unreadable one by
 * handing in a field the table would refuse (a kind of `"tenant" as never`): `resolveHost` and `listOrganizations`
 * then throw `unexpected-answer` for it (`readHostEntry` too), and `readHostDirectory` marks it `"unreadable"`, as Neon
 * does.
 */
export class FakeOrganizationDirectory
  implements OrganizationDirectory, HostDirectorySource
{
  private readonly organizations: readonly FakeOrganization[];
  private readonly organizationIdByHost: ReadonlyMap<
    string,
    Organization["id"]
  >;
  private readonly hostsByOrganizationId: ReadonlyMap<
    Organization["id"],
    readonly string[]
  >;
  private readonly canonicalHostsByOrganizationId: ReadonlyMap<
    Organization["id"],
    readonly string[]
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
    this.hostsByOrganizationId = hostsByOrganizationOf(contents.domains);
    this.canonicalHostsByOrganizationId = hostsByOrganizationOf(
      contents.domains.filter(({ isCanonical }) => isCanonical === true),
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
      .map(readableOrThrow)
      .sort((left, right) => left.id - right.id);
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- the Neon directory's promise, with nothing to wait for.
  async readHostDirectory(): Promise<HostDirectory> {
    return [...this.organizations]
      .sort((left, right) => left.id - right.id)
      .map((organization) => this.entryOf(organization));
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- the Neon directory's promise, with nothing to wait for.
  async readHostEntry(
    host: string,
    signal?: AbortSignal,
  ): Promise<HostDirectoryEntry | UnmappedHost> {
    signal?.throwIfAborted();
    const mapped = isStoredHostShape(host)
      ? this.fakeOrganizationMappedTo(host)
      : undefined;
    if (mapped === undefined) return UNMAPPED_HOST;
    readableOrThrow(mapped);
    const entry = this.entryOf(mapped);
    if (entry.organization === "unreadable") {
      throw new OrganizationDirectoryError("unexpected-answer");
    }
    return entry;
  }

  private entryOf(organization: FakeOrganization): HostDirectoryEntry {
    return hostDirectoryEntryOf({
      organization,
      hosts: this.hostsByOrganizationId.get(organization.id) ?? [],
      canonicalHosts:
        this.canonicalHostsByOrganizationId.get(organization.id) ?? [],
      isFallbackForUnmappedHosts: organization.isFallbackForUnmappedHosts,
    });
  }

  private organizationMappedTo(host: string): Organization | undefined {
    const found = this.fakeOrganizationMappedTo(host);
    return found === undefined ? undefined : readableOrThrow(found);
  }

  private fakeOrganizationMappedTo(host: string): FakeOrganization | undefined {
    const organizationId = this.organizationIdByHost.get(host);
    return this.organizations.find(({ id }) => id === organizationId);
  }

  private fallbackOrganization(): Organization | undefined {
    const found = this.organizations.find(
      ({ isFallbackForUnmappedHosts }) => isFallbackForUnmappedHosts,
    );
    return found === undefined ? undefined : readableOrThrow(found);
  }
}

/** A copy of the organization's public fields; an unreadable one is the failure Neon gives for its row. */
function readableOrThrow(organization: FakeOrganization): Organization {
  const readable = readableOrganizationOf(organization);
  if (readable === "unreadable") {
    throw new OrganizationDirectoryError("unexpected-answer");
  }
  return readable;
}

/** The hosts of each organization as they were listed; the order and the judging are `hostDirectoryEntryOf`'s. */
function hostsByOrganizationOf(
  domains: readonly FakeDomain[],
): ReadonlyMap<Organization["id"], readonly string[]> {
  const hostsById = new Map<Organization["id"], string[]>();
  for (const { host, organizationId } of domains) {
    hostsById.set(organizationId, [
      ...(hostsById.get(organizationId) ?? []),
      host,
    ]);
  }
  return hostsById;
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
  requireNoDuplicate(
    domains
      .filter(({ isCanonical }) => isCanonical === true)
      .map(({ organizationId }) => organizationId),
    "canonical host for one organization",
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
