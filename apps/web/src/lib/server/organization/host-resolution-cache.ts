import type {
  HostResolution,
  OrganizationDirectory,
} from "@lemnaria/persistence";

/** Short enough that a remapped host takes effect within the minute; long enough that a burst asks once (a burst
 *  that arrives while the first ask is in flight shares it). */
const HOST_ANSWER_TTL_MS = 30_000;

/** The host is the client's to choose, so the cache is bounded: the oldest answer leaves when it is full. */
const MAX_CACHED_HOSTS = 500;

interface CachedAnswer {
  readonly resolution: Promise<HostResolution>;
  readonly expiresAtMs: number;
}

/** One cache per directory, so a directory and what it answered never outlive each other. A pending ask is shared by
 *  every request for the host; one that rejects is evicted, never kept. */
const answersByDirectory = new WeakMap<
  OrganizationDirectory,
  Map<string, CachedAnswer>
>();

export function cachedResolutionOfHost(
  directory: OrganizationDirectory,
  host: string,
): Promise<HostResolution> {
  const answers = answersOf(directory);
  const cached = answers.get(host);
  if (cached !== undefined && cached.expiresAtMs > Date.now()) {
    return cached.resolution;
  }
  return askAndRemember(answers, directory, host);
}

function askAndRemember(
  answers: Map<string, CachedAnswer>,
  directory: OrganizationDirectory,
  host: string,
): Promise<HostResolution> {
  const resolution = askForFrozenAnswer(directory, host);
  const entry = { resolution, expiresAtMs: Date.now() + HOST_ANSWER_TTL_MS };
  remember(answers, host, entry);
  resolution.catch(() => {
    if (answers.get(host) === entry) answers.delete(host);
  });
  return resolution;
}

/** A frozen copy: the answer is shared across requests, so no request can edit what the next one is handed. */
async function askForFrozenAnswer(
  directory: OrganizationDirectory,
  host: string,
): Promise<HostResolution> {
  return Object.freeze({ ...(await directory.resolveHost(host)) });
}

function answersOf(
  directory: OrganizationDirectory,
): Map<string, CachedAnswer> {
  const existing = answersByDirectory.get(directory);
  if (existing !== undefined) return existing;
  const created = new Map<string, CachedAnswer>();
  answersByDirectory.set(directory, created);
  return created;
}

function remember(
  answers: Map<string, CachedAnswer>,
  host: string,
  entry: CachedAnswer,
): void {
  answers.delete(host);
  if (answers.size >= MAX_CACHED_HOSTS) evictOldest(answers);
  answers.set(host, entry);
}

function evictOldest(answers: Map<string, CachedAnswer>): void {
  const [oldest] = answers.keys();
  if (oldest !== undefined) answers.delete(oldest);
}
