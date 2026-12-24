import { NextRequest } from "next/server";
import { afterEach, beforeEach, vi } from "vitest";

import { READS_PER_BLOCK_FIGURE } from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import { currentAccountWorld, freshAccountWorld } from "./account-world";
import { LEMNARIA_ORGANIZATION_ID } from "./lemnaria-organization";

/**
 * The page interceptor (`src/proxy.ts`) under test with the account world behind its exemption and the limiter's
 * counter faked: a test file calls `installInterceptorWorld()` at its top level, takes its own `world` from
 * `currentAccountWorld()` in a `beforeEach`, and asks `interceptorOverTheFigure()` for an interceptor whose limiter
 * refuses every read. The interceptor is imported by alias, so a `vi.doMock` of one of its dynamic imports and the
 * import itself name the same module.
 */

export const A_DESIGN = "V1StGXR8Z5jdHi6BmyT_a";
export const A_DESIGN_PAGE = `/ro/d/${A_DESIGN}`;
export const AN_INSTANT = new Date("2026-11-16T12:00:00.000Z");
export const SITE_ORIGIN = "https://lemnaria.test";

const FAKE_SECRET =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const FROM_192_0_2 = { "x-forwarded-for": "192.0.2.77" };

/** What a test may `vi.doMock` in the interceptor's graph; each is unmocked after every test. */
const MOCKED_MODULES = [
  "@/lib/server/account/session-store-instance",
  "@/lib/server/rate-limit/limit-exemption",
  "@/lib/server/rate-limit/limits-unless-exempt",
  "@/lib/server/rate-limit/page-limit-response",
  "@/lib/server/cross-site-request",
];

export function installInterceptorWorld(): void {
  beforeEach(() => {
    freshAccountWorld();
    vi.stubEnv("DIGEST_SECRET", FAKE_SECRET);
    vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
  });

  afterEach(() => {
    for (const module of MOCKED_MODULES) vi.doUnmock(module);
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
}

/** The interceptor and its counter from a module graph of their own, whose session store is the account world's. */
export async function freshInterceptor() {
  vi.resetModules();
  vi.doMock("@/lib/server/account/session-store-instance", () => ({
    getSessionStore: () => currentAccountWorld().tracedSessions,
  }));
  const { proxy } = await import("@/proxy");
  const { getRateLimitStore } = await import(
    "@/lib/server/rate-limit/rate-limit-store-instance"
  );
  return {
    proxy,
    recorded: vi.spyOn(
      getRateLimitStore(LEMNARIA_ORGANIZATION_ID),
      "recordHits",
    ),
  };
}

export async function interceptorOverTheFigure() {
  const interceptor = await freshInterceptor();
  interceptor.recorded.mockResolvedValue([READS_PER_BLOCK_FIGURE + 1]);
  return interceptor;
}

interface PageRequest {
  readonly cookie?: string;
  /** Same-origin unless a test says otherwise: `null` removes the header altogether, an array repeats it. */
  readonly secFetchSite?: string | readonly string[] | null;
  readonly origin?: string;
  /** Headers a request may claim about itself, which the interceptor must not believe. */
  readonly headers?: Record<string, string>;
}

export function requestTo(
  path: string,
  {
    cookie,
    secFetchSite = "same-origin",
    origin,
    headers: claimed = {},
  }: PageRequest = {},
) {
  const headers = new Headers({ ...FROM_192_0_2, ...claimed });
  for (const value of [secFetchSite ?? []].flat()) {
    headers.append("sec-fetch-site", value);
  }
  if (cookie !== undefined) headers.set("cookie", cookie);
  if (origin !== undefined) headers.set("origin", origin);
  return new NextRequest(new URL(path, SITE_ORIGIN), { headers });
}

/** Everything of an answer, its nonces aside: they differ for every request. */
export async function wireWithoutNonce(answer: Response) {
  const headers = [...answer.headers]
    .map(([name, value]) => [
      name,
      name.endsWith("x-nonce")
        ? "nonce"
        : value.replace(/'nonce-[^']+'/g, "'nonce'"),
    ])
    .sort(([first], [second]) => (first ?? "").localeCompare(second ?? ""));
  return JSON.stringify([answer.status, headers, await answer.clone().text()]);
}
