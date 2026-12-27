import type { OrganizationFilter } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TRUSTED_HOST_SOURCE_VARIABLE } from "../src/lib/server/organization/host-source";
import {
  ACME_HOST,
  countingDirectory,
  directoryWithFallback,
  directoryWithoutFallback,
} from "./lib/server/organization/directory-for-tests";
import type { CountingDirectory } from "./lib/server/organization/directory-for-tests";

/**
 * M18 W3 adversarial pass over the proxy's organization handling, beside `proxy-organization.test.ts`. What that file
 * does not cover, and this one does:
 *
 *  - the stripped headers across every path family the proxy answers (staff, account, share, design, the counted-read
 *    branch under `CLIENT_NETWORK_SOURCE`, a locale redirect, a misspelled locale), with the header spelled in mixed
 *    case, repeated and with a longer name, and the check that the forwarding list still carries what the page needs;
 *  - the refusal answers (404, 503) forward nothing and answer before anything is read from the directory;
 *  - a missing `Host` never reaches the directory; a host that is no domain still resolves (ruling (b));
 *  - a directory failure is announced once per error name for the process, and never with the failure's message
 *    (ruling (c)); a directory that cannot even be made (no `DATABASE_URL`) is the same failure.
 */
const world = vi.hoisted(() => ({
  directory: undefined as unknown,
  makeDirectoryFails: false,
}));

vi.mock("@/lib/server/organization/organization-directory-instance", () => ({
  getOrganizationDirectory: () => {
    if (world.makeDirectoryFails) throw new Error("DATABASE_URL is not set");
    return world.directory;
  },
}));

