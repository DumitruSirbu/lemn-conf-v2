declare const organizationIdBrand: unique symbol;

/** A whole number of at least 1 that names a row of `organizations`: the one type a tenant store is built from. */
export type OrganizationId = number & { readonly [organizationIdBrand]: true };

/** Its message is fixed text and never holds the value it refused, which may have come from a request or a driver. */
export class InvalidOrganizationIdError extends Error {
  constructor() {
    super(
      "Refusing an organization id: it must be a whole number of at least 1.",
    );
    this.name = "InvalidOrganizationIdError";
  }
}

const DECIMAL_TEXT_WITHOUT_LEADING_ZERO = /^[1-9][0-9]*$/;

/**
 * An organization id from a number or from the decimal text a `bigint` column comes back as. Throws on anything else
 * rather than answering null; `bigint` ids beyond `Number.MAX_SAFE_INTEGER` are refused, not rounded.
 */
export function parseOrganizationId(value: unknown): OrganizationId {
  return assertOrganizationId(numberOf(value));
}

/**
 * Narrows a value to an `OrganizationId` and refuses everything else, text included: a cast makes any value an
 * `OrganizationId`, so the door every tenant store goes through checks the id itself.
 */
export function assertOrganizationId(value: unknown): OrganizationId {
  if (!isOrganizationId(value)) throw new InvalidOrganizationIdError();
  return value;
}

function isOrganizationId(value: unknown): value is OrganizationId {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function numberOf(value: unknown): number | undefined {
  if (typeof value === "number") return value;
  if (
    typeof value === "string" &&
    DECIMAL_TEXT_WITHOUT_LEADING_ZERO.test(value)
  ) {
    return Number(value);
  }
  return undefined;
}

export const ORGANIZATION_KINDS = ["consumer", "manufacturer"] as const;

export type OrganizationKind = (typeof ORGANIZATION_KINDS)[number];

export function isOrganizationKind(value: unknown): value is OrganizationKind {
  return ORGANIZATION_KINDS.some((kind) => kind === value);
}

/** An organization as the bootstrap table holds it. `status` is a shape the table checks, not a list: P2 owns the names. */
export interface Organization {
  readonly id: OrganizationId;
  readonly slug: string;
  readonly kind: OrganizationKind;
  readonly displayName: string;
  readonly status: string;
}

/** The fields of one `organizations` row as a reader holds them, before any of them is checked. */
export interface UncheckedOrganizationFields {
  readonly id: unknown;
  readonly slug: unknown;
  readonly kind: unknown;
  readonly displayName: unknown;
  readonly status: unknown;
}

/**
 * Whether `value` is an organization as a directory answers it: an id that is a whole number of at least 1 (text is not
 * accepted here), a kind from the closed list, and the other three fields as text. Fields beyond these are not refused.
 */
function isOrganization(value: unknown): value is Organization {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    isOrganizationId(value.id) &&
    "slug" in value &&
    typeof value.slug === "string" &&
    "kind" in value &&
    isOrganizationKind(value.kind) &&
    "displayName" in value &&
    typeof value.displayName === "string" &&
    "status" in value &&
    typeof value.status === "string"
  );
}

/**
 * The organization the fields describe, or `"unreadable"` when any of them breaks the directory's rules: an id that is
 * not a whole number of at least 1, a kind the table does not allow, a field that is not text. One rule for the Neon and
 * the fake directory, so a row one of them cannot read the other cannot read either.
 */
export function readableOrganizationOf(
  fields: UncheckedOrganizationFields,
): Organization | "unreadable" {
  const { id, slug, kind, displayName, status } = fields;
  const organization = { id: numberOf(id), slug, kind, displayName, status };
  return isOrganization(organization) ? organization : "unreadable";
}

/** The answer for a host that maps to no organization when none is the fallback: a value, never `null`. */
export const UNMAPPED_HOST = Object.freeze({ kind: "unmapped-host" } as const);

export type UnmappedHost = typeof UNMAPPED_HOST;

export type HostResolution = Organization | UnmappedHost;

/** Also tells {@link UNMAPPED_HOST} from a host directory entry, which has no `kind` of its own. */
export function isUnmappedHost(
  resolution: HostResolution | HostDirectoryEntry,
): resolution is UnmappedHost {
  return "kind" in resolution && resolution.kind === UNMAPPED_HOST.kind;
}

/**
 * Which organization a host belongs to (ADR 0197 decision 6). `host` is what the caller's resolver has already
 * lower-cased and stripped of its port and trailing dot; a host that is not of that stored shape maps nothing, so it
 * resolves like any unmapped one and is never sent to the database. A mapped host answers its organization; an unmapped
 * one the single fallback organization; with no fallback, {@link UNMAPPED_HOST}. Only a failure to ask throws.
 */
