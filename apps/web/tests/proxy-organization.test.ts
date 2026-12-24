import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TRUSTED_HOST_SOURCE_VARIABLE } from "../src/lib/server/organization/host-source";
import {
  ACME_HOST,
  BETA_HOST,
  countingDirectory,
  directoryWithFallback,
  directoryWithoutFallback,
} from "./lib/server/organization/directory-for-tests";
import type { CountingDirectory } from "./lib/server/organization/directory-for-tests";

const world = vi.hoisted(() => ({ directory: undefined as unknown }));

vi.mock("@/lib/server/organization/organization-directory-instance", () => ({
  getOrganizationDirectory: () => world.directory,
}));

const PAGE = "/ro";
const API_ROUTE = "/api/anything";
const ALL_PATHS = [PAGE, API_ROUTE, `/ro/d/V1StGXR8Z5jdHi6BmyT_a`] as const;

const FORGED_ORGANIZATION_HEADERS = {
  "x-lemnaria-organization": "4",
  "X-Lemnaria-Organization-Id": "4",
  "x-lemnaria-organization-slug": "beta",
};

async function freshProxy() {
  vi.resetModules();
  return (await import("../src/proxy")).proxy;
}

function requestTo(path: string, headers: Record<string, string> = {}) {
  return new NextRequest(new URL(path, "https://lemnaria.test"), { headers });
}

function useDirectory(directory: CountingDirectory): CountingDirectory {
  world.directory = directory;
  return directory;
}

beforeEach(() => {
  useDirectory(countingDirectory(directoryWithFallback()));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("proxy: an unmapped host under the host source (W3-5)", () => {
  beforeEach(() => {
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
  });

  it("answers 404 for an unmapped host when there is no fallback, on a page and on an api route", async () => {
    useDirectory(countingDirectory(directoryWithoutFallback()));
    const proxy = await freshProxy();

    for (const path of ALL_PATHS) {
      const answer = await proxy(requestTo(path, { host: "unmapped.example" }));

      expect(answer.status, path).toBe(404);
      expect(answer.headers.get("x-middleware-next"), path).toBeNull();
    }
  });

  it("passes a mapped host on, and an unmapped one when a fallback exists", async () => {
    const proxy = await freshProxy();

    for (const host of [ACME_HOST, "unmapped.example"]) {
      const answer = await proxy(requestTo(API_ROUTE, { host }));

      expect(answer.status, host).toBe(200);
      expect(answer.headers.get("x-middleware-next"), host).toBe("1");
    }
  });

  it("answers 404 for a request with no Host header, even with a forwarded one", async () => {
    const proxy = await freshProxy();
    const noHost = new NextRequest(new URL(API_ROUTE, "https://lemnaria.test"));
    noHost.headers.delete("host");
    noHost.headers.set("x-forwarded-host", ACME_HOST);

    expect((await proxy(noHost)).status).toBe(404);
  });

  it("is not moved by x-forwarded-host or an organization header: only Host decides", async () => {
    useDirectory(countingDirectory(directoryWithoutFallback()));
    const proxy = await freshProxy();

    const answer = await proxy(
      requestTo(API_ROUTE, {
        host: "unmapped.example",
        "x-forwarded-host": ACME_HOST,
        ...FORGED_ORGANIZATION_HEADERS,
      }),
    );

    expect(answer.status).toBe(404);
  });

  it("asks the directory about the Host header's host and never the forwarded one", async () => {
    const directory = useDirectory(countingDirectory(directoryWithFallback()));
    const proxy = await freshProxy();

    await proxy(
      requestTo(API_ROUTE, { host: ACME_HOST, "x-forwarded-host": BETA_HOST }),
    );

    expect(directory.askedHosts).toEqual([ACME_HOST]);
  });

  it("serves the request when the directory cannot be reached: the route resolves it again and fails there", async () => {
    world.directory = {
      resolveHost: () => Promise.reject(new Error("the directory is down")),
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const proxy = await freshProxy();

    const answer = await proxy(requestTo(API_ROUTE, { host: ACME_HOST }));

    expect(answer.status).toBe(200);
    expect(warn).toHaveBeenCalledWith("[organization]", {
      event: "host-resolution-unavailable",
      errorName: "Error",
    });
    warn.mockRestore();
  });
});

describe("proxy: no host source", () => {
  it("answers as it always did, as a response and not a promise, and asks the directory nothing", async () => {
    const directory = useDirectory(countingDirectory(directoryWithFallback()));
    const proxy = await freshProxy();

    const answer = proxy(requestTo(API_ROUTE, { host: "unmapped.example" }));

    expect(answer).not.toBeInstanceOf(Promise);
    expect((answer as { status: number }).status).toBe(200);
    expect(directory.askedHosts).toEqual([]);
  });
});

describe("proxy: a misconfigured host source", () => {
  it.each(["", "Host", "x-forwarded-host", "vercel"])(
    "refuses with 503 and never resolves to the fallback (%j)",
    async (value) => {
      vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, value);
      const directory = useDirectory(
        countingDirectory(directoryWithFallback()),
      );
      const proxy = await freshProxy();

      const answer = proxy(requestTo(PAGE, { host: ACME_HOST }));

      expect((answer as { status: number }).status).toBe(503);
      expect(directory.askedHosts).toEqual([]);
    },
  );
});

describe("proxy: inbound x-lemnaria-organization* headers never reach the application", () => {
  const SOURCES: readonly (string | undefined)[] = [undefined, "host"];

  it.each(SOURCES)(
    "leaves them out of the request headers the framework forwards (source %j)",
    async (source) => {
      vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, source);
      const proxy = await freshProxy();

      for (const path of ALL_PATHS) {
        const answer = await proxy(
          requestTo(path, { host: ACME_HOST, ...FORGED_ORGANIZATION_HEADERS }),
        );

        const overridden = (
          answer.headers.get("x-middleware-override-headers") ?? ""
        ).split(",");
        expect(overridden, path).not.toEqual([""]);
        expect(
          overridden.filter((name) =>
            name.startsWith("x-lemnaria-organization"),
          ),
          path,
        ).toEqual([]);
        expect(
          [...answer.headers.keys()].filter((name) =>
            name.startsWith("x-middleware-request-x-lemnaria-organization"),
          ),
          path,
        ).toEqual([]);
        expect(overridden, path).toContain("x-nonce");
      }
    },
  );
});
