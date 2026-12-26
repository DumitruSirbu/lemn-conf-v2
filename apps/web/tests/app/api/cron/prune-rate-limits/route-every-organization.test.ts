import { EVERY } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";
import { utcWindowOf } from "@/lib/server/rate-limit/utc-window";

import { GET } from "../../../../../src/app/api/cron/prune-rate-limits/route";
import {
  ACME,
  BETA,
  directoryWithFallback,
  LEMNARIA,
  SUSPENDED,
} from "../../../../lib/server/organization/directory-for-tests";
import { useOrganizationDirectory } from "../../../../support/request-world";

vi.mock("@lemnaria/persistence", async (importOriginal) =>
  (
    await import("../../../../support/fake-job-rate-limit-stores")
  ).withFakeJobRateLimitStores(
    await importOriginal<typeof import("@lemnaria/persistence")>(),
  ),
);

/**
 * M18 W1b T-4 through the route: the night prunes every organization the directory lists, a suspended one included,
 * under that organization's own store, and answers a result for each. A host is never asked: a cron's host is the
 * deployment's.
 */
const CRON_SECRET = "cron-secret-for-tests-5513";
const NOW = new Date("2026-10-09T03:30:00.000Z");
const HOUR_MS = 3_600_000;
const EVERY_LISTED = [LEMNARIA, ACME, BETA, SUSPENDED];

let keyCounter = 0;
function newKey(): string {
  keyCounter += 1;
  return keyCounter.toString(16).padStart(64, "0");
}

async function plantEndedHoursAgo(
  organization: typeof ACME.id,
  hoursAgo: number,
): Promise<void> {
  const window = utcWindowOf(new Date(NOW.getTime() - hoursAgo * HOUR_MS), 60);
  await getRateLimitStore(organization).recordHits([{ key: newKey(), window }]);
}

function nightRequest(): NextRequest {
  return new NextRequest(
    "https://deployment.example/api/cron/prune-rate-limits",
    {
      headers: { authorization: `Bearer ${CRON_SECRET}`, host: ACME.slug },
    },
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/cron/prune-rate-limits: every organization, each under its own store", () => {
  it("removes every listed organization's expired rows, a suspended one's included, and answers a result for each", async () => {
    useOrganizationDirectory(directoryWithFallback());
    for (const { id } of EVERY_LISTED) {
      await plantEndedHoursAgo(id, 40);
      await plantEndedHoursAgo(id, 3);
      await plantEndedHoursAgo(id, 0.5);
    }

    const response = await GET(nightRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      removedAtLeast: 2 * EVERY_LISTED.length,
      organizations: EVERY_LISTED.map(({ id }) => ({
        organizationId: id,
        status: "pruned",
        removedAtLeast: 2,
      })),
      platform: { status: "pruned", removedAtLeast: 0 },
      signUps: { status: "pruned", removedAtLeast: 0 },
    });
  });

  it("asks the directory for every organization by name and never resolves the request's host", async () => {
    const directory = directoryWithFallback();
    const listed = vi.spyOn(directory, "listOrganizations");
    const resolved = vi.spyOn(directory, "resolveHost");
    useOrganizationDirectory(directory);

    await GET(nightRequest());

    expect(listed).toHaveBeenCalledExactlyOnceWith({
      kinds: EVERY,
      statuses: EVERY,
    });
    expect(resolved).not.toHaveBeenCalled();
  });

  it("answers 503 with each organization's own result when one organization's prune fails, the others done", async () => {
    useOrganizationDirectory(directoryWithFallback());
    for (const { id } of EVERY_LISTED) await plantEndedHoursAgo(id, 40);
    vi.spyOn(getRateLimitStore(ACME.id), "pruneExpired").mockRejectedValue(
      new Error("the store is down"),
    );

    const response = await GET(nightRequest());

    expect(response.status).toBe(503);
    const body = (await response.json()) as {
      status: string;
      errorCode: string;
      organizations: { organizationId: number; status: string }[];
    };
    expect(body.status).toBe("failed");
    expect(body.errorCode).toBe("RATE_LIMIT_PRUNE_FAILED");
    expect(
      body.organizations.map(({ organizationId, status }) => [
        organizationId,
        status,
      ]),
    ).toEqual([
      [LEMNARIA.id, "pruned"],
      [ACME.id, "failed"],
      [BETA.id, "pruned"],
      [SUSPENDED.id, "pruned"],
    ]);
  });

  it("answers 503, not 200, when the directory lists no organization", async () => {
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(new Error("not asked")),
      listOrganizations: () => Promise.resolve([]),
    });

    const response = await GET(nightRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      status: "failed",
      errorCode: "RATE_LIMIT_PRUNE_FAILED",
      removedAtLeast: 0,
      organizations: [],
      platform: { status: "pruned", removedAtLeast: 0 },
      signUps: { status: "pruned", removedAtLeast: 0 },
    });
  });

  it("answers 503, not a bare 500, when the directory cannot be asked at all", async () => {
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(new Error("not asked")),
      listOrganizations: () =>
        Promise.reject(new Error("the directory is down")),
    });

    const response = await GET(nightRequest());

    expect(response.status).toBe(503);
  });
});
