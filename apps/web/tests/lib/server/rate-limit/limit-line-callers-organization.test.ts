import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { refusalOfPresetCreationCap } from "@/lib/server/rate-limit/judge-preset-creation";
import { judgeReadRequest } from "@/lib/server/rate-limit/judge-read-request";
import { READS_PER_BLOCK_FIGURE } from "@/lib/server/rate-limit/limit-policy";
import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";
import { refusalOfSaveLimit } from "@/lib/server/rate-limit/judge-save-request";
import { refusalOfShareWriteLimit } from "@/lib/server/rate-limit/judge-share-write";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME_ORGANIZATION,
  BETA_ORGANIZATION,
} from "../../../support/test-organizations";

// M18 W7 C3.2 at the callers of the design limit lines: each limiter hands the line the organization it judged for, not
// a fixed one. A secret too short to key a bucket makes every judgement unavailable, which each caller writes.

const FROM_192_0_2 = new Headers({ "x-forwarded-for": "192.0.2.77" });
const FAKE_SECRET =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const WRITE_TOKEN_CREDENTIAL = {
  kind: "write-token" as const,
  hash: "ab".repeat(32),
};

const order = vi.hoisted(() => ({ organization: undefined as unknown }));

vi.mock("@/lib/server/design-route-organization", () => ({
  readDesignRouteOrganization: () =>
    Promise.resolve({ kind: "organization", organization: order.organization }),
}));

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubEnv("DIGEST_SECRET", "short");
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function organizationsOf(spy: ReturnType<typeof vi.spyOn>): unknown[] {
  return spy.mock.calls.map(
    ([, line]) => (line as { organizationId?: unknown }).organizationId,
  );
}

describe("the design limit lines, from each limiter that writes one", () => {
  it("names the organization a share write was judged for", async () => {
    await refusalOfShareWriteLimit(
      ACME_ORGANIZATION,
      FROM_192_0_2,
      "share-issue",
    );
    await refusalOfShareWriteLimit(
      BETA_ORGANIZATION,
      FROM_192_0_2,
      "share-issue",
    );

    expect(organizationsOf(error)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("names the organization a save was judged for", async () => {
    await refusalOfSaveLimit(
      ACME_ORGANIZATION,
      FROM_192_0_2,
      WRITE_TOKEN_CREDENTIAL,
    );
    await refusalOfSaveLimit(
      BETA_ORGANIZATION,
      FROM_192_0_2,
      WRITE_TOKEN_CREDENTIAL,
    );

    expect(organizationsOf(error)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("names the organization a preset save was judged for", async () => {
    await refusalOfPresetCreationCap(ACME_ORGANIZATION);
    await refusalOfPresetCreationCap(BETA_ORGANIZATION);

    expect(organizationsOf(error)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("names the organization a read served unjudged was judged for, and writes B's line after A's", async () => {
    await judgeReadRequest(ACME_ORGANIZATION, FROM_192_0_2);
    await judgeReadRequest(ACME_ORGANIZATION, FROM_192_0_2);
    await judgeReadRequest(BETA_ORGANIZATION, FROM_192_0_2);

    expect(organizationsOf(warn)).toEqual([
      ACME_ORGANIZATION,
      BETA_ORGANIZATION,
    ]);
  });

  it("names the organization a read was refused for", async () => {
    vi.stubEnv("DIGEST_SECRET", FAKE_SECRET);
    vi.spyOn(
      getRateLimitStore(BETA_ORGANIZATION),
      "recordHits",
    ).mockResolvedValue([READS_PER_BLOCK_FIGURE + 1]);

    const judgement = await judgeReadRequest(BETA_ORGANIZATION, FROM_192_0_2);

    expect(judgement.kind).toBe("refuse");
    expect(organizationsOf(warn)).toEqual([BETA_ORGANIZATION]);
  });

  it("names the organization a mint was judged for", async () => {
    order.organization = BETA_ORGANIZATION;
    const { POST } = await import("@/app/api/designs/route");

    const response = await POST(
      new NextRequest("https://lemnaria.test/api/designs", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin" },
      }),
    );

    expect(response.status).toBe(503);
    expect(organizationsOf(error)).toEqual([BETA_ORGANIZATION]);
  });
});
