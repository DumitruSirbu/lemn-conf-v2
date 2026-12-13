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
  VISITOR_COOKIE,
  WRITE_COOKIE,
  behind,
  endDesignRoutesWorld,
  startDesignRoutesWorld,
} from "../../../support/design-routes-world";
import { serveRequestsFrom } from "../../../support/request-world";
import { requestWorldApi } from "../../../support/request-world-state";

/**
 * M18 W4a, A-18: a design route hands its repository getter the organization its own resolver returned, and resolves
 * once per request. Each route is served on two hosts, so a getter that kept one organization for every request, or one
 * that fell back to Lemnaria's, would answer the other host's request wrongly. The price-notice routes reach no
 * repository here (their module is faked whole) and are W4a's S4b.
 */
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/design-routes-world").then((world) =>
    world.repositoryModule(),
  ),
);
vi.mock("@/lib/server/share-token", () =>
  import("../../../support/design-routes-world").then((world) =>
    world.fixedShareTokenModule(),
  ),
);
vi.mock("@/lib/server/price-notice", () =>
  import("../../../support/design-routes-world").then((world) =>
    world.priceNoticeModule(),
  ),
);

const OWNER = { cookies: [WRITE_COOKIE, VISITOR_COOKIE] };
const REPOSITORY_ROUTES = ROUTES.filter(
  ({ label }) => !label.includes("price notice"),
);
const HOSTS = [
  [ACME_HOST, ACME.id],
  [BETA_HOST, BETA.id],
] as const;

beforeEach(startDesignRoutesWorld);
afterEach(endDesignRoutesWorld);

function describeEach(route: RouteUnderTest) {
  return [route.label, route] as const;
}

describe("every design route that reaches a repository", () => {
  it("is six routes, so a route added to the table is read here or named above", () => {
    expect(REPOSITORY_ROUTES).toHaveLength(6);
  });

  describe.each(HOSTS)("served on %s", (host, organization) => {
    it.each(REPOSITORY_ROUTES.map(describeEach))(
      "%s: asks the repository of the host's organization, and resolves the request once",
      async (_label, route) => {
        serveRequestsFrom(host);
        const resolutions = vi.spyOn(
          requestWorldApi(),
          "currentRequestHeaders",
        );

        const answer = await route.send(OWNER);

        expect(answer.status).toBe(route.succeeds);
        expect(behind.organizationsAsked).toEqual([organization]);
        expect(resolutions).toHaveBeenCalledTimes(1);
      },
    );
  });
});
