import "server-only";

import type { RateLimitStore } from "@lemnaria/persistence";
import { NeonPlatformRateLimitStore } from "@lemnaria/persistence";

let platformStore: RateLimitStore | undefined;

/**
 * The one counter of what every organization shares, made on first use and never at import or build, so no connection
 * is opened where no ceiling is asked. The store opens its connection on its own first call and answers a missing
 * `DATABASE_URL` as a store error, which the judge answers as unavailable. It holds no organization and no tenant data.
 */
export function getPlatformRateLimitStore(): RateLimitStore {
  platformStore ??= new NeonPlatformRateLimitStore();
  return platformStore;
}
