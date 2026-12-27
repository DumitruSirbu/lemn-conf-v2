import "server-only";

import {
  OrganizationDirectoryError,
  UNMAPPED_HOST,
  isHostDirectoryEntry,
  isStoredHostShape,
  isUnmappedHost,
} from "@lemnaria/persistence";
import type {
  HostDirectory,
  HostDirectoryEntry,
  HostDirectorySource,
  HostResolution,
  Organization,
  OrganizationDirectory,
  OrganizationFilter,
  OrganizationId,
  UnmappedHost,
} from "@lemnaria/persistence";

import type {
  HostLookupAdmission,
  HostLookupDirectory,
} from "@/lib/server/organization/host-miss-allowance";
import { writeFirstOrganizationLine } from "@/lib/server/organization/organization-first-line";
import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";

/** Short enough that a remapped or suspended host takes effect within the minute. */
export const SNAPSHOT_INTERVAL_MS = 30_000;

/** Covers the read's own retries (500 and 1,500 ms of back-off) and a cold start; a longer wait fails the request. */
export const SNAPSHOT_ASK_DEADLINE_MS = 5_000;

/** What the miss path waits for the one-host read before it gives the host up (plan section 4.3, ADR 0202 d3). */
export const HOST_LOOKUP_DEADLINE_MS = 1_000;

/**
 * The most one-host reads in flight at once for one directory object, of which a process holds one for each copy of this
 * module it loads. Past it a candidate host is answered as not found, and the next snapshot serves it.
 */
export const MAX_CONCURRENT_HOST_LOOKUPS = 16;

/**
 * The most admissions waited for at once for one directory object. Each one writes a count to the database whatever its
 * answer, so without this a flood of invented hosts would queue as many writes as it sends requests. Wider than the
 * reads' own cap, because the requests of one burst for a new host each ask before the first of them starts the read.
 */
export const MAX_CONCURRENT_HOST_ADMISSIONS = 64;

/**
 * The key the one snapshot is held under, on `globalThis` and not in module scope: the proxy, the pages and the routes
 * load separate copies of this module and see one `globalThis`, so one ask serves them all. Exported for the tests that
 * need an empty slot.
 */
export const HOST_DIRECTORY_SNAPSHOT_KEY: unique symbol = Symbol.for(
  "lemnaria.hostDirectorySnapshot",
);

/** Settled plain data only: no promise, no error and no instance of a class, so any module copy reads it as it is. */
interface HeldSnapshot {
  readonly directory: HostDirectory;
  readonly askedAtMs: number;
  /**
   * Set on a snapshot that a looked-up host was merged into: the ask's own snapshot it was made from, so a refresh that
   * set out to replace that one still replaces this one. Absent on a snapshot an ask made.
   */
  readonly origin?: HeldSnapshot;
}

interface HoldsSnapshot {
  [HOST_DIRECTORY_SNAPSHOT_KEY]: HeldSnapshot | undefined;
}

export type SnapshotSource = OrganizationDirectory & HostDirectorySource;

/** What the snapshot answers for an id it holds no readable organization under. */
export const NOT_IN_DIRECTORY = Object.freeze({
  kind: "not-in-directory",
} as const);

export type NotInDirectory = typeof NOT_IN_DIRECTORY;

/** The mail paths' read: the organization's entry, canonical host included, from the snapshot the host path holds. */
export interface OrganizationEntries {
  entryOfOrganization(
    organization: OrganizationId,
  ): Promise<HostDirectoryEntry | NotInDirectory>;
}

