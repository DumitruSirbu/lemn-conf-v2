import { readdirSync } from "node:fs";
import { join, sep } from "node:path";

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME_HOST,
  SUSPENDED_HOST,
  countingDirectory,
  type CountingDirectory,
  directoryWithFallback,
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
import {
  currentAccountWorld,
  freshAccountWorld,
} from "../../support/account-world";
import {
  administratorCookie,
  currentStaffWorld,
  freshStaffWorld,
  signedInAs,
} from "../../support/staff-world";

const { contactStoresOpened, databasesOpened } = vi.hoisted(() => ({
  contactStoresOpened: { count: 0 },
  databasesOpened: { count: 0 },
}));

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
  getContactSubmissionStore: () => {
    contactStoresOpened.count += 1;
    return {};
  },
}));
// Every store of the application that is not faked above opens its database through `openScopedExecutor`; the recorder
// passes the call on unchanged, so only the suspended arm reads it.
vi.mock("@lemnaria/persistence", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@lemnaria/persistence")>();
  return {
    ...actual,
    openScopedExecutor: (
      ...args: Parameters<typeof actual.openScopedExecutor>
    ) => {
      databasesOpened.count += 1;
      return actual.openScopedExecutor(...args);
    },
  };
});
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

const RESOLVER_TEXT_CANARY = "RESOLVER-FAILURE-TEXT-CANARY-7d1e";
const UNMAPPED_HOST_CANARY = "unmapped-host-canary-7d1e.example";
const BOGUS_HOST_SOURCE_CANARY = "bogus-host-source-canary-7d1e";
const CANARIES = [
  RESOLVER_TEXT_CANARY,
  UNMAPPED_HOST_CANARY,
  BOGUS_HOST_SOURCE_CANARY,
  ACME_HOST,
  SUSPENDED_HOST,
];

/** The one request each route family answers beyond the generic JSON one: the sink wants its own media type. */
const MEDIA_TYPE_OF_ROUTE: Readonly<Record<string, string>> = {
  "api/csp-reports": "application/csp-report",
};

/** The body each route family needs to get past its own parse and reach the resolver: logout answers `400` to a body with
 *  no scope, so the generic `{}` never reached it. */
const BODY_OF_ROUTE: Readonly<Record<string, string>> = {
  "api/account/logout": '{"scope":"this-device"}',
};
const GENERIC_BODY = "{}";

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
    ...(hasBody
      ? {
          body:
            BODY_OF_ROUTE[route.directory.split(sep).join("/")] ?? GENERIC_BODY,
        }
      : {}),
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

// ---------------------------------------------------------------------------------------------------------------------
// M23 W1 S3: the same census with the organization SUSPENDED (plan sections 4 D9 and D10, 6 row S3).

/**
 * The same request as above, on the host of a suspended organization, in a directory that also holds a fallback, so a
 * route that answered the fallback would count a hit, open a store or ask for a host that is not the suspended one.
 * Per method, over the three callers:
 * - a caller whose healthy request reached the resolver is answered `503` (`307` for the two resume routes: every
 *   branch of `resumeVisitor` is a redirect), never thrown, never the framework's `404`;
 * - a caller that was refused before the resolver (a staff write is admitted first, a body is refused first) is answered
 *   exactly as it was on the healthy host;
 * - no caller counts a hit, opens a database or a contact store, or calls the account or staff stores at all;
 * - the directory is asked for the suspended host and for no other, so the fallback was never consulted;
 * - at least one caller is refused as suspended, for every method outside a closed list of methods that never resolve by
 *   host: the cron jobs (they iterate organizations), the two unmatched catch-alls (an empty `404`), the sign-up host's
 *   handlers named below, a `HEAD` handler that answers `405` and, on a route named below, the methods that are the
 *   catch-all's own handlers. A method on that list must really never reach the
 *   resolver from this host. A new route that resolves nothing is therefore a red test here until someone puts it on the
 *   list with a reason. This census says nothing of what a sign-up handler reads on the sign-up host itself: that is
 *   held by the handler's own tests (the availability route's reads nothing of an organization or a translation).
 */
const CRON_DIRECTORY_PREFIX = "api/cron/";
/**
 * The sign-up host's handlers that exist, by name and with the reason each never resolves an organization (M23 W5). A
 * handler added by a later slice (verify read, verify confirm) is on no list until its slice adds it here, so
 * this census runs it against a suspended host and fails it if it neither resolves nor is listed. That it resolves
 * nothing off the sign-up host is held here; what it reads on the sign-up host is held by that handler's own tests.
 */
