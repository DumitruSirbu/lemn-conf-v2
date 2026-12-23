import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  HostResolution,
  OrganizationDirectory,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CONTENT_SECURITY_POLICY_MODE,
  cspResponseHeaderName,
} from "../src/lib/security-headers";
import { TRUSTED_HOST_SOURCE_VARIABLE } from "../src/lib/server/organization/host-source";
import {
  ACME_HOST,
  BETA_HOST,
  countingDirectory,
  directoryWithFallback,
  directoryWithoutFallback,
  LEMNARIA,
  SUSPENDED_HOST,
} from "./lib/server/organization/directory-for-tests";
import type { CountingDirectory } from "./lib/server/organization/directory-for-tests";

const world = vi.hoisted(() => ({ directory: undefined as unknown }));

const pageLimiter = vi.hoisted(() => ({
  refusalOfPageRead: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/server/organization/organization-directory-instance", () => ({
  getOrganizationDirectory: () => world.directory,
}));

vi.mock("@/lib/server/rate-limit/page-limit-response", () => pageLimiter);

const RESOLVER_MODULE = "@/lib/server/organization/organization-of-request";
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
  pageLimiter.refusalOfPageRead.mockClear();
  useDirectory(countingDirectory(directoryWithFallback()));
});

afterEach(() => {
  vi.doUnmock(RESOLVER_MODULE);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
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

const SUSPENDED_PATHS = [
  "/",
  "/ro",
  "/ro/privacy-notice",
  "/api/presets",
  API_ROUTE,
] as const;

describe("proxy: a suspended organization (W1-4)", () => {
  beforeEach(() => {
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
  });

  it.each(SUSPENDED_PATHS)(
    "answers %s with an empty 503 and noindex, never the fallback's page, and forwards nothing",
    async (path) => {
      const proxy = await freshProxy();

      const answer = await proxy(requestTo(path, { host: SUSPENDED_HOST }));

      expect(answer.status).toBe(503);
      expect(await answer.text()).toBe("");
      expect(answer.headers.get("x-robots-tag")).toBe("noindex");
      expect(answer.headers.get("x-middleware-next")).toBeNull();
      expect(answer.headers.get("x-middleware-override-headers")).toBeNull();
      expect(answer.headers.get("location")).toBeNull();
    },
  );

  it("hits no limiter on a counted page: the 503 comes before any count", async () => {
    vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
    const proxy = await freshProxy();

    const answer = await proxy(requestTo("/ro", { host: SUSPENDED_HOST }));

    expect(answer.status).toBe(503);
    expect(pageLimiter.refusalOfPageRead).not.toHaveBeenCalled();
  });

  it.each(["/api/cron/prune-rate-limits", "/api/cron/backup-presets"])(
    "lets %s reach its route on a suspended host and on an unmapped one, asking the directory nothing",
    async (path) => {
      const directory = useDirectory(
        countingDirectory(directoryWithoutFallback()),
      );
      const proxy = await freshProxy();

      for (const host of [SUSPENDED_HOST, "unmapped.example"]) {
        const answer = await proxy(requestTo(path, { host }));

        expect(answer.status, host).toBe(200);
        expect(answer.headers.get("x-middleware-next"), host).toBe("1");
      }
      expect(directory.askedHosts).toEqual([]);
    },
  );
});

describe("proxy: a suspended organization on a counted page read (W1-4)", () => {
  const SHARE_PATH = "/ro/s/abcdefghijkl";

  function directoryWhoseFallbackIsSuspended(): OrganizationDirectory {
    return new FakeOrganizationDirectory({
      organizations: [{ ...LEMNARIA, status: "suspended" }],
      domains: [],
    });
  }

  beforeEach(() => {
    vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
  });

  /** The share view's own headers say `noindex, nofollow`, and overwrite the plain tag. */
  it.each([
    ["/ro", "noindex"],
    ["/ro/d/V1StGXR8Z5jdHi6BmyT_a", "noindex"],
    [SHARE_PATH, "noindex, nofollow"],
  ])(
    "answers an empty 503 with noindex and the page's headers, and counts nothing: %s, no host source",
    async (path, robotsTag) => {
      useDirectory(countingDirectory(directoryWhoseFallbackIsSuspended()));
      const proxy = await freshProxy();

      const answer = await proxy(requestTo(path));

      expect(answer.status).toBe(503);
      expect(await answer.text()).toBe("");
      expect(answer.headers.get("x-robots-tag")).toBe(robotsTag);
      expect(
        answer.headers.has(cspResponseHeaderName(CONTENT_SECURITY_POLICY_MODE)),
      ).toBe(true);
      expect(answer.headers.get("x-middleware-next")).toBeNull();
      expect(pageLimiter.refusalOfPageRead).not.toHaveBeenCalled();
    },
  );

  it("refuses in the counted read when the pre-check was late: the second ask answers suspended", async () => {
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const inner = directoryWithFallback();
    let asks = 0;
    useDirectory({
      listOrganizations: (filter) => inner.listOrganizations(filter),
      resolveHost: (host) => {
        asks += 1;
        return asks === 1
          ? new Promise<HostResolution>(() => undefined)
          : inner.resolveHost(host);
      },
    } as CountingDirectory);
    const proxy = await freshProxy();
    await proxy(requestTo(API_ROUTE, { host: ACME_HOST }));
    asks = 0;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const answering = proxy(requestTo("/ro", { host: SUSPENDED_HOST }));
    await vi.advanceTimersByTimeAsync(PRE_CHECK_DEADLINE_MS);
    const answer = await answering;

    expect(asks).toBe(2);
    expect(answer.status).toBe(503);
    expect(answer.headers.get("x-robots-tag")).toBe("noindex");
    expect(pageLimiter.refusalOfPageRead).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

const PRE_CHECK_DEADLINE_MS = 300;
const ANSWERED_IN_TIME_MS = 250;
const NEVER = Symbol("the directory never answers");

describe("proxy: the pre-check's deadline (D8)", () => {
  const HOSTILE_HOST = "never-answers.example";

  /** After `delayMs` of the faked clock, or never; over the usual fake. */
  function directoryAnsweringAfter(
    delayMs: number | typeof NEVER,
  ): CountingDirectory {
    const inner = countingDirectory(directoryWithFallback());
    return {
      askedHosts: inner.askedHosts,
      listOrganizations: (filter) => inner.listOrganizations(filter),
      resolveHost: (host) =>
        delayMs === NEVER
          ? new Promise<HostResolution>(() => undefined)
          : new Promise((resolve) => {
              setTimeout(() => {
                resolve(inner.resolveHost(host));
              }, delayMs);
            }),
    };
  }

  /** Modules are loaded by a first request, because a faked clock cannot load them. */
  async function warmedProxy() {
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const proxy = await freshProxy();
    await proxy(requestTo(API_ROUTE, { host: ACME_HOST }));
    warn.mockClear();
    pageLimiter.refusalOfPageRead.mockClear();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    return { proxy, warn };
  }

  function servedStatusOf(
    answer: Response | Promise<Response>,
  ): () => number | undefined {
    let status: number | undefined;
    void Promise.resolve(answer).then((response) => {
      status = response.status;
    });
    return () => status;
  }

  it("goes on at 300 ms when the directory never answers, with one line and no host in it", async () => {
    const { proxy, warn } = await warmedProxy();
    useDirectory(directoryAnsweringAfter(NEVER));

    const status = servedStatusOf(
      proxy(requestTo(API_ROUTE, { host: HOSTILE_HOST })),
    );
    await vi.advanceTimersByTimeAsync(PRE_CHECK_DEADLINE_MS - 1);
    expect(status()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);

    expect(status()).toBe(200);
    expect(warn.mock.calls).toEqual([
      [
        "[organization]",
        {
          event: "host-resolution-unavailable",
          errorName: "ReadDeadlinePassedError",
        },
      ],
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(
      /never-answers|lemnaria\.test|read deadline passed/i,
    );
  });

  it("says it once for the process, however many requests are late", async () => {
    const { proxy, warn } = await warmedProxy();
    useDirectory(directoryAnsweringAfter(NEVER));

    for (let request = 0; request < 3; request += 1) {
      const status = servedStatusOf(
        proxy(requestTo(API_ROUTE, { host: HOSTILE_HOST })),
      );
      await vi.advanceTimersByTimeAsync(PRE_CHECK_DEADLINE_MS);
      expect(status()).toBe(200);
    }

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("refuses on an answer that comes in time: a suspended host answered at 250 ms is a 503", async () => {
    const { proxy, warn } = await warmedProxy();
    useDirectory(directoryAnsweringAfter(ANSWERED_IN_TIME_MS));

    const status = servedStatusOf(
      proxy(requestTo(API_ROUTE, { host: SUSPENDED_HOST })),
    );
    await vi.advanceTimersByTimeAsync(ANSWERED_IN_TIME_MS - 1);
    expect(status()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);

    expect(status()).toBe(503);
    expect(warn).not.toHaveBeenCalled();
  });

  it("does not refuse on an answer that comes after the deadline: the request already went on", async () => {
    const { proxy } = await warmedProxy();
    useDirectory(directoryAnsweringAfter(PRE_CHECK_DEADLINE_MS + 1));

    const status = servedStatusOf(
      proxy(requestTo(API_ROUTE, { host: SUSPENDED_HOST })),
    );
    await vi.advanceTimersByTimeAsync(PRE_CHECK_DEADLINE_MS);

    expect(status()).toBe(200);
    await vi.advanceTimersByTimeAsync(10);
    expect(status()).toBe(200);
  });

  it("serves and counts a page whose directory answers at 250 ms: each of the two checks has its own 300 ms", async () => {
    vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
    const { proxy, warn } = await warmedProxy();
    useDirectory(directoryAnsweringAfter(ANSWERED_IN_TIME_MS));

    const status = servedStatusOf(proxy(requestTo("/ro", { host: ACME_HOST })));
    await vi.advanceTimersByTimeAsync(ANSWERED_IN_TIME_MS * 2);

    expect(status()).toBe(200);
    expect(pageLimiter.refusalOfPageRead).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it("serves a counted page uncounted within twice the deadline when the directory never answers, with one line", async () => {
    vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
    const { proxy, warn } = await warmedProxy();
    useDirectory(directoryAnsweringAfter(NEVER));

    const status = servedStatusOf(
      proxy(requestTo("/ro", { host: HOSTILE_HOST })),
    );
    await vi.advanceTimersByTimeAsync(PRE_CHECK_DEADLINE_MS * 2 - 1);
    expect(status()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);

    expect(status()).toBe(200);
    expect(pageLimiter.refusalOfPageRead).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("never-answers");
  });

  it("starts after the resolver's modules have loaded: a slow load is not a late directory", async () => {
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const proxy = await freshProxy();
    const slowLoadMs = PRE_CHECK_DEADLINE_MS + 150;
    vi.doMock(RESOLVER_MODULE, async (importOriginal) => {
      const original = await importOriginal();
      await new Promise((resolve) => {
        setTimeout(resolve, slowLoadMs);
      });
      return original;
    });

    const answer = await proxy(requestTo(API_ROUTE, { host: SUSPENDED_HOST }));

    expect(answer.status).toBe(503);
    expect(warn).not.toHaveBeenCalled();
  });
});
