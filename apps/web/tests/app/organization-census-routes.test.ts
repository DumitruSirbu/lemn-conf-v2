import { readdirSync } from "node:fs";
import { join, sep } from "node:path";

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { organizationOfFailedRequest } from "@/lib/server/organization/organization-of-failed-request";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME_HOST,
  countingDirectory,
  directoryWithoutFallback,
} from "../lib/server/organization/directory-for-tests";
import { freshAccountWorld } from "../support/account-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";
import { resetRequestWorld } from "../support/request-world-state";
import {
  administratorCookie,
  freshStaffWorld,
  signedInAs,
} from "../support/staff-world";
import { ALLOWLIST, METHOD_ALLOWLIST } from "./organization-census-allowlist";

// The shipped build has the e-mail change off, and a route that is off answers before it resolves; it will be on, so the
// census runs it as if it were (as the M18 W1b census does).
vi.mock("@/account/profile/email-change-enabled", () => ({
  EMAIL_CHANGE_ENABLED: true,
}));
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/account-kitchen-store-instance", () =>
  import("../support/account-world").then((world) =>
    world.accountKitchenStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-kitchen-reader-instance", () =>
  import("../support/staff-world").then((world) =>
    world.staffKitchenReaderModule(),
  ),
);
vi.mock("@/lib/server/contact/contact-submission-store-instance", () => ({
  getContactSubmissionStore: () => ({}),
}));
vi.mock("@/lib/server/staff/staff-audit-store-instance", () =>
  import("../support/staff-world").then((world) =>
    world.staffAuditStoreModule(),
  ),
);

/**
 * M23 W1 S5, the runtime half of the census (plan section 7, last paragraph). A route method that answers without ever
 * asking the directory fails, unless the allowlist names it. This is a new file and not an extension of the M18 W1b
 * census, which only checks that a route that DID reach the resolver handles its failures: it passes a route that never
 * resolves, and another wave edits it.
 *
 * A method passes when, for at least one of three callers (anonymous, a signed-in administrator, a signed-in client; a
 * staff write resolves only after its session is admitted), BOTH hold:
 * 1. on a mapped host the directory was asked for that host. Asking is not enough on its own: a route that fails early may
 *    ask only to write its failure line;
 * 2. on a host nobody mapped, with no fallback, the framework's 404 comes out of the handler. A route that asks for a
 *    failure line swallows it and answers; a route that really resolves lets it through.
 * No ask count is asserted and no suspended outcome, so the file holds before and after the snapshot decorator.
 */

const ROUTES_ROOT = join(import.meta.dirname, "..", "..", "src", "app");
const ORIGIN = "https://lemnaria.test";
const UNMAPPED_HOST = "unmapped-host.census.example";
const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
const HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;
const BODY_METHODS: readonly string[] = ["POST", "PUT", "PATCH", "DELETE"];
const CALLERS = [
  "anonymous",
  "signed-in administrator",
  "signed-in client",
] as const;
type Caller = (typeof CALLERS)[number];

const JSON_MEDIA_TYPE = "application/json";
/** A route whose media type or body the generic empty JSON object does not get past before it resolves. */
const MEDIA_TYPE_OF_ROUTE: Readonly<Record<string, string>> = {
  "api/csp-reports": "application/csp-report",
};
const BODY_OF_ROUTE: Readonly<Record<string, string>> = {
  "api/account/logout": JSON.stringify({ scope: "this-device" }),
};

interface RouteFile {
  /** The route file, relative to `src/app`, as the allowlist writes it. */
  readonly path: string;
  readonly directory: string;
  readonly urlPath: string;
  readonly params: Record<string, string | string[]>;
}

/** Every extension Next serves a route handler with; the directory is what is left when the file name goes. */
const ROUTE_FILE = /\/?route\.(tsx?|jsx?)$/;