const pageLimiter = vi.hoisted(() => ({
  refusalOfPageRead: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/server/rate-limit/page-limit-response", () => pageLimiter);

const ORGANIZATION_PREFIX = "x-lemnaria-organization";
const SECRET = "SECRET-DIRECTORY-TEXT-77e1";

const PATHS = [
  "/",
  "/ro",
  "/ro/d/V1StGXR8Z5jdHi6BmyT_a",
  "/ro/d/abc.png",
  "/ro/s/someShareToken",
  "/ro/staff/kitchens/abc",
  "/ro/staff/catalog/prices/abc",
  "/ro/account/login",
  "/ro/account/verify-email",
  "/ro/unknown-page",
  "/RO",
  "/api/csp-reports",
  "/api/anything",
] as const;

function forgedHeaders(): Headers {
  const headers = new Headers();
  headers.append("x-lemnaria-organization", "4");
  headers.append("X-LEMNARIA-ORGANIZATION", "5");
  headers.append("X-Lemnaria-Organization-Id", "4");
  headers.append("x-lemnaria-organization-slug", "beta");
  headers.append("x-lemnaria-organizationX", "4");
  headers.append("x-lemnaria-organization_id", "4");
  headers.append("cookie", "a=b");
  headers.append("host", ACME_HOST);
  return headers;
}

function requestTo(path: string, headers: Headers = forgedHeaders()) {
  return new NextRequest(new URL(path, "https://lemnaria.test"), { headers });
}

async function freshProxy() {
  vi.resetModules();
  return (await import("../src/proxy")).proxy;
}

function useDirectory(directory: CountingDirectory): CountingDirectory {
  world.directory = directory;
  return directory;
}

/** What the framework would keep of the client's request headers, read the way Next 16.4.6 reads the answer
 *  (`resolve-routes.js`: every request header not on the override list is deleted). `undefined` when nothing is passed on. */
function forwardedNames(answer: Response): string[] | undefined {
  const list = answer.headers.get("x-middleware-override-headers");
  return list === null ? undefined : list.split(",").map((name) => name.trim());
}

function headersCarryingRequestValues(answer: Response): string[] {
  return [...answer.headers.keys()].filter((name) =>
    name.startsWith("x-middleware-request-"),
  );
}

beforeEach(() => {
  world.makeDirectoryFails = false;
  pageLimiter.refusalOfPageRead.mockClear();
  useDirectory(countingDirectory(directoryWithFallback()));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function stubSources(hostSource: string | undefined, isCounted: boolean) {
  vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, hostSource);
  vi.stubEnv("CLIENT_NETWORK_SOURCE", isCounted ? "vercel" : undefined);
}

describe("no x-lemnaria-organization* header is forwarded, whichever path, source or spelling", () => {
  const SETTINGS: readonly [string, string | undefined, boolean][] = [
    ["no host source", undefined, false],
    ["the host source", "host", false],
    ["the host source with the page limiter counting", "host", true],
    ["no host source with the page limiter counting", undefined, true],
  ];

  it.each(SETTINGS)(
    "under %s, over every path family",
    async (_name, hostSource, isCounted) => {
      stubSources(hostSource, isCounted);
      const proxy = await freshProxy();
      let pathsPassedOn = 0;

      for (const path of PATHS) {
        const answer = await proxy(requestTo(path));

        const forwarded = forwardedNames(answer);
        if (forwarded !== undefined) pathsPassedOn += 1;
        const isPassedOn =
          answer.headers.get("x-middleware-next") === "1" ||
          answer.headers.get("x-middleware-rewrite") !== null;
        if (isPassedOn) {
          expect(forwarded, `${path} is passed on with no list`).toBeDefined();
        }
        expect(
          (forwarded ?? []).filter((name) =>
            name.startsWith(ORGANIZATION_PREFIX),
          ),
          path,
        ).toEqual([]);
        expect(
          headersCarryingRequestValues(answer).filter((name) =>
            name.startsWith(`x-middleware-request-${ORGANIZATION_PREFIX}`),
          ),
          path,
        ).toEqual([]);
        if (forwarded !== undefined) {
          expect(forwarded, `${path} keeps what the page needs`).toEqual(
            expect.arrayContaining(["cookie", "host", "x-nonce"]),
          );
        }
      }
      expect(
        pathsPassedOn,
        "paths that carry a forwarding list",
      ).toBeGreaterThanOrEqual(8);
    },
  );

  it("passes a page read to the limiter only after the headers were cleaned, and still counts it", async () => {
    stubSources("host", true);
    const proxy = await freshProxy();

    const answer = await proxy(requestTo("/ro"));

    expect(pageLimiter.refusalOfPageRead).toHaveBeenCalledTimes(1);
    expect(answer.status).toBe(200);
    expect(forwardedNames(answer)).not.toContain(ORGANIZATION_PREFIX);
  });

  it("keeps a header whose name only starts like the prefix's own beginning", async () => {
    stubSources("host", false);
    const proxy = await freshProxy();
    const headers = forgedHeaders();
    headers.append("x-lemnaria-organiz", "kept");

    const answer = await proxy(requestTo("/api/anything", headers));

    expect(forwardedNames(answer)).toContain("x-lemnaria-organiz");
  });
});

describe("the refusal answers forward nothing and ask nothing they need not", () => {
  it.each(PATHS)(
    "a 404 for an unmapped host on %s is a bare answer",
    async (path) => {
      stubSources("host", true);
      useDirectory(countingDirectory(directoryWithoutFallback()));
      const proxy = await freshProxy();

      const answer = await proxy(
        requestTo(
          path,
          new Headers({
            host: "unmapped.example",
            "x-lemnaria-organization": "4",
          }),
        ),
      );

      expect(answer.status).toBe(404);
      expect(forwardedNames(answer)).toBeUndefined();
      expect(headersCarryingRequestValues(answer)).toEqual([]);
      expect(answer.headers.get("x-middleware-next")).toBeNull();
      expect(pageLimiter.refusalOfPageRead).not.toHaveBeenCalled();
    },
  );

  it.each(["", "Host", "x-forwarded-host", "vercel", " host", "host "])(
    "a 503 for the source value %j is bare on every path, answered before the directory or the limiter",
    async (value) => {
      stubSources(value, true);
      const directory = useDirectory(
        countingDirectory(directoryWithFallback()),
      );
      const proxy = await freshProxy();

      for (const path of PATHS) {
        const answer = proxy(requestTo(path));

        expect(answer, path).not.toBeInstanceOf(Promise);
        const status = (answer as Response).status;
        expect(status, path).toBe(503);
        expect(forwardedNames(answer as Response), path).toBeUndefined();
        expect(headersCarryingRequestValues(answer as Response), path).toEqual(
          [],
        );
      }
      expect(directory.askedHosts).toEqual([]);
      expect(pageLimiter.refusalOfPageRead).not.toHaveBeenCalled();
    },
  );

  it("refuses an unmapped host before it counts a page read against any organization", async () => {
    stubSources("host", true);
    useDirectory(countingDirectory(directoryWithoutFallback()));
    const proxy = await freshProxy();

    await proxy(requestTo("/ro", new Headers({ host: "unmapped.example" })));

    expect(pageLimiter.refusalOfPageRead).not.toHaveBeenCalled();
  });
});

describe("a Host the proxy cannot make sense of (ruling (b))", () => {
  beforeEach(() => {
    stubSources("host", false);
  });

  it("is a 404 with no ask of the directory when there is no Host header at all", async () => {
    const directory = useDirectory(countingDirectory(directoryWithFallback()));
    const proxy = await freshProxy();
    const request = requestTo("/ro", new Headers());
    request.headers.delete("host");

    const answer = await proxy(request);

    expect(answer.status).toBe(404);
    expect(directory.askedHosts).toEqual([]);
  });

  it("serves a host that is no domain name as the fallback organization's request, and a 404 where there is no fallback", async () => {
    const headers = new Headers({ host: "not a domain!" });
    useDirectory(countingDirectory(directoryWithFallback()));
    const withFallback = await (
      await freshProxy()
    )(requestTo("/api/anything", headers));
    useDirectory(countingDirectory(directoryWithoutFallback()));
    const withoutFallback = await (
      await freshProxy()
    )(requestTo("/api/anything", headers));

    expect(withFallback.status).toBe(200);
    expect(withoutFallback.status).toBe(404);
  });

  it("answers 503 for a mapped host of a suspended organization and never serves it as the fallback", async () => {
    const proxy = await freshProxy();

    const answer = await proxy(
      requestTo("/api/anything", new Headers({ host: "suspended.example" })),
    );

    expect(answer.status).toBe(503);
    expect(answer.headers.get("x-middleware-next")).toBeNull();
  });
});

describe("a directory that fails (ruling (c))", () => {
  beforeEach(() => {
    stubSources("host", false);
  });

  function failingWith(error: Error): CountingDirectory {
    return {
      askedHosts: [],
      resolveHost: () => Promise.reject(error),
      listOrganizations: () => Promise.reject(error),
    };
  }

  it("announces the failure once per error name for the life of the process, however often it recurs", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    world.directory = failingWith(new Error("down"));
    const proxy = await freshProxy();

    for (let request = 0; request < 3; request += 1) {
      await proxy(requestTo("/api/anything"));
    }
    world.directory = failingWith(
      Object.assign(new Error("down"), { name: "OrganizationDirectoryError" }),
    );
    await proxy(requestTo("/api/anything"));
    await proxy(requestTo("/api/anything"));

    expect(warn.mock.calls.map((call: unknown[]) => call[1])).toEqual([
      { event: "host-resolution-unavailable", errorName: "Error" },
      {
        event: "host-resolution-unavailable",
        errorName: "OrganizationDirectoryError",
      },
    ]);
  });

  it("serves the request, with its organization headers still stripped, and says nothing of the failure's text", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    world.directory = failingWith(
      Object.assign(new Error(`postgres://user:${SECRET}@host/db`), {
        code: SECRET,
      }),
    );
    const proxy = await freshProxy();

    const answer = await proxy(requestTo("/ro"));

    expect(answer.status).toBe(200);
    expect(
      (forwardedNames(answer) ?? []).filter((name) =>
        name.startsWith(ORGANIZATION_PREFIX),
      ),
    ).toEqual([]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(SECRET);
  });

  it("treats a directory that cannot be made as the same failure", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    world.makeDirectoryFails = true;
    const proxy = await freshProxy();

    const answer = await proxy(requestTo("/api/anything"));

    expect(answer.status).toBe(200);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("DATABASE_URL");
  });

  it("does not keep a failure: the next request resolves once the directory answers", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const failing = failingWith(new Error("down"));
    let isUp = false;
    const healthy = countingDirectory(directoryWithoutFallback());
    world.directory = {
      resolveHost: (host: string) =>
        isUp ? healthy.resolveHost(host) : failing.resolveHost(host),
      listOrganizations: (filter: OrganizationFilter) =>
        isUp
          ? healthy.listOrganizations(filter)
          : failing.listOrganizations(filter),
    };
    const proxy = await freshProxy();
    const unmapped = new Headers({ host: "unmapped.example" });

    const whileDown = await proxy(requestTo("/api/anything", unmapped));
    isUp = true;
    const afterwards = await proxy(requestTo("/api/anything", unmapped));

    expect(whileDown.status).toBe(200);
    expect(afterwards.status).toBe(404);
  });
});
