import {
  FakeOrganizationDirectory,
  type RateLimitStore,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { guardedByPlatformMailCeiling } from "@/lib/server/mail/platform-mail-ceiling";
import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";
import { utcWindowOf } from "@/lib/server/rate-limit/utc-window";

import { GET } from "../../../../../src/app/api/cron/prune-rate-limits/route";
import {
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
 * M23 W3 S3, adversarial, through the route: what the body of the night says about the platform step. The body
 * always carries the `platform` member, on success and on failure, so its absence cannot be taken for a night that was
 * never wired. These tests pin what a monitor can rely on: the members are exactly the documented ones, and the total
 * reconciles with the parts.
 */
const CRON_SECRET = "cron-secret-for-tests-5514";
const NOW = new Date("2026-10-09T03:30:00.000Z");
const HOUR_MS = 3_600_000;

interface Body {
  readonly status: string;
  readonly errorCode?: string;
  readonly removedAtLeast: number;
  readonly organizations: readonly {
    readonly organizationId: number;
    readonly status: string;
    readonly removedAtLeast: number;
  }[];
  readonly platform: {
    readonly status: string;
    readonly removedAtLeast: number;
  };
}

let keyCounter = 0;
function newKey(): string {
  keyCounter += 1;
  return keyCounter.toString(16).padStart(64, "0");
}

async function plantExpired(
  store: Pick<RateLimitStore, "recordHits">,
  count: number,
): Promise<void> {
  const window = utcWindowOf(new Date(NOW.getTime() - 40 * HOUR_MS), 60);
  const buckets = Array.from({ length: count }, () => ({
    key: newKey(),
    window,
  }));
  if (buckets.length > 0) await store.recordHits(buckets);
}

function isBody(value: unknown): value is Body {
  return (
    typeof value === "object" &&
    value !== null &&
    "status" in value &&
    "removedAtLeast" in value &&
    "organizations" in value
  );
}

async function nightBody(): Promise<{ status: number; body: Body }> {
  const response = await GET(
    new NextRequest("https://deployment.example/api/cron/prune-rate-limits", {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    }),
  );
  const body: unknown = await response.json();
  if (!isBody(body)) throw new Error("the night answered no body");
  return { status: response.status, body };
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

describe("the body of the night, as a monitor would read it", () => {
  it("always has the members status, removedAtLeast, organizations and platform, whether or not the platform step removed rows and whatever the organizations removed", async () => {
    spiesOnTheConsole();
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 6 }),
        fc.integer({ min: 0, max: 6 }),
        async (platformRows, organizationRows) => {
          await plantExpired(currentPlatformCeilingStore(), platformRows);
          await plantExpired(getRateLimitStore(LEMNARIA.id), organizationRows);

          const { status, body } = await nightBody();

          expect(status).toBe(200);
          expect(body.status).toBe("ok");
          expect(Object.keys(body).sort()).toEqual([
            "organizations",
            "platform",
            "removedAtLeast",
            "signUps",
            "status",
          ]);
          expect(body.platform).toEqual({
            status: "pruned",
            removedAtLeast: platformRows,
          });
          const ofOrganizations = body.organizations.reduce(
            (total, { removedAtLeast }) => total + removedAtLeast,
            0,
          );
          expect(ofOrganizations).toBe(organizationRows);
          expect(body.removedAtLeast).toBe(
            ofOrganizations + body.platform.removedAtLeast,
          );
        },
      ),
      { seed: 23_030_321, numRuns: 30 },
    );
  });

  it("answers 503 with `platform` when the platform step fails after removing rows, and the total still reconciles", async () => {
    const console_ = spiesOnTheConsole();
    const platform = currentPlatformCeilingStore();
    await plantExpired(platform, 3);
    const real = platform.pruneExpired.bind(platform);
    let calls = 0;
    vi.spyOn(platform, "pruneExpired").mockImplementation((cutoff) => {
      calls += 1;
      return calls === 5
        ? Promise.reject(new Error("PLATFORM-MARKER-9921"))
        : real(cutoff);
    });
    await plantExpired(getRateLimitStore(LEMNARIA.id), 2);

    const { status, body } = await nightBody();

    expect(status).toBe(503);
    expect(body.errorCode).toBe("RATE_LIMIT_PRUNE_FAILED");
    expect(body.platform).toEqual({ status: "failed", removedAtLeast: 3 });
    expect(Object.keys(body.platform).sort()).toEqual([
      "removedAtLeast",
      "status",
    ]);
    expect(body.removedAtLeast).toBe(2 + 3);
    expect(JSON.stringify(body)).not.toContain("MARKER");
    expect(console_.error.mock.calls).toEqual([
      [
        "[rate-limit]",
        {
          event: "platform-rate-limit-prune-failed",
          step: 5,
          stepCount: 25,
          removedAtLeast: 3,
        },
      ],
    ]);
  });

  it("answers the platform step on a failed night of no organization too, which still prunes the platform", async () => {
    spiesOnTheConsole();
    useOrganizationDirectory(
      new FakeOrganizationDirectory({ organizations: [], domains: [] }),
    );
    await plantExpired(currentPlatformCeilingStore(), 2);

    const { status, body } = await nightBody();

    expect(status).toBe(503);
    expect(body.platform).toEqual({ status: "pruned", removedAtLeast: 2 });
    expect(body.organizations).toEqual([]);
  });

  it("prunes the platform's counter by no request's word: an unsigned request and a request whose host names an organization reach nothing of it", async () => {
    const prune = vi.spyOn(currentPlatformCeilingStore(), "pruneExpired");

    const unsigned = await GET(
      new NextRequest("https://acme.example/api/cron/prune-rate-limits"),
    );
    const wrongSecret = await GET(
      new NextRequest("https://acme.example/api/cron/prune-rate-limits", {
        headers: { authorization: "Bearer not-the-secret" },
      }),
    );

    expect([unsigned.status, wrongSecret.status]).toEqual([401, 401]);
    expect(prune).not.toHaveBeenCalled();
  });

  it("shows `platform` on the night after any day on which a mail was sent: the mail bucket is a UTC day that ends at 00:00, the cron runs at 03:30 and its newest cutoff is 02:30 (so the member is an ordinary night's, not a rare one's)", async () => {
    spiesOnTheConsole();
    vi.setSystemTime(new Date("2026-10-08T12:00:00.000Z"));
    await guardedByPlatformMailCeiling(() => Promise.resolve({ ok: true }), {
      DIGEST_SECRET: "00".repeat(32),
    })({ key: "k", subject: "s", text: "t" });
    vi.setSystemTime(NOW);

    const { status, body } = await nightBody();

    expect(status).toBe(200);
    expect(body.platform).toEqual({ status: "pruned", removedAtLeast: 1 });
  });

  it("shows `platform` on the night after a day with no mail, so its absence can only mean the step was not wired", async () => {
    spiesOnTheConsole();

    const { body } = await nightBody();

    expect(body.platform).toEqual({ status: "pruned", removedAtLeast: 0 });
  });
});