function routeFilesOnDisk(): RouteFile[] {
  return readdirSync(ROUTES_ROOT, { recursive: true, encoding: "utf8" })
    .map((entry) => entry.split(sep).join("/"))
    .filter((entry) => ROUTE_FILE.test(entry))
    .sort()
    .map((path) => routeFileOf(path));
}

function routeFileOf(path: string): RouteFile {
  const directory = path.replace(ROUTE_FILE, "");
  const params: Record<string, string | string[]> = {};
  const urlSegments = directory.split("/").map((segment) => {
    const rest = /^\[\.\.\.(.+)\]$/.exec(segment);
    if (rest?.[1] !== undefined) {
      params[rest[1]] = ["x"];
      return "x";
    }
    const named = /^\[(.+)\]$/.exec(segment);
    if (named?.[1] === undefined) return segment;
    const value = named[1] === "locale" ? "ro" : "V1StGXR8Z5jdHi6BmyT_a";
    params[named[1]] = value;
    return value;
  });
  return { path, directory, urlPath: `/${urlSegments.join("/")}`, params };
}

type Handler = (request: NextRequest, context: unknown) => Promise<Response>;

async function handlersOf(
  route: RouteFile,
): Promise<ReadonlyMap<string, Handler>> {
  const routeModule = (await import(
    /* @vite-ignore */ `@/app/${route.directory}/route`
  )) as Record<string, unknown>;
  const handlers = new Map<string, Handler>();
  for (const method of HTTP_METHODS) {
    const handler = routeModule[method];
    if (typeof handler === "function") handlers.set(method, handler as Handler);
  }
  return handlers;
}

interface Outcome {
  readonly isFrameworkNotFound: boolean;
  /** Absent when the handler threw. */
  readonly status: number | undefined;
}

/** One call of a handler on `host`, as `caller`: what came out of it, and whether a real thing came out at all. */
type Call = (host: string, cookie: string | undefined) => Promise<Outcome>;

interface Attempt {
  readonly caller: string;
  readonly askedOnMappedHost: boolean;
  readonly statusOnMappedHost: number | undefined;
  readonly framework404OnUnmappedHost: boolean;
}

const FIRST_REFUSAL_STATUS = 400;

/** An answer that is a success or a redirect, given on a mapped host by a handler that never asked the directory. */
function isUnaskedSuccess(attempt: Attempt): boolean {
  return (
    !attempt.askedOnMappedHost &&
    attempt.statusOnMappedHost !== undefined &&
    attempt.statusOnMappedHost < FIRST_REFUSAL_STATUS
  );
}

/**
 * A method resolves when one attempt both asked on the mapped host and let the framework's 404 out on the unmapped one,
 * and no caller was answered with a success or a redirect without the directory being asked: a handler that serves one
 * kind of caller unasked is a handler that forgets the organization, whatever another caller's path does.
 */
function isResolving(attempts: readonly Attempt[]): boolean {
  return (
    attempts.some(
      (attempt) =>
        attempt.askedOnMappedHost && attempt.framework404OnUnmappedHost,
    ) && !attempts.some(isUnaskedSuccess)
  );
}

function describeAttempts(attempts: readonly Attempt[]): string {
  return attempts
    .map(
      (a) =>
        `${a.caller}: asked=${String(a.askedOnMappedHost)} status=${String(a.statusOnMappedHost)} 404=${String(a.framework404OnUnmappedHost)}`,
    )
    .join("; ");
}

async function cookieOf(caller: Caller): Promise<string | undefined> {
  freshAccountWorld();
  freshStaffWorld();
  if (caller === "anonymous") return undefined;
  if (caller === "signed-in administrator") return administratorCookie();
  return (await signedInAs({ role: "client" })).session.cookie;
}

function freshWorld(): void {
  resetRequestWorld();
  vi.unstubAllEnvs();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
}

const rejectingFetch = () =>
  Promise.reject(new Error("no network in a census"));