const SIGN_UP_HANDLER_REASONS: ReadonlyMap<string, string> = new Map([
  [
    "api/signup/availability",
    "the availability handler answers the catch-all's 404 on any host that is not the sign-up host, before it asks anything",
  ],
  [
    "api/signup/submit",
    "the submit handler answers the catch-all's 404 on any host that is not the sign-up host, before it asks anything",
  ],
  [
    "api/signup/verify/read",
    "the read handler answers the catch-all's 404 on any host that is not the sign-up host, before it asks anything",
  ],
  [
    "api/signup/verify/confirm",
    "the confirm handler answers the catch-all's 404 on any host that is not the sign-up host, before it asks anything",
  ],
]);
const UNMATCHED_CATCH_ALLS: ReadonlySet<string> = new Set([
  "api/[...unmatched]",
  "internal/[...unmatched]",
]);
/** The payment routes, whose every method but `POST` is the catch-all's handler (M22 plan D20). */
const ROUTES_ANSWERING_POST_ALONE: ReadonlySet<string> = new Set([
  "api/payments/callback/[provider]",
  "api/payments/checkout",
  "api/payments/mock/completion",
]);
const METHOD_NOT_ALLOWED = 405;
const NOT_FOUND = 404;

function arrangeSuspendedHostWithFallback() {
  freshWorld();
  const directory = countingDirectory(directoryWithFallback());
  useOrganizationDirectory(directory);
  serveRequestsFrom(SUSPENDED_HOST);
  return directory;
}

/** What one request left behind, besides its answer: the recorders every claim of "nothing is written" rests on. */
interface RunOfRequest {
  readonly outcome: Outcome;
  readonly askedHosts: readonly string[];
  readonly storeCalls: readonly string[];
  readonly databasesOpened: number;
  readonly contactStoresOpened: number;
}

async function runOnSuspendedHost(
  route: RouteFile,
  method: string,
  handler: Handler,
  cookie: string | undefined,
): Promise<RunOfRequest> {
  const directory = arrangeSuspendedHostWithFallback();
  return runWithRecorders(directory, route, method, handler, {
    host: SUSPENDED_HOST,
    cookie,
  });
}

async function runWithRecorders(
  directory: CountingDirectory,
  route: RouteFile,
  method: string,
  handler: Handler,
  asker: { host: string; cookie: string | undefined },
): Promise<RunOfRequest> {
  contactStoresOpened.count = 0;
  databasesOpened.count = 0;
  const accountCallsBefore = currentAccountWorld().calls.length;
  const staffCallsBefore = currentStaffWorld().calls.length;
  const outcome = await outcomeOf(route, method, handler, asker);
  return {
    outcome,
    askedHosts: [...directory.askedHosts],
    storeCalls: [
      ...currentAccountWorld().calls.slice(accountCallsBefore),
      ...currentStaffWorld().calls.slice(staffCallsBefore),
    ],
    databasesOpened: databasesOpened.count,
    contactStoresOpened: contactStoresOpened.count,
  };
}

function expectNothingWritten(label: string, run: RunOfRequest): void {
  expect(run.outcome.consoleText, `${label}: the console is silent`).toBe("[]");
  expect(run.outcome.hitsCounted, `${label}: no limiter hit`).toBe(0);
  expect(run.databasesOpened, `${label}: no database opened`).toBe(0);
  expect(run.contactStoresOpened, `${label}: no contact store opened`).toBe(0);
  expect(
    run.storeCalls,
    `${label}: no call to the account or staff stores`,
  ).toEqual([]);
  expect(
    run.askedHosts.filter((host) => host !== SUSPENDED_HOST),
    `${label}: only the suspended host was asked about`,
  ).toEqual([]);
  expectNoCanaryInLogsOrAnswer(run.outcome);
}

interface MethodOnSuspendedHost {
  readonly reachedResolverFor: Caller[];
  readonly refusedAsSuspendedFor: Caller[];
  readonly healthyStatuses: (number | undefined)[];
}

async function expectSuspendedHostRefused(
  route: RouteFile,
  [method, handler]: readonly [string, Handler],
): Promise<MethodOnSuspendedHost> {
  const directoryName = route.directory.split(sep).join("/");
  const refusal: MethodOnSuspendedHost = {
    reachedResolverFor: [],
    refusedAsSuspendedFor: [],
    healthyStatuses: [],
  };
  const answerOfResolverFailure = REDIRECTING_ON_RESOLVER_FAILURE.has(
    directoryName,
  )
    ? REDIRECT_STATUS
    : 503;
  for (const caller of CALLERS) {
    const label = `${caller} ${method} /${directoryName} on a suspended host`;
    const cookie = await cookieOf(caller);
    const healthyDirectory = arrangeHealthyWorld();
    const healthy = await runWithRecorders(
      healthyDirectory,
      route,
      method,
      handler,
      { host: ACME_HOST, cookie },
    );
    refusal.healthyStatuses.push(healthy.outcome.status);
    const reachedResolver = healthyDirectory.askedHosts.length > 0;
    if (reachedResolver) refusal.reachedResolverFor.push(caller);
    const suspended = await runOnSuspendedHost(route, method, handler, cookie);
    if (process.env.W1B_CENSUS_LIST !== undefined) {
      process.stderr.write(
        `[suspended] ${label} healthyStatus=${String(healthy.outcome.status)} healthyDb=${String(healthy.databasesOpened)} healthyContact=${String(healthy.contactStoresOpened)} status=${String(suspended.outcome.status)} asked=${suspended.askedHosts.join(",")} calls=${suspended.storeCalls.join(",")} db=${String(suspended.databasesOpened)}\n`,
      );
    }
    expectNothingWritten(label, suspended);
    if (!reachedResolver) {
      expect(suspended.outcome.kind, `${label}: unchanged`).toBe(
        healthy.outcome.kind,
      );
      expect(suspended.outcome.status, `${label}: unchanged`).toBe(
        healthy.outcome.status,
      );
      continue;
    }
    expect(suspended.outcome.kind, `${label}: answered, not thrown`).toBe(
      "answered",
    );
    expect(suspended.outcome.status, `${label}: refused`).toBe(
      answerOfResolverFailure,
    );
    expect(
      suspended.askedHosts,
      `${label}: the suspended host was asked about`,
    ).toContain(SUSPENDED_HOST);
    refusal.refusedAsSuspendedFor.push(caller);
  }
  return refusal;
}

