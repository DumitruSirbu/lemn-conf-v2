import { readdirSync } from "node:fs";
import { join, sep } from "node:path";

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME_HOST,
  countingDirectory,
  directoryWithoutFallback,
} from "../../lib/server/organization/directory-for-tests";
import {
  useOrganizationDirectory,
  serveRequestsFrom,
} from "../../support/request-world";
import {
  resetRequestWorld,
  worldState,
} from "../../support/request-world-state";
import { freshAccountWorld } from "../../support/account-world";
import {
  administratorCookie,
  freshStaffWorld,
  signedInAs,
} from "../../support/staff-world";

// The e-mail change is off in the shipped build (the routes answer the empty 404 of an address that does not exist), and
// a route that is off cannot be shown to resolve before it judges; it will be on. The census runs it as if it were.
vi.mock("@/account/profile/email-change-enabled", () => ({
  EMAIL_CHANGE_ENABLED: true,
}));
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/account-kitchen-store-instance", () =>
  import("../../support/account-world").then((world) =>
    world.accountKitchenStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-kitchen-reader-instance", () =>
  import("../../support/staff-world").then((world) =>
    world.staffKitchenReaderModule(),
  ),
);
// The contact submission store is opened when the request's ports are made, ahead of the first limiter hit it judges, and
// it opens a connection: a stand-in lets the census reach that hit. The judge never touches the store.
vi.mock("@/lib/server/contact/contact-submission-store-instance", () => ({
  getContactSubmissionStore: () => ({}),
}));
vi.mock("@/lib/server/staff/staff-audit-store-instance", () =>
  import("../../support/staff-world").then((world) =>
    world.staffAuditStoreModule(),
  ),
);

/**
 * M18 W1b, QA: every route module under `src/app`, every method it exports, driven with one generic request while the
 * organization of the request cannot be told. The census is dynamic over the file tree, so a route added after this
 * wave is in it without anyone remembering to add it (the staff price and translation routes judge from inside a
 * service, where no grep of the route file sees a judge).
 *
 * Per route and method, under a healthy world first (a mapped host, the directory counting its questions):
 * - did the request reach the resolver at all (the directory was asked) and did it count a hit?
 * Then, with the same request, under three broken resolvers:
 * - a host that maps to nothing, no fallback: a route that reached the resolver throws the framework's 404 and
 *   nothing was counted;
 * - a `TRUSTED_HOST_SOURCE` that names no source: the route's own 503, nothing counted;
 * - a directory that rejects: the route's own 503, nothing counted.
 * A route that never reaches the resolver must answer the same under every arm and count nothing.
 * Every route is driven twice: anonymous, and carrying the session cookie of a signed-in administrator, because a
 * staff write resolves the organization only after its session is admitted, and an anonymous request never gets there.
 */

const ROUTES_ROOT = join(import.meta.dirname, "..", "..", "..", "src", "app");
const ORIGIN = "https://lemnaria.test";
const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"] as const;
const BODY_METHODS: readonly string[] = ["POST", "PUT", "PATCH", "DELETE"];

const RESOLVER_TEXT_CANARY = "RESOLVER-FAILURE-TEXT-CANARY-7d1e";
const UNMAPPED_HOST_CANARY = "unmapped-host-canary-7d1e.example";
const BOGUS_HOST_SOURCE_CANARY = "bogus-host-source-canary-7d1e";
const CANARIES = [
  RESOLVER_TEXT_CANARY,
  UNMAPPED_HOST_CANARY,
  BOGUS_HOST_SOURCE_CANARY,
  ACME_HOST,
];

/** The one request each route family answers beyond the generic JSON one: the sink wants its own media type. */
const MEDIA_TYPE_OF_ROUTE: Readonly<Record<string, string>> = {
  "api/csp-reports": "application/csp-report",
};

/** The two resume routes answer a resolver that cannot answer as a failed lookup, a redirect to Step 1, never a 503: every
 *  branch of `resumeVisitor` is a redirect (M18 W4a R12), and the framework's 404 still passes through. */
const REDIRECTING_ON_RESOLVER_FAILURE: ReadonlySet<string> = new Set([
  "[locale]",
  "[locale]/configurator/configure",
]);
const REDIRECT_STATUS = 307;

interface RouteFile {
  readonly directory: string;
  readonly urlPath: string;
  readonly params: Record<string, string | string[]>;
}

