import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";
import { utcWindowOf } from "@/lib/server/rate-limit/utc-window";

import { GET } from "../../../../../src/app/api/cron/prune-rate-limits/route";
import {
  ACME,
  directoryWithFallback,
} from "../../../../lib/server/organization/directory-for-tests";
import { currentPlatformCeilingStore } from "../../../../support/platform-ceiling-store";
import { useOrganizationDirectory } from "../../../../support/request-world";
import {
  HOUR_MS,
  PERSONAL_VALUES,
  plantSignUpRow,
  plantedIds,
} from "../../../../support/signup-rows";
import { currentSignUpWorld } from "../../../../support/signup-store";

vi.mock("@lemnaria/persistence", async (importOriginal) =>
  (
    await import("../../../../support/fake-job-rate-limit-stores")
  ).withFakeJobRateLimitStores(
    await importOriginal<typeof import("@lemnaria/persistence")>(),
  ),
);

// The setup's mock of the wiring module, with its getter made spy-able for the test that makes it throw.
const wiring = vi.hoisted(() => ({ getSignUpServices: vi.fn() }));
vi.mock("@/lib/server/signup/signup-services", () => ({
  getSignUpServices: wiring.getSignUpServices,
}));

/**
 * W4b-S4 through the route: after the platform's counter the night prunes the sign-up table, and its failure is a `503`
 * with `SIGNUP_PRUNE_FAILED` and one `[signup]` line, the counters still pruned. The sign-up table is the setup's fake
 * (fresh for each test) and the platform counter the setup's fake.
 */
const CRON_SECRET = "cron-secret-for-tests-5513";
const NOW = new Date("2026-10-09T03:30:00.000Z");
const COUNTERS_CODE = "RATE_LIMIT_PRUNE_FAILED";
const SIGNUP_CODE = "SIGNUP_PRUNE_FAILED";
const ERROR_TEXT_MARKER = "ERROR-TEXT-MARKER-6612";

function nightRequest(): NextRequest {
  return new NextRequest(
    "https://deployment.example/api/cron/prune-rate-limits",
    { headers: { authorization: `Bearer ${CRON_SECRET}` } },
  );
}

function spiesOnTheConsole() {
  return {
    info: vi.spyOn(console, "info").mockImplementation(() => undefined),
    error: vi.spyOn(console, "error").mockImplementation(() => undefined),
  };
}

function plantExpiredSignUp(id: string): void {
  plantSignUpRow(currentSignUpWorld().database, id, {
    expiresAtMs: NOW.getTime() - HOUR_MS,
    consumedAtMs: null,
  });
}

async function plantCounterEndedHoursAgo(hoursAgo: number) {
  const window = utcWindowOf(new Date(NOW.getTime() - hoursAgo * HOUR_MS), 60);
  await getRateLimitStore(ACME.id).recordHits([
    { key: "a".repeat(64), window },
  ] as never);
}

beforeEach(() => {
  useOrganizationDirectory(directoryWithFallback());
  wiring.getSignUpServices.mockImplementation(() => ({
    signUps: currentSignUpWorld().store,
  }));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  wiring.getSignUpServices.mockReset();
});

async function bodyOf(response: Response) {
  return (await response.json()) as {
    status: string;
    errorCode?: string;
    removedAtLeast: number;
    platform: { status: string };
    signUps: { status: string; removedAtLeast: number; errorCode?: string };
    organizations: { status: string }[];
  };
}

