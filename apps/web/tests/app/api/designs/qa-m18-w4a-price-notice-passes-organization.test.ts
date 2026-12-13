import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import {
  ROUTES,
  type RouteUnderTest,
} from "../../../support/design-routes-table";
import {
  WRITE_COOKIE,
  endDesignRoutesWorld,
  startDesignRoutesWorld,
} from "../../../support/design-routes-world";
import { serveRequestsFrom } from "../../../support/request-world";
import { requestWorldApi } from "../../../support/request-world-state";

/**
 * M18 W4a, A-18 for the two price-notice routes (S4b): the real `price-notice` module hands the editable repository
 * getter the organization its route resolved, and the request is resolved once. Each route is served on two hosts, so
 * a getter asked with a fixed organization (or none) would be seen on the other host.
 */
const editable = vi.hoisted(() => ({
  organizationsAsked: [] as unknown[],
}));

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () => ({
  getEditableDesignRepository: (organization: unknown) => {
    editable.organizationsAsked.push(organization);
    return { loadEditable: () => Promise.resolve({ kind: "none" }) };
  },
}));

const NOTICE_ROUTES = ROUTES.filter(({ label }) =>
  label.includes("price notice"),
);
const HOSTS = [
  [ACME_HOST, ACME.id],
  [BETA_HOST, BETA.id],
] as const;

beforeEach(() => {
  startDesignRoutesWorld();
  editable.organizationsAsked.length = 0;
});
afterEach(endDesignRoutesWorld);

function describeEach(route: RouteUnderTest) {
  return [route.label, route] as const;
}

describe("the price-notice routes", () => {
  it("are two routes, so a route added to the table is read here or named above", () => {
    expect(NOTICE_ROUTES).toHaveLength(2);
  });

  describe.each(HOSTS)("served on %s", (host, organization) => {
    it.each(NOTICE_ROUTES.map(describeEach))(
      "%s: reads the design in the host's organization, and resolves the request once",
      async (_label, route) => {
        serveRequestsFrom(host);
        const resolutions = vi.spyOn(
          requestWorldApi(),
          "currentRequestHeaders",
        );

        await route.send({ cookies: [WRITE_COOKIE] });

        expect(editable.organizationsAsked).toEqual([organization]);
        expect(resolutions).toHaveBeenCalledTimes(1);
      },
    );
  });
});