/**
 * Answers `resolveHost` from one read of every organization and its hosts, so outside the miss path a
 * client that invents hosts never causes a query. The request that finds the snapshot older than its interval refreshes it, one ask at a time per
 * instance, bounded by a deadline. A failed or late refresh fails the request: an old snapshot is never served in its
 * place. `listOrganizations` passes straight through, so jobs always read fresh.
 *
 * The miss path (plan D12): a request that hands in an admission is for a host under the tenant apex. When the snapshot
 * does not hold such a host, the admission is asked, and only if it allows is the one host read, within
 * `HOST_LOOKUP_DEADLINE_MS`. A hit is merged into the held snapshot, keeping its `askedAtMs`. Whatever the outcome, a
 * miss, a refusal, a failure or a deadline, the host is answered as unmapped and never by the fallback organization.
 */
export class SnapshotOrganizationDirectory
  implements HostLookupDirectory, OrganizationEntries
{
  private pendingAsk: Promise<HeldSnapshot> | undefined;
  private readonly pendingLookups = new Map<string, Promise<HostResolution>>();
  private pendingAdmissions = 0;
  private readonly writtenLines = new Set<string>();

  constructor(private readonly source: SnapshotSource) {}

  async resolveHost(
    host: string,
    admission?: HostLookupAdmission,
  ): Promise<HostResolution> {
    const { directory } = await this.currentSnapshot();
    if (admission === undefined || isMappedIn(directory, host)) {
      return resolutionOf(directory, host);
    }
    return this.resolveUnmappedHost(host, admission);
  }

  /**
   * The entry of the organization with this id, from the same held snapshot, interval and deadline as `resolveHost`, so
   * it costs no query a host does not. An id that is no organization, and a row the directory could not read, are
   * `not-in-directory`: a mail is never addressed from a row nobody could read.
   */
  async entryOfOrganization(
    organization: OrganizationId,
  ): Promise<HostDirectoryEntry | NotInDirectory> {
    const { directory } = await this.currentSnapshot();
    return (
      directory.find(
        (entry) =>
          entry.organization !== "unreadable" &&
          entry.organization.id === organization,
      ) ?? NOT_IN_DIRECTORY
    );
  }

  listOrganizations(
    filter: OrganizationFilter,
  ): Promise<readonly Organization[]> {
    return this.source.listOrganizations(filter);
  }

  /** Joins a read already in flight for the host before it asks anything, so a burst for one new host costs one read. */
  private async resolveUnmappedHost(
    host: string,
    admission: HostLookupAdmission,
  ): Promise<HostResolution> {
    const joined = this.pendingLookups.get(host);
    if (joined !== undefined) return joined;
    if (this.isAtLookupCapacity() || this.isAtAdmissionCapacity()) {
      return UNMAPPED_HOST;
    }
    const isAllowed = await this.askAdmission(admission);
    const known = this.answerFoundMeanwhile(host);
    if (known !== undefined) return known;
    if (!isAllowed || this.isAtLookupCapacity()) return UNMAPPED_HOST;
    return this.startLookup(host);
  }

  /**
   * What the wait for the admission may have changed: another request may have found the host and merged it, or have
   * its read in flight. Either answers this request too, whatever the admission said, and costs no query.
   */
  private answerFoundMeanwhile(
    host: string,
  ): HostResolution | Promise<HostResolution> | undefined {
    const held = heldSnapshot();
    if (held !== undefined && isMappedIn(held.directory, host)) {
      return resolutionOf(held.directory, host);
    }
    return this.pendingLookups.get(host);
  }

  private isAtLookupCapacity(): boolean {
    return this.pendingLookups.size >= MAX_CONCURRENT_HOST_LOOKUPS;
  }

  private isAtAdmissionCapacity(): boolean {
    return this.pendingAdmissions >= MAX_CONCURRENT_HOST_ADMISSIONS;
  }

  private async askAdmission(admission: HostLookupAdmission): Promise<boolean> {
    this.pendingAdmissions += 1;
    try {
      return await isAdmitted(admission);
    } finally {
      this.pendingAdmissions -= 1;
    }
  }

  private startLookup(host: string): Promise<HostResolution> {
    const lookup = this.lookUp(host);
    this.pendingLookups.set(host, lookup);
    const forget = (): void => {
      if (this.pendingLookups.get(host) === lookup) {
        this.pendingLookups.delete(host);
      }
    };
    lookup.then(forget, forget);
    return lookup;
  }

  /** Rejects only as the held snapshot does, when a refresh meanwhile mapped the host to an unreadable organization. */
  private async lookUp(host: string): Promise<HostResolution> {
    const heldAtStart = heldSnapshot();
    const answer = await this.readEntryOrUnmapped(host);
    if (isUnmappedHost(answer)) return UNMAPPED_HOST;
    return settleHit(answer, host, heldAtStart);
  }

  /** Never rejects: a read that failed, was late or was not understood is reported and answered as unmapped. */
  private async readEntryOrUnmapped(
    host: string,
  ): Promise<WholeEntry | UnmappedHost> {
    try {
      const answer = await readEntryWithinDeadline(this.source, host);
      return isUnmappedHost(answer) ? answer : requireWholeEntry(answer, host);
    } catch (failure) {
      this.reportFailedLookup(failure);
      return UNMAPPED_HOST;
    }
  }

  /** One line per kind of failure for the life of the instance, naming no host and no error text. */
  private reportFailedLookup(failure: unknown): void {
    const kind = failureKindOf(failure);
    try {
      writeFirstOrganizationLine(this.writtenLines, kind, {
        organizationId: UNRESOLVED_ORGANIZATION,
        event: `host-lookup-${kind}`,
      });
    } catch {
      // A diagnostic that fails must not replace the answer it reports.
    }
  }

  private currentSnapshot(): Promise<HeldSnapshot> {
    const held = heldSnapshot();
    if (held !== undefined && isFresh(held, Date.now())) {
      return Promise.resolve(held);
    }
    return this.pendingAsk ?? this.startAsk();
  }

  private startAsk(): Promise<HeldSnapshot> {
    const ask = withDeadline(this.askAndHold());
    this.pendingAsk = ask;
    const forget = (): void => {
      if (this.pendingAsk === ask) this.pendingAsk = undefined;
    };
    ask.then(forget, forget);
    return ask;
  }

  /** What the deadline does not cancel: an answer that comes late still fills the slot, if it is the newest. */
  private async askAndHold(): Promise<HeldSnapshot> {
    const askedAtMs = Date.now();
    const replacing = heldSnapshot();
    const answer = await this.source.readHostDirectory();
    return hold({ directory: plainCopyOf(answer), askedAtMs }, replacing);
  }
}

