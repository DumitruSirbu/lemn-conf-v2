import { describe, expect, it } from "vitest";

import { getPlatformRateLimitStore } from "@/lib/server/rate-limit/platform-rate-limit-store-instance";

import { currentPlatformCeilingStore } from "../../../support/platform-ceiling-store";

const HOUR_MS = 3_600_000;
const BUCKET = {
  key: "a".repeat(64),
  window: {
    startsAt: new Date(Date.UTC(2026, 6, 15, 12)),
    endsAt: new Date(Date.UTC(2026, 6, 15, 12) + HOUR_MS),
  },
};

describe("the platform counter every test is given (platform-ceiling.setup.ts)", () => {
  it("is the fake, answered through the instance getter", () => {
    expect(getPlatformRateLimitStore()).toBe(currentPlatformCeilingStore());
  });

  it.each(["first", "second", "third"])(
    "starts the %s test with nothing counted, whatever an earlier test counted",
    async () => {
      const store = getPlatformRateLimitStore();

      expect(await store.recordHits([BUCKET])).toEqual([1]);
      expect(await store.recordHits([BUCKET])).toEqual([2]);
    },
  );
});
