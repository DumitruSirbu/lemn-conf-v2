import { notFound } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OrganizationId } from "@lemnaria/persistence";

import { GET as GET_DEFAULTS } from "@/app/api/staff/prices/defaults/route";
import {
  readDashboardReadingForAdmittedPage,
  readDashboardStateForAdmittedPage,
  readDraftForAdmittedPage,
} from "@/lib/server/price-dashboard/price-dashboard-service";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME,
  ACME_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import {
  accountRequest,
  freshAccountWorld,
} from "../../../support/account-world";
import { administrator } from "../../../support/availability-route-world";
import {
  SOME_NETWORK,
  DASHBOARD_ROUTES,
} from "../../../support/price-dashboard-requests";
import {
  putDefaults,
  saveBody,
} from "../../../support/kitchen-defaults-route-world";
import { freshPriceDashboardWorld } from "../../../support/price-dashboard-world";
import { serveRequestsFrom } from "../../../support/request-world";
import {
  freshStaffWorld,
  freshStaffWorldOfOrganization,
} from "../../../support/staff-world";

// W6a S6a (plan 5.5): the staff pipeline resolves the request's organization once, at its entry, and every store it asks
// for is that organization's. The price stores are recorded with the organization each call was given; the resolver
// counts its calls and can be made to answer `notFound()` from its second call on.

const asked = vi.hoisted(() => ({
  organizations: [] as unknown[],
  resolutions: 0,
  notFoundFromResolution: Number.POSITIVE_INFINITY,
}));

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-audit-store-instance", () =>
  import("../../../support/staff-world").then((world) =>
    world.staffAuditStoreModule(),
  ),
);
vi.mock("@/lib/server/price-dashboard/bulk-planner", () =>
  import("../../../support/test-bulk-planner").then((world) =>
    world.bulkPlannerModule(),
  ),
);
vi.mock("@/lib/server/price-stores", async () => {
  const world = await import("../../../support/price-dashboard-world");
  return {
    getPriceStores: (organization: unknown) => {
      asked.organizations.push(organization);
      return world.priceStoresModule().getPriceStores();
    },
  };
});
vi.mock(
  "@/lib/server/organization/request-organization",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("@/lib/server/organization/request-organization")
      >();
    const { currentRequestHeaders } = await import(
      "../../../support/request-world"
    );
    return {
      ...original,
      resolveRequestOrganization: () => {
        asked.resolutions += 1;
        if (asked.resolutions >= asked.notFoundFromResolution)
          return notFound();
        return original.organizationOfHeaders(currentRequestHeaders());
      },
    };
  },
);

const ACME_ORGANIZATION: OrganizationId = ACME.id;

let cookie: string;

beforeEach(async () => {
  asked.organizations.length = 0;
  asked.resolutions = 0;
  asked.notFoundFromResolution = Number.POSITIVE_INFINITY;
  freshAccountWorld();
  freshStaffWorld();
  freshStaffWorldOfOrganization(ACME_ORGANIZATION);
  await freshPriceDashboardWorld();
  cookie = (await administrator()).cookie;
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  serveRequestsFrom(ACME_HOST);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function getDefaults(): Promise<Response> {
  return GET_DEFAULTS(
    accountRequest("/api/staff/prices/defaults", {
      cookie,
      headers: SOME_NETWORK,
    }),
  );
}

/** `GET /api/staff/prices/defaults` is not in the shared list, which the tests of authorisation and audit walk. */
const GET_DEFAULTS_ROUTE = {
  name: "GET /api/staff/prices/defaults",
  admittedStatus: 200,
  ask: () => getDefaults(),
};

describe("every price route of the staff pipeline, served on another organization's host", () => {
  it.each(
    [...DASHBOARD_ROUTES, GET_DEFAULTS_ROUTE].map(
      (route) => [route.name, route] as const,
    ),
  )(
    "%s resolves the organization once and asks for that organization's stores alone",
    async (_name, route) => {
      const answer = await route.ask(cookie);

      expect(answer.status).toBe(route.admittedStatus);
      expect(asked.organizations.length).toBeGreaterThan(0);
      expect(new Set(asked.organizations)).toEqual(
        new Set([ACME_ORGANIZATION]),
      );
      expect(asked.resolutions).toBe(1);
    },
  );

  it("PUT /api/staff/prices/defaults resolves once and writes the host's organization's stores", async () => {
    const answer = await putDefaults({ cookie, json: await saveBody() });

    expect(answer.status).toBe(200);
    expect(new Set(asked.organizations)).toEqual(new Set([ACME_ORGANIZATION]));
    expect(asked.resolutions).toBe(1);
  });
});

describe("GET /api/staff/prices/defaults asks the host for the organization once, at its admission", () => {
  it("is never told a second time: a host that stops resolving after the first answer changes nothing", async () => {
    asked.notFoundFromResolution = 2;

    const answer = await getDefaults();

    expect(answer.status).toBe(200);
    expect(asked.resolutions).toBe(1);
  });
});

describe("the page reads, which no admission has resolved for", () => {
  it.each([
    ["readDraftForAdmittedPage", readDraftForAdmittedPage],
    ["readDashboardStateForAdmittedPage", readDashboardStateForAdmittedPage],
    [
      "readDashboardReadingForAdmittedPage",
      readDashboardReadingForAdmittedPage,
    ],
  ])(
    "%s resolves the host's organization once and reads that organization's stores",
    async (_name, read) => {
      await read();

      expect(new Set(asked.organizations)).toEqual(
        new Set([ACME_ORGANIZATION]),
      );
      expect(asked.resolutions).toBe(1);
    },
  );
});