function isFresh({ askedAtMs }: HeldSnapshot, nowMs: number): boolean {
  // An `askedAtMs` in the future is old: a clock stepped back must not freeze the snapshot.
  return askedAtMs <= nowMs && nowMs - askedAtMs < SNAPSHOT_INTERVAL_MS;
}

function heldSnapshot(): HeldSnapshot | undefined {
  const held = (globalThis as unknown as HoldsSnapshot)[
    HOST_DIRECTORY_SNAPSHOT_KEY
  ];
  return isHeldSnapshot(held) ? held : undefined;
}

/** Shallow on purpose: a field of an entry that this module does not know is not refused. */
function isHeldSnapshot(value: unknown): value is HeldSnapshot {
  return (
    typeof value === "object" &&
    value !== null &&
    "directory" in value &&
    Array.isArray(value.directory) &&
    value.directory.every(isHostDirectoryEntry) &&
    "askedAtMs" in value &&
    typeof value.askedAtMs === "number" &&
    Number.isFinite(value.askedAtMs)
  );
}

/**
 * An answer replaces the snapshot its ask set out to replace, whatever the clock now says. Against a snapshot a newer
 * ask filled meanwhile, the later ask wins and a tie keeps the held one. Returns what the slot holds afterwards.
 */
function hold(
  answer: HeldSnapshot,
  replacing: HeldSnapshot | undefined,
): HeldSnapshot {
  const held = heldSnapshot();
  if (
    held !== undefined &&
    !isSameAskAs(held, replacing) &&
    !isLater(answer, held)
  ) {
    return held;
  }
  setSlot(answer);
  return answer;
}

