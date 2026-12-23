import type { PlatformPruneTarget } from "@/lib/server/rate-limit/prune-rate-limits";

/** The platform's side of a night under test whose subject is the organizations: its step runs, removes nothing and
 *  writes nothing. A night is always handed one, as the route hands it the platform's own counter. */
export const QUIET_PLATFORM_PRUNE_TARGET: PlatformPruneTarget = {
  store: { pruneExpired: () => Promise.resolve(0) },
  report: () => undefined,
};