async function attemptsOf(call: Call): Promise<Attempt[]> {
  const attempts: Attempt[] = [];
  for (const caller of CALLERS) {
    const cookie = await cookieOf(caller);
    freshWorld();
    const mapped = countingDirectory(directoryWithoutFallback());
    useOrganizationDirectory(mapped);
    serveRequestsFrom(ACME_HOST);
    const onMappedHost = await call(ACME_HOST, cookie);
    const askedOnMappedHost = mapped.askedHosts.includes(ACME_HOST);

    freshWorld();
    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom(UNMAPPED_HOST);
    const unmapped = await call(UNMAPPED_HOST, cookie);
    attempts.push({
      caller,
      askedOnMappedHost,
      statusOnMappedHost: onMappedHost.status,
      framework404OnUnmappedHost: unmapped.isFrameworkNotFound,
    });
  }
  return attempts;
}

async function outcomeOf(run: () => Promise<Response>): Promise<Outcome> {
  const quiet = (["debug", "error", "info", "log", "warn"] as const).map(
    (method) => vi.spyOn(console, method).mockImplementation(() => undefined),
  );
  try {
    const { status } = await run();
    return { isFrameworkNotFound: false, status };
  } catch (thrown) {
    const digest = (thrown as { digest?: unknown } | null)?.digest;
    return {
      isFrameworkNotFound: digest === NOT_FOUND_DIGEST,
      status: undefined,
    };
  } finally {
    for (const spy of quiet) spy.mockRestore();
    vi.stubGlobal("fetch", rejectingFetch);
  }
}

function callOfRoute(route: RouteFile, method: string, handler: Handler): Call {
  return (host, cookie) => {
    const headers: Record<string, string> = {
      host,
      "x-forwarded-for": "192.0.2.10",
      "sec-fetch-site": "same-origin",
    };
    if (cookie !== undefined) headers.cookie = cookie;
    const hasBody = BODY_METHODS.includes(method);
    if (hasBody) {
      headers["content-type"] =
        MEDIA_TYPE_OF_ROUTE[route.directory] ?? JSON_MEDIA_TYPE;
    }
    const request = new NextRequest(`${ORIGIN}${route.urlPath}`, {
      method,
      headers,
      ...(hasBody ? { body: BODY_OF_ROUTE[route.directory] ?? "{}" } : {}),
    });
    return outcomeOf(() =>
      handler(request, { params: Promise.resolve(route.params) }),
    );
  };
}

const ALLOWED_FILES: ReadonlySet<string> = new Set(
  ALLOWLIST.map((entry) => entry.path),
);
const ALLOWED_METHODS: ReadonlySet<string> = new Set(
  METHOD_ALLOWLIST.map((entry) => `${entry.method} ${entry.path}`),
);
const ROUTES = routeFilesOnDisk();

