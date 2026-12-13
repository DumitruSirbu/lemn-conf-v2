import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";
import { limitExemptionOf } from "@/lib/server/rate-limit/limit-exemption";
import {
  isExemptFromTheCustomerLimits,
  refusalOfNetworkReadBlockUnlessExempt,
} from "@/lib/server/rate-limit/limits-unless-exempt";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import { ACME, BETA } from "../organization/directory-for-tests";
import {
  accountRequest,
  captureConsole,
  freshOrganizationAwareAccountWorld,
  seedSignedInAccountOf,
  type OrganizationAwareAccountWorld,
  type OrganizationSignedInAccount,
} from "../../../support/account-world";
import { rateLimitStoreOf } from "../../../support/request-world";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);

/**
 * M18 W4b-13 (ADR 0187, amendment 2026-12-12): the staff exemption holds only on the host of the organization that
 * issued the session. B's staff session, presented on A's host, is anonymous there and is counted under A; the same
 * session on B's own host is exempt and counts nothing. The world holds both organizations on one fake database, so
 * B's staff row is really there for A's host to find if the lookup asked the wrong partition.
 */
const NETWORK_HEADERS = { "x-forwarded-for": "192.0.2.10" };
const READ_PATH = "/api/staff/kitchens";

let world: OrganizationAwareAccountWorld;
let staffOfB: OrganizationSignedInAccount;
let clientOfB: OrganizationSignedInAccount;

beforeEach(async () => {
  world = freshOrganizationAwareAccountWorld([ACME.id, BETA.id]);
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  staffOfB = await seedSignedInAccountOf(BETA.id, "operator-of-b@example.test");
  world.storesOf(BETA.id).accounts.setRoleOf(staffOfB.accountId, "operator");
  clientOfB = await seedSignedInAccountOf(BETA.id, "client-of-b@example.test");
  world.asked.sessions.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function cookiesOf(session: OrganizationSignedInAccount) {
  return {
    get: (name: string) =>
      name === SESSION_COOKIE_NAME ? { value: session.value } : undefined,
  };
}

function requestWith(session: OrganizationSignedInAccount) {
  return accountRequest(READ_PATH, {
    cookie: session.cookie,
    headers: NETWORK_HEADERS,
  });
}

function hitsCountedIn(organization: OrganizationId) {
  return vi.spyOn(rateLimitStoreOf(organization), "recordHits");
}

describe("limitExemptionOf", () => {
  it("is true for B's staff session under B", async () => {
    expect(await limitExemptionOf(BETA.id, cookiesOf(staffOfB))).toBe(true);
  });

  it("is false for the same session under A: it is anonymous there", async () => {
    expect(await limitExemptionOf(ACME.id, cookiesOf(staffOfB))).toBe(false);
  });

  it("asks the session store of the organization it was given, and no other", async () => {
    await limitExemptionOf(ACME.id, cookiesOf(staffOfB));
    await limitExemptionOf(BETA.id, cookiesOf(staffOfB));

    expect(world.asked.sessions).toEqual([ACME.id, BETA.id]);
  });

  it("is false for a client session of B under B: the role, not the host, grants it", async () => {
    expect(await limitExemptionOf(BETA.id, cookiesOf(clientOfB))).toBe(false);
  });
});

describe("isExemptFromTheCustomerLimits", () => {
  it("exempts B's staff session on B's host and counts it on A's", async () => {
    const request = requestWith(staffOfB);

    expect(await isExemptFromTheCustomerLimits(BETA.id, request)).toBe(true);
    expect(await isExemptFromTheCustomerLimits(ACME.id, request)).toBe(false);
  });
});

describe("a limit helper that skips an exempt session", () => {
  it("counts B's staff session in A's store when it calls on A's host", async () => {
    const countedInA = hitsCountedIn(ACME.id);
    const countedInB = hitsCountedIn(BETA.id);

    await refusalOfNetworkReadBlockUnlessExempt(ACME.id, requestWith(staffOfB));

    expect(countedInA).toHaveBeenCalledTimes(1);
    expect(countedInB).not.toHaveBeenCalled();
  });

  it("counts nothing for the same session on B's own host", async () => {
    const countedInA = hitsCountedIn(ACME.id);
    const countedInB = hitsCountedIn(BETA.id);

    const refusal = await refusalOfNetworkReadBlockUnlessExempt(
      BETA.id,
      requestWith(staffOfB),
    );

    expect(refusal).toBeUndefined();
    expect(countedInA).not.toHaveBeenCalled();
    expect(countedInB).not.toHaveBeenCalled();
  });

  it("counts a client session of B on B's host: only a staff role is exempt", async () => {
    const countedInB = hitsCountedIn(BETA.id);

    await refusalOfNetworkReadBlockUnlessExempt(
      BETA.id,
      requestWith(clientOfB),
    );

    expect(countedInB).toHaveBeenCalledTimes(1);
  });
});
