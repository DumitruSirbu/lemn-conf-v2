import {
  SESSION_TOUCH_INTERVAL_SECONDS,
  type OrganizationId,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import {
  accountRequest,
  captureConsole,
  freshOrganizationAwareAccountWorld,
  jsonOf,
  seedSignedInAccountOf,
  setCookieLinesOf,
  wireOf,
  type OrganizationAwareAccountWorld,
  type OrganizationSignedInAccount,
} from "../../../support/account-world";
import { serveRequestsFrom } from "../../../support/request-world";

vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareAccountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);

const { GET: readSession } = await import("@/app/api/account/session/route");
const { POST: logOut } = await import("@/app/api/account/logout/route");

/**
 * M18 W4b-12 (F-4), the two session routes: a cookie issued on A's host is anonymous on B's host, at the session read
 * and at logout, and what B's host does with it moves nothing of A's. Each case has a positive control on A's host,
 * where the same cookie is signed in. The world holds two organizations on one fake database, so A's row is really
 * there for B's host to reach if the route asked the wrong partition.
 */
const ORGANIZATIONS: readonly OrganizationId[] = [ACME.id, BETA.id];
const SESSION_PATH = "/api/account/session";
const LOGOUT_PATH = "/api/account/logout";
const A_ADDRESS = "client-of-a@example.test";
const MILLISECONDS_PER_SECOND = 1_000;
const BEYOND_THE_TOUCH_INTERVAL_MS =
  (SESSION_TOUCH_INTERVAL_SECONDS + 1) * MILLISECONDS_PER_SECOND;

let world: OrganizationAwareAccountWorld;
let sessionOfA: OrganizationSignedInAccount;

