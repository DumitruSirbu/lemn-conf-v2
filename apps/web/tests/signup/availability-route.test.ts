import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as unmatched from "@/app/api/[...unmatched]/route";
import * as route from "@/app/api/signup/availability/route";
import { AVAILABILITY_QUESTION_DEADLINE_MS } from "@/lib/server/organization/signup-availability";
import { SIGNUP_AVAILABILITY_BY_BLOCK_CEILING } from "@/lib/server/rate-limit/limit-policy";

import { currentPlatformCeilingStore } from "../support/platform-ceiling-store";
import { currentSignUpWorld } from "../support/signup-store";
import {
  availabilityPost,
  SIGNUP_HOST,
  spyOnEveryStore,
  stubSignUpSurfaceOn,
  TENANT_HOST,
} from "../support/signup-surface-world";
import {
  PERSONAL_VALUES,
  plantSignUpRow,
  HOUR_MS,
} from "../support/signup-rows";

/**
 * M23 W5-S3, the availability route (plan section 5, row availability): the surface first, then the cross-site check,
 * the media type and the body's bound, then the platform ceiling, then the judgement; every answer a code, no text; off,
 * or on any other host, exactly what `api/[...unmatched]` answers.
 */

const RETRY_AFTER_HEADER = "retry-after";
const FIGURE = SIGNUP_AVAILABILITY_BY_BLOCK_CEILING.figure;
const NO_STORE = "private, no-store";

async function answered(request: NextRequest): Promise<{
  status: number;
  body: unknown;
  response: Response;
}> {
  const response = await route.POST(request);
  const text = await response.clone().text();
  return {
    status: response.status,
    body: text === "" ? undefined : (JSON.parse(text) as unknown),
    response,
  };
}

