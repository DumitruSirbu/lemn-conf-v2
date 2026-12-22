import "server-only";

import {
  OrganizationDirectoryError,
  UNMAPPED_HOST,
  isStoredHostShape,
} from "@lemnaria/persistence";
import type {
  HostDirectory,
  HostDirectoryEntry,
  HostDirectorySource,
  HostResolution,
  Organization,
  OrganizationDirectory,
  OrganizationFilter,
} from "@lemnaria/persistence";

/** Short enough that a remapped or suspended host takes effect within the minute (the lifetime the per-host cache had). */
export const SNAPSHOT_INTERVAL_MS = 30_000;

/** Covers the read's own retries (500 and 1,500 ms of back-off) and a cold start; a longer wait fails the request. */
export const SNAPSHOT_ASK_DEADLINE_MS = 5_000;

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
}

interface HoldsSnapshot {
  [HOST_DIRECTORY_SNAPSHOT_KEY]: HeldSnapshot | undefined;
}

export type SnapshotSource = OrganizationDirectory & HostDirectorySource;

/**
 * Answers `resolveHost` from one read of every organization and its hosts, so a client that invents hosts never causes a
 * query (backlog 388). The snapshot is refreshed by the request that finds it older than its interval, one ask at a time
 * per instance, bounded by a deadline. A failed or late refresh fails the request: an old snapshot is never served in
 * its place. `listOrganizations` passes straight through, so jobs always read fresh.
 */
export class SnapshotOrganizationDirectory implements OrganizationDirectory {
  private pendingAsk: Promise<HeldSnapshot> | undefined;

  constructor(private readonly source: SnapshotSource) {}

  async resolveHost(host: string): Promise<HostResolution> {
    const { directory } = await this.currentSnapshot();
    return resolutionOf(directory, host);
  }

  listOrganizations(
    filter: OrganizationFilter,
  ): Promise<readonly Organization[]> {
    return this.source.listOrganizations(filter);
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
    const answer = await this.source.readHostDirectory();
    return hold({ directory: plainCopyOf(answer), askedAtMs });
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

function isHeldSnapshot(value: unknown): value is HeldSnapshot {
  return (
    typeof value === "object" &&
    value !== null &&
    "directory" in value &&
    Array.isArray(value.directory) &&
    "askedAtMs" in value &&
    typeof value.askedAtMs === "number"
  );
}

/** The slot takes the answer only if its ask started later than the held one's, or the held one is from the future.
 *  Answers the snapshot the slot holds afterwards, which a late old answer therefore leaves as it was. */
function hold(answer: HeldSnapshot): HeldSnapshot {
  const held = heldSnapshot();
  if (held !== undefined && !answerReplaces(held, answer)) return held;
  (globalThis as unknown as HoldsSnapshot)[HOST_DIRECTORY_SNAPSHOT_KEY] =
    answer;
  return answer;
}

function answerReplaces(held: HeldSnapshot, answer: HeldSnapshot): boolean {
  return held.askedAtMs > Date.now() || answer.askedAtMs > held.askedAtMs;
}

/** Plain frozen objects whatever the source handed over, so nothing the source keeps can edit the shared slot. */
function plainCopyOf(directory: HostDirectory): HostDirectory {
  return Object.freeze(
    directory.map(({ organization, hosts, isFallbackForUnmappedHosts }) =>
      Object.freeze({
        organization:
          organization === "unreadable"
            ? organization
            : Object.freeze({ ...organization }),
        hosts: Object.freeze([...hosts]),
        isFallbackForUnmappedHosts,
      }),
    ),
  );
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
  return Object.freeze({ ...organization });
}
