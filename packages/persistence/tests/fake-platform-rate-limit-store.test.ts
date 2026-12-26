import { describe, expect, it } from "vitest";

import { FakePlatformRateLimitStore } from "../src/fake-platform-rate-limit-store.js";
import { RateLimitWindowConflictError } from "../src/rate-limit-store.js";
import { markersFoundOn } from "./support/leaked-connection-markers.js";
import {
  describeSingleStoreRateLimitContract,
  hourWindowContaining,
} from "./support/rate-limit-store-contract.js";

let keyCounter = 0;
function newKey(): string {
  keyCounter += 1;
  return keyCounter.toString(16).padStart(64, "0");
}

const HOUR_MS = 3_600_000;
const FIRST_HOUR = hourWindowContaining(Date.UTC(2001, 0, 1));

describe("FakePlatformRateLimitStore", () => {
  const sharedByEveryCreator = new FakePlatformRateLimitStore();

  describeSingleStoreRateLimitContract({
    createStore: () => sharedByEveryCreator,
    newKey,
  });

  describe("beyond the contract the Neon store can only meet at least", () => {
    it("holds no organization: a store is the whole platform's counter and nothing is stamped on a count", async () => {
      const store = new FakePlatformRateLimitStore();

      await store.recordHits([{ key: newKey(), window: FIRST_HOUR }]);

      expect(Reflect.ownKeys(store)).not.toContain("organizationId");
      const [windowsByIdentity] = Object.values(store) as [
        ReadonlyMap<string, unknown>,
      ];
      expect([...windowsByIdentity.values()]).toEqual([
        {
          startsAtMs: FIRST_HOUR.startsAt.getTime(),
          endsAtMs: FIRST_HOUR.endsAt.getTime(),
          hits: 1,
        },
      ]);
    });

    it("counts one bucket for every caller of the one store, since there is no organization to keep them apart", async () => {
      const store = new FakePlatformRateLimitStore();
      const key = newKey();

      const counts = [
        ...(await store.recordHits([{ key, window: FIRST_HOUR }])),
        ...(await store.recordHits([{ key, window: FIRST_HOUR }])),
      ];

      expect(counts).toEqual([1, 2]);
    });

    it("refuses a second end naming no key and no instant, and counts no bucket of the request", async () => {
      const store = new FakePlatformRateLimitStore();
      const stored = { key: newKey(), window: FIRST_HOUR };
      const bystander = { key: newKey(), window: FIRST_HOUR };
      await store.recordHits([stored]);
      const longer = {
        startsAt: FIRST_HOUR.startsAt,
        endsAt: new Date(FIRST_HOUR.endsAt.getTime() + HOUR_MS),
      };

      const refusal = await store
        .recordHits([bystander, { key: stored.key, window: longer }])
        .catch((error: unknown) => error);

      expect(refusal).toBeInstanceOf(RateLimitWindowConflictError);
      expect(
        markersFoundOn(refusal, [stored.key, bystander.key, "2001"]),
      ).toEqual([]);
      expect(await store.recordHits([bystander, stored])).toEqual([1, 2]);
    });

    it("prunes exactly the expired windows and reports how many", async () => {
      const store = new FakePlatformRateLimitStore();
      const next = hourWindowContaining(FIRST_HOUR.endsAt.getTime());
      await store.recordHits([
        { key: newKey(), window: FIRST_HOUR },
        { key: newKey(), window: FIRST_HOUR },
        { key: newKey(), window: next },
      ]);

      const removed = await store.pruneExpired(FIRST_HOUR.endsAt);
      const removedAgain = await store.pruneExpired(FIRST_HOUR.endsAt);

      expect([removed, removedAgain]).toEqual([2, 0]);
    });
  });
});