export interface OrganizationDirectory {
  resolveHost(host: string): Promise<HostResolution>;
  listOrganizations(
    filter: OrganizationFilter,
  ): Promise<readonly Organization[]>;
}

/** A dimension of a filter that admits every value. A list is never "every": an empty list admits nothing. */
export const EVERY = "every" as const;

/**
 * Which organizations a job runs for (ADR 0197 decision 6, I1). Both dimensions are named, so a job that wants every
 * organization says `EVERY` and one that wants only manufacturers says so; no omission and no empty list stands for
 * "all". `statuses` is a list of the table's own texts: P2 owns their names.
 */
export interface OrganizationFilter {
  readonly kinds: typeof EVERY | readonly OrganizationKind[];
  readonly statuses: typeof EVERY | readonly string[];
}

/** Whether `organization` passes the filter; the fake's rule, and the one the Neon statement states in SQL. */
export function isAdmittedBy(
  { kinds, statuses }: OrganizationFilter,
  { kind, status }: Pick<Organization, "kind" | "status">,
): boolean {
  return (
    (kinds === EVERY || kinds.includes(kind)) &&
    (statuses === EVERY || statuses.includes(status))
  );
}

/**
 * One organization as the whole-directory read answers it. A row that breaks the directory's rules is `"unreadable"`
 * with its hosts kept, so it fails its own hosts and no other organization's.
 */
export interface HostDirectoryEntry {
  readonly organization: Organization | "unreadable";
  readonly hosts: readonly string[];
  readonly isFallbackForUnmappedHosts: boolean;
  /** The organization's canonical host, the one its mail links to: one of `hosts`, or `none`. */
  readonly canonical: CanonicalHostOfEntry;
}

/**
 * Plain data told apart by `kind`, never by identity: copies of the snapshot share `globalThis` and not objects. `none`
 * is the answer for no canonical row and for two or more, so a mail concern never makes an organization unreadable.
 */
export type CanonicalHostOfEntry =
  | { readonly kind: "host"; readonly host: string }
  | { readonly kind: "none" };

export type HostDirectory = readonly HostDirectoryEntry[];

/** What a directory read of one organization found, before any of it is judged. */
export interface UncheckedHostDirectoryEntry {
  readonly organization: UncheckedOrganizationFields;
  readonly hosts: readonly unknown[];
  /** The hosts whose row says `is_canonical`, as the database sent them: only a host whose row is exactly `true`. */
  readonly canonicalHosts: readonly unknown[];
  readonly isFallbackForUnmappedHosts: unknown;
}

/**
 * The one rule both directories build an entry by. The organization is `"unreadable"` when its own fields break the
 * rules, when a host is not text, or when the fallback flag is not a boolean; a flag that is not a boolean is read as
 * `false`, so a row nobody can read is never the fallback. The hosts that are text are kept, in code-unit order, and the
 * database's collation orders `-`, `.` and `_` as it pleases, so that order is made here, once.
 */
export function hostDirectoryEntryOf(
  found: UncheckedHostDirectoryEntry,
): HostDirectoryEntry {
  const { organization, hosts, canonicalHosts, isFallbackForUnmappedHosts } =
    found;
  const textHosts = hosts.filter((host) => typeof host === "string");
  const isReadable =
    textHosts.length === hosts.length &&
    typeof isFallbackForUnmappedHosts === "boolean";
  return {
    organization: isReadable
      ? readableOrganizationOf(organization)
      : "unreadable",
    hosts: textHosts.sort(compareByCodeUnit),
    isFallbackForUnmappedHosts: isFallbackForUnmappedHosts === true,
    canonical: canonicalHostOf(canonicalHosts, textHosts),
  };
}

/** One canonical row, and its host among the organization's, is a host; none, two or more, or a host that is not one of
 *  the organization's own, is `none`: migration `0056` will refuse the second row, and no database has it yet. */
function canonicalHostOf(
  canonicalHosts: readonly unknown[],
  hosts: readonly string[],
): CanonicalHostOfEntry {
  const [only, ...others] = canonicalHosts;
  const isOne = typeof only === "string" && others.length === 0;
  return isOne && hosts.includes(only)
    ? { kind: "host", host: only }
    : { kind: "none" };
}

/**
 * Whether `value` is an entry of a host directory as `hostDirectoryEntryOf` makes it, for a reader that holds one it did
 * not make. Fields beyond these are not refused.
 */