beforeEach(() => {
  stubSignUpSurfaceOn();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("on the sign-up host with the surface on", () => {
  it.each([
    ["a name nobody has", "freshname", "available"],
    ["a name that breaks the shape", "A", "invalid"],
    ["a reserved word", "admin", "reserved"],
    ["the sign-up host's own name", "signup", "reserved"],
  ])("answers %s with its code and nothing else", async (_name, name, code) => {
    const { status, body, response } = await answered(availabilityPost(name));

    expect(status).toBe(200);
    expect(body).toEqual({ status: code });
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
  });

  it("answers taken for the slug of an organization, whatever its status", async () => {
    currentSignUpWorld().liveNames.slugs.add("acme");

    expect((await answered(availabilityPost("acme"))).body).toEqual({
      status: "taken",
    });
  });

  it("answers taken for a name that is already a mapped host", async () => {
    currentSignUpWorld().liveNames.hosts.add(`acme.tenants.example`);

    expect((await answered(availabilityPost("acme"))).body).toEqual({
      status: "taken",
    });
  });

  it("answers taken for the name of a live sign-up, and available for that of an expired one", async () => {
    const { database } = currentSignUpWorld();
    plantSignUpRow(database, "live1", {
      expiresAtMs: Date.now() + HOUR_MS,
      consumedAtMs: null,
    });
    plantSignUpRow(database, "gone1", {
      expiresAtMs: Date.now() - HOUR_MS,
      consumedAtMs: null,
    });

    const live = await answered(
      availabilityPost(`${PERSONAL_VALUES.slug}-live1`),
    );
    const expired = await answered(
      availabilityPost(`${PERSONAL_VALUES.slug}-gone1`),
    );

    expect(live.body).toEqual({ status: "taken" });
    expect(expired.body).toEqual({ status: "available" });
  });

  it("answers a body with no subdomain, or one that is not text, as an invalid name and asks nothing", async () => {
    const spies = spyOnEveryStore();

    const missing = await answered(availabilityPost(undefined));
    const number = await answered(availabilityPost(7));

    expect(missing.body).toEqual({ status: "invalid" });
    expect(number.body).toEqual({ status: "invalid" });
    expect(spies.signUpRows).not.toHaveBeenCalled();
    expect(spies.directory).not.toHaveBeenCalled();
  });

  it("answers a body that is not a JSON object as an invalid request, after the ceiling has counted it", async () => {
    const spies = spyOnEveryStore();

    const { status, body } = await answered(
      availabilityPost(undefined, { body: "[1]" }),
    );

    expect(status).toBe(400);
    expect(body).toEqual({ status: "invalid-request" });
    expect(spies.counter).toHaveBeenCalledTimes(1);
    expect(spies.signUpRows).not.toHaveBeenCalled();
  });

  it("carries no sentence in any answer: every body is one status word of lower-case letters and hyphens", async () => {
    currentSignUpWorld().liveNames.slugs.add("acme");
    const requests = [
      availabilityPost("freshname"),
      availabilityPost("acme"),
      availabilityPost("A"),
      availabilityPost("admin"),
      availabilityPost("x", { headers: { "sec-fetch-site": "cross-site" } }),
      availabilityPost("x", { headers: { "content-type": "text/plain" } }),
      availabilityPost("x", { body: "x".repeat(9 * 1024) }),
      availabilityPost("x", { body: "not json" }),
    ];

    for (const request of requests) {
      const { body } = await answered(request);

      expect(Object.keys(body as object)).toEqual(["status"]);
      expect((body as { status: string }).status).toMatch(/^[a-z]+(-[a-z]+)*$/);
    }
  });
});

describe("what comes first", () => {
  it("refuses a request from another site with 403, before any body is read or anything counted", async () => {
    const spies = spyOnEveryStore();

    const { status, body, response } = await answered(
      availabilityPost("freshname", {
        headers: { "sec-fetch-site": "cross-site" },
      }),
    );

    expect(status).toBe(403);
    expect(body).toEqual({ status: "cross-site" });
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
    expect(spies.totalCalls()).toBe(0);
  });

  it("refuses a body that is not JSON with 415, counting nothing", async () => {
    const spies = spyOnEveryStore();

    const { status, body } = await answered(
      availabilityPost("freshname", {
        headers: { "content-type": "text/plain" },
      }),
    );

    expect(status).toBe(415);
    expect(body).toEqual({ status: "unsupported-media-type" });
    expect(spies.totalCalls()).toBe(0);
  });

  it("refuses a body past its bound with 413, counting nothing", async () => {
    const spies = spyOnEveryStore();

    const { status, body } = await answered(
      availabilityPost(undefined, {
        body: `{"subdomain":"${"a".repeat(8192)}"}`,
      }),
    );

    expect(status).toBe(413);
    expect(body).toEqual({ status: "body-too-large" });
    expect(spies.totalCalls()).toBe(0);
  });

  it("counts the request before it judges it, and asks no store or directory when the ceiling refuses", async () => {
    const spies = spyOnEveryStore();
    for (let hit = 0; hit < FIGURE; hit += 1) {
      expect((await answered(availabilityPost("freshname"))).status).toBe(200);
    }
    spies.signUpRows.mockClear();
    spies.directory.mockClear();

    const { status, body, response } = await answered(
      availabilityPost("freshname"),
    );

    expect(status).toBe(429);
    expect(body).toEqual({ status: "rate-limited" });
    expect(Number(response.headers.get(RETRY_AFTER_HEADER))).toBeGreaterThan(0);
    expect(spies.signUpRows).not.toHaveBeenCalled();
    expect(spies.directory).not.toHaveBeenCalled();
  });
});

describe("when the ceiling cannot be judged", () => {
  async function expectUnavailable(request: NextRequest): Promise<void> {
    const spies = spyOnEveryStore();
    spies.counter.mockClear();

    const { status, body } = await answered(request);

    expect(status).toBe(503);
    expect(body).toEqual({ status: "unavailable" });
    expect(spies.signUpRows).not.toHaveBeenCalled();
    expect(spies.directory).not.toHaveBeenCalled();
  }

  it("answers 503 and never available when the counter's store is unreachable", async () => {
    const spies = spyOnEveryStore();
    spies.counter.mockRejectedValue(new Error("postgres://user:SECRET@host"));

    const { status, body } = await answered(availabilityPost("freshname"));

    expect(status).toBe(503);
    expect(body).toEqual({ status: "unavailable" });
    expect(JSON.stringify(body)).not.toContain("SECRET");
    expect(spies.signUpRows).not.toHaveBeenCalled();
    expect(spies.directory).not.toHaveBeenCalled();
  });

  it("answers 503 when the counter never answers, once its deadline has passed", async () => {
    vi.useFakeTimers();
    const spies = spyOnEveryStore();
    spies.counter.mockReturnValue(new Promise<never>(() => undefined));

    const pending = answered(availabilityPost("freshname"));
    await vi.advanceTimersByTimeAsync(10_000);

    expect((await pending).status).toBe(503);
    expect(spies.signUpRows).not.toHaveBeenCalled();
  });

  it("answers 503 when the digest key is missing", async () => {
    vi.stubEnv("DIGEST_SECRET", undefined);

    await expectUnavailable(availabilityPost("freshname"));
  });

  it("answers 503 when the network source is misconfigured", async () => {
    vi.stubEnv("CLIENT_NETWORK_SOURCE", "forwarded");

    await expectUnavailable(availabilityPost("freshname"));
  });

  it("answers 503 when the e2e flag is set beside a network source, which chooses no ceiling", async () => {
    vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
    vi.stubEnv("LEMNARIA_E2E_RATE_LIMIT_POLICY", "1");

    await expectUnavailable(availabilityPost("freshname"));
  });
});

describe("when the directory or the store cannot answer", () => {
  it("answers 503 unanswerable when the live directory rejects, and never available", async () => {
    const { liveNames } = currentSignUpWorld();
    vi.spyOn(liveNames, "holdsSlugOrHost").mockRejectedValue(
      new Error("postgres://user:SECRET@host"),
    );

    const { status, body } = await answered(availabilityPost("freshname"));

    expect(status).toBe(503);
    expect(body).toEqual({ status: "unanswerable" });
  });

  it("answers 503 unanswerable when the live directory cannot even be made", async () => {
    Object.defineProperty(currentSignUpWorld(), "liveNames", {
      get(): never {
        throw new Error("the live directory cannot be made");
      },
    });

    const { status, body } = await answered(availabilityPost("freshname"));

    expect(status).toBe(503);
    expect(body).toEqual({ status: "unanswerable" });
  });

  it("answers 503 unanswerable when the live directory never answers, after its deadline", async () => {
    vi.useFakeTimers();
    vi.spyOn(currentSignUpWorld().liveNames, "holdsSlugOrHost").mockReturnValue(
      new Promise<never>(() => undefined),
    );

    const pending = answered(availabilityPost("freshname"));
    await vi.advanceTimersByTimeAsync(AVAILABILITY_QUESTION_DEADLINE_MS * 3);

    const { status, body } = await pending;
    expect(status).toBe(503);
    expect(body).toEqual({ status: "unanswerable" });
  });

  it("answers taken, not unanswerable, when the store says the name is held and the directory is down", async () => {
    plantSignUpRow(currentSignUpWorld().database, "live1", {
      expiresAtMs: Date.now() + HOUR_MS,
      consumedAtMs: null,
    });
    vi.spyOn(
      currentSignUpWorld().liveNames,
      "holdsSlugOrHost",
    ).mockRejectedValue(new Error("down"));

    const { status, body } = await answered(
      availabilityPost(`${PERSONAL_VALUES.slug}-live1`),
    );

    expect(status).toBe(200);
    expect(body).toEqual({ status: "taken" });
  });
});

describe("off, or on a host that is not the sign-up host", () => {
  async function expectUnmatchedAnswer(request: NextRequest): Promise<void> {
    const expected = unmatched.POST();

    const answer = await route.POST(request);

    expect(answer.status).toBe(expected.status);
    expect(await answer.text()).toBe(await expected.text());
    expect([...answer.headers]).toEqual([...expected.headers]);
  }

  it("answers a tenant's host exactly as api/[...unmatched] does, and asks nothing of any store", async () => {
    const spies = spyOnEveryStore();

    await expectUnmatchedAnswer(
      availabilityPost("freshname", { host: TENANT_HOST }),
    );

    expect(spies.totalCalls()).toBe(0);
  });

  it("answers the sign-up host's name in another letter case as the sign-up host", async () => {
    const { status } = await answered(
      availabilityPost("freshname", { host: SIGNUP_HOST.toUpperCase() }),
    );

    expect(status).toBe(200);
  });

  it("answers a request with no host header exactly as api/[...unmatched] does", async () => {
    const request = new NextRequest(
      `https://${SIGNUP_HOST}/api/signup/availability`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      },
    );
    const spies = spyOnEveryStore();

    await expectUnmatchedAnswer(request);

    expect(spies.totalCalls()).toBe(0);
  });

  it("answers the sign-up host exactly as api/[...unmatched] does when the host source is not set, and reads the body of no request", async () => {
    vi.stubEnv("TRUSTED_HOST_SOURCE", undefined);
    const spies = spyOnEveryStore();
    const request = availabilityPost("freshname");

    await expectUnmatchedAnswer(request);

    expect(request.bodyUsed).toBe(false);
    expect(spies.totalCalls()).toBe(0);
  });

  it("is unreachable for a request from another site on a tenant's host: the cross-site answer is the sign-up host's alone", async () => {
    await expectUnmatchedAnswer(
      availabilityPost("freshname", {
        host: TENANT_HOST,
        headers: { "sec-fetch-site": "cross-site" },
      }),
    );
  });
});

describe("every method but POST", () => {
  it.each(["DELETE", "GET", "OPTIONS", "PATCH", "PUT"] as const)(
    "%s is api/[...unmatched]'s own handler, so naming this route changes no answer on any host",
    async (method) => {
      expect(route[method]).toBe(unmatched[method]);

      const answer = route[method]();

      expect(answer.status).toBe(404);
      expect(answer.headers.get("cache-control")).toBe("no-store");
      expect(await answer.text()).toBe("");
    },
  );

  it("exports no other handler, so Next has no method of its own to answer 405 for", () => {
    const handlers = Object.keys(route)
      .filter((name) => /^[A-Z]+$/.test(name))
      .sort();

    expect(handlers).toEqual([
      "DELETE",
      "GET",
      "OPTIONS",
      "PATCH",
      "POST",
      "PUT",
    ]);
  });
});

describe("the platform's counter", () => {
  it("counts one hit for each judged request in the platform's own bucket, and none for the one it refuses before the body", async () => {
    const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

    await answered(availabilityPost("freshname"));
    await answered(
      availabilityPost("freshname", {
        headers: { "sec-fetch-site": "cross-site" },
      }),
    );

    expect(counter).toHaveBeenCalledTimes(1);
  });
});
