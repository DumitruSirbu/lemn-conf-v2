import type { SignUpPruneTarget } from "@/lib/server/rate-limit/prune-rate-limits";

/** The sign-up side of a night under test whose subject is the counters: its step runs, removes nothing and writes
 *  nothing. A night is always handed one, as the route hands it the sign-up table's own store. */
export const QUIET_SIGNUP_PRUNE_TARGET: SignUpPruneTarget = {
  store: { pruneExpired: () => Promise.resolve(0) },
  report: () => undefined,
};
