import { FakePlatformRateLimitStore } from "@lemnaria/persistence";

let current = new FakePlatformRateLimitStore();

/** The platform's counter for the running test: a fresh fake for each test, so no test counts in a database and none
 *  sees another's hits. `platform-ceiling.setup.ts` puts it behind `getPlatformRateLimitStore`. */
export function currentPlatformCeilingStore(): FakePlatformRateLimitStore {
  return current;
}

export function freshPlatformCeilingStore(): void {
  current = new FakePlatformRateLimitStore();
}
