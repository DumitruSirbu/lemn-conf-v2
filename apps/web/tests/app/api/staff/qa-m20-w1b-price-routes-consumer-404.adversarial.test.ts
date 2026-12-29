import { readdirSync } from "node:fs";
import { join, sep } from "node:path";

import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  CONSUMER_HOST,
  directoryWithConsumer,
} from "../../../lib/server/organization/directory-for-tests";
import {
  accountRequest,
  captureConsole,
  freshAccountWorld,
  limiterLedger,
  wireOf,
} from "../../../support/account-world";
import {
  freshPriceDashboardWorld,
  priceStoreAsks,
} from "../../../support/price-dashboard-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import {
  freshStaffWorld,
  signedInAs,
  type StaffCaller,
} from "../../../support/staff-world";
import { STAFF_API_ROUTES } from "../../organization-census-allowlist";

/** What was asked of the stores the price routes could touch. A mock cannot read the test's variables, so they live here. */
const touched = vi.hoisted(() => ({
  sessionStore: 0,
  auditStore: 0,
  rateLimitStore: 0,
}));

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) => ({
    getSessionStore: () => {
      touched.sessionStore += 1;
      return world.sessionStoreModule().getSessionStore();
    },
  })),
);
vi.mock("@/lib/server/staff/staff-audit-store-instance", () =>
  import("../../../support/staff-world").then((world) => ({
    getStaffAuditStore: (...args: [never]) => {
      touched.auditStore += 1;
      return world.staffAuditStoreModule().getStaffAuditStore(...args);
    },
  })),
);
vi.mock("@/lib/server/rate-limit/rate-limit-store-instance", () =>
  import("../../../support/request-world").then((world) => ({
    getRateLimitStore: (...args: [never]) => {
      touched.rateLimitStore += 1;
      return world.rateLimitStoreOf(...args);
    },
  })),
);
vi.mock("@/lib/server/price-stores", () =>
  import("../../../support/price-dashboard-world").then((world) =>
    world.priceStoresModule(),
  ),
);
vi.mock("@/lib/server/price-dashboard/bulk-planner", () =>
  import("../../../support/test-bulk-planner").then((world) =>
    world.bulkPlannerModule(),
  ),
);

const { GET: UNMATCHED } = await import("@/app/api/[...unmatched]/route");

/**
 * M20 Q5, W1 second slice, QA of claim (c): every route file under `api/staff/prices`, found on disk, and every method
 * it exports, answers the consumer organization with the empty `404` the unmatched `/api` address gives, before the
 * session store, the price stores, the rate-limit store, a bucket or the audit store is asked, whoever calls and
 * whatever the body says. `HEAD` handlers answer `405`, and the cross-site, media-type and body-size guards that come
 * before the service are accepted as they are (the requests here pass them). A manufacturer is asked the same table
 * with counters that must move, which proves the counters are wired to the stores the routes use and that the same
 * requests are not themselves answered `404`.
 */

const NETWORK = { "x-forwarded-for": "192.0.2.10" };
const APP_ROOT = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "src",
  "app",
);
const PRICE_ROUTE_PREFIX = "api/staff/prices/";
const BODY_METHODS = ["POST", "PUT", "PATCH", "DELETE"] as const;
const REQUEST_METHODS = ["GET", ...BODY_METHODS, "OPTIONS"] as const;
const BODIES = ['{"changes":[]}', "{}", "not json at all", ""] as const;
const ID_SEGMENT_VALUES = ["Q".repeat(21), "x", "../../etc/passwd"];
const MANUFACTURER_HOST = "lemnaria-fallback.example";
const CALLERS: readonly (StaffCaller | "anonymous")[] = [
  "anonymous",
  { role: "client" },
  { role: "operator" },
  { role: "administrator" },
];

