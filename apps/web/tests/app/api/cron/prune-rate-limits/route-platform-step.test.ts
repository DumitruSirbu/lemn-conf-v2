import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";
import { utcWindowOf } from "@/lib/server/rate-limit/utc-window";

import { GET } from "../../../../../src/app/api/cron/prune-rate-limits/route";
import {
  ACME,
  directoryWithFallback,
  LEMNARIA,
} from "../../../../lib/server/organization/directory-for-tests";
import { currentPlatformCeilingStore } from "../../../../support/platform-ceiling-store";
import { useOrganizationDirectory } from "../../../../support/request-world";

vi.mock("@lemnaria/persistence", async (importOriginal) =>
  (
    await import("../../../../support/fake-job-rate-limit-stores")
  ).withFakeJobRateLimitStores(
    await importOriginal<typeof import("@lemnaria/persistence")>(),
  ),
);

/**
 * W3-5 through the route: after the organizations, the night prunes the platform's own counter, and its failure is a
 * `503` with the code the organizations' failures answer, one line, and the organizations still pruned. The platform
 * counter is the setup's fake, fresh for each test.
 */
const CRON_SECRET = "cron-secret-for-tests-5513";
const NOW = new Date("2026-10-09T03:30:00.000Z");
const HOUR_MS = 3_600_000;

let keyCounter = 0;
function newKey(): string {
  keyCounter += 1;
  return keyCounter.toString(16).padStart(64, "0");
}

async function plantEndedHoursAgo(
  store: { recordHits: (buckets: never) => Promise<readonly number[]> },
  hoursAgo: number,
): Promise<void> {
  const window = utcWindowOf(new Date(NOW.getTime() - hoursAgo * HOUR_MS), 60);
  await store.recordHits([{ key: newKey(), window }] as never);
}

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

beforeEach(() => {
  useOrganizationDirectory(directoryWithFallback());
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/cron/prune-rate-limits: the platform step", () => {
  it("removes the platform's expired rows and keeps its unexpired ones, and answers its result beside the organizations'", async () => {
    spiesOnTheConsole();
    const platform = currentPlatformCeilingStore();
    await plantEndedHoursAgo(platform, 40);
    await plantEndedHoursAgo(platform, 3);
    await plantEndedHoursAgo(platform, 0.5);

    const response = await GET(nightRequest());

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      removedAtLeast: number;
      platform: unknown;
    };
    expect(body.platform).toEqual({ status: "pruned", removedAtLeast: 2 });
    expect(body.removedAtLeast).toBe(2);
    const live = utcWindowOf(new Date(NOW.getTime() - 0.5 * HOUR_MS), 60);
    expect((await platform.totalsOfWindow(live, 0)).buckets).toBe(1);
    const old = utcWindowOf(new Date(NOW.getTime() - 40 * HOUR_MS), 60);
    expect((await platform.totalsOfWindow(old, 0)).buckets).toBe(0);
  });

  it("answers the platform member on a night on which the platform step removed nothing, so its absence never reads as not wired", async () => {
    spiesOnTheConsole();

    const response = await GET(nightRequest());

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual([
      "organizations",
      "platform",
      "removedAtLeast",
      "signUps",
      "status",
    ]);
    expect(body.platform).toEqual({ status: "pruned", removedAtLeast: 0 });
  });

  it("removes a row of an organization and a row of the platform, both expired, each by its own step", async () => {
    spiesOnTheConsole();
    const platform = currentPlatformCeilingStore();
    const own = getRateLimitStore(LEMNARIA.id);
    await plantEndedHoursAgo(platform, 40);
    await plantEndedHoursAgo(own, 40);
    const prunedByOrganization = vi.spyOn(own, "pruneExpired");
    const prunedByPlatform = vi.spyOn(platform, "pruneExpired");

    const response = await GET(nightRequest());

    const body = (await response.json()) as {
      removedAtLeast: number;
      organizations: { organizationId: number; removedAtLeast: number }[];
      platform: { removedAtLeast: number };
    };
    expect(body.platform.removedAtLeast).toBe(1);
    expect(
      body.organizations.find(
        ({ organizationId }) => organizationId === LEMNARIA.id,
      )?.removedAtLeast,
    ).toBe(1);
    expect(body.removedAtLeast).toBe(2);
    expect(prunedByOrganization).toHaveBeenCalled();
    expect(prunedByPlatform).toHaveBeenCalled();
  });

  it("answers 503 with the organizations' code and one line when the platform step fails, the organizations still pruned", async () => {
    const console_ = spiesOnTheConsole();
    vi.spyOn(currentPlatformCeilingStore(), "pruneExpired").mockRejectedValue(
      new Error("PLATFORM-MARKER-8801"),
    );
    await plantEndedHoursAgo(getRateLimitStore(ACME.id), 40);

    const response = await GET(nightRequest());

    expect(response.status).toBe(503);
    const body = (await response.json()) as {
      status: string;
      errorCode: string;
      platform: unknown;
      organizations: { status: string }[];
    };
    expect(body.status).toBe("failed");
    expect(body.errorCode).toBe("RATE_LIMIT_PRUNE_FAILED");
    expect(body.platform).toEqual({ status: "failed", removedAtLeast: 0 });
    expect(body.organizations.every(({ status }) => status === "pruned")).toBe(
      true,
    );
    const old = utcWindowOf(new Date(NOW.getTime() - 40 * HOUR_MS), 60);
    expect(
      (await getRateLimitStore(ACME.id).totalsOfWindow(old, 0)).buckets,
    ).toBe(0);
    expect(console_.error.mock.calls).toEqual([
      [
        "[rate-limit]",
        {
          event: "platform-rate-limit-prune-failed",
          step: 1,
          stepCount: 25,
          removedAtLeast: 0,
        },
      ],
    ]);
    expect(JSON.stringify(console_.error.mock.calls)).not.toContain("MARKER");
  });

  it("still prunes the platform when an organization's step fails, answering 503 for the organization", async () => {
    spiesOnTheConsole();
    const platform = currentPlatformCeilingStore();
    await plantEndedHoursAgo(platform, 40);
    vi.spyOn(getRateLimitStore(ACME.id), "pruneExpired").mockRejectedValue(
      new Error("the store is down"),
    );

    const response = await GET(nightRequest());

    expect(response.status).toBe(503);
    const body = (await response.json()) as { platform: unknown };
    expect(body.platform).toEqual({ status: "pruned", removedAtLeast: 1 });
  });

  it("asks nothing of the platform's counter for a caller that is not the cron", async () => {
    const prune = vi.spyOn(currentPlatformCeilingStore(), "pruneExpired");

    const response = await GET(
      new NextRequest("https://deployment.example/api/cron/prune-rate-limits"),
    );

    expect(response.status).toBe(401);
    expect(prune).not.toHaveBeenCalled();
  });
});
