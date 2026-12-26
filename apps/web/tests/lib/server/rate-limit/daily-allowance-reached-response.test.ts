import { describe, expect, it } from "vitest";

import { dailyAllowanceReachedResponse } from "@/lib/server/rate-limit/rate-limited-response";

const SECONDS_PER_UTC_DAY = 86_400;

describe("dailyAllowanceReachedResponse", () => {
  it.each([1, 43_200, SECONDS_PER_UTC_DAY])(
    "answers 429 with the code, no store and a Retry-After of %i seconds",
    async (seconds) => {
      const answer = dailyAllowanceReachedResponse(seconds);

      expect(answer.status).toBe(429);
      expect(answer.headers.get("retry-after")).toBe(String(seconds));
      expect(answer.headers.get("cache-control")).toBe("no-store");
      const body = (await answer.json()) as { code: string };
      expect(Object.keys(body)).toEqual(["error", "code"]);
      expect(body.code).toBe("DAILY_ALLOWANCE_REACHED");
    },
  );

  it.each([
    ["nought", 0],
    ["a negative wait", -1],
    ["a fraction", 1.5],
    ["more than a UTC day", SECONDS_PER_UTC_DAY + 1],
    ["not a number", Number.NaN],
  ])(
    "throws for a wait of %s, which is no wait this limit can tell",
    (_label, seconds) => {
      expect(() => dailyAllowanceReachedResponse(seconds)).toThrow(RangeError);
    },
  );
});
