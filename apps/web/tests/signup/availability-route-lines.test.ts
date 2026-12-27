import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SIGNUP_AVAILABILITY_BY_BLOCK_CEILING } from "@/lib/server/rate-limit/limit-policy";

import { currentPlatformCeilingStore } from "../support/platform-ceiling-store";
import { currentSignUpWorld } from "../support/signup-store";
import {
  availabilityPost,
  stubSignUpSurfaceOn,
} from "../support/signup-surface-world";

/**
 * M23 W5-S3, what an operator hears of the availability route: every `503` of it is one line under `[signup]`, once for
 * the process and for each cause or question, and a refusal past the ceiling is none. The route and the writer are
 * loaded fresh for each test, so the "once" is the one of a new process; the support modules are not, so the fakes
 * they hold are the ones the setup puts behind the services.
 */

type RouteModule = typeof import("@/app/api/signup/availability/route");
type CeilingModule = typeof import("@/lib/server/signup/signup-ceiling");

let route: RouteModule;
let ceiling: CeilingModule;
let written: ReturnType<typeof vi.spyOn>;

const SECRET = "SECRET-7731";

function signUpLines(): unknown[] {
  return written.mock.calls
    .filter(([label]) => label === "[signup]")
    .map(([, fields]) => fields);
}

beforeEach(async () => {
  stubSignUpSurfaceOn();
  written = vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.resetModules();
  route = await import("@/app/api/signup/availability/route");
  ceiling = await import("@/lib/server/signup/signup-ceiling");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a ceiling that cannot be judged", () => {
  it("answers 503 and writes one line with the purpose and the cause, each time the cause is new", async () => {
    vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockRejectedValue(
      new Error(`postgres://user:${SECRET}@host`),
    );

    for (let request = 0; request < 4; request += 1) {
      expect((await route.POST(availabilityPost("freshname"))).status).toBe(
        503,
      );
    }
    vi.stubEnv("DIGEST_SECRET", undefined);
    expect((await route.POST(availabilityPost("freshname"))).status).toBe(503);

    expect(signUpLines()).toEqual([
      {
        event: "signup-ceiling-unavailable",
        purpose: "signup-availability-by-block",
        cause: "store-failed",
      },
      {
        event: "signup-ceiling-unavailable",
        purpose: "signup-availability-by-block",
        cause: "digester-unusable",
      },
    ]);
    expect(JSON.stringify(written.mock.calls)).not.toContain(SECRET);
  });

  it.each([
    [
      "a misconfigured network source",
      "CLIENT_NETWORK_SOURCE",
      "forwarded",
      "source-misconfigured",
    ],
    [
      "a flag set beside a network source",
      "LEMNARIA_E2E_RATE_LIMIT_POLICY",
      "1",
      "policy-misconfigured",
    ],
  ])("writes %s as %s", async (_name, variable, value, cause) => {
    if (variable === "LEMNARIA_E2E_RATE_LIMIT_POLICY") {
      vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
    }
    vi.stubEnv(variable, value);

    expect((await route.POST(availabilityPost("freshname"))).status).toBe(503);

    expect(signUpLines()).toEqual([
      {
        event: "signup-ceiling-unavailable",
        purpose: "signup-availability-by-block",
        cause,
      },
    ]);
  });

  it("answers `unavailable`, and writes `judgement-failed`, when judging throws before it returns a promise", async () => {
    vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
    const headers = {
      get(): never {
        throw new Error(`a header that throws ${SECRET}`);
      },
    };

    const decision = await ceiling.judgeBlockCeiling(
      "signup-availability-by-block",
      headers,
    );

    expect(decision).toEqual({
      kind: "unavailable",
      cause: "judgement-failed",
    });
    expect(signUpLines()).toEqual([
      {
        event: "signup-ceiling-unavailable",
        purpose: "signup-availability-by-block",
        cause: "judgement-failed",
      },
    ]);
    expect(JSON.stringify(written.mock.calls)).not.toContain(SECRET);
  });

  it("writes nothing for a refusal past the ceiling, and nothing for a request it allows", async () => {
    for (
      let hit = 0;
      hit < SIGNUP_AVAILABILITY_BY_BLOCK_CEILING.figure;
      hit += 1
    ) {
      await route.POST(availabilityPost("freshname"));
    }

    const refused = await route.POST(availabilityPost("freshname"));

    expect(refused.status).toBe(429);
    expect(signUpLines()).toEqual([]);
  });
});

describe("an availability that cannot be answered", () => {
  it("answers 503 and writes one line naming the directory and the error's type, never its message", async () => {
    class DriverError extends Error {
      constructor() {
        super(`postgres://user:${SECRET}@host refused`);
        this.name = "NeonDbError";
      }
    }
    vi.spyOn(
      currentSignUpWorld().liveNames,
      "holdsSlugOrHost",
    ).mockRejectedValue(new DriverError());

    for (let request = 0; request < 3; request += 1) {
      expect((await route.POST(availabilityPost("freshname"))).status).toBe(
        503,
      );
    }

    expect(signUpLines()).toEqual([
      {
        event: "availability-unanswerable",
        question: "live-directory",
        errorType: "NeonDbError",
      },
    ]);
    expect(JSON.stringify(written.mock.calls)).not.toContain(SECRET);
  });

  it("writes `late` for a store that does not answer in time", async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(currentSignUpWorld().store, "isNameHeld").mockReturnValue(
        new Promise<never>(() => undefined),
      );
      const pending = route.POST(availabilityPost("freshname"));

      await vi.advanceTimersByTimeAsync(10_000);

      expect((await pending).status).toBe(503);
      expect(signUpLines()).toEqual([
        {
          event: "availability-unanswerable",
          question: "sign-up-store",
          errorType: "late",
        },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("writes nothing when the answer is taken, though the other question failed", async () => {
    currentSignUpWorld().liveNames.slugs.add("acme");
    vi.spyOn(currentSignUpWorld().store, "isNameHeld").mockRejectedValue(
      new Error("down"),
    );

    const answer = await route.POST(availabilityPost("acme"));

    expect(await answer.json()).toEqual({ status: "taken" });
    expect(signUpLines()).toEqual([]);
  });

  it("writes nothing for a name that is available, invalid or reserved", async () => {
    for (const name of ["freshname", "A", "admin"]) {
      await route.POST(availabilityPost(name));
    }

    expect(signUpLines()).toEqual([]);
  });

  it("writes nothing for a request the route does not serve", async () => {
    vi.spyOn(
      currentSignUpWorld().liveNames,
      "holdsSlugOrHost",
    ).mockRejectedValue(new Error("down"));

    await route.POST(
      availabilityPost("freshname", {
        host: "acme.tenants.example",
      }),
    );

    expect(signUpLines()).toEqual([]);
  });
});
