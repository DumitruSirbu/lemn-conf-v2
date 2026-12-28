import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OrganizationSuspendedError } from "@/lib/server/organization/request-organization";

import {
  SUSPENDED_HOST,
  countingDirectory,
  directoryWithFallback,
  directoryWithoutFallback,
} from "../../../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

/**
 * M23 W1 S4/S3, adversarial QA (part B), plan sections 2 and 9: a cron run is never refused and never skips a
 * suspended organization's backup. The route census (`qa-m18-w1b-route-census`) sends every cron call WITHOUT the
 * secret, so each is answered `401` before it could reach a resolver, and "a cron route never resolves by host" is
 * therefore not shown there. This file calls each of the six jobs WITH the secret, on the host of a suspended
 * organization and on a host nobody mapped, and requires that the host directory is never asked about a host and that no
 * organization-resolution failure (suspended, unmapped) comes out of the route. What the job does after that (it has no
 * database here) is not the claim.
 */

const CRON_SECRET = "cron-secret-for-tests-m23-w1-qa-b";
const CRON_ROUTES = [
  "backup-designs",
  "backup-presets",
  "backup-price-dashboard",
  "prune-daily-allowance",
  "prune-rate-limits",
  "staff-change-digest",
] as const;
const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function callCron(route: string, host: string) {
  const { GET } = (await import(
    /* @vite-ignore */ `../../../../src/app/api/cron/${route}/route`
  )) as { GET: (request: NextRequest) => Promise<Response> };
  const request = new NextRequest(`https://${host}/api/cron/${route}`, {
    headers: { host, authorization: `Bearer ${CRON_SECRET}` },
  });
  return GET(request).then(
    (response) => ({ response, thrown: undefined as unknown }),
    (thrown: unknown) => ({ response: undefined, thrown }),
  );
}

describe.each(CRON_ROUTES)("/api/cron/%s, called with the secret", (route) => {
  it.each([
    [
      "a suspended organization's host, with a fallback",
      SUSPENDED_HOST,
      directoryWithFallback,
    ],
    [
      "a host nobody mapped, with no fallback",
      "unmapped.example",
      directoryWithoutFallback,
    ],
  ])(
    "never asks the directory about a host, on %s",
    async (_name, host, make) => {
      const directory = countingDirectory(make());
      useOrganizationDirectory(directory);
      serveRequestsFrom(host);

      const { response, thrown } = await callCron(route, host);

      expect(directory.askedHosts).toEqual([]);
      expect(thrown).not.toBeInstanceOf(OrganizationSuspendedError);
      expect((thrown as { digest?: string } | undefined)?.digest).not.toBe(
        NOT_FOUND_DIGEST,
      );
      expect(response?.status).not.toBe(404);
    },
  );

  it("is refused without the secret on the same host, so the call above reached the job and not the guard", async () => {
    vi.stubEnv("CRON_SECRET", "");
    useOrganizationDirectory(directoryWithFallback());
    serveRequestsFrom(SUSPENDED_HOST);

    const { response } = await callCron(route, SUSPENDED_HOST);

    expect(response?.status).toBe(401);
  });
});
