import { NextResponse } from "next/server";
import { describe, expect, it, vi } from "vitest";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "./lib/server/organization/directory-for-tests";
import {
  A_DESIGN_PAGE,
  installInterceptorWorld,
  requestTo,
} from "./support/page-interceptor-world";

/**
 * M18 W7 D3 and C3.3 on `src/proxy.ts`: the limiter's and the exemption's failure lines are written for an organization
 * the host already named, so each carries its id, and a line written once for an organization never hides another's
 * first line of the same kind. The host resolver's own line names no organization (it fires before one is held) and is
 * pinned by `proxy-organization.test.ts`.
 */
installInterceptorWorld();

const LIMITER_EVENT = "design-read-limiter-unavailable";
const EXEMPTION_EVENT = "page-read-exemption-unavailable";

async function interceptorWhoseLimiterFails() {
  vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
  vi.doMock("@/lib/server/rate-limit/page-limit-response", () => ({
    refusalOfPageRead: () => {
      throw new TypeError("LIMITER-MARKER-7701");
    },
  }));
  vi.resetModules();
  return (await import("@/proxy")).proxy;
}

async function interceptorWhoseExemptionFails() {
  vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
  vi.doMock("@/lib/server/rate-limit/page-limit-response", () => ({
    refusalOfPageRead: () =>
      Promise.resolve(new NextResponse(null, { status: 429 })),
  }));
  vi.doMock("@/lib/server/rate-limit/limits-unless-exempt", () => ({
    isExemptFromTheCustomerLimits: () => {
      throw new TypeError("EXEMPTION-MARKER-7702");
    },
  }));
  vi.resetModules();
  return (await import("@/proxy")).proxy;
}

function readOn(host: string) {
  return requestTo(A_DESIGN_PAGE, { headers: { host } });
}

function linesOf(event: string): Record<string, unknown>[] {
  return vi
    .mocked(console.warn)
    .mock.calls.map(([, fields]) => fields as Record<string, unknown>)
    .filter((fields) => fields.event === event);
}

describe("the interceptor's failure lines", () => {
  it("names the organization it was written for, between the event and the error's name, for the limiter's", async () => {
    const proxy = await interceptorWhoseLimiterFails();

    await proxy(readOn(ACME_HOST));

    const [line] = linesOf(LIMITER_EVENT);
    expect(line).toEqual({
      event: LIMITER_EVENT,
      organizationId: ACME.id,
      errorName: "TypeError",
    });
    expect(Object.keys(line ?? {})).toEqual([
      "event",
      "organizationId",
      "errorName",
    ]);
  });

  it("names the organization it was written for on the exemption's line, and keeps the refusal", async () => {
    const proxy = await interceptorWhoseExemptionFails();

    const answer = await proxy(readOn(BETA_HOST));

    expect(answer.status).toBe(429);
    expect(linesOf(EXEMPTION_EVENT)).toEqual([
      {
        event: EXEMPTION_EVENT,
        organizationId: BETA.id,
        errorName: "TypeError",
      },
    ]);
  });

  it("carries no text of the failure, whichever organization wrote it", async () => {
    const proxy = await interceptorWhoseLimiterFails();

    await proxy(readOn(ACME_HOST));
    await proxy(readOn(BETA_HOST));

    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(
      "MARKER",
    );
  });
});

describe("a failure line the interceptor writes once is one for each organization (C3.3)", () => {
  it("keeps A's first limiter line from hiding B's, and still suppresses A's second and B's second", async () => {
    const proxy = await interceptorWhoseLimiterFails();

    for (const host of [ACME_HOST, BETA_HOST, ACME_HOST, BETA_HOST]) {
      await proxy(readOn(host));
    }

    expect(linesOf(LIMITER_EVENT).map((line) => line.organizationId)).toEqual([
      ACME.id,
      BETA.id,
    ]);
  });

  it("keeps A's first exemption line from hiding B's, and still suppresses A's second and B's second", async () => {
    const proxy = await interceptorWhoseExemptionFails();

    for (const host of [ACME_HOST, BETA_HOST, ACME_HOST, BETA_HOST]) {
      await proxy(readOn(host));
    }

    expect(linesOf(EXEMPTION_EVENT).map((line) => line.organizationId)).toEqual(
      [ACME.id, BETA.id],
    );
  });
});
