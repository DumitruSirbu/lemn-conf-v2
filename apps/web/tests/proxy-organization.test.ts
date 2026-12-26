import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  HostResolution,
  OrganizationDirectory,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import roMessages from "../src/messages/ro.json";
import {
  ACCOUNT_PAGE_HEADERS,
  CONTENT_SECURITY_POLICY_MODE,
  cspResponseHeaderName,
  SHARE_VIEW_HEADERS,
} from "../src/lib/security-headers";
import { TRUSTED_HOST_SOURCE_VARIABLE } from "../src/lib/server/organization/host-source";
import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
  countingDirectory,
  directoryWithFallback,
  directoryWithoutFallback,
  LEMNARIA,
  SUSPENDED,
  SUSPENDED_HOST,
} from "./lib/server/organization/directory-for-tests";
import type { CountingDirectory } from "./lib/server/organization/directory-for-tests";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  seedSettings,
  SETTINGS_SLOT,
} from "./support/organization-settings-world";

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

const SUSPENDED_PAGES = ["/", "/ro", "/ro/privacy-notice"] as const;
const SUSPENDED_EMPTY_PATHS = [
  "/api/presets",
  API_ROUTE,
  "/api/presets/abc/image",
  "/api/staff/presets/abc/image",
] as const;
const RO_SUSPENDED_WORDS = [
  roMessages.designLoadError.suspendedTitle,
  roMessages.designLoadError.suspendedBody,
] as const;
const RU_SUSPENDED_WORDS = [
  "Эта страница временно недоступна",
  "Пожалуйста, зайди позже.",
] as const;

function expectNoPassOn(answer: Response): void {
  expect(answer.headers.get("x-middleware-next")).toBeNull();
  expect(answer.headers.get("x-middleware-override-headers")).toBeNull();
  expect(answer.headers.get("location")).toBeNull();
}