function routeFiles(): RouteFile[] {
  const files = readdirSync(ROUTES_ROOT, { recursive: true, encoding: "utf8" })
    .filter((entry) => entry.endsWith(`${sep}route.ts`) || entry === "route.ts")
    .map((entry) => entry.slice(0, -"route.ts".length).replace(/[\\/]$/, ""))
    .sort();
  return files.map((directory) => {
    const params: Record<string, string | string[]> = {};
    const urlSegments = directory
      .split(sep)
      .filter((segment) => segment !== "")
      .map((segment) => {
        const rest = /^\[\.\.\.(.+)\]$/.exec(segment);
        if (rest?.[1] !== undefined) {
          params[rest[1]] = ["x"];
          return "x";
        }
        const named = /^\[(.+)\]$/.exec(segment);
        if (named?.[1] !== undefined) {
          const value = named[1] === "locale" ? "ro" : "V1StGXR8Z5jdHi6BmyT_a";
          params[named[1]] = value;
          return value;
        }
        return segment;
      });
    return { directory, urlPath: `/${urlSegments.join("/")}`, params };
  });
}

type Handler = (request: NextRequest, context: unknown) => Promise<Response>;

async function handlersOf(
  route: RouteFile,
): Promise<readonly [string, Handler][]> {
  const routeModule = (await import(
    /* @vite-ignore */ `@/app/${route.directory.split(sep).join("/")}/route`
  )) as Record<string, unknown>;
  return HTTP_METHODS.flatMap((method) => {
    const handler = routeModule[method];
    return typeof handler === "function"
      ? [[method, handler as Handler] as const]
      : [];
  });
}

function requestFor(
  route: RouteFile,
  method: string,
  { host, cookie }: { host: string; cookie: string | undefined },
) {
  const headers: Record<string, string> = {
    host,
    "x-forwarded-for": "192.0.2.10",
    "sec-fetch-site": "same-origin",
  };
  if (cookie !== undefined) headers.cookie = cookie;
  const hasBody = BODY_METHODS.includes(method);
  if (hasBody) {
    headers["content-type"] =
      MEDIA_TYPE_OF_ROUTE[route.directory.split(sep).join("/")] ??
      "application/json";
  }
  return new NextRequest(`${ORIGIN}${route.urlPath}`, {
    method,
    headers,
    ...(hasBody ? { body: "{}" } : {}),
  });
}

interface Outcome {
  readonly kind: "answered" | "thrown";
  readonly status: number | undefined;
  readonly isFrameworkNotFound: boolean;
  readonly body: string;
  readonly hitsCounted: number;
  readonly consoleText: string;
}

function hitsCounted(): number {
  return worldState().rateLimitTables?.windowsByIdentity.size ?? 0;
}

function recordConsole(): () => string {
  const seen: unknown[][] = [];
  for (const method of ["debug", "error", "info", "log", "warn"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      seen.push(args);
    });
  }
  return () =>
    JSON.stringify(seen, (_key, value: unknown) =>
      value instanceof Error ? `${value.name}: ${value.message}` : value,
    );
}

async function outcomeOf(
  route: RouteFile,
  method: string,
  handler: Handler,
  asker: { host: string; cookie: string | undefined },
): Promise<Outcome> {
  const consoleText = recordConsole();
  const context = { params: Promise.resolve(route.params) };
  try {
    const response = await handler(requestFor(route, method, asker), context);
    return {
      kind: "answered",
      status: response.status,
      isFrameworkNotFound: false,
      body: await response.text().catch(() => ""),
      hitsCounted: hitsCounted(),
      consoleText: consoleText(),
    };
  } catch (thrown) {
    const digest = (thrown as { digest?: unknown } | null)?.digest;
    return {
      kind: "thrown",
      status: undefined,
      isFrameworkNotFound: digest === NOT_FOUND_DIGEST,
      body: "",
      hitsCounted: hitsCounted(),
      consoleText: consoleText(),
    };
  } finally {
    vi.restoreAllMocks();
    vi.stubGlobal("fetch", rejectingFetch);
  }
}

const rejectingFetch = () =>
  Promise.reject(new Error("no network in a census"));

/** A fresh world for each arm: the counters of one arm are never the next arm's. */
function freshWorld(): void {
  resetRequestWorld();
  vi.unstubAllEnvs();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
}

function arrangeHealthyWorld() {
  freshWorld();
  const directory = countingDirectory(directoryWithoutFallback());
  useOrganizationDirectory(directory);
  serveRequestsFrom(ACME_HOST);
  return directory;
}

function arrangeUnmappedHostWithNoFallback() {
  freshWorld();
  useOrganizationDirectory(directoryWithoutFallback());
  serveRequestsFrom(UNMAPPED_HOST_CANARY);
}

function arrangeMisconfiguredHostSource() {
  freshWorld();
  serveRequestsFrom(ACME_HOST);
  vi.stubEnv("TRUSTED_HOST_SOURCE", BOGUS_HOST_SOURCE_CANARY);
}

function arrangeRejectingDirectory() {
  freshWorld();
  serveRequestsFrom(ACME_HOST);
  useOrganizationDirectory({
    resolveHost: () => Promise.reject(new Error(RESOLVER_TEXT_CANARY)),
    listOrganizations: () => Promise.reject(new Error(RESOLVER_TEXT_CANARY)),
  });
}

