import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ACME_HOST,
  SUSPENDED_HOST,
  directoryWithFallback,
} from "../../../lib/server/organization/directory-for-tests";
import { currentAccountWorld } from "../../../support/account-world";
import {
  VISITOR_COOKIE,
  WRITE_COOKIE,
  behind,
  endDesignRoutesWorld,
  startDesignRoutesWorld,
} from "../../../support/design-routes-world";
import { ROUTES, routeLabelled } from "../../../support/design-routes-table";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import { worldState } from "../../../support/request-world-state";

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
vi.mock("@/lib/server/price-notice", () =>
  import("../../../support/design-routes-world").then((world) =>
    world.priceNoticeModule(),
  ),
);

/**
 * M23 W1 S3 (plan section 9, row 1): saving a design on a host whose organization is suspended is `503`, with nothing
 * saved, no design read, no limiter hit, no session looked up and no repository opened. The visitor owns the design
 * (its write cookie and visitor cookie are sent), so the same save on an active host is the positive control.
 */
const OWNER_COOKIES = [WRITE_COOKIE, VISITOR_COOKIE];

beforeEach(() => {
  startDesignRoutesWorld();
  useOrganizationDirectory(directoryWithFallback());
});

afterEach(endDesignRoutesWorld);

function hitsCounted(): number {
  return worldState().rateLimitTables?.windowsByIdentity.size ?? 0;
}

describe.each(["PUT the design", "PATCH the design"])("%s", (label) => {
  const route = routeLabelled(label);

  it("saves, loads and counts on an active host (the control)", async () => {
    serveRequestsFrom(ACME_HOST);

    const answer = await route.send({ cookies: OWNER_COOKIES });

    expect(answer.status).toBe(route.succeeds);
    expect(behind.saved).toHaveLength(1);
    expect(hitsCounted()).toBeGreaterThan(0);
  });

  it("is a 503 that saves nothing and counts nothing on a host whose organization is suspended", async () => {
    serveRequestsFrom(SUSPENDED_HOST);

    const answer = await route.send({ cookies: OWNER_COOKIES });

    expect(answer.status).toBe(503);
    expect(behind.saved).toEqual([]);
    expect(behind.loaded).toEqual([]);
    expect(behind.organizationsAsked).toEqual([]);
    expect(hitsCounted()).toBe(0);
    expect(currentAccountWorld().calls).toEqual([]);
  });
});

describe("the routes under test", () => {
  it("name both save methods, so the table above is not a no-op", () => {
    const labels = ROUTES.map((route) => route.label);

    expect(labels).toContain("PUT the design");
    expect(labels).toContain("PATCH the design");
  });
});