function setSlot(snapshot: HeldSnapshot): void {
  (globalThis as unknown as HoldsSnapshot)[HOST_DIRECTORY_SNAPSHOT_KEY] =
    snapshot;
}

/** A snapshot a host was merged into is the ask's own snapshot as far as a refresh that set out to replace it goes. */
function isSameAskAs(
  held: HeldSnapshot,
  replacing: HeldSnapshot | undefined,
): boolean {
  return replacing !== undefined && askOf(held) === askOf(replacing);
}

function askOf(snapshot: HeldSnapshot): HeldSnapshot {
  return snapshot.origin ?? snapshot;
}

function isLater(answer: HeldSnapshot, held: HeldSnapshot): boolean {
  return answer.askedAtMs > held.askedAtMs;
}

/** Plain frozen objects whatever the source handed over, so nothing the source keeps can edit the shared slot. */
function plainCopyOf(directory: HostDirectory): HostDirectory {
  return Object.freeze(
    directory.map(
      ({ organization, hosts, isFallbackForUnmappedHosts, canonical }) =>
        Object.freeze({
          organization:
            organization === "unreadable"
              ? organization
              : Object.freeze({ ...organization }),
          hosts: Object.freeze([...hosts]),
          isFallbackForUnmappedHosts,
          canonical: Object.freeze({ ...canonical }),
        }),
    ),
  );
}

/** The one-host read's own deadline expired; its name is all a log line keeps of it. */
class HostLookupTimeoutError extends Error {
  constructor() {
    super("The host lookup ran past its deadline.");
    this.name = "HostLookupTimeoutError";
  }
}

type WholeEntry = HostDirectoryEntry & { readonly organization: Organization };

async function isAdmitted(admission: HostLookupAdmission): Promise<boolean> {
  try {
    return await admission.allowsLookup();
  } catch {
    return false;
  }
}

/**
 * Reads the one host with a signal of its own, aborted at the deadline, and also stops waiting at the deadline for a
 * source that ignores the signal: a late answer is never used.
 */
async function readEntryWithinDeadline(
  source: HostDirectorySource,
  host: string,
): Promise<HostDirectoryEntry | UnmappedHost> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, HOST_LOOKUP_DEADLINE_MS);
  try {
    return await Promise.race([
      source.readHostEntry(host, controller.signal),
      rejectsWhenAborted(controller.signal),
    ]);
  } catch (failure) {
    if (controller.signal.aborted) throw new HostLookupTimeoutError();
    throw failure;
  } finally {
    clearTimeout(timer);
  }
}

function rejectsWhenAborted(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener(
      "abort",
      () => {
        reject(new HostLookupTimeoutError());
      },
      { once: true },
    );
  });
}

/** An answer that is not one readable organization with the asked host among its own is a failed read, never an absent host. */
function requireWholeEntry(answer: unknown, host: string): WholeEntry {
  if (
    isHostDirectoryEntry(answer) &&
    answer.organization !== "unreadable" &&
    answer.hosts.includes(host)
  ) {
    return answer as WholeEntry;
  }
  throw new OrganizationDirectoryError("unexpected-answer");
}

/**
 * Answers a hit, and merges it into the slot as it is now, not as the lookup found it: a refresh or another lookup may
 * have landed meanwhile. A slot that already maps the host answers it. Otherwise the hit answers, and is merged unless a
 * refresh replaced the snapshot, or another lookup the organization's entry, since this read began, or the hit would
 * contradict the slot. Identity decides and not times: a clock stepped back would let an older read overwrite a newer one.
 */