beforeEach(async () => {
  world = freshOrganizationAwareAccountWorld(ORGANIZATIONS);
  captureConsole();
  sessionOfA = await seedSignedInAccountOf(ACME.id, A_ADDRESS);
  world.asked.sessions.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function lookupIn(
  organization: OrganizationId,
  session: OrganizationSignedInAccount,
) {
  return world.storesOf(organization).sessions.findLive({
    tokenHash: session.tokenHash,
    idleLifetimeSeconds: IDLE_LIFETIME_SECONDS_BY_ROLE,
  });
}

function lookupInA(session: OrganizationSignedInAccount) {
  return lookupIn(ACME.id, session);
}

async function lastSeenIn(
  organization: OrganizationId,
  session: OrganizationSignedInAccount,
) {
  const found = await lookupIn(organization, session);
  if (found.kind !== "live") throw new Error("The session is not live");
  return found.lastSeenAt.getTime();
}

function withCookie(cookie: string | undefined) {
  return cookie === undefined ? {} : { cookie };
}

function readSessionOn(host: string, cookie: string | undefined) {
  serveRequestsFrom(host);
  return readSession(accountRequest(SESSION_PATH, withCookie(cookie)));
}

function logOutOn(
  host: string,
  scope: "this-device" | "everywhere",
  cookie: string | undefined,
) {
  serveRequestsFrom(host);
  return logOut(
    accountRequest(LOGOUT_PATH, {
      method: "POST",
      json: { scope },
      ...withCookie(cookie),
    }),
  );
}

describe("GET /api/account/session", () => {
  it("answers signed in for the cookie on the host of the organization that issued it", async () => {
    const answer = await readSessionOn(ACME_HOST, sessionOfA.cookie);

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toMatchObject({ email: A_ADDRESS });
    expect(world.asked.sessions).not.toHaveLength(0);
    expect(new Set(world.asked.sessions)).toEqual(new Set([ACME.id]));
  });

  it("answers A's cookie on B's host exactly as it answers no cookie there", async () => {
    const withTheCookie = await readSessionOn(BETA_HOST, sessionOfA.cookie);
    const withNone = await readSessionOn(BETA_HOST, undefined);

    expect(withTheCookie.status).toBe(200);
    expect(await jsonOf(withTheCookie)).not.toHaveProperty("email");
    expect(await wireOf(withTheCookie)).toBe(await wireOf(withNone));
  });

  it("asks only B's store for a request that arrived on B's host", async () => {
    await readSessionOn(BETA_HOST, sessionOfA.cookie);

    expect(world.asked.sessions).not.toHaveLength(0);
    expect(new Set(world.asked.sessions)).toEqual(new Set([BETA.id]));
  });

  it("marks the session seen on A's host and does not move A's last-seen from B's host", async () => {
    const issuedAt = await lastSeenIn(ACME.id, sessionOfA);
    world.advance(BEYOND_THE_TOUCH_INTERVAL_MS);

    await readSessionOn(BETA_HOST, sessionOfA.cookie);
    const afterBeta = await lastSeenIn(ACME.id, sessionOfA);
    await readSessionOn(ACME_HOST, sessionOfA.cookie);
    const afterAcme = await lastSeenIn(ACME.id, sessionOfA);

    expect(afterBeta).toBe(issuedAt);
    expect(afterAcme).toBeGreaterThan(issuedAt);
  });
});

describe("GET /api/account/session, the session of B on B's own host", () => {
  it("is signed in and is marked seen in B's partition", async () => {
    const sessionOfB = await seedSignedInAccountOf(
      BETA.id,
      "client-of-b@example.test",
    );
    const issuedAt = await lastSeenIn(BETA.id, sessionOfB);
    world.advance(BEYOND_THE_TOUCH_INTERVAL_MS);

    const answer = await readSessionOn(BETA_HOST, sessionOfB.cookie);

    expect(await jsonOf(answer)).toMatchObject({
      email: "client-of-b@example.test",
    });
    expect(await lastSeenIn(BETA.id, sessionOfB)).toBeGreaterThan(issuedAt);
  });
});

describe.each(["this-device", "everywhere"] as const)(
  "POST /api/account/logout, scope %s",
  (scope) => {
    it("ends the session on the host of the organization that issued it", async () => {
      const answer = await logOutOn(ACME_HOST, scope, sessionOfA.cookie);

      expect(answer.status).toBe(204);
      expect((await lookupInA(sessionOfA)).kind).toBe("none");
      expect(new Set(world.asked.sessions)).toEqual(new Set([ACME.id]));
    });

    it("leaves A's session live when the cookie is presented on B's host", async () => {
      await logOutOn(BETA_HOST, scope, sessionOfA.cookie);

      expect((await lookupInA(sessionOfA)).kind).toBe("live");
      expect(world.asked.sessions).not.toHaveLength(0);
      expect(new Set(world.asked.sessions)).toEqual(new Set([BETA.id]));
    });
  },
);

describe("POST /api/account/logout, the answer a foreign cookie gets", () => {
  it("is the answer of no cookie at all, for this device: nothing to end, the cookie cleared", async () => {
    const foreign = await logOutOn(BETA_HOST, "this-device", sessionOfA.cookie);
    const none = await logOutOn(BETA_HOST, "this-device", undefined);

    expect(foreign.status).toBe(204);
    expect(await wireOf(foreign)).toBe(await wireOf(none));
    expect(setCookieLinesOf(foreign)).not.toHaveLength(0);
  });

  it("is the answer of no cookie at all, for everywhere: 401, since no account was identified there", async () => {
    const foreign = await logOutOn(BETA_HOST, "everywhere", sessionOfA.cookie);
    const none = await logOutOn(BETA_HOST, "everywhere", undefined);

    expect(foreign.status).toBe(401);
    expect(await wireOf(foreign)).toBe(await wireOf(none));
  });

  it("revokes every session of the account on A's host, and none of them from B's host", async () => {
    const secondSessionOfA = await seedSignedInAccountOf(
      ACME.id,
      "second-of-a@example.test",
    );

    await logOutOn(BETA_HOST, "everywhere", secondSessionOfA.cookie);
    expect((await lookupInA(secondSessionOfA)).kind).toBe("live");
    expect((await lookupInA(sessionOfA)).kind).toBe("live");

    await logOutOn(ACME_HOST, "everywhere", secondSessionOfA.cookie);
    expect((await lookupInA(secondSessionOfA)).kind).toBe("none");
    expect((await lookupInA(sessionOfA)).kind).toBe("live");
  });
});

describe.each([
  ["GET /api/account/session", () => readSession(accountRequest(SESSION_PATH))],
  [
    "POST /api/account/logout",
    () =>
      logOut(
        accountRequest(LOGOUT_PATH, {
          method: "POST",
          json: { scope: "everywhere" },
          cookie: sessionOfA.cookie,
        }),
      ),
  ],
])("%s on a host whose organization cannot be told", (_route, callRoute) => {
  it("is a 503 that asks no session store anything", async () => {
    serveRequestsFrom(ACME_HOST);
    vi.stubEnv("TRUSTED_HOST_SOURCE", "not-a-host-source");

    const answer = await callRoute();

    expect(answer.status).toBe(503);
    expect(world.asked.sessions).toEqual([]);
  });
});
