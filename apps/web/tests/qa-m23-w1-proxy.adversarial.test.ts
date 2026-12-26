import fc from "fast-check";
import type {
  HostResolution,
  OrganizationDirectory,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import roMessages from "../src/messages/ro.json";
import { TRUSTED_HOST_SOURCE_VARIABLE } from "../src/lib/server/organization/host-source";
import {
  ACME_HOST,
  countingDirectory,
  directoryWithFallback,
  directoryWithoutFallback,
  SUSPENDED_HOST,
} from "./lib/server/organization/directory-for-tests";
import type { CountingDirectory } from "./lib/server/organization/directory-for-tests";

/**
 * M23 W1 S4, adversarial QA (part B): the proxy's suspension answer, its pre-check deadline and its forwarded-host
 * delete, on the paths and in the spellings a client can choose. Fakes only: no database, no network.
 */

const world = vi.hoisted(() => ({ directory: undefined as unknown }));
const pageLimiter = vi.hoisted(() => ({
  refusalOfPageRead: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/server/organization/organization-directory-instance", () => ({
  getOrganizationDirectory: () => world.directory,
}));
vi.mock("@/lib/server/rate-limit/page-limit-response", () => pageLimiter);

const RESOLVER_MODULE = "@/lib/server/organization/organization-of-request";
const EVIL = "evil.example";
const REAL_HOST = "shop.example";
const DEADLINE_MS = 300;

async function freshProxy() {
  vi.resetModules();
  return (await import("../src/proxy")).proxy;
}

function requestTo(
  path: string,
  headers: HeadersInit = {},
  method = "GET",
): NextRequest {
  return new NextRequest(new URL(path, "https://lemnaria.test"), {
    headers,
    method,
  });
}

function useDirectory(directory: OrganizationDirectory): void {
  world.directory = directory;
}

function everyHeaderText(response: Response): string[] {
  return [...response.headers].flatMap(([name, value]) => [name, value]);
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

describe("a suspended organization is a 503 on every method and every request shape", () => {
  const PATHS = [
    "/",
    "/ro",
    "/ru",
    "/ro/privacy-notice",
    "/ro/configurator/room",
    "/ro/configurator/configure",
    "/ro/d/V1StGXR8Z5jdHi6BmyT_a",
    "/ro/d/V1StGXR8Z5jdHi6BmyT_a/review",
    "/ro/s/abcdefghijkl",
    "/ro/account/login",
    "/ro/account/kitchens",
    "/ro/staff/kitchens",
    "/ro/staff/catalog/cabinets",
    "/api/presets",
    "/api/presets/3/image",
    "/api/designs",
    "/api/contact-submissions",
    "/api/csp-reports",
    "/api/account/login",
    "/api/staff/kitchens",
    "/api/cronx",
    "/api/cron",
    "/ro/api/cron/prune-rate-limits",
    "/_not-found",
    "/_global-error",
    "/_next/data/build/ro.json",
    "/does/not/exist",
    "/RO",
    "/%72o",
  ] as const;
  const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
  const RSC_SHAPES: readonly HeadersInit[] = [
    {},
    { rsc: "1" },
    { rsc: "1", "next-router-prefetch": "1" },
    { rsc: "1", "next-router-state-tree": "%5B%22%22%5D", "next-url": "/ro" },
    { "next-action": "00abc", accept: "text/x-component" },
  ];

  const RO_TITLE = roMessages.designLoadError.suspendedTitle;
  const RU_TITLE = "Эта страница временно недоступна";

  /** What the suspended host's answer to a path must say: nothing for a route, two sentences for a page. */
  function wordsExpectedAt(path: string): string | undefined {
    if (path.split("/")[1] === "api") return undefined;
    return path === "/ru" ? RU_TITLE : RO_TITLE;
  }

  it.each([undefined, "none-needed"])(
    "answers a 503 never stored, with noindex and nothing passed on, for every path, method and RSC shape on the suspended host: empty for a route, two sentences for a page (network source %j)",
    async (networkSource) => {
      vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
      if (networkSource !== undefined) {
        vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
      }
      const proxy = await freshProxy();
      const wrong: string[] = [];

      for (const path of PATHS) {
        const words = wordsExpectedAt(path);
        for (const method of METHODS) {
          for (const shape of RSC_SHAPES) {
            const headers = new Headers(shape);
            headers.set("host", SUSPENDED_HOST);
            const answer = await proxy(requestTo(path, headers, method));
            const robots = answer.headers.get("x-robots-tag");
            const body = await answer.text();
            const isRefusal =
              answer.status === 503 &&
              (words === undefined
                ? body === "" && answer.headers.get("content-type") === null
                : body.includes(words) &&
                  answer.headers.get("content-type") ===
                    "text/html; charset=utf-8") &&
              (answer.headers.get("cache-control") ?? "").includes(
                "no-store",
              ) &&
              robots !== null &&
              robots.includes("noindex") &&
              answer.headers.get("x-middleware-next") === null &&
              answer.headers.get("location") === null;
            if (!isRefusal) {
              wrong.push(
                `${method} ${path} ${JSON.stringify(shape)}: ${String(answer.status)}`,
              );
            }
          }
        }
      }

      expect(wrong).toEqual([]);
    },
    60_000,
  );

  it.each([
    ["upper case", "SUSPENDED.EXAMPLE"],
    ["with the https port", "suspended.example:443"],
    ["with a high port", "Suspended.Example:8443"],
  ])(
    "answers 503, never the fallback, for the suspended host written %s",
    async (_name, written) => {
      vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
      const proxy = await freshProxy();

      const answer = await proxy(requestTo("/ro", { host: written }));

      expect(answer.status).toBe(503);
    },
  );

  it("is not turned into a 200 for the suspended host by a forwarded host that names an active one", async () => {
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
    const proxy = await freshProxy();

    for (const forwarded of [ACME_HOST, `${ACME_HOST}, ${SUSPENDED_HOST}`]) {
      const answer = await proxy(
        requestTo("/ro", {
          host: SUSPENDED_HOST,
          "x-forwarded-host": forwarded,
        }),
      );

      expect(answer.status, forwarded).toBe(503);
    }
  });

  it("stays a plain 404 with no noindex for an unmapped host, so only suspension carries the 503", async () => {
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
    useDirectory(countingDirectory(directoryWithoutFallback()));
    const proxy = await freshProxy();

    const answer = await proxy(requestTo("/ro", { host: "unmapped.example" }));

    expect(answer.status).toBe(404);
    expect(answer.headers.get("x-robots-tag")).toBeNull();
  });
});

describe("the cron exemption is exact, and a suspended host reaches no organization's page by a cron-shaped path", () => {
  const BASE = "https://lemnaria.test";
  const CRON_SHAPE = /^\/api\/cron\/[^/]+/;

  async function isExempt(
    proxy: Awaited<ReturnType<typeof freshProxy>>,
    directory: CountingDirectory,
    path: string,
    host: string,
  ): Promise<boolean> {
    (directory.askedHosts as string[]).length = 0;
    const answer = await proxy(requestTo(path, { host }));
    return answer.status === 200 && directory.askedHosts.length === 0;
  }

  it.each([
    ["/api/cron/prune-rate-limits", true],
    ["/api/cron/prune-rate-limits/", true],
    ["/api/cron/anything/else", true],
    ["/api/cron", false],
    ["/api/cron/", false],
    ["/api/cron//x", false],
    ["//api/cron/x", false],
    ["/API/cron/x", false],
    ["/api/CRON/x", false],
    ["/api/%63ron/x", false],
    ["/api/cron%2Fx", false],
    ["/api%2Fcron/x", false],
    ["/api/cronx", false],
    ["/ro/api/cron/x", false],
    ["/api/cron/../designs", false],
    ["/api/cron/%2e%2e/designs", false],
    ["/api/cron/%2E%2E/designs", false],
    ["/api/cron/./../presets", false],
    ["/api/cron/x/../../designs", false],
    ["/api\\cron\\x", true],
    ["/api/cron/x/..", false],
  ])(
    "%s on an unmapped host, no fallback: exempt is %s, after the URL's own normalisation",
    async (path, expected) => {
      vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
      const directory = countingDirectory(directoryWithoutFallback());
      useDirectory(directory);
      const proxy = await freshProxy();

      const exempt = await isExempt(proxy, directory, path, "unmapped.example");

      expect(exempt, `${path} -> ${new URL(path, BASE).pathname}`).toBe(
        expected,
      );
    },
  );

  it("property: the proxy exempts a path from the host check exactly when its normalised path is /api/cron/{name}...", async () => {
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
    const directory = countingDirectory(directoryWithoutFallback());
    useDirectory(directory);
    const proxy = await freshProxy();
    const segment = fc.constantFrom(
      "api",
      "API",
      "cron",
      "Cron",
      "%63ron",
      "%2e%2e",
      "..",
      ".",
      "x",
      "",
      "ro",
      "%2F",
      "prune-rate-limits",
      "designs",
    );

    await fc.assert(
      fc.asyncProperty(
        fc.array(segment, { minLength: 0, maxLength: 5 }),
        async (segments) => {
          const path = `/${segments.join("/")}`;
          const normalised = new URL(path, BASE).pathname;
          const exempt = await isExempt(
            proxy,
            directory,
            path,
            "unmapped.example",
          );
          expect(exempt, `${path} -> ${normalised}`).toBe(
            CRON_SHAPE.test(normalised),
          );
        },
      ),
      { numRuns: 300, seed: 230121 },
    );
  }, 60_000);

  it("holds for a suspended host as it does for an unmapped one: a cron path reaches the route, a look-alike is a 503", async () => {
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
    const proxy = await freshProxy();

    const cron = await proxy(
      requestTo("/api/cron/backup-designs", { host: SUSPENDED_HOST }),
    );
    const lookalike = await proxy(
      requestTo("/api/CRON/backup-designs", { host: SUSPENDED_HOST }),
    );

    expect(cron.status).toBe(200);
    expect(cron.headers.get("x-middleware-next")).toBe("1");
    expect(lookalike.status).toBe(503);
  });
});

describe("the forged x-forwarded-host reaches no response and no forwarded request header", () => {
  const PAGES = [
    "/",
    "/ro",
    "/ru",
    "/ro/privacy-notice",
    "/ro/configurator/room",
    "/ro/configurator/configure",
    "/ro/d/V1StGXR8Z5jdHi6BmyT_a",
    "/ro/s/abcdefghijkl",
    "/ro/account/login",
    "/ro/staff/kitchens",
    "/api/presets",
    "/api/presets/3/image",
    "/api/designs",
    "/api/cron/prune-rate-limits",
    "/_not-found",
    "/RO",
    "/ro/anything-else",
    "/ro?_rsc=abc",
  ] as const;

  const SPELLINGS: readonly [string, () => Headers][] = [
    ["plain", () => new Headers({ host: REAL_HOST, "x-forwarded-host": EVIL })],
    [
      "mixed case name",
      () => {
        const headers = new Headers({ host: REAL_HOST });
        headers.set("X-FoRwArDeD-HoSt", EVIL);
        return headers;
      },
    ],
    [
      "repeated header",
      () => {
        const headers = new Headers({ host: REAL_HOST });
        headers.append("x-forwarded-host", EVIL);
        headers.append("X-Forwarded-Host", `${EVIL}:8443`);
        return headers;
      },
    ],
    [
      "comma list",
      () =>
        new Headers({
          host: REAL_HOST,
          "x-forwarded-host": `${EVIL}, ${REAL_HOST}`,
        }),
    ],
    [
      "list with the real host first",
      () =>
        new Headers({
          host: REAL_HOST,
          "x-forwarded-host": `${REAL_HOST}, ${EVIL}`,
        }),
    ],
    [
      "with a port",
      () =>
        new Headers({
          host: REAL_HOST,
          "x-forwarded-host": `${EVIL}:8443`,
        }),
    ],
    [
      "alongside an RSC request",
      () =>
        new Headers({
          host: REAL_HOST,
          "x-forwarded-host": EVIL,
          rsc: "1",
          "next-router-prefetch": "1",
        }),
    ],
    [
      "alongside x-forwarded-proto and x-forwarded-port",
      () =>
        new Headers({
          host: REAL_HOST,
          "x-forwarded-host": EVIL,
          "x-forwarded-proto": "https",
          "x-forwarded-port": "443",
        }),
    ],
    ["with no Host at all", () => new Headers({ "x-forwarded-host": EVIL })],
  ];

  it.each([undefined, "host"])(
    "holds the forged host nowhere in the answer, in any spelling, on any path (source %j)",
    async (source) => {
      vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, source);
      useDirectory(countingDirectory(directoryWithFallback()));
      const proxy = await freshProxy();
      const leaks: string[] = [];

      for (const path of PAGES) {
        for (const [name, headersOf] of SPELLINGS) {
          const answer = await proxy(requestTo(path, headersOf()));
          const spelled = everyHeaderText(answer).filter((text) =>
            text.toLowerCase().includes(EVIL),
          );
          const overridden = (
            answer.headers.get("x-middleware-override-headers") ?? ""
          ).toLowerCase();
          if (spelled.length > 0)
            leaks.push(`${path} [${name}]: ${spelled.join(" | ")}`);
          if (overridden.includes("x-forwarded-host")) {
            leaks.push(
              `${path} [${name}]: override list names x-forwarded-host`,
            );
          }
          if (answer.headers.has("x-middleware-request-x-forwarded-host")) {
            leaks.push(
              `${path} [${name}]: x-middleware-request-x-forwarded-host`,
            );
          }
        }
      }

      expect(leaks).toEqual([]);
    },
    60_000,
  );

  it("does not let the forged host decide a redirect's address on /, with or without a Host", async () => {
    const proxy = await freshProxy();

    for (const [name, headersOf] of SPELLINGS) {
      const answer = await proxy(requestTo("/", headersOf()));

      expect(answer.headers.get("location") ?? "", name).not.toContain(EVIL);
    }
  });

  it("forwards x-forwarded-proto and x-forwarded-port on every path family, so deleting the host header cost nothing else", async () => {
    const proxy = await freshProxy();

    for (const path of [
      "/ro",
      "/api/presets",
      "/api/cron/x",
      "/ro/d/V1StGXR8Z5jdHi6BmyT_a",
    ]) {
      const answer = await proxy(
        requestTo(path, {
          host: REAL_HOST,
          "x-forwarded-proto": "https",
          "x-forwarded-port": "443",
          "x-forwarded-host": EVIL,
        }),
      );

      const overridden = (
        answer.headers.get("x-middleware-override-headers") ?? ""
      ).split(",");
      expect(overridden, path).toContain("x-forwarded-proto");
      expect(overridden, path).toContain("x-forwarded-port");
      expect(overridden, path).toContain("host");
      expect(overridden, path).not.toContain("x-forwarded-host");
    }
  });

  it("does not move the Forwarded header (RFC 7239) into a response header or a Link or Location value", async () => {
    const proxy = await freshProxy();

    for (const path of ["/", "/ro", "/ro/configurator/room"]) {
      const answer = await proxy(
        requestTo(path, {
          host: REAL_HOST,
          forwarded: `host=${EVIL};proto=https`,
        }),
      );

      const responseOwn = [...answer.headers]
        .filter(([name]) => !name.startsWith("x-middleware-request-"))
        .flatMap(([name, value]) => [name, value]);
      expect(responseOwn.join("\n"), path).not.toContain(EVIL);
    }
  });
});

describe("the pre-check's deadline leaks nothing", () => {
  const NEVER = Symbol("never");
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => {
    unhandled.push(reason);
  };

  beforeEach(() => {
    unhandled.length = 0;
    process.on("unhandledRejection", onUnhandled);
  });

  afterEach(() => {
    process.off("unhandledRejection", onUnhandled);
  });

  function directoryAnswering(
    outcome: "resolve" | "reject",
    delayMs: number | typeof NEVER,
    host = ACME_HOST,
  ): CountingDirectory {
    const inner = countingDirectory(directoryWithFallback());
    return {
      askedHosts: inner.askedHosts,
      listOrganizations: (filter) => inner.listOrganizations(filter),
      resolveHost: (asked) =>
        delayMs === NEVER
          ? new Promise<HostResolution>(() => undefined)
          : new Promise<HostResolution>((resolve, reject) => {
              setTimeout(() => {
                if (outcome === "reject") {
                  reject(
                    new Error(`the directory failed for ${host} ${asked}`),
                  );
                } else resolve(inner.resolveHost(asked));
              }, delayMs);
            }),
    };
  }

  async function warmedProxy() {
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const proxy = await freshProxy();
    await proxy(requestTo("/api/anything", { host: ACME_HOST }));
    warn.mockClear();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    return { proxy, warn };
  }

  async function settledStatus(
    answering: Response | Promise<Response>,
    advanceMs: number,
  ): Promise<number> {
    const done = Promise.resolve(answering);
    await vi.advanceTimersByTimeAsync(advanceMs);
    return (await done).status;
  }

  it.each([
    ["an answer in time (active host)", "resolve", 50, ACME_HOST, 200],
    ["an answer in time (suspended host)", "resolve", 50, SUSPENDED_HOST, 503],
    ["a rejection in time", "reject", 50, ACME_HOST, 200],
  ] as const)(
    "leaves no timer behind after %s",
    async (_name, outcome, delay, host, expectedStatus) => {
      const { proxy } = await warmedProxy();
      useDirectory(directoryAnswering(outcome, delay));

      const status = await settledStatus(
        proxy(requestTo("/api/anything", { host })),
        delay,
      );

      expect(status).toBe(expectedStatus);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it.each([
    ["an answer in time", "resolve"],
    ["a rejection in time", "reject"],
  ] as const)(
    "leaves no timer behind after a counted page read with %s (the second deadline of the request)",
    async (_name, outcome) => {
      vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
      const { proxy } = await warmedProxy();
      useDirectory(directoryAnswering(outcome, 50));

      const status = await settledStatus(
        proxy(requestTo("/ro", { host: ACME_HOST })),
        150,
      );

      expect(status).toBe(200);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("leaves no timer behind after a deadline that passed, and no unhandled rejection when the late answer is a rejection", async () => {
    const { proxy, warn } = await warmedProxy();
    useDirectory(directoryAnswering("reject", 700));

    const status = await settledStatus(
      proxy(requestTo("/api/anything", { host: ACME_HOST })),
      DEADLINE_MS,
    );
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
    await new Promise((resolve) => setImmediate(resolve));

    expect(status).toBe(200);
    expect(unhandled).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("goes on at the deadline whatever the late answer would have been: a late not-found is not a 404, a late suspended is not a 503", async () => {
    const { proxy } = await warmedProxy();
    useDirectory(directoryAnswering("resolve", 400));

    for (const host of ["unmapped.example", SUSPENDED_HOST]) {
      const status = await settledStatus(
        proxy(requestTo("/api/anything", { host })),
        DEADLINE_MS,
      );
      await vi.advanceTimersByTimeAsync(500);

      expect(status, host).toBe(200);
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("writes no host, no message and no header value into its one line, whatever the failure carries", async () => {
    const { proxy, warn } = await warmedProxy();
    const hostile = new Error(`failed for ${REAL_HOST} 192.0.2.1 secret-token`);
    hostile.name = "OrganizationDirectoryError";
    useDirectory({
      resolveHost: () => Promise.reject(hostile),
      listOrganizations: () => Promise.reject(hostile),
    });

    await proxy(
      requestTo("/api/anything", {
        host: REAL_HOST,
        authorization: "Bearer secret-token",
        cookie: "session=secret-token",
      }),
    );

    expect(warn).toHaveBeenCalledTimes(1);
    const line = JSON.stringify(warn.mock.calls);
    expect(line).not.toMatch(/shop\.example|192\.0\.2\.1|secret-token|Bearer/);
    expect(warn.mock.calls[0]).toEqual([
      "[organization]",
      {
        event: "host-resolution-unavailable",
        errorName: "OrganizationDirectoryError",
      },
    ]);
  });

  it("names a thrown string or object as unknown, so a host-bearing throw is never the name", async () => {
    const { proxy, warn } = await warmedProxy();
    useDirectory({
      // A thrown string on purpose: only an Error has a name to log.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      resolveHost: () => Promise.reject(`boom for ${REAL_HOST}`),
      listOrganizations: () => Promise.reject(new Error("unused")),
    });

    await proxy(requestTo("/api/anything", { host: REAL_HOST }));

    expect(warn.mock.calls).toEqual([
      [
        "[organization]",
        { event: "host-resolution-unavailable", errorName: "unknown" },
      ],
    ]);
  });

  it("survives a resolver whose module throws when asked for the directory: announced, the request goes on", async () => {
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    world.directory = undefined;
    const proxy = await freshProxy();
    vi.doMock(RESOLVER_MODULE, () => ({
      resolveOrganizationOfRequest: () => {
        throw new TypeError("the resolver threw before it returned a promise");
      },
    }));

    const answer = await proxy(requestTo("/api/anything", { host: REAL_HOST }));

    expect(answer.status).toBe(200);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(unhandled).toEqual([]);
  });

  it("raises no unhandled rejection when the deadline passes while the resolver's modules are being imported again after a failed import", async () => {
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
    vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const proxy = await freshProxy();
    let imports = 0;
    vi.doMock(RESOLVER_MODULE, async () => {
      imports += 1;
      if (imports === 1) throw new Error("the first import fails");
      await new Promise((resolve) => {
        setTimeout(resolve, 3 * DEADLINE_MS);
      });
      throw new Error("the second import fails, late");
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    let answer: Response | undefined;
    void Promise.resolve(proxy(requestTo("/ro", { host: ACME_HOST }))).then(
      (response) => {
        answer = response;
      },
    );
    // Module loading is real I/O, so the faked clock is advanced between real turns of the event loop.
    for (let turn = 0; turn < 400 && answer === undefined; turn += 1) {
      await vi.advanceTimersByTimeAsync(50);
      await new Promise((resolve) => setImmediate(resolve));
    }
    vi.useRealTimers();
    await new Promise((resolve) => setImmediate(resolve));

    expect(answer?.status).toBe(200);
    expect(unhandled).toEqual([]);
    expect(warn.mock.calls.length).toBeGreaterThan(0);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(ACME_HOST);
  });
});
