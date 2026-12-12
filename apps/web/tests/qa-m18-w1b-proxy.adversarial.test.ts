import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME,
  ACME_HOST,
  BETA,
  LEMNARIA,
} from "./lib/server/organization/directory-for-tests";
import {
  rateLimitStoreOf,
  serveRequestsFrom,
  useOrganizationDirectory,
} from "./support/request-world";

/**
 * M18 W1b, QA: the proxy resolves the organization before it counts a page read, and what it says when it cannot is a
 * line of an event and an error's name, never the text the failure carried nor the host that was asked about.
 */
const RESOLVER_TEXT_CANARY = "PROXY-RESOLVER-TEXT-CANARY-31b9";
const HOST_CANARY = "proxy-host-canary-31b9.example";
const BOGUS_SOURCE_CANARY = "proxy-bogus-source-canary-31b9";
const NETWORK = { "x-forwarded-for": "192.0.2.78" };

type Proxy = typeof import("@/proxy").proxy;
let proxy: Proxy;

function readOn(host: string, extraHeaders: Record<string, string> = {}) {
  return new NextRequest(new URL("/ro", `https://${host}`), {
    headers: { host, ...NETWORK, ...extraHeaders },
  });
}

function spiesOnEveryStore() {
  return new Map(
    [LEMNARIA, ACME, BETA].map(({ id }) => [
      id,
      vi.spyOn(rateLimitStoreOf(id), "recordHits"),
    ]),
  );
}

function recordConsole(): () => string {
  const seen: unknown[][] = [];
  for (const method of ["debug", "error", "info", "log", "warn"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      seen.push(args);
    });
  }
  return () => JSON.stringify(seen);
}

beforeEach(async () => {
  vi.resetModules();
  ({ proxy } = await import("@/proxy"));
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("proxy: a resolver that cannot answer", () => {
  it("serves the page, counts nothing, and writes one line holding no resolver text and no host, however often it fails", async () => {
    serveRequestsFrom(HOST_CANARY);
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(new Error(RESOLVER_TEXT_CANARY)),
      listOrganizations: () => Promise.reject(new Error(RESOLVER_TEXT_CANARY)),
    });
    const stores = spiesOnEveryStore();
    const everything = recordConsole();

    const answers = [
      await proxy(readOn(HOST_CANARY)),
      await proxy(readOn(HOST_CANARY)),
      await proxy(readOn(HOST_CANARY)),
    ];

    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);
    for (const store of stores.values()) expect(store).not.toHaveBeenCalled();
    expect(everything()).not.toContain(RESOLVER_TEXT_CANARY);
    expect(everything()).not.toContain(HOST_CANARY);
    expect(JSON.parse(everything())).toEqual([
      [
        "[organization]",
        { event: "host-resolution-unavailable", errorName: "Error" },
      ],
    ]);
  });

  it("answers 503 with no body, counts nothing and writes no line when the host source names no source", async () => {
    serveRequestsFrom(ACME_HOST);
    vi.stubEnv("TRUSTED_HOST_SOURCE", BOGUS_SOURCE_CANARY);
    const stores = spiesOnEveryStore();
    const everything = recordConsole();

    const answer = await proxy(readOn(ACME_HOST));

    expect(answer.status).toBe(503);
    expect(await answer.text()).toBe("");
    for (const store of stores.values()) expect(store).not.toHaveBeenCalled();
    expect(everything()).not.toContain(BOGUS_SOURCE_CANARY);
  });
});

describe("proxy: what the request itself says about its organization", () => {
  it.each([
    ["x-lemnaria-organization", String(BETA.id)],
    ["x-lemnaria-organization-id", String(BETA.id)],
    ["X-LEMNARIA-ORGANIZATION", "1"],
  ])(
    "counts the page read under the host's organization and not the one a client-sent %s header names",
    async (name, value) => {
      serveRequestsFrom(ACME_HOST);
      const stores = spiesOnEveryStore();

      const answer = await proxy(readOn(ACME_HOST, { [name]: value }));

      expect(answer.status).toBe(200);
      expect(stores.get(ACME.id)).toHaveBeenCalledTimes(1);
      expect(stores.get(BETA.id)).not.toHaveBeenCalled();
      expect(stores.get(LEMNARIA.id)).not.toHaveBeenCalled();
    },
  );

  it("counts two reads of one network on one host in one bucket of that host's organization", async () => {
    serveRequestsFrom(ACME_HOST);
    const stores = spiesOnEveryStore();

    await proxy(readOn(ACME_HOST));
    await proxy(readOn(ACME_HOST));

    expect(stores.get(ACME.id)).toHaveBeenCalledTimes(2);
    const keys = stores
      .get(ACME.id)
      ?.mock.calls.map(([buckets]) => buckets[0]?.key);
    expect(new Set(keys).size).toBe(1);
  });
});
