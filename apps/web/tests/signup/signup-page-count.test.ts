import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RateLimitDecision } from "../../src/lib/server/rate-limit/enforce-rate-limit";
import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";

/**
 * M23 W5-S4b, plan A7: the sign-up page's count answers a read past the platform ceiling with a page of the account
 * forms' own sentence, and serves any read it cannot judge or cannot tell a wait for. The judgement itself is the
 * sign-up ceiling module's (`signup-ceiling`'s own tests); here it is the stand-in's answer.
 */

const judgeBlockCeiling = vi.hoisted(() => vi.fn());

vi.mock("@/lib/server/signup/signup-ceiling", () => ({ judgeBlockCeiling }));

const { refusalOfSignUpPageRead } = await import(
  "../../src/lib/server/rate-limit/signup-page-count"
);

const HEADERS = new Headers({ "x-forwarded-for": "192.0.2.77" });

function judgementIs(decision: RateLimitDecision): void {
  judgeBlockCeiling.mockResolvedValue(decision);
}

beforeEach(() => {
  judgeBlockCeiling.mockReset();
});

describe("the sign-up page count", () => {
  it("asks the page ceiling of the request's own network", async () => {
    judgementIs({ kind: "allow" });

    await refusalOfSignUpPageRead(HEADERS, "/ro/signup");

    expect(judgeBlockCeiling).toHaveBeenCalledWith(
      "signup-page-by-block",
      HEADERS,
    );
  });

  it("serves a read the ceiling allows", async () => {
    judgementIs({ kind: "allow" });

    expect(
      await refusalOfSignUpPageRead(HEADERS, "/ro/signup"),
    ).toBeUndefined();
  });

  it("serves a read it could not judge", async () => {
    judgementIs({ kind: "unavailable", cause: "store-unavailable" } as never);

    expect(
      await refusalOfSignUpPageRead(HEADERS, "/ro/signup"),
    ).toBeUndefined();
  });

  it.each([
    ["Romanian", "/ro/signup", roMessages.accountForm],
    ["Russian", "/ru/signup", ruMessages.accountForm],
  ])(
    "refuses a read past the ceiling in %s, in the account forms' own words",
    async (_name, path, words) => {
      judgementIs({ kind: "refuse", retryAfterSeconds: 1800 });

      const refusal = await refusalOfSignUpPageRead(HEADERS, path);

      expect(refusal?.status).toBe(429);
      expect(refusal?.headers.get("retry-after")).toBe("1800");
      expect(refusal?.headers.get("cache-control")).toContain("no-store");
      const html = (await refusal?.text()) ?? "";
      expect(html).toContain(
        words.rateLimitedFallback.replace(/<\/?strong>/g, ""),
      );
      expect(html).toContain(words.retry);
      expect(html).not.toMatch(/lemnaria/i);
    },
  );

  it.each([0, -5, 1.5, 3601, Number.NaN, Number.POSITIVE_INFINITY])(
    "serves a read whose wait of %s seconds could not be told, as a read that fails open is",
    async (retryAfterSeconds) => {
      judgementIs({ kind: "refuse", retryAfterSeconds });

      expect(
        await refusalOfSignUpPageRead(HEADERS, "/ro/signup"),
      ).toBeUndefined();
    },
  );

  it.each([1, 3600])(
    "tells a wait of %s second(s), the window's own ends",
    async (retryAfterSeconds) => {
      judgementIs({ kind: "refuse", retryAfterSeconds });

      const refusal = await refusalOfSignUpPageRead(HEADERS, "/ro/signup");

      expect(refusal?.status).toBe(429);
      expect(refusal?.headers.get("retry-after")).toBe(
        String(retryAfterSeconds),
      );
    },
  );
});