type Handler = (
  request: NextRequest,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response> | Response;

interface PriceRoute {
  readonly path: string;
  readonly directory: string;
  readonly urlTemplate: string;
  readonly parameterNames: readonly string[];
}

function priceRoutesOnDisk(): readonly PriceRoute[] {
  return readdirSync(APP_ROOT, { recursive: true, encoding: "utf8" })
    .map((entry) => entry.split(sep).join("/"))
    .filter(
      (path) =>
        path.startsWith(PRICE_ROUTE_PREFIX) && path.endsWith("/route.ts"),
    )
    .sort()
    .map((path) => {
      const directory = path.slice(0, -"/route.ts".length);
      const parameterNames = [...directory.matchAll(/\[(\w+)\]/g)].map(
        ([, name]) => name ?? "",
      );
      return {
        path,
        directory,
        urlTemplate: `/${directory.replace(/\[\w+\]/g, "{}")}`,
        parameterNames,
      };
    });
}

async function handlersOf(
  route: PriceRoute,
): Promise<ReadonlyMap<string, Handler>> {
  const loaded = (await import(
    /* @vite-ignore */ `@/app/${route.directory}/route`
  )) as Record<string, unknown>;
  const handlers = new Map<string, Handler>();
  for (const method of [...REQUEST_METHODS, "HEAD"]) {
    const handler = loaded[method];
    if (typeof handler === "function") handlers.set(method, handler as Handler);
  }
  return handlers;
}

function addressOf(route: PriceRoute, value: string): string {
  return route.urlTemplate.replace("{}", encodeURIComponent(value));
}

function valuesFor(route: PriceRoute): readonly string[] {
  return route.parameterNames.length === 0 ? [""] : ID_SEGMENT_VALUES;
}

function askedOf(route: PriceRoute, value: string, method: string) {
  const context = {
    params: Promise.resolve(
      Object.fromEntries(route.parameterNames.map((name) => [name, value])),
    ),
  };
  return { address: addressOf(route, value), context, method };
}

const cookiesOfThisTest = new Map<string, string>();

/** One session per role per test: seeding the same address twice is refused. */
async function cookieOf(caller: StaffCaller | "anonymous") {
  if (caller === "anonymous") return undefined;
  const known = cookiesOfThisTest.get(caller.role);
  if (known !== undefined) return known;
  const { session } = await signedInAs(caller, `${caller.role}@example.test`);
  cookiesOfThisTest.set(caller.role, session.cookie);
  return session.cookie;
}

function requestsFor(
  route: PriceRoute,
  method: string,
  cookie: string | undefined,
): readonly {
  request: NextRequest;
  context: ReturnType<typeof askedOf>["context"];
}[] {
  const bodies = (BODY_METHODS as readonly string[]).includes(method)
    ? BODIES
    : [undefined];
  return valuesFor(route).flatMap((value) =>
    bodies.map((body) => {
      const { address, context } = askedOf(route, value, method);
      return {
        context,
        request: accountRequest(address, {
          method,
          ...(cookie === undefined ? {} : { cookie }),
          headers: NETWORK,
          ...(body === undefined ? {} : { json: body }),
        }),
      };
    }),
  );
}

function resetCounters(): void {
  touched.sessionStore = 0;
  touched.auditStore = 0;
  touched.rateLimitStore = 0;
  priceStoreAsks.count = 0;
  limiterLedger.counted.length = 0;
}

function countersOf() {
  return {
    sessionStore: touched.sessionStore,
    auditStore: touched.auditStore,
    rateLimitStore: touched.rateLimitStore,
    priceStores: priceStoreAsks.count,
    bucketsCounted: limiterLedger.counted.length,
  };
}

const NOTHING_TOUCHED = {
  sessionStore: 0,
  auditStore: 0,
  rateLimitStore: 0,
  priceStores: 0,
  bucketsCounted: 0,
};

beforeEach(async () => {
  cookiesOfThisTest.clear();
  freshAccountWorld();
  freshStaffWorld();
  await freshPriceDashboardWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  useOrganizationDirectory(directoryWithConsumer());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the price routes, enumerated from disk", () => {
  const routes = priceRoutesOnDisk();

  it("finds every price route the census lists, and at least the twelve there are", () => {
    const census = STAFF_API_ROUTES.filter((path) =>
      path.startsWith(PRICE_ROUTE_PREFIX),
    );

    expect(routes.length).toBeGreaterThanOrEqual(12);
    for (const path of census)
      expect(routes.map((r) => r.path)).toContain(path);
  });

  it("finds a method on every route, and every method it finds is one of the HTTP verbs", async () => {
    for (const route of routes) {
      const handlers = await handlersOf(route);
      expect(handlers.size, route.path).toBeGreaterThan(0);
    }
  });

  describe("on the consumer organization's host", () => {
    beforeEach(() => {
      serveRequestsFrom(CONSUMER_HOST);
    });

    it.each(routes.map((route) => [route.path, route] as const))(
      "%s answers every method, every caller and every body with the unmatched address's empty 404, touching nothing",
      async (_path, route) => {
        const expected = await wireOf(UNMATCHED());
        const handlers = await handlersOf(route);
        let asked = 0;

        for (const [method, handler] of handlers) {
          if (method === "HEAD") continue;
          for (const caller of CALLERS) {
            const cookie = await cookieOf(caller);
            for (const { request, context } of requestsFor(
              route,
              method,
              cookie,
            )) {
              resetCounters();
              const answer = await handler(request, context);

              expect(
                [route.path, method, await wireOf(answer)],
                `${method} ${route.path}`,
              ).toEqual([route.path, method, expected]);
              expect(countersOf(), `${method} ${route.path}`).toEqual(
                NOTHING_TOUCHED,
              );
              asked += 1;
            }
          }
        }
        expect(asked).toBeGreaterThan(0);
      },
    );

    it.each(routes.map((route) => [route.path, route] as const))(
      "%s answers a HEAD with 405, where it declares one, and touches nothing",
      async (_path, route) => {
        const head = (await handlersOf(route)).get("HEAD");
        if (head === undefined) return;
        const { address, context } = askedOf(route, "Q".repeat(21), "HEAD");
        resetCounters();

        const answer = await head(
          accountRequest(address, { method: "HEAD", headers: NETWORK }),
          context,
        );

        expect(answer.status).toBe(405);
        expect(countersOf()).toEqual(NOTHING_TOUCHED);
      },
    );
  });

  describe("on a manufacturer's host, the same table, where the counters must move", () => {
    beforeEach(() => {
      serveRequestsFrom(MANUFACTURER_HOST);
    });

    it.each(routes.map((route) => [route.path, route] as const))(
      "%s asks the session store of every request that carries a session, and never answers it with the empty 404",
      async (_path, route) => {
        const handlers = await handlersOf(route);
        const cookie = await cookieOf({ role: "administrator" });

        for (const [method, handler] of handlers) {
          if (method === "HEAD") continue;
          for (const { request, context } of requestsFor(
            route,
            method,
            cookie,
          )) {
            resetCounters();
            const answer = await handler(request, context);
            const text = await answer.clone().text();

            expect(
              touched.sessionStore,
              `${method} ${route.path}`,
            ).toBeGreaterThan(0);
            expect(
              answer.status === 404 && text === "",
              `${method} ${route.path}`,
            ).toBe(false);
          }
        }
      },
    );

    it("reaches the price stores for an administrator's valid reads, so the price-store counter is the one the routes move", async () => {
      const cookie = await cookieOf({ role: "administrator" });
      const handlers = await handlersOf(
        priceRoutesOnDisk().find(
          (route) => route.path === "api/staff/prices/route.ts",
        ) ??
          (() => {
            throw new Error("no prices route");
          })(),
      );
      resetCounters();

      const answer = await handlers.get("GET")?.(
        accountRequest("/api/staff/prices", {
          ...(cookie === undefined ? {} : { cookie }),
          headers: NETWORK,
        }),
        { params: Promise.resolve({}) },
      );

      expect(answer?.status).toBe(200);
      expect(countersOf().priceStores).toBeGreaterThan(0);
      expect(countersOf().auditStore).toBeGreaterThan(0);
    });
  });
});