function settleHit(
  entry: WholeEntry,
  host: string,
  heldAtStart: HeldSnapshot | undefined,
): HostResolution {
  const held = heldSnapshot();
  if (held === undefined) return organizationOf(entry);
  if (isMappedIn(held.directory, host)) {
    return resolutionOf(held.directory, host);
  }
  const isUntouched =
    isSameAskAs(held, heldAtStart) &&
    entryHeldFor(held, entry) === entryHeldFor(heldAtStart, entry);
  const merged = isUntouched ? mergedWith(held, entry) : undefined;
  if (merged !== undefined) setSlot(merged);
  return organizationOf(entry);
}

/**
 * The held directory with the hit's organization replaced, or added when it is new, under the held `askedAtMs`. Never a
 * second entry for one organization, which would match its hosts twice. `undefined` when another organization already
 * holds one of the hit's hosts or a second organization would become the fallback: the slot is left as it is.
 */
function mergedWith(
  held: HeldSnapshot,
  entry: WholeEntry,
): HeldSnapshot | undefined {
  const { id } = entry.organization;
  const others = held.directory.filter((other) => !isEntryOf(other, id));
  if (others.some((other) => contradicts(other, entry))) return undefined;
  const [hit] = plainCopyOf([entry]);
  const isHeld = others.length < held.directory.length;
  const directory = isHeld
    ? held.directory.map((each) => (isEntryOf(each, id) ? hit : each))
    : [...held.directory, hit];
  return {
    directory: Object.freeze(directory) as HostDirectory,
    askedAtMs: held.askedAtMs,
    origin: askOf(held),
  };
}

function entryHeldFor(
  snapshot: HeldSnapshot | undefined,
  { organization }: WholeEntry,
): HostDirectoryEntry | undefined {
  return snapshot?.directory.find((each) => isEntryOf(each, organization.id));
}

function isEntryOf(entry: HostDirectoryEntry, id: OrganizationId): boolean {
  return entry.organization !== "unreadable" && entry.organization.id === id;
}

function contradicts(other: HostDirectoryEntry, hit: WholeEntry): boolean {
  return (
    other.hosts.some((host) => hit.hosts.includes(host)) ||
    (other.isFallbackForUnmappedHosts && hit.isFallbackForUnmappedHosts)
  );
}

function isMappedIn(directory: HostDirectory, host: string): boolean {
  return (
    isStoredHostShape(host) &&
    directory.some((entry) => entry.hosts.includes(host))
  );
}

/** A closed list, so a line carries a kind and never the text of an error. */
function failureKindOf(failure: unknown): string {
  if (failure instanceof HostLookupTimeoutError) return "timed-out";
  if (failure instanceof OrganizationDirectoryError) return failure.failure;
  return "failed";
}

async function withDeadline(ask: Promise<HeldSnapshot>): Promise<HeldSnapshot> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new OrganizationDirectoryError("unavailable"));
    }, SNAPSHOT_ASK_DEADLINE_MS);
  });
  try {
    return await Promise.race([ask, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A mapped host answers its organization and never the fallback; a host nobody mapped, or one that is no stored-shape
 * host, answers the fallback, or `UNMAPPED_HOST` when there is none. An organization the directory could not read fails
 * its own hosts (and the unmapped ones when it is the fallback) and nobody else's.
 */
function resolutionOf(directory: HostDirectory, host: string): HostResolution {
  const mapped = isStoredHostShape(host)
    ? directory.filter((entry) => entry.hosts.includes(host))
    : [];
  const owners = mapped.length > 0 ? mapped : fallbacksIn(directory);
  const [owner, ...others] = owners;
  if (owner === undefined) return UNMAPPED_HOST;
  if (others.length > 0) {
    throw new OrganizationDirectoryError("unexpected-answer");
  }
  return organizationOf(owner);
}

function fallbacksIn(directory: HostDirectory): HostDirectoryEntry[] {
  return directory.filter((entry) => entry.isFallbackForUnmappedHosts);
}

function organizationOf({ organization }: HostDirectoryEntry): Organization {
  if (organization === "unreadable") {
    throw new OrganizationDirectoryError("unexpected-answer");
  }
  return organization;
}
