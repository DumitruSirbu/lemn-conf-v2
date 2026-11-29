import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LIMIT_EXEMPTION_DEADLINE_MS } from "@/lib/server/rate-limit/limit-exemption";

import {
  currentAccountWorld,
  limiterLedger,
  seedSession,
  seedUnverifiedAccount,
  seedVerifiedAccount,
  type SeededAccount,
} from "../../../support/account-world";
import {
  EXEMPTION_LOOKUP,
  OWNERSHIP_LOOKUP,
  behind,
  endDesignRoutesWorld,
  sessionCalls,
  startDesignRoutesWorld,
  type Sent,
} from "../../../support/design-routes-world";
import { ROUTES, routeLabelled } from "../../../support/design-routes-table";

/**
 * The design read, the save, the share link's three methods and the two price-notice routes, and the exemption (ADR
 * 0187; A7-1 to A7-6, A7a-2). The limiter's decision, the session lookup and the capability table are the real ones;
 * what is faked is the database: the session and account stores, the limiter's counters and the repositories behind
 * the routes. This file is each route's baseline; the adversarial file beside it owns the differential, the deadline's
 * edges, the order against earlier refusals, the forgeries and the source scan.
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
vi.mock("@/lib/server/price-notice", () =>
  import("../../../support/design-routes-world").then((world) =>
    world.priceNoticeModule(),
  ),
);

async function signedIn(
  role: "client" | "operator" | "administrator",
): Promise<{ account: SeededAccount; cookie: string }> {
  const account = await seedVerifiedAccount({
    email: `${role}@example.test`,
    role,
  });
  return { account, cookie: (await seedSession(account)).cookie };
}

beforeEach(startDesignRoutesWorld);

afterEach(endDesignRoutesWorld);

describe.each(ROUTES)("$label", (route) => {
  function ownerWithSession(cookie: string | undefined): Sent {
    return {
      cookies: [
        ...route.ownerCookies,
        ...(cookie === undefined ? [] : [cookie]),
      ],
    };
  }

  describe("an exempt session is never refused by the limit and is not counted (A7-1)", () => {
    it.each(["operator", "administrator"] as const)(
      "a %s is served while the limit refuses everyone else, and no bucket is counted",
      async (role) => {
        const { cookie } = await signedIn(role);
        limiterLedger.refusing.set(route.policy, 1);

        const answer = await route.send(ownerWithSession(cookie));

        expect(answer.status).toBe(route.succeeds);
        expect(limiterLedger.counted).toEqual([]);
      },
    );

    it("is not counted either when the limit would have allowed it", async () => {
      const { cookie } = await signedIn("operator");

      const answer = await route.send(ownerWithSession(cookie));

      expect(answer.status).toBe(route.succeeds);
      expect(limiterLedger.counted).toEqual([]);
    });

    it("beside the design's own cookies, asks the exemption's lookup first and once, and the ownership read at most once after it", async () => {
      const { cookie } = await signedIn("operator");
      currentAccountWorld().calls.length = 0;

      await route.send(ownerWithSession(cookie));

      const lookups = sessionCalls();
      expect(lookups[0]).toBe(EXEMPTION_LOOKUP);
      expect(lookups.filter((call) => call === EXEMPTION_LOOKUP)).toHaveLength(
        1,
      );
      expect(
        lookups.filter((call) => call === OWNERSHIP_LOOKUP).length,
      ).toBeLessThanOrEqual(1);
    });
  });

  describe("everyone else is judged by the limit (A7-2)", () => {
    it("a request the limit allows is counted in every bucket it is counted in", async () => {
      const { cookie } = await signedIn("client");

      const answer = await route.send(ownerWithSession(cookie));

      expect(answer.status).toBe(route.succeeds);
      expect(limiterLedger.counted).toEqual(route.countedWhenJudged);
    });

    it("a client is counted, and refused with the limit's own 429 when the limit refuses", async () => {
      const { cookie } = await signedIn("client");
      limiterLedger.refusing.set(route.policy, 1);

      const answer = await route.send(ownerWithSession(cookie));

      expect(answer.status).toBe(429);
      expect(limiterLedger.counted).toEqual([route.policy]);
    });

    it("a visitor with no session is counted and refused, and no session is looked up for it", async () => {
      limiterLedger.refusing.set(route.policy, 1);

      const answer = await route.send(ownerWithSession(undefined));

      expect(answer.status).toBe(429);
      expect(limiterLedger.counted).toEqual([route.policy]);
      expect(sessionCalls()).toEqual([]);
    });

    it("a staff account whose address is not confirmed is counted and refused", async () => {
      const account = await seedUnverifiedAccount("operator@example.test");
      currentAccountWorld().accounts.setRoleOf(account.id, "operator");
      const { cookie } = await seedSession(account);
      limiterLedger.refusing.set(route.policy, 1);

      const answer = await route.send(ownerWithSession(cookie));

      expect(answer.status).toBe(429);
      expect(limiterLedger.counted).toEqual([route.policy]);
    });
  });

  describe("a demoted role is limited on its next request (A7-5)", () => {
    it("is served while an operator, and refused the moment its role is a client's", async () => {
      const { account, cookie } = await signedIn("operator");
      limiterLedger.refusing.set(route.policy, 1);
      expect((await route.send(ownerWithSession(cookie))).status).toBe(
        route.succeeds,
      );

      currentAccountWorld().accounts.setRoleOf(account.id, "client");

      expect((await route.send(ownerWithSession(cookie))).status).toBe(429);
    });
  });

  describe("a store that throws on the exemption's lookup leaves the request judged by the limit (A7-3)", () => {
    it("the operator is counted and refused as anyone is, after one lookup", async () => {
      const { cookie } = await signedIn("operator");
      limiterLedger.refusing.set(route.policy, 1);
      currentAccountWorld().failOn(EXEMPTION_LOOKUP);
      currentAccountWorld().calls.length = 0;

      const answer = await route.send(ownerWithSession(cookie));

      expect(answer.status).toBe(429);
      expect(limiterLedger.counted).toEqual([route.policy]);
      expect(
        sessionCalls().filter((call) => call === EXEMPTION_LOOKUP),
      ).toHaveLength(1);
    });

    it("the operator the limit allows is served, and counted", async () => {
      const { cookie } = await signedIn("operator");
      currentAccountWorld().failOn(EXEMPTION_LOOKUP);

      const answer = await route.send(ownerWithSession(cookie));

      expect(answer.status).toBe(route.succeeds);
      expect(limiterLedger.counted).toEqual(route.countedWhenJudged);
    });
  });
});

describe("a lapsed exemption deadline changes neither access nor ownership (A7a-2)", () => {
  async function withAHungExemptionLookup<Answer>(
    send: () => Promise<Answer>,
  ): Promise<Answer> {
    currentAccountWorld().intercept(
      EXEMPTION_LOOKUP,
      () => new Promise<never>(() => undefined),
    );
    vi.useFakeTimers();
    const pending = send();
    await vi.advanceTimersByTimeAsync(LIMIT_EXEMPTION_DEADLINE_MS);
    return pending;
  }

  it("the design read still reads the design as the client's account", async () => {
    const { account, cookie } = await signedIn("client");

    const answer = await withAHungExemptionLookup(() =>
      routeLabelled("GET the design").send({ cookies: [cookie] }),
    );

    expect(answer.status).toBe(200);
    expect(behind.loaded).toHaveLength(1);
    expect(behind.loaded[0]).toMatchObject({
      accessor: { accountId: account.id },
    });
  });

  it("the save still saves under the client's account credential", async () => {
    const { account, cookie } = await signedIn("client");

    const answer = await withAHungExemptionLookup(() =>
      routeLabelled("PUT the design").send({ cookies: [cookie] }),
    );

    expect(answer.status).toBe(200);
    const saved = behind.saved as { credential: unknown }[];
    expect(saved).toHaveLength(1);
    expect(saved[0]?.credential).toEqual({
      kind: "account",
      accountId: account.id,
    });
  });

  it("the share link's issue still finds its credential from the client's session", async () => {
    const { cookie } = await signedIn("client");

    const answer = await withAHungExemptionLookup(() =>
      routeLabelled("POST the share link").send({ cookies: [cookie] }),
    );

    expect(answer.status).toBe(201);
    expect(behind.shareOperations()).toEqual(["issue"]);
  });

  it("the price notice still finds its credential from the client's session", async () => {
    const { cookie } = await signedIn("client");

    const answer = await withAHungExemptionLookup(() =>
      routeLabelled("GET the price notice").send({ cookies: [cookie] }),
    );

    expect(answer.status).toBe(200);
    expect(behind.noticeOperations()).toEqual(["read"]);
  });
});