/** Why a method may never reach the resolver, or `undefined` for a method that must. */
function reasonToNeverResolve(
  directoryName: string,
  method: string,
  healthyStatuses: readonly (number | undefined)[],
): string | undefined {
  if (directoryName.startsWith(CRON_DIRECTORY_PREFIX)) return "a cron job";
  const signUpHandlerReason = SIGN_UP_HANDLER_REASONS.get(directoryName);
  if (signUpHandlerReason !== undefined) return signUpHandlerReason;
  if (UNMATCHED_CATCH_ALLS.has(directoryName)) return "an unmatched catch-all";
  const isCatchAllMethod =
    ROUTES_ANSWERING_POST_ALONE.has(directoryName) &&
    method !== "POST" &&
    healthyStatuses.every((status) => status === NOT_FOUND);
  if (isCatchAllMethod) return "the catch-all's own handler";
  const isHeadAnsweringNotAllowed =
    method === "HEAD" &&
    healthyStatuses.every((status) => status === METHOD_NOT_ALLOWED);
  return isHeadAnsweringNotAllowed ? "a HEAD that answers 405" : undefined;
}

describe("the census with the organization suspended", () => {
  describe.each(ROUTES.map((route) => [route.directory, route] as const))(
    "route %s, on a host whose organization is suspended",
    (_directory, route) => {
      const directoryName = route.directory.split(sep).join("/");

      it("is refused by the route itself, writes nothing, and never consults the fallback", async () => {
        for (const handler of await handlersOf(route)) {
          const { reachedResolverFor, refusedAsSuspendedFor, healthyStatuses } =
            await expectSuspendedHostRefused(route, handler);
          const method = handler[0];
          const neverResolves = reasonToNeverResolve(
            directoryName,
            method,
            healthyStatuses,
          );
          if (neverResolves !== undefined) {
            expect(
              reachedResolverFor,
              `${method} /${directoryName} is ${neverResolves}: it never resolves by host`,
            ).toEqual([]);
            continue;
          }
          expect(
            refusedAsSuspendedFor.length,
            `${method} /${directoryName}: at least one caller reaches the resolver and is refused as suspended`,
          ).toBeGreaterThan(0);
        }
      }, 120_000);
    },
  );

  describe('the recorders that stand for "nothing is written" see a healthy request write', () => {
    it("a healthy contact submission opens the contact store and counts a hit", async () => {
      const { run } = await healthyRunOf(
        "POST",
        "api/contact-submissions",
        "anonymous",
      );

      expect(run.contactStoresOpened).toBeGreaterThan(0);
      expect(run.outcome.hitsCounted).toBeGreaterThan(0);
    });

    it("a healthy design mint opens a database", async () => {
      const { run } = await healthyRunOf("POST", "api/designs", "anonymous");

      expect(run.databasesOpened).toBeGreaterThan(0);
    });

    it("a healthy session read and a healthy staff read call the account and staff stores", async () => {
      const account = await healthyRunOf(
        "GET",
        "api/account/kitchens",
        "signed-in client",
      );
      const staff = await healthyRunOf(
        "GET",
        "api/staff/kitchens",
        "signed-in administrator",
      );

      expect(account.run.storeCalls.length).toBeGreaterThan(0);
      expect(staff.run.storeCalls.length).toBeGreaterThan(0);
    });
  });
});

async function healthyRunOf(
  method: string,
  directoryName: string,
  caller: Caller,
): Promise<{ run: RunOfRequest }> {
  const route = ROUTES.find(
    ({ directory }) => directory.split(sep).join("/") === directoryName,
  );
  if (route === undefined) throw new Error(`no route ${directoryName}`);
  const found = (await handlersOf(route)).find(([name]) => name === method);
  if (found === undefined) throw new Error(`no ${method} on ${directoryName}`);
  const cookie = await cookieOf(caller);
  const directory = arrangeHealthyWorld();
  const run = await runWithRecorders(directory, route, method, found[1], {
    host: ACME_HOST,
    cookie,
  });
  return { run };
}