describe("proxy: a suspended organization (W1-4)", () => {
  beforeEach(() => {
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
  });

  it.each(SUSPENDED_PAGES)(
    "answers the page %s with a 503 in words, never stored and noindex, and forwards nothing",
    async (path) => {
      const proxy = await freshProxy();

      const answer = await proxy(requestTo(path, { host: SUSPENDED_HOST }));
      const html = await answer.text();

      expect(answer.status).toBe(503);
      expect(answer.headers.get("content-type")).toBe(
        "text/html; charset=utf-8",
      );
      expect(answer.headers.get("cache-control")).toBe("no-store");
      expect(answer.headers.get("x-robots-tag")).toBe("noindex");
      for (const sentence of RO_SUSPENDED_WORDS)
        expect(html).toContain(sentence);
      expectNoPassOn(answer);
    },
  );

  it.each(SUSPENDED_EMPTY_PATHS)(
    "answers %s, which no person reads, with an empty 503, never stored and noindex, and forwards nothing",
    async (path) => {
      const proxy = await freshProxy();

      const answer = await proxy(requestTo(path, { host: SUSPENDED_HOST }));

      expect(answer.status).toBe(503);
      expect(await answer.text()).toBe("");
      expect(answer.headers.get("content-type")).toBeNull();
      expect(answer.headers.get("cache-control")).toBe("no-store");
      expect(answer.headers.get("x-robots-tag")).toBe("noindex");
      expectNoPassOn(answer);
    },
  );

  it.each([undefined, "vercel"])(
    "gives the suspended answer of an account page the headers of every refusal of a page, whether a network source is named or not (%s)",
    async (networkSource) => {
      if (networkSource !== undefined) {
        vi.stubEnv("CLIENT_NETWORK_SOURCE", networkSource);
      }
      const proxy = await freshProxy();

      const answer = await proxy(
        requestTo("/ro/account/login", { host: SUSPENDED_HOST }),
      );

      expect(answer.status).toBe(503);
      expect(answer.headers.get("x-robots-tag")).toBe("noindex");
      expect(answer.headers.get("cache-control")).toBe("no-store");
      expect(answer.headers.get("content-type")).toBe(
        "text/html; charset=utf-8",
      );
    },
  );

  it("hits no limiter on a counted page: the 503 comes before any count", async () => {
    vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
    const proxy = await freshProxy();

    const answer = await proxy(requestTo("/ro", { host: SUSPENDED_HOST }));

    expect(answer.status).toBe(503);
    expect(pageLimiter.refusalOfPageRead).not.toHaveBeenCalled();
  });

  it.each(["/ru", "/ru/privacy-notice", "/ru/d/V1StGXR8Z5jdHi6BmyT_a"])(
    "tells %s in Russian, with the page's language declared",
    async (path) => {
      const proxy = await freshProxy();

      const answer = await proxy(requestTo(path, { host: SUSPENDED_HOST }));
      const html = await answer.text();

      expect(answer.status).toBe(503);
      expect(html).toContain('<html lang="ru">');
      for (const sentence of RU_SUSPENDED_WORDS)
        expect(html).toContain(sentence);
      for (const sentence of RO_SUSPENDED_WORDS)
        expect(html).not.toContain(sentence);
    },
  );

  it.each(["/", "/xx", "/xx/privacy-notice", "/rox", "/r"])(
    "tells %s, whose first segment is no offered language, in the default language",
    async (path) => {
      const proxy = await freshProxy();

      const answer = await proxy(requestTo(path, { host: SUSPENDED_HOST }));
      const html = await answer.text();

      expect(answer.status).toBe(503);
      expect(html).toContain('<html lang="ro">');
      for (const sentence of RO_SUSPENDED_WORDS)
        expect(html).toContain(sentence);
    },
  );

  it.each(["/apiary", "/api-docs", "/ro/api", "/ro/api/presets", "/ru/api"])(
    "reads %s as a page, since only a first segment of exactly `api` is a route",
    async (path) => {
      const proxy = await freshProxy();

      const answer = await proxy(requestTo(path, { host: SUSPENDED_HOST }));

      expect(answer.status).toBe(503);
      expect(answer.headers.get("content-type")).toBe(
        "text/html; charset=utf-8",
      );
      expect(await answer.text()).not.toBe("");
    },
  );

  it.each(["/api", "/api/", "/api/presets/abc/image/"])(
    "reads %s as a route and answers it with an empty 503",
    async (path) => {
      const proxy = await freshProxy();

      const answer = await proxy(requestTo(path, { host: SUSPENDED_HOST }));

      expect(answer.status).toBe(503);
      expect(await answer.text()).toBe("");
      expect(answer.headers.get("content-type")).toBeNull();
    },
  );

  it("gives no reason and no organization name, loads nothing and runs nothing", async () => {
    const proxy = await freshProxy();

    const answer = await proxy(requestTo("/ro", { host: SUSPENDED_HOST }));
    const html = await answer.text();

    expect(html).not.toMatch(/suspend/i);
    expect(html).not.toContain(SUSPENDED.displayName);
    expect(html).not.toContain(SUSPENDED_HOST);
    expect(html).not.toMatch(/<script|<link|<img|<iframe|src=|href=/i);
  });

  it("answers a HEAD request as it answers a GET: 503, never stored, noindex, the page's type", async () => {
    const proxy = await freshProxy();
    const head = new NextRequest(new URL("/ro", "https://lemnaria.test"), {
      method: "HEAD",
      headers: { host: SUSPENDED_HOST },
    });

    const answer = await proxy(head);

    expect(answer.status).toBe(503);
    expect(answer.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(answer.headers.get("x-robots-tag")).toBe("noindex");
    expectNoPassOn(answer);
  });

  it("answers an empty 503 with the same headers when the page's words cannot load, and still hits no limiter", async () => {
    vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.doMock("@/lib/server/organization/suspended-page", () => {
      throw new Error("the page's module cannot load");
    });
    const proxy = await freshProxy();

    try {
      const answer = await proxy(requestTo("/ro", { host: SUSPENDED_HOST }));

      expect(answer.status).toBe(503);
      expect(await answer.text()).toBe("");
      expect(answer.headers.get("content-type")).toBeNull();
      expect(answer.headers.get("cache-control")).toBe("no-store");
      expect(answer.headers.get("x-robots-tag")).toBe("noindex");
      expect(pageLimiter.refusalOfPageRead).not.toHaveBeenCalled();
      expect(warn.mock.calls).toEqual([
        [
          "[organization]",
          { event: "suspended-page-unavailable", errorName: "Error" },
        ],
      ]);
    } finally {
      vi.doUnmock("@/lib/server/organization/suspended-page");
    }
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
    "answers the 503 page in words with noindex and the page's headers, and counts nothing: %s, no host source",
    async (path, robotsTag) => {
      useDirectory(countingDirectory(directoryWhoseFallbackIsSuspended()));
      const proxy = await freshProxy();

      const answer = await proxy(requestTo(path));

      expect(answer.status).toBe(503);
      expect(answer.headers.get("content-type")).toBe(
        "text/html; charset=utf-8",
      );
      expect(await answer.text()).toContain(RO_SUSPENDED_WORDS[0]);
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

/** The organization's languages (M23 W2 S3, D5): the `307` is the proxy's, and next-intl is narrowed only after it. */
describe("proxy: the languages an organization offers (W2-2)", () => {
  const A_DESIGN = "/ro/d/V1StGXR8Z5jdHi6BmyT_a";
  const LATE_MS = 300;

  function offering(
    host: string,
    locales: readonly string[],
    defaultLocale: string,
  ): { host: string } {
    const organization = host === BETA_HOST ? BETA : ACME;
    seedSettings(organization.id, {
      ...LEMNARIA_SETTINGS,
      locales,
      defaultLocale,
    });
    return { host };
  }

  function offeringRussianOnly() {
    return offering(ACME_HOST, ["ru"], "ru");
  }

  /** The `Location` of a redirect, parsed against the request's own address. */
  function locationOf(answer: Response): URL {
    return new URL(
      answer.headers.get("location") ?? "",
      "https://lemnaria.test",
    );
  }

  function silenceWarnings() {
    return vi.spyOn(console, "warn").mockImplementation(() => undefined);
  }

  beforeEach(() => {
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
    silenceWarnings();
  });

  it("answers 307 to the same path and the same parameters in the default language, a repeated one included", async () => {
    const headers = offeringRussianOnly();
    const proxy = await freshProxy();

    const answer = await proxy(requestTo("/ro/plain?a=1&a=2&b=%20x", headers));

    const location = locationOf(answer);
    expect(answer.status).toBe(307);
    expect(location.pathname).toBe("/ru/plain");
    expect(location.searchParams.getAll("a")).toEqual(["1", "2"]);
    expect(location.searchParams.get("b")).toBe(" x");
    expect([...location.searchParams.keys()].sort()).toEqual(["a", "a", "b"]);
  });

  it.each([
    "/ro",
    "/ro/account/login",
    "/ro/staff/kitchens",
    "/ro/privacy-notice",
    "/ro/configurator/room",
    A_DESIGN,
    "/ro/s/abcdefghijkl",
  ])(
    "answers 307 to the same path under /ru for %s: every page path, not only the customer's",
    async (path) => {
      const headers = offeringRussianOnly();
      const proxy = await freshProxy();

      const answer = await proxy(requestTo(path, headers));

      expect(answer.status).toBe(307);
      expect(locationOf(answer).pathname).toBe(path.replace("/ro", "/ru"));
    },
  );

  it("ends on /ru in one redirect for / with a Romanian cookie and a Romanian Accept-Language", async () => {
    const headers = offeringRussianOnly();
    const proxy = await freshProxy();
    const asked = {
      ...headers,
      cookie: "NEXT_LOCALE=ro",
      "accept-language": "ro",
    };

    const first = await proxy(requestTo("/", asked));
    const second = await proxy(requestTo(locationOf(first).pathname, asked));

    expect(first.status).toBe(307);
    expect(locationOf(first).pathname).toBe("/ru");
    expect(second.status).toBe(200);
    expect(second.headers.get("location")).toBeNull();
  });

  it("sends / to the row's own default, not the platform's: {ro,ru} with the default ru is /ru", async () => {
    const headers = offering(ACME_HOST, ["ro", "ru"], "ru");
    const proxy = await freshProxy();

    const answer = await proxy(requestTo("/", headers));

    expect(locationOf(answer).pathname).toBe("/ru");
  });

  it("gives the redirect the page's own headers: the policy, the share view's and the account page's", async () => {
    const headers = offeringRussianOnly();
    const proxy = await freshProxy();

    const share = await proxy(requestTo("/ro/s/abcdefghijkl", headers));
    const account = await proxy(requestTo("/ro/account/login", headers));

    const policy = cspResponseHeaderName(CONTENT_SECURITY_POLICY_MODE);
    expect(share.headers.has(policy)).toBe(true);
    for (const { key, value } of SHARE_VIEW_HEADERS) {
      expect(share.headers.get(key), key).toBe(value);
    }
    for (const { key, value } of ACCOUNT_PAGE_HEADERS) {
      expect(account.headers.get(key), key).toBe(value);
    }
  });

  it.each([
    "/ru/ro/plain",
    "/ru",
    "/api/presets",
    "/internal/scene-shot",
    "/api/cron/prune-rate-limits",
  ])("leaves %s alone under {ru}", async (path) => {
    const headers = offeringRussianOnly();
    const proxy = await freshProxy();

    const answer = await proxy(requestTo(path, headers));

    expect(answer.status).toBe(200);
    expect(answer.headers.get("location")).toBeNull();
  });

  it("serves /ro and /ru both when the organization offers both", async () => {
    const headers = offering(ACME_HOST, ["ro", "ru"], "ro");
    const proxy = await freshProxy();

    for (const path of ["/ro", "/ru"]) {
      const answer = await proxy(requestTo(path, headers));

      expect(answer.status, path).toBe(200);
      expect(answer.headers.get("location"), path).toBeNull();
    }
  });

  it("serves Lemnaria exactly as before: its row names both languages, and an unmapped host is its fallback", async () => {
    const proxy = await freshProxy();

    for (const path of ["/ro", "/ru", "/ro/account/login"]) {
      const answer = await proxy(requestTo(path, { host: "unmapped.example" }));

      expect(answer.status, path).toBe(200);
      expect(answer.headers.get("location"), path).toBeNull();
    }
  });

  it("keeps A's languages from B: A {ru} redirects, B {ro,ru} serves, and each is read once for three requests", async () => {
    const aHeaders = offeringRussianOnly();
    const bHeaders = offering(BETA_HOST, ["ro", "ru"], "ro");
    const aStore = probeSettingsStore(ACME.id, () =>
      Promise.resolve({
        ...LEMNARIA_SETTINGS,
        locales: ["ru"],
        defaultLocale: "ru",
      }),
    );
    const bStore = probeSettingsStore(BETA.id, () =>
      Promise.resolve({ ...LEMNARIA_SETTINGS }),
    );
    const proxy = await freshProxy();

    const answers = [];
    for (const headers of [aHeaders, bHeaders, aHeaders, bHeaders, aHeaders]) {
      answers.push((await proxy(requestTo("/ro", headers))).status);
    }

    expect(answers).toEqual([307, 200, 307, 200, 307]);
    expect([aStore.reads(), bStore.reads()]).toEqual([1, 1]);
  });

  it("does not count a page it redirects, and counts the one it serves, under a network source", async () => {
    vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
    const headers = offeringRussianOnly();
    const proxy = await freshProxy();

    const redirected = await proxy(requestTo("/ro", headers));
    expect(redirected.status).toBe(307);
    expect(pageLimiter.refusalOfPageRead).not.toHaveBeenCalled();

    const served = await proxy(requestTo("/ru", headers));
    expect(served.status).toBe(200);
    expect(pageLimiter.refusalOfPageRead).toHaveBeenCalledTimes(1);
  });

  it("answers a misspelled locale 404, as before, and not a redirect", async () => {
    const headers = offeringRussianOnly();
    const proxy = await freshProxy();

    const answer = await proxy(requestTo("/RO/plain", headers));

    expect(answer.status).toBe(404);
  });

  it("cannot loop on doubled slashes: the path it redirects to begins with the default language", async () => {
    const headers = offeringRussianOnly();
    const proxy = await freshProxy();

    const answer = await proxy(
      new NextRequest("https://lemnaria.test//ro/plain", { headers }),
    );

    expect(answer.status).toBe(307);
    expect(locationOf(answer).pathname).toBe("/ru/plain");
  });

  it("refuses a suspended organization with 503 and never a redirect, though its row offers another language only", async () => {
    seedSettings(SUSPENDED.id, {
      ...LEMNARIA_SETTINGS,
      locales: ["ru"],
      defaultLocale: "ru",
    });
    const proxy = await freshProxy();

    const suspended = await proxy(requestTo("/ro", { host: SUSPENDED_HOST }));

    expect(suspended.status).toBe(503);
    expect(suspended.headers.get("location")).toBeNull();
  });

  it("never redirects to a default the organization does not offer, whatever the shared slot holds", async () => {
    const proxy = await freshProxy();
    (globalThis as Record<symbol, unknown>)[SETTINGS_SLOT] = {
      [String(ACME.id)]: {
        settings: {
          ...LEMNARIA_SETTINGS,
          locales: ["ru"],
          defaultLocale: "ro",
        },
        askedAtMs: Date.now(),
      },
    };

    const answer = await proxy(requestTo("/ro", { host: ACME_HOST }));

    expect(answer.status).toBe(200);
    expect(answer.headers.get("location")).toBeNull();
  });

  describe("settings that cannot be read enforce nothing (parent 5.2)", () => {
    function unreadable() {
      return [
        ["no row", () => undefined],
        [
          "a row that offers only a language the platform does not serve",
          () => offering(ACME_HOST, ["en"], "en"),
        ],
        [
          "a row whose default is not served",
          () =>
            probeSettingsStore(ACME.id, () =>
              Promise.resolve({
                ...LEMNARIA_SETTINGS,
                locales: ["ru", "xx"],
                defaultLocale: "xx",
              }),
            ),
        ],
        [
          "a store that fails",
          () =>
            probeSettingsStore(ACME.id, () =>
              Promise.reject(new Error("the database is down")),
            ),
        ],
      ] as const;
    }

    it.each(unreadable())(
      "serves /ro with no redirect and no 404, and /ru and an account page too, for %s",
      async (_name, arrange) => {
        arrange();
        const proxy = await freshProxy();

        for (const path of ["/ro", "/ru", "/ro/account/login", A_DESIGN]) {
          const answer = await proxy(requestTo(path, { host: ACME_HOST }));

          expect(answer.status, path).toBe(200);
          expect(answer.headers.get("location"), path).toBeNull();
        }
      },
    );

    it("serves ten requests in a row while the store is down, none a 503 or a redirect, each asking the store again", async () => {
      const store = probeSettingsStore(ACME.id, () =>
        Promise.reject(new Error("the database is down")),
      );
      const proxy = await freshProxy();

      const statuses: number[] = [];
      for (let request = 0; request < 10; request += 1) {
        statuses.push(
          (await proxy(requestTo("/ro", { host: ACME_HOST }))).status,
        );
      }

      expect(statuses).toEqual(Array<number>(10).fill(200));
      expect(store.reads()).toBe(10);
    });

    it("serves on at 300 ms when the store never answers, with one line naming the organization and the error, never the host", async () => {
      const warn = silenceWarnings();
      const proxy = await freshProxy();
      await proxy(requestTo(API_ROUTE, { host: ACME_HOST }));
      probeSettingsStore(ACME.id, () => new Promise(() => undefined));
      warn.mockClear();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      let answer: Response | undefined;
      void Promise.resolve(proxy(requestTo("/ro", { host: ACME_HOST }))).then(
        (response) => {
          answer = response;
        },
      );

      await vi.advanceTimersByTimeAsync(LATE_MS - 1);
      expect(answer).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);

      expect(answer?.status).toBe(200);
      expect(answer?.headers.get("location")).toBeNull();
      expect(warn.mock.calls).toEqual([
        [
          "[organization]",
          {
            event: "organization-settings-unavailable",
            organizationId: ACME.id,
            errorName: "ReadDeadlinePassedError",
          },
        ],
      ]);
      expect(JSON.stringify(warn.mock.calls)).not.toContain(ACME_HOST);
    });

    it("never turns a slow settings read into a refusal: the host was resolved, and the page is served", async () => {
      const proxy = await freshProxy();
      await proxy(requestTo(API_ROUTE, { host: SUSPENDED_HOST }));
      probeSettingsStore(ACME.id, () => new Promise(() => undefined));
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      let status: number | undefined;
      void Promise.resolve(proxy(requestTo("/ro", { host: ACME_HOST }))).then(
        (response) => {
          status = response.status;
        },
      );

      await vi.advanceTimersByTimeAsync(LATE_MS);

      expect(status).toBe(200);
    });
  });

  describe("what the language rule adds to a request", () => {
    it("asks the store once for a request and no more for the requests that follow within the lifetime, so a warm request waits on no timer", async () => {
      offeringRussianOnly();
      const store = probeSettingsStore(ACME.id, () =>
        Promise.resolve({
          ...LEMNARIA_SETTINGS,
          locales: ["ru"],
          defaultLocale: "ru",
        }),
      );
      const proxy = await freshProxy();
      await proxy(requestTo("/ro", { host: ACME_HOST }));
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

      const answer = await proxy(requestTo("/ro", { host: ACME_HOST }));

      expect(answer.status).toBe(307);
      expect(store.reads()).toBe(1);
    });

    it("reads no settings, and loads no reader, with no host source, a cron path, a refused host or a misconfigured one", async () => {
      vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, undefined);
      const store = probeSettingsStore(ACME.id, () =>
        Promise.resolve(LEMNARIA_SETTINGS),
      );
      const fallbackStore = probeSettingsStore(LEMNARIA.id, () =>
        Promise.resolve(LEMNARIA_SETTINGS),
      );
      const suspendedStore = probeSettingsStore(SUSPENDED.id, () =>
        Promise.resolve(LEMNARIA_SETTINGS),
      );
      const proxy = await freshProxy();

      const answer = proxy(requestTo("/ro", { host: ACME_HOST }));
      expect(answer).not.toBeInstanceOf(Promise);
      vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
      await proxy(
        requestTo("/api/cron/prune-rate-limits", { host: ACME_HOST }),
      );
      await proxy(requestTo("/ro", { host: SUSPENDED_HOST }));
      vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "Host");
      await proxy(requestTo("/ro", { host: ACME_HOST }));

      expect(
        [store, fallbackStore, suspendedStore].map((probe) => probe.reads()),
      ).toEqual([0, 0, 0]);
    });
  });
});
