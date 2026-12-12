import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CONTENT_SECURITY_POLICY_MODE,
  cspResponseHeaderName,
} from "@/lib/security-headers";
import { proxy } from "@/proxy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
  directoryWithoutFallback,
  LEMNARIA,
} from "./lib/server/organization/directory-for-tests";
import {
  rateLimitStoreOf,
  serveRequestsFrom,
  useOrganizationDirectory,
} from "./support/request-world";

/**
 * M18 W1b T-6: the page-read limiter counts under the organization the proxy resolved, before the limiter, so a read on
 * one organization's host spends that organization's page bucket and no other's; and an unmapped host with no fallback
 * is `404` before any limiter hit. The stores are the setup's fakes, one per organization over shared tables.
 */
const A_NETWORK = { "x-forwarded-for": "192.0.2.77" };
const A_PAGE = "/ro";

function readOn(host: string): NextRequest {
  return new NextRequest(new URL(A_PAGE, `https://${host}`), {
    headers: { host, ...A_NETWORK },
  });
}

/** `recordHits` of each organization's store, spied before anything is asked. */
function spiesOnEveryStore() {
  return new Map(
    [LEMNARIA, ACME, BETA].map(({ id }) => [
      id,
      vi.spyOn(rateLimitStoreOf(id), "recordHits"),
    ]),
  );
}

beforeEach(() => {
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("proxy: a counted page read counts under the organization of the host (T-6)", () => {
  it("spends the page bucket of the organization the host maps to, and no other's", async () => {
    serveRequestsFrom(ACME_HOST);
    const stores = spiesOnEveryStore();

    const served = await proxy(readOn(ACME_HOST));

    expect(served.status).toBe(200);
    expect(stores.get(ACME.id)).toHaveBeenCalledTimes(1);
    expect(stores.get(BETA.id)).not.toHaveBeenCalled();
    expect(stores.get(LEMNARIA.id)).not.toHaveBeenCalled();
  });

  it("counts the same network on two hosts in two buckets, one for each organization", async () => {
    serveRequestsFrom(ACME_HOST);
    const stores = spiesOnEveryStore();

    await proxy(readOn(ACME_HOST));
    await proxy(readOn(BETA_HOST));

    const keyOf = (id: typeof ACME.id) =>
      stores.get(id)?.mock.calls[0]?.[0][0]?.key;
    expect(stores.get(ACME.id)).toHaveBeenCalledTimes(1);
    expect(stores.get(BETA.id)).toHaveBeenCalledTimes(1);
    expect(keyOf(ACME.id)).toMatch(/^[0-9a-f]{64}$/);
    expect(keyOf(ACME.id)).not.toBe(keyOf(BETA.id));
  });

  it("counts under the fallback, whatever host is named, when no host source is named", async () => {
    const stores = spiesOnEveryStore();

    const served = await proxy(readOn(BETA_HOST));

    expect(served.status).toBe(200);
    expect(stores.get(LEMNARIA.id)).toHaveBeenCalledTimes(1);
    expect(stores.get(BETA.id)).not.toHaveBeenCalled();
    expect(stores.get(ACME.id)).not.toHaveBeenCalled();
  });
});

describe("proxy: an unmapped host with no fallback is answered before any limiter hit (T-6)", () => {
  it.each([
    ["no host source is named", () => undefined],
    [
      "the host source is `host`",
      () => {
        serveRequestsFrom("unmapped.example");
      },
    ],
  ])("answers 404 and counts nothing when %s", async (_label, arrange) => {
    arrange();
    useOrganizationDirectory(directoryWithoutFallback());
    const stores = spiesOnEveryStore();

    const answer = await proxy(readOn("unmapped.example"));

    expect(answer.status).toBe(404);
    for (const store of stores.values()) expect(store).not.toHaveBeenCalled();
  });

  it("keeps the page's own security headers on the 404", async () => {
    useOrganizationDirectory(directoryWithoutFallback());

    const answer = await proxy(readOn("unmapped.example"));

    expect(answer.status).toBe(404);
    expect(
      answer.headers.get(cspResponseHeaderName(CONTENT_SECURITY_POLICY_MODE)),
    ).toBeTruthy();
  });
});
