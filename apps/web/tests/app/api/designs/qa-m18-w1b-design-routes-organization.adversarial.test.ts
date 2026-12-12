import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
import {
  directoryWithoutFallback,
  ACME_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import { worldState } from "../../../support/request-world-state";

/**
 * M18 W1b, QA: every design route, owner's credentials in hand (the write token and the visitor), with a request whose
 * organization cannot be told. The sibling `route-organization-unavailable.test.ts` reads the four routes that need no
 * credential; these are the saves, the share writes and the acknowledgement, which resolve only after their credential
 * check and so are reached only by a request that holds one. Each must answer the framework's 404 or its own limiter's
 * 503, count nothing, and reach no repository: a write the limiter could not judge is not made.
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

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
const RESOLVER_TEXT_CANARY = "DESIGN-RESOLVER-TEXT-CANARY-5c02";
const OWNER = { cookies: [WRITE_COOKIE, VISITOR_COOKIE] };

let loggedLines: string[];

function hitsCounted(): number {
  return worldState().rateLimitTables?.windowsByIdentity.size ?? 0;
}

beforeEach(() => {
  startDesignRoutesWorld();
  loggedLines = [];
  for (const method of ["debug", "error", "info", "log", "warn"] as const) {
    vi.spyOn(console, method).mockImplementation((...line: unknown[]) => {
      loggedLines.push(JSON.stringify(line));
    });
  }
});

afterEach(endDesignRoutesWorld);

async function sendAndCatch(route: RouteUnderTest): Promise<unknown> {
  return route.send(OWNER).catch((thrown: unknown) => thrown);
}

describe("every design route, with the owner's credentials and an organization that cannot be told", () => {
  it.each(ROUTES.map((route) => [route.label, route] as const))(
    "%s: a healthy world counts a hit and reaches the repository, so the arms below prove something",
    async (_label, route) => {
      serveRequestsFrom(ACME_HOST);

      const answer = await sendAndCatch(route);

      expect((answer as Response).status).toBe(route.succeeds);
      expect(hitsCounted()).toBeGreaterThan(0);
      expect(behind.reached()).not.toBe(JSON.stringify([[], [], [], []]));
    },
  );

  it.each(ROUTES.map((route) => [route.label, route] as const))(
    "%s: a host that maps to nothing is the framework's 404, with nothing counted and no repository reached",
    async (_label, route) => {
      useOrganizationDirectory(directoryWithoutFallback());
      serveRequestsFrom("unmapped-design-host.example");

      const failure = await sendAndCatch(route);

      expect(failure).toMatchObject({ digest: NOT_FOUND_DIGEST });
      expect(hitsCounted()).toBe(0);
      expect(behind.reached()).toBe(JSON.stringify([[], [], [], []]));
    },
  );

  it.each(ROUTES.map((route) => [route.label, route] as const))(
    "%s: a directory that rejects is 503, with nothing counted, no repository reached and no resolver text in any line",
    async (_label, route) => {
      serveRequestsFrom(ACME_HOST);
      useOrganizationDirectory({
        resolveHost: () => Promise.reject(new Error(RESOLVER_TEXT_CANARY)),
        listOrganizations: () =>
          Promise.reject(new Error(RESOLVER_TEXT_CANARY)),
      });

      const answer = await sendAndCatch(route);

      expect((answer as Response).status).toBe(503);
      expect(hitsCounted()).toBe(0);
      expect(behind.reached()).toBe(JSON.stringify([[], [], [], []]));
      expect(loggedLines.join("\n")).not.toContain(RESOLVER_TEXT_CANARY);
      expect(loggedLines.join("\n")).not.toContain(ACME_HOST);
    },
  );

  it.each(ROUTES.map((route) => [route.label, route] as const))(
    "%s: a host source that names no source is 503, with nothing counted and no repository reached",
    async (_label, route) => {
      serveRequestsFrom(ACME_HOST);
      vi.stubEnv("TRUSTED_HOST_SOURCE", "not-a-host-source-5c02");

      const answer = await sendAndCatch(route);

      expect((answer as Response).status).toBe(503);
      expect(hitsCounted()).toBe(0);
      expect(behind.reached()).toBe(JSON.stringify([[], [], [], []]));
      expect(loggedLines.join("\n")).not.toContain("not-a-host-source-5c02");
    },
  );
});