export function isHostDirectoryEntry(
  value: unknown,
): value is HostDirectoryEntry {
  return (
    typeof value === "object" &&
    value !== null &&
    "organization" in value &&
    (value.organization === "unreadable" ||
      isOrganization(value.organization)) &&
    "hosts" in value &&
    Array.isArray(value.hosts) &&
    value.hosts.every((host) => typeof host === "string") &&
    "isFallbackForUnmappedHosts" in value &&
    typeof value.isFallbackForUnmappedHosts === "boolean" &&
    "canonical" in value &&
    isCanonicalHostAmong(value.canonical, value.hosts)
  );
}

function isCanonicalHostAmong(
  canonical: unknown,
  hosts: readonly string[],
): boolean {
  if (typeof canonical !== "object" || canonical === null) return false;
  if (!("kind" in canonical)) return false;
  if (canonical.kind === "none") return true;
  return (
    canonical.kind === "host" &&
    "host" in canonical &&
    typeof canonical.host === "string" &&
    hosts.includes(canonical.host)
  );
}

function compareByCodeUnit(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/** Plain data only. */
export interface HostDirectorySource {
  /** Every organization, of any status, with the hosts mapped to it, in one read. */
  readHostDirectory(): Promise<HostDirectory>;

  /**
   * The whole entry of the one organization that maps `host`, in one statement, or {@link UNMAPPED_HOST} when none
   * does. The whole host is matched, never a slug or a first label. It never answers the fallback organization for an
   * unmapped host (the fallback's own mapped host answers, with its flag `true`), so a caller can tell "this host is
   * mapped" from "this host would be served by the fallback". A suspended organization is answered with its status, as
   * an entry of {@link readHostDirectory} is. A host that is not of the stored shape (see {@link isStoredHostShape})
   * maps nothing and is never sent to the database. A reply that is not one readable organization with the asked host
   * among its own is refused with `unexpected-answer`, never read as absent: unlike the whole read, an organization
   * that breaks the directory's rules is not answered as `"unreadable"`, because this read has no neighbours to spare.
   *
   * An aborted `signal` ends the read: the request in flight and any wait before a repeat are ended, nothing is sent
   * once it has aborted, and the call rejects, so a caller that gave up is never answered with an entry.
   */
  readHostEntry(
    host: string,
    signal?: AbortSignal,
  ): Promise<HostDirectoryEntry | UnmappedHost>;
}

const LONGEST_HOST_LENGTH = 253;
const STORED_HOST_ALPHABET_AND_LENGTH = new RegExp(
  `^[a-z0-9_.-]{1,${String(LONGEST_HOST_LENGTH)}}$`,
);

/**
 * Whether `host` is a string that could be a row of `organization_domains`. Deliberately narrower than that table's checks (lower case,
 * no `:`, no trailing dot, 1 to 253 characters): it admits only the characters of a stored host name, so a NUL, a lone
 * surrogate or a control character never becomes a statement parameter.
 */
export function isStoredHostShape(host: unknown): boolean {
  return (
    typeof host === "string" &&
    STORED_HOST_ALPHABET_AND_LENGTH.test(host) &&
    !host.endsWith(".")
  );
}

/**
 * The failures a directory can raise: `unavailable` (table or grant missing), `unexpected-answer`, `database`, and
 * `misconfigured`: the application's connection variable is missing or is not a Postgres connection string, which a
 * deployment's owner fixes and a retry never does.
 */
export type OrganizationDirectoryFailure =
  | "unavailable"
  | "unexpected-answer"
  | "database"
  | "misconfigured";

/** The one variable a misconfigured directory names. Its value is never in an error, and is never shown. */
const DIRECTORY_CONNECTION_VARIABLE = "DATABASE_URL";

const MISCONFIGURED_NAME = "OrganizationDirectoryMisconfiguredError";

function messageOf(failure: OrganizationDirectoryFailure): string {
  return failure === "misconfigured"
    ? `The organization directory could not resolve a host: misconfigured. ${DIRECTORY_CONNECTION_VARIABLE} is missing ` +
        `or is not a valid Postgres connection string. Its value is deliberately not shown.`
    : `The organization directory could not resolve a host: ${failure}.`;
}

/**
 * Its message is fixed text and holds no host or driver text; its `cause`, when present, is a `ReducedCause`. A
 * misconfiguration is the same class, so a caller that falls back on the directory's failure still can, and it is named
 * apart (`name`, `failure`, the message naming the variable) so a log line that keeps only a name still tells an
 * owner's mistake from an outage.
 */
export class OrganizationDirectoryError extends Error {
  readonly failure: OrganizationDirectoryFailure;

  constructor(failure: OrganizationDirectoryFailure, options?: ErrorOptions) {
    super(messageOf(failure), options);
    this.name =
      failure === "misconfigured"
        ? MISCONFIGURED_NAME
        : "OrganizationDirectoryError";
    this.failure = failure;
  }
}