beforeEach(() => {
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  vi.stubEnv("CRON_SECRET", "");
  vi.stubGlobal("fetch", rejectingFetch);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("every route method of the tree asks the directory for its organization", () => {
  it("reads the tree it claims to read", () => {
    expect(ROUTES.length).toBeGreaterThanOrEqual(70);
    expect(ROUTES.map((route) => route.path)).toContain(
      "api/staff/prices/route.ts",
    );
  });

  describe.each(
    ROUTES.filter((route) => !ALLOWED_FILES.has(route.path)).map(
      (route) => [route.path, route] as const,
    ),
  )("%s", (_path, route) => {
    it("resolves in every method the allowlist does not name", async () => {
      const handlers = await handlersOf(route);
      expect(handlers.size, `${route.path} exports a method`).toBeGreaterThan(
        0,
      );

      const forgotten: string[] = [];
      for (const [method, handler] of handlers) {
        if (ALLOWED_METHODS.has(`${method} ${route.path}`)) continue;
        const attempts = await attemptsOf(callOfRoute(route, method, handler));
        if (!isResolving(attempts)) {
          forgotten.push(
            `${method} ${route.path} (${describeAttempts(attempts)})`,
          );
        }
      }

      expect(forgotten).toEqual([]);
    }, 60_000);
  });

  it("holds every method allowlist entry to what it says: the method exists, and it asks nothing", async () => {
    for (const entry of METHOD_ALLOWLIST) {
      expect(entry.reason.trim(), `${entry.method} ${entry.path}`).not.toBe("");
      expect(
        ALLOWED_FILES.has(entry.path),
        `${entry.path} is in the file allowlist too`,
      ).toBe(false);
      const route = ROUTES.find((candidate) => candidate.path === entry.path);
      if (route === undefined) throw new Error(`${entry.path} does not exist`);
      const handler = (await handlersOf(route)).get(entry.method);
      if (handler === undefined) {
        throw new Error(`${entry.method} ${entry.path} does not exist`);
      }

      const attempts = await attemptsOf(
        callOfRoute(route, entry.method, handler),
      );

      expect(
        attempts.filter((attempt) => attempt.askedOnMappedHost),
        `${entry.method} ${entry.path} asks now: delete its entry`,
      ).toEqual([]);
      expect(
        attempts.map((attempt) => attempt.statusOnMappedHost),
        `${entry.method} ${entry.path} answers what its entry says`,
      ).toEqual(CALLERS.map(() => entry.answers));
    }
  }, 60_000);
});

describe("the runtime judge, on planted handlers", () => {
  const PLANTED_ROUTE = routeFileOf("api/planted/route.ts");

  async function judged(handler: Handler): Promise<boolean> {
    return isResolving(
      await attemptsOf(callOfRoute(PLANTED_ROUTE, "GET", handler)),
    );
  }

  it("passes a handler that resolves the organization and lets the 404 out", async () => {
    const resolves: Handler = async () => {
      await resolveRequestOrganization();
      return new Response("ok");
    };

    expect(await judged(resolves)).toBe(true);
  });

  it("fails a handler that never asks the directory", async () => {
    const never: Handler = () => Promise.resolve(new Response("ok"));

    expect(await judged(never)).toBe(false);
  });

  it("fails a handler that asks only to write a failure line, and answers for an unmapped host", async () => {
    const failureLineOnly: Handler = async () => {
      try {
        throw new Error("the work failed");
      } catch {
        await organizationOfFailedRequest();
      }
      return new Response(null, { status: 503 });
    };

    expect(await judged(failureLineOnly)).toBe(false);
  });

  it("fails a handler that asks but swallows what the directory says about an unmapped host", async () => {
    const swallows: Handler = async () => {
      try {
        await resolveRequestOrganization();
      } catch {
        return new Response(null, { status: 503 });
      }
      return new Response("ok");
    };

    expect(await judged(swallows)).toBe(false);
  });

  it("fails a handler that asks only when the request carries a flag the census never sends", async () => {
    const onlyWhenFlagged: Handler = async (request) => {
      if (request.headers.get("x-flag") !== null) {
        await resolveRequestOrganization();
      }
      return new Response("ok");
    };

    expect(await judged(onlyWhenFlagged)).toBe(false);
  });

  it("fails a handler that serves the anonymous caller unasked, though a signed-in caller resolves", async () => {
    const anonymousForFree: Handler = async (request) => {
      if (request.headers.get("cookie") === null) {
        return new Response("ok", { status: 200 });
      }
      await resolveRequestOrganization();
      return new Response("ok");
    };

    expect(await judged(anonymousForFree)).toBe(false);
  });

  it("passes a handler that resolves only for a signed-in caller and refuses the anonymous one, since one caller is enough", async () => {
    const afterTheSession: Handler = async (request) => {
      if (request.headers.get("cookie") === null) {
        return new Response(null, { status: 401 });
      }
      await resolveRequestOrganization();
      return new Response("ok");
    };

    expect(await judged(afterTheSession)).toBe(true);
  });
});