function expectNoCanaryInLogsOrAnswer(outcome: Outcome): void {
  for (const canary of CANARIES) {
    expect(outcome.consoleText).not.toContain(canary);
    expect(outcome.body).not.toContain(canary);
  }
}

const ROUTES = routeFiles();

/** Routes that must count a hit for the generic request, so the census cannot pass by reaching nothing. */
const MUST_COUNT_A_HIT: ReadonlySet<string> = new Set([
  "anonymous POST /api/account/login",
  "anonymous GET /api/staff/kitchens",
  "anonymous POST /api/designs",
  "anonymous POST /api/csp-reports",
  "anonymous POST /api/contact-submissions",
]);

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

describe("the census reads the tree it claims to read", () => {
  it("finds every route file of the application, with at least the families this wave touched", () => {
    const directories = ROUTES.map(({ directory }) =>
      directory.split(sep).join("/"),
    );

    expect(ROUTES.length).toBeGreaterThanOrEqual(70);
    for (const family of [
      "api/account/login",
      "api/csp-reports",
      "api/designs",
      "api/presets",
      "api/staff/prices/draft",
      "api/staff/translations/draft",
      "api/contact-submissions",
      "api/cron/prune-rate-limits",
    ]) {
      expect(directories).toContain(family);
    }
  });
});

type Caller = "anonymous" | "signed-in administrator" | "signed-in client";
const CALLERS: readonly Caller[] = [
  "anonymous",
  "signed-in administrator",
  "signed-in client",
];

async function cookieOf(caller: Caller): Promise<string | undefined> {
  freshAccountWorld();
  freshStaffWorld();
  if (caller === "anonymous") return undefined;
  if (caller === "signed-in administrator") return administratorCookie();
  return (await signedInAs({ role: "client" })).session.cookie;
}

async function expectResolverFailuresHandledAsDocumented(
  route: RouteFile,
  [method, handler]: readonly [string, Handler],
  caller: Caller,
): Promise<void> {
  const label = `${caller} ${method} /${route.directory.split(sep).join("/")}`;
  const cookie = await cookieOf(caller);
  const directory = arrangeHealthyWorld();
  const healthy = await outcomeOf(route, method, handler, {
    host: ACME_HOST,
    cookie,
  });
  const reachedResolver = directory.askedHosts.length > 0;
  if (MUST_COUNT_A_HIT.has(label)) {
    expect(
      healthy.hitsCounted,
      `${label}: the census reaches the limiter`,
    ).toBeGreaterThan(0);
  }
  if (process.env.W1B_CENSUS_LIST !== undefined) {
    process.stderr.write(
      `[census] ${label} reachedResolver=${String(reachedResolver)} hits=${String(healthy.hitsCounted)} status=${String(healthy.status)}\n`,
    );
  }

  arrangeUnmappedHostWithNoFallback();
  const notFound = await outcomeOf(route, method, handler, {
    host: UNMAPPED_HOST_CANARY,
    cookie,
  });
  arrangeMisconfiguredHostSource();
  const misconfigured = await outcomeOf(route, method, handler, {
    host: ACME_HOST,
    cookie,
  });
  arrangeRejectingDirectory();
  const rejected = await outcomeOf(route, method, handler, {
    host: ACME_HOST,
    cookie,
  });

  for (const outcome of [notFound, misconfigured, rejected]) {
    expect(outcome.hitsCounted, `${label}: nothing is counted`).toBe(0);
    expectNoCanaryInLogsOrAnswer(outcome);
  }

  if (reachedResolver) {
    expect(
      notFound.isFrameworkNotFound,
      `${label}: the 404 passes through`,
    ).toBe(true);
    const failedResolverStatus = REDIRECTING_ON_RESOLVER_FAILURE.has(
      route.directory.split(sep).join("/"),
    )
      ? REDIRECT_STATUS
      : 503;
    for (const outcome of [misconfigured, rejected]) {
      expect(outcome.kind, `${label}: answered, not thrown`).toBe("answered");
      expect(outcome.status, `${label}: ${String(failedResolverStatus)}`).toBe(
        failedResolverStatus,
      );
    }
    return;
  }
  for (const outcome of [notFound, misconfigured, rejected]) {
    expect(outcome.kind, `${label}: unchanged by the resolver`).toBe(
      healthy.kind,
    );
    expect(outcome.status, `${label}: unchanged by the resolver`).toBe(
      healthy.status,
    );
  }
}

describe.each(ROUTES.map((route) => [route.directory, route] as const))(
  "route %s, with the organization of the request unknown",
  (_directory, route) => {
    it.each(CALLERS)(
      "counts nothing before it resolves the organization, passes the framework's 404 through and answers 503 for a resolver that cannot answer: %s",
      async (caller) => {
        for (const handler of await handlersOf(route)) {
          await expectResolverFailuresHandledAsDocumented(
            route,
            handler,
            caller,
          );
        }
      },
      60_000,
    );
  },
);
