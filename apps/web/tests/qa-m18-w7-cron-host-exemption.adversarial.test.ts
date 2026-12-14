import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CONTENT_SECURITY_POLICY_MODE,
  cspResponseHeaderName,
} from "../src/lib/security-headers";
import { TRUSTED_HOST_SOURCE_VARIABLE } from "../src/lib/server/organization/host-source";
import {
  countingDirectory,
  directoryWithoutFallback,
} from "./lib/server/organization/directory-for-tests";
import type { CountingDirectory } from "./lib/server/organization/directory-for-tests";

/**
 * M18 W7 A3 (decision D6): `/api/cron/{name}` skips the proxy's host check and nothing else. What
 * `proxy-organization.test.ts` does not cover: a cron path on an unmapped host with no fallback, the five real routes
 * behind it, the look-alike paths that must keep the host's `404`, and what the exemption must leave in place.
 */

const UNMAPPED_HOST = "unmapped.example";
const CRON_SECRET_FOR_TESTS = "cron-secret-for-the-w7-exemption-tests";

const CRON_ROUTES = [
  ["backup-designs", () => import("@/app/api/cron/backup-designs/route")],
  ["backup-presets", () => import("@/app/api/cron/backup-presets/route")],
  [
    "backup-price-dashboard",
    () => import("@/app/api/cron/backup-price-dashboard/route"),
  ],
  ["prune-rate-limits", () => import("@/app/api/cron/prune-rate-limits/route")],
  [
    "staff-change-digest",
    () => import("@/app/api/cron/staff-change-digest/route"),
  ],
] as const;

/** Each spelled so that it is not `/api/cron/{name}` once the framework has normalised it, or not at all. */
const LOOK_ALIKE_PATHS = [
  "/api/cronx",
  "/api/cronx/backup-designs",
  "/api/cron-x",
  "/api/cron-x/backup-designs",
  "/api/crons/x",
  "/ro/api/cron/x",
  "/API/cron/x",
  "/api/CRON/x",
  "/api/%63ron/x",
  "/api/cron%2Fx",
  "//api/cron/x",
  "/api//cron/x",
  "/api/cron",
  "/api/cron/",
  "/api/designs",
  "/api/cron/../designs",
  "/api/cron/%2e%2e/designs",
  "/api/./designs",
] as const;

const FORGED_ORGANIZATION_HEADERS = {
  "x-lemnaria-organization": "4",
  "X-Lemnaria-Organization-Id": "4",
  "x-lemnaria-organization-slug": "beta",
};

const world = vi.hoisted(() => ({ directory: undefined as unknown }));

vi.mock("@/lib/server/organization/organization-directory-instance", () => ({
  getOrganizationDirectory: () => world.directory,
}));

let directory: CountingDirectory;

async function freshProxy() {
  vi.resetModules();
  return (await import("../src/proxy")).proxy;
}

function requestTo(path: string, headers: Record<string, string> = {}) {
  return new NextRequest(new URL(`https://lemnaria.test${path}`), {
    headers: { host: UNMAPPED_HOST, ...headers },
  });
}

beforeEach(() => {
  directory = countingDirectory(directoryWithoutFallback());
  world.directory = directory;
  vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
  vi.stubEnv("CRON_SECRET", CRON_SECRET_FOR_TESTS);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("cron exemption: an unmapped host with no fallback still reaches the five cron routes", () => {
  it.each(CRON_ROUTES)(
    "/api/cron/%s passes the proxy without asking the directory and answers 401 to a request with no secret",
    async (name, importRoute) => {
      const proxy = await freshProxy();
      const request = requestTo(`/api/cron/${name}`);

      const answer = await proxy(request);
      const { GET } = await importRoute();
      const routeAnswer = await GET(request);

      expect(answer.status).toBe(200);
      expect(answer.headers.get("x-middleware-next")).toBe("1");
      expect(directory.askedHosts).toEqual([]);
      expect(routeAnswer.status).toBe(401);
    },
  );

  it("passes a cron path on as a response, not a promise, since no host is asked", async () => {
    const proxy = await freshProxy();

    const answer = proxy(requestTo("/api/cron/backup-designs"));

    expect(answer).not.toBeInstanceOf(Promise);
  });
});

describe("cron exemption: it skips the host check and nothing else", () => {
  it("still removes every inbound x-lemnaria-organization* header from what the framework forwards", async () => {
    const proxy = await freshProxy();

    const answer = await proxy(
      requestTo("/api/cron/backup-designs", FORGED_ORGANIZATION_HEADERS),
    );

    const overridden = (
      answer.headers.get("x-middleware-override-headers") ?? ""
    ).split(",");
    expect(overridden).toContain("x-nonce");
    expect(
      overridden.filter((name) => name.startsWith("x-lemnaria-organization")),
    ).toEqual([]);
    expect(
      [...answer.headers.keys()].filter((name) =>
        name.startsWith("x-middleware-request-x-lemnaria-organization"),
      ),
    ).toEqual([]);
  });

  it("still sets the content security policy on the response", async () => {
    const proxy = await freshProxy();

    const answer = await proxy(requestTo("/api/cron/prune-rate-limits"));

    const headerName = cspResponseHeaderName(CONTENT_SECURITY_POLICY_MODE);
    expect(answer.headers.get(headerName)).toMatch(/default-src/);
  });

  it("still answers 503 to a misconfigured host source, on a cron path as anywhere", async () => {
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "bogus");
    const proxy = await freshProxy();

    const answer = await proxy(requestTo("/api/cron/backup-designs"));

    expect(answer.status).toBe(503);
    expect(directory.askedHosts).toEqual([]);
  });
});

describe("cron exemption: nothing that only looks like a cron path is exempt", () => {
  it.each(LOOK_ALIKE_PATHS)(
    "%s keeps the unmapped host's 404, from the directory",
    async (path) => {
      const proxy = await freshProxy();

      const answer = await proxy(requestTo(path));

      expect(answer.status).toBe(404);
      expect(answer.headers.get("x-middleware-next")).toBeNull();
      expect(directory.askedHosts).toEqual([UNMAPPED_HOST]);
    },
  );

  it("exempts only the paths the list above does not name: one control, one look-alike, side by side", async () => {
    const proxy = await freshProxy();

    const control = await proxy(requestTo("/api/cron/backup-designs"));
    const lookAlike = await proxy(requestTo("/api/cronx"));

    expect([control.status, lookAlike.status]).toEqual([200, 404]);
  });
});