describe("GET /api/cron/prune-rate-limits: the sign-up step", () => {
  it("removes an expired row and keeps a live one, answers 200 with the count in `signUps`, and leaves the counters' total alone", async () => {
    spiesOnTheConsole();
    const { database } = currentSignUpWorld();
    plantExpiredSignUp("expired");
    plantSignUpRow(database, "live", {
      expiresAtMs: NOW.getTime() + HOUR_MS,
      consumedAtMs: null,
    });

    const response = await GET(nightRequest());

    expect(response.status).toBe(200);
    const body = await bodyOf(response);
    expect(body.status).toBe("ok");
    expect(body.signUps).toEqual({ status: "pruned", removedAtLeast: 1 });
    expect(body.removedAtLeast).toBe(0);
    expect(body).not.toHaveProperty("errorCode");
    expect(plantedIds(database)).toEqual(["live"]);
  });

  it("answers 503 SIGNUP_PRUNE_FAILED with one [signup] line when only the sign-up step fails, the counters still pruned", async () => {
    const console_ = spiesOnTheConsole();
    vi.spyOn(currentSignUpWorld().store, "pruneExpired").mockRejectedValue(
      new Error(ERROR_TEXT_MARKER),
    );
    await plantCounterEndedHoursAgo(40);

    const response = await GET(nightRequest());

    expect(response.status).toBe(503);
    const body = await bodyOf(response);
    expect(body.status).toBe("failed");
    expect(body.errorCode).toBe(SIGNUP_CODE);
    expect(body.signUps).toEqual({
      status: "failed",
      removedAtLeast: 0,
      errorCode: SIGNUP_CODE,
    });
    expect(body.platform.status).toBe("pruned");
    expect(body.removedAtLeast).toBe(1);
    expect(body.organizations.every(({ status }) => status === "pruned")).toBe(
      true,
    );
    expect(console_.error.mock.calls).toEqual([
      ["[signup]", { event: "signup-prune-failed", removedAtLeast: 0 }],
    ]);
  });

  it("answers 503 for a store that cannot be made, as the step's own failure, the counters still pruned", async () => {
    const console_ = spiesOnTheConsole();
    wiring.getSignUpServices.mockImplementation(() => {
      throw new Error(ERROR_TEXT_MARKER);
    });
    await plantCounterEndedHoursAgo(40);

    const response = await GET(nightRequest());

    expect(response.status).toBe(503);
    const body = await bodyOf(response);
    expect(body.errorCode).toBe(SIGNUP_CODE);
    expect(body.removedAtLeast).toBe(1);
    expect(console_.error.mock.calls).toEqual([
      ["[signup]", { event: "signup-prune-failed", removedAtLeast: 0 }],
    ]);
  });

  it("keeps the counters' own code at the top and still names the sign-up failure in `signUps` when both fail", async () => {
    const console_ = spiesOnTheConsole();
    vi.spyOn(currentPlatformCeilingStore(), "pruneExpired").mockRejectedValue(
      new Error(ERROR_TEXT_MARKER),
    );
    vi.spyOn(currentSignUpWorld().store, "pruneExpired").mockRejectedValue(
      new Error(ERROR_TEXT_MARKER),
    );

    const response = await GET(nightRequest());

    expect(response.status).toBe(503);
    const body = await bodyOf(response);
    expect(body.errorCode).toBe(COUNTERS_CODE);
    expect(body.platform.status).toBe("failed");
    expect(body.signUps.errorCode).toBe(SIGNUP_CODE);
    expect(JSON.stringify(body)).toContain(COUNTERS_CODE);
    expect(JSON.stringify(body)).toContain(SIGNUP_CODE);
    expect(
      console_.error.mock.calls.map(([label]) => String(label)).sort(),
    ).toEqual(["[rate-limit]", "[signup]"]);
  });

  it("answers the counters' failure exactly as before when only they fail: the code at the top, a sign-up result with no code", async () => {
    spiesOnTheConsole();
    vi.spyOn(currentPlatformCeilingStore(), "pruneExpired").mockRejectedValue(
      new Error("down"),
    );
    plantExpiredSignUp("expired");

    const response = await GET(nightRequest());

    expect(response.status).toBe(503);
    const body = await bodyOf(response);
    expect(body.errorCode).toBe(COUNTERS_CODE);
    expect(body.signUps).toEqual({ status: "pruned", removedAtLeast: 1 });
  });

  it("still prunes the sign-up table when the directory cannot list organizations, and answers 503 for the counters", async () => {
    spiesOnTheConsole();
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(new Error("not asked")),
      listOrganizations: () => Promise.reject(new Error("the directory")),
    });
    plantExpiredSignUp("expired");

    const response = await GET(nightRequest());

    expect(response.status).toBe(503);
    const body = await bodyOf(response);
    expect(body.errorCode).toBe(COUNTERS_CODE);
    expect(body.signUps).toEqual({ status: "pruned", removedAtLeast: 1 });
  });

  it("answers 503 and does not throw when the log transport throws", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("the transport is closed");
    });
    vi.spyOn(currentSignUpWorld().store, "pruneExpired").mockRejectedValue(
      new Error("down"),
    );

    const response = await GET(nightRequest());

    expect(response.status).toBe(503);
    expect((await bodyOf(response)).errorCode).toBe(SIGNUP_CODE);
  });

  it("reaches nothing of the sign-up table for a caller that is not the cron", async () => {
    const prune = vi.spyOn(currentSignUpWorld().store, "pruneExpired");
    plantExpiredSignUp("expired");

    const response = await GET(
      new NextRequest("https://deployment.example/api/cron/prune-rate-limits"),
    );

    expect(response.status).toBe(401);
    expect(prune).not.toHaveBeenCalled();
    expect(wiring.getSignUpServices).not.toHaveBeenCalled();
    expect(plantedIds(currentSignUpWorld().database)).toEqual(["expired"]);
  });

  it("puts no personal value of a row, and no error text, in the body or in a line, on success and on failure", async () => {
    const console_ = spiesOnTheConsole();
    plantExpiredSignUp("one");
    const success = await GET(nightRequest());
    plantExpiredSignUp("two");
    vi.spyOn(currentSignUpWorld().store, "pruneExpired").mockRejectedValue(
      new Error(
        `${PERSONAL_VALUES.email} ${PERSONAL_VALUES.slug} ${PERSONAL_VALUES.displayName} ${ERROR_TEXT_MARKER}`,
      ),
    );
    const failure = await GET(nightRequest());

    const everything = JSON.stringify([
      await success.json(),
      await failure.json(),
      console_.error.mock.calls,
      console_.info.mock.calls,
    ]);
    expect(everything).not.toMatch(/marker/i);
    expect(everything).not.toContain("4471");
    expect(everything).not.toContain("personal");
  });
});
