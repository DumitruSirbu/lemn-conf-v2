import { NextResponse, type NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";
import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import { LIMIT_EXEMPTION_DEADLINE_MS } from "@/lib/server/rate-limit/limit-exemption";
import { READS_PER_BLOCK_FIGURE } from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  currentAccountWorld,
  seedSession,
  seedVerifiedAccount,
  type AccountWorld,
} from "./support/account-world";
import {
  EXEMPTION_LOOKUP,
  exemptionLookupCount,
  makeTheExemptionLookupAnswerAfter,
  seedConfirmedSession,
  seedDemotedOperatorSession,
  seedRevokedOperatorSession,
  seedUnconfirmedSession,
} from "./support/exemption-sessions";
import {
  A_DESIGN,
  A_DESIGN_PAGE,
  AN_INSTANT,
  SITE_ORIGIN,
  freshInterceptor,
  installInterceptorWorld,
  interceptorOverTheFigure,
  requestTo,
  wireWithoutNonce,
} from "./support/page-interceptor-world";

/**
 * The interceptor's exemption (ADR 0187 decision 4) against sessions that are not live, confirmed staff, origins that
 * are not the site's, lookups that are late or fail, and requests that are not counted pages. The limiter's counter is
 * faked to answer "past the figure"; the session store, the capability table and the interceptor are the real ones.
 */

const EXEMPTION_FAILURE_EVENT = "page-read-exemption-unavailable";
const LIMITER_FAILURE_EVENT = "design-read-limiter-unavailable";
const MILLISECONDS_PER_SECOND = 1_000;
const A_FORGED_VALUE = "A".repeat(43);

installInterceptorWorld();

let world: AccountWorld;

beforeEach(() => {
  world = currentAccountWorld();
  vi.useFakeTimers({ toFake: ["Date"], now: AN_INSTANT });
});

function cookieOf(value: string): string {
  return `${SESSION_COOKIE_NAME}=${value}`;
}

async function visitorsRefusal() {
  const { proxy } = await interceptorOverTheFigure();
  return wireWithoutNonce(await proxy(requestTo(A_DESIGN_PAGE)));
}

function warnedEvents(): string[] {
  return vi
    .mocked(console.warn)
    .mock.calls.map(([, fields]) => (fields as { event?: string }).event ?? "");
}

describe("a session that is not a live, confirmed staff session keeps the visitor's refusal exactly", () => {
  it.each([
    ["42 characters", "A".repeat(42)],
    ["44 characters", "A".repeat(44)],
    ["a dot inside", `${"A".repeat(20)}.${"A".repeat(22)}`],
    ["a padding sign", `${"A".repeat(42)}=`],
    ["a space", `${"A".repeat(21)} ${"A".repeat(21)}`],
    ["nothing", ""],
  ])(
    "looks nothing up for a cookie of the right name with %s, and answers the visitor's 429",
    async (_shape, value) => {
      const visitor = await visitorsRefusal();
      const { proxy } = await interceptorOverTheFigure();
      world.calls.length = 0;

      const answer = await proxy(
        requestTo(A_DESIGN_PAGE, { cookie: cookieOf(value) }),
      );

      expect(answer.status).toBe(429);
      expect(exemptionLookupCount()).toBe(0);
      expect(await wireWithoutNonce(answer)).toBe(visitor);
    },
  );

  it("does not take a staff token carried under a different cookie name for a session", async () => {
    const { value } = await seedConfirmedSession("administrator");
    const { proxy } = await interceptorOverTheFigure();
    world.calls.length = 0;

    const answer = await proxy(
      requestTo(A_DESIGN_PAGE, { cookie: `lemnaria_session=${value}` }),
    );

    expect(answer.status).toBe(429);
    expect(exemptionLookupCount()).toBe(0);
  });

  it("refuses a staff session that has idled past its role's lifetime, and serves one a second before it", async () => {
    const idleMs =
      IDLE_LIFETIME_SECONDS_BY_ROLE.operator * MILLISECONDS_PER_SECOND;
    const { cookie } = await seedConfirmedSession("operator");
    const { proxy } = await interceptorOverTheFigure();

    world.advance(idleMs - MILLISECONDS_PER_SECOND);
    const justBefore = await proxy(requestTo(A_DESIGN_PAGE, { cookie }));
    world.advance(2 * MILLISECONDS_PER_SECOND);
    const justAfter = await proxy(requestTo(A_DESIGN_PAGE, { cookie }));

    expect(justBefore.status).toBe(200);
    expect(justAfter.status).toBe(429);
  });

  it("refuses a staff session after its absolute lifetime", async () => {
    const { cookie } = await seedConfirmedSession("administrator");
    const { proxy } = await interceptorOverTheFigure();

    world.advance(31 * 24 * 3_600 * MILLISECONDS_PER_SECOND);
    const answer = await proxy(requestTo(A_DESIGN_PAGE, { cookie }));

    expect(answer.status).toBe(429);
  });
});

describe("what the request says about its origin decides whether its cookie is read at all", () => {
  it.each([
    ["none, a typed address", { secFetchSite: "none" }],
    ["cross-site", { secFetchSite: "cross-site" }],
    ["same-site", { secFetchSite: "same-site" }],
    ["Same-Origin, spelled with capitals", { secFetchSite: "Same-Origin" }],
    ["SAME-ORIGIN, in capitals", { secFetchSite: "SAME-ORIGIN" }],
    ["empty", { secFetchSite: "" }],
    [
      "two values, same-origin then cross-site",
      { secFetchSite: ["same-origin", "cross-site"] },
    ],
    [
      "absent, with a foreign origin",
      { secFetchSite: null, origin: "https://evil.test" },
    ],
    [
      "absent, with an origin that only starts like ours",
      { secFetchSite: null, origin: `${SITE_ORIGIN}.evil.test` },
    ],
    [
      "absent, with the origin on another scheme",
      { secFetchSite: null, origin: "http://lemnaria.test" },
    ],
    [
      "absent, with the origin null of a sandbox",
      { secFetchSite: null, origin: "null" },
    ],
  ])(
    "keeps the visitor's 429 for an administrator who says Sec-Fetch-Site %s, and reads no session",
    async (_case, how) => {
      const visitor = await visitorsRefusal();
      const { cookie } = await seedConfirmedSession("administrator");
      const { proxy } = await interceptorOverTheFigure();
      world.calls.length = 0;

      const answer = await proxy(requestTo(A_DESIGN_PAGE, { cookie, ...how }));

      expect(answer.status).toBe(429);
      expect(exemptionLookupCount()).toBe(0);
      expect(world.calls).toEqual([]);
      expect(await wireWithoutNonce(answer)).toBe(visitor);
    },
  );

  it.each([
    ["same-origin", { secFetchSite: "same-origin" }],
    [
      "same-origin though the origin is foreign: the header is trusted",
      { secFetchSite: "same-origin", origin: "https://evil.test" },
    ],
    [
      "absent with no origin: a caller that is not a browser",
      { secFetchSite: null },
    ],
    ["absent with our own origin", { secFetchSite: null, origin: SITE_ORIGIN }],
  ])(
    "serves an operator whose request is %s, after one lookup",
    async (_case, how) => {
      const { cookie } = await seedConfirmedSession("operator");
      const { proxy } = await interceptorOverTheFigure();
      world.calls.length = 0;

      const answer = await proxy(requestTo(A_DESIGN_PAGE, { cookie, ...how }));

      expect(answer.status).toBe(200);
      expect(exemptionLookupCount()).toBe(1);
    },
  );
});

describe("every cookie and origin together, against a model of who may be served", () => {
  const SITES: readonly {
    label: string;
    how: { secFetchSite?: string | string[] | null; origin?: string };
    isCrossSite: boolean;
  }[] = [
    {
      label: "same-origin",
      how: { secFetchSite: "same-origin" },
      isCrossSite: false,
    },
    {
      label: "cross-site",
      how: { secFetchSite: "cross-site" },
      isCrossSite: true,
    },
    {
      label: "same-site",
      how: { secFetchSite: "same-site" },
      isCrossSite: true,
    },
    { label: "none", how: { secFetchSite: "none" }, isCrossSite: true },
    {
      label: "Same-Origin",
      how: { secFetchSite: "Same-Origin" },
      isCrossSite: true,
    },
    { label: "empty", how: { secFetchSite: "" }, isCrossSite: true },
    {
      label: "two values",
      how: { secFetchSite: ["same-origin", "same-origin"] },
      isCrossSite: true,
    },
    { label: "absent", how: { secFetchSite: null }, isCrossSite: false },
    {
      label: "absent and own origin",
      how: { secFetchSite: null, origin: SITE_ORIGIN },
      isCrossSite: false,
    },
    {
      label: "absent and foreign origin",
      how: { secFetchSite: null, origin: "https://evil.test" },
      isCrossSite: true,
    },
    {
      label: "same-origin and foreign origin",
      how: { secFetchSite: "same-origin", origin: "https://evil.test" },
      isCrossSite: false,
    },
  ];

  it("serves exactly a live, confirmed staff session that is not cross-site, and looks up exactly the well-formed cookies of requests that are not cross-site", async () => {
    const visitor = await visitorsRefusal();
    const operator = await seedConfirmedSession("operator");
    const administrator = await seedConfirmedSession("administrator");
    const client = await seedConfirmedSession("client");
    const demoted = await seedDemotedOperatorSession();
    world.accounts.setRoleOf(demoted.account.id, "client");
    const revoked = await seedRevokedOperatorSession();
    await world.sessions.revoke(revoked.tokenHash);
    const unconfirmed = await seedUnconfirmedSession("operator");
    const cookies: readonly {
      label: string;
      cookie: string | undefined;
      isStaff: boolean;
      isWellFormed: boolean;
    }[] = [
      {
        label: "operator",
        cookie: operator.cookie,
        isStaff: true,
        isWellFormed: true,
      },
      {
        label: "administrator",
        cookie: administrator.cookie,
        isStaff: true,
        isWellFormed: true,
      },
      {
        label: "client",
        cookie: client.cookie,
        isStaff: false,
        isWellFormed: true,
      },
      {
        label: "demoted",
        cookie: demoted.cookie,
        isStaff: false,
        isWellFormed: true,
      },
      {
        label: "revoked",
        cookie: revoked.cookie,
        isStaff: false,
        isWellFormed: true,
      },
      {
        label: "unconfirmed",
        cookie: unconfirmed.cookie,
        isStaff: false,
        isWellFormed: true,
      },
      {
        label: "forged",
        cookie: cookieOf(A_FORGED_VALUE),
        isStaff: false,
        isWellFormed: true,
      },
      {
        label: "malformed",
        cookie: cookieOf("A".repeat(42)),
        isStaff: false,
        isWellFormed: false,
      },
      { label: "none", cookie: undefined, isStaff: false, isWellFormed: false },
    ];
    const { proxy, recorded } = await interceptorOverTheFigure();
    const mismatches: string[] = [];

    for (const { label, cookie, isStaff, isWellFormed } of cookies) {
      for (const { label: site, how, isCrossSite } of SITES) {
        const asked = () =>
          requestTo(A_DESIGN_PAGE, {
            ...(cookie === undefined ? {} : { cookie }),
            ...how,
          });
        recorded.mockResolvedValue([1]);
        const allowedBaseline = await wireWithoutNonce(await proxy(asked()));
        recorded.mockResolvedValue([READS_PER_BLOCK_FIGURE + 1]);
        world.calls.length = 0;
        const answer = await proxy(asked());
        const wire = await wireWithoutNonce(answer);
        const shouldServe = isStaff && !isCrossSite;
        const shouldLookUp = isWellFormed && !isCrossSite;
        if (wire !== (shouldServe ? allowedBaseline : visitor)) {
          mismatches.push(
            `${label} / ${site}: answer (${String(answer.status)})`,
          );
        }
        if (exemptionLookupCount() !== (shouldLookUp ? 1 : 0)) {
          mismatches.push(
            `${label} / ${site}: ${String(exemptionLookupCount())} lookups`,
          );
        }
      }
    }

    expect(mismatches).toEqual([]);
    expect(cookies.length * SITES.length).toBeGreaterThanOrEqual(99);
  });
});

describe("a served page asks nobody, and a request that is not a counted page is left alone", () => {
  it("counts the lookups of a run of served pages, a refused page and a visitor: one for the refusal only", async () => {
    const { cookie } = await seedConfirmedSession("operator");
    const { proxy, recorded } = await freshInterceptor();
    world.calls.length = 0;

    for (let read = 0; read < 5; read += 1) {
      await proxy(requestTo(A_DESIGN_PAGE, { cookie }));
    }
    expect(recorded).toHaveBeenCalledTimes(5);
    expect(world.calls).toEqual([]);

    recorded.mockResolvedValue([READS_PER_BLOCK_FIGURE + 1]);
    await proxy(requestTo(A_DESIGN_PAGE, { cookie }));
    await proxy(requestTo(A_DESIGN_PAGE));

    expect(exemptionLookupCount()).toBe(1);
  });

  it("serves a figure-exact read (the figure itself) without asking, and refuses one past it only after asking", async () => {
    const { cookie } = await seedConfirmedSession("operator");
    const { proxy, recorded } = await freshInterceptor();
    world.calls.length = 0;

    recorded.mockResolvedValue([READS_PER_BLOCK_FIGURE]);
    const atTheFigure = await proxy(requestTo(A_DESIGN_PAGE, { cookie }));
    const lookupsAtTheFigure = exemptionLookupCount();
    recorded.mockResolvedValue([READS_PER_BLOCK_FIGURE + 1]);
    const pastTheFigure = await proxy(
      requestTo(A_DESIGN_PAGE, { cookie: cookieOf(A_FORGED_VALUE) }),
    );

    expect(atTheFigure.status).toBe(200);
    expect(lookupsAtTheFigure).toBe(0);
    expect(pastTheFigure.status).toBe(429);
    expect(exemptionLookupCount()).toBe(1);
  });

  it.each([
    ["an API route", `/api/designs/${A_DESIGN}`],
    ["an API route under a locale", `/ro/api/designs/${A_DESIGN}`],
    ["the account's profile page", "/ro/account/profile"],
    ["the staff's kitchens page", "/ro/staff/kitchens"],
    ["a case-variant locale's 404", `/RO/d/${A_DESIGN}`],
    ["the locale's redirect of the root", "/"],
    ["the locale's redirect of a design", `/d/${A_DESIGN}`],
    ["a step that is not one of the three", `${A_DESIGN_PAGE}/other`],
    ["a static file", "/models/kitchen.glb"],
    ["a preset's picture", "/api/presets/a-preset/image"],
  ])(
    "hands back %s at once for a staff cookie and a limiter past its figure: no count, no lookup, no 429",
    async (_label, path) => {
      const { cookie } = await seedConfirmedSession("operator");
      const { proxy, recorded } = await interceptorOverTheFigure();
      world.calls.length = 0;

      const answer = proxy(requestTo(path, { cookie }));

      expect(answer).not.toBeInstanceOf(Promise);
      expect((answer as NextResponse).status).not.toBe(429);
      expect(recorded).not.toHaveBeenCalled();
      expect(world.calls).toEqual([]);
    },
  );

  it.each([
    ["a design's review step", `${A_DESIGN_PAGE}/review`],
    ["a design's contact step", `/ru/d/${A_DESIGN}/contact`],
    ["a design's done step", `${A_DESIGN_PAGE}/done`],
    ["a design whose id ends in a static extension", `/ro/d/${A_DESIGN}.png`],
    ["a locale's root", "/ro"],
  ])(
    "serves an administrator on %s that the limiter refuses, and refuses a client on it",
    async (_label, path) => {
      const administrator = await seedConfirmedSession("administrator");
      const client = await seedVerifiedAccount({
        email: "client@example.test",
      });
      const clientCookie = (await seedSession(client)).cookie;
      const { proxy } = await interceptorOverTheFigure();

      const served = await proxy(
        requestTo(path, { cookie: administrator.cookie }),
      );
      const refused = await proxy(requestTo(path, { cookie: clientCookie }));

      expect(served.status).toBe(200);
      expect(refused.status).toBe(429);
    },
  );

  it("leaves everything uncounted alone under no network source, whatever the cookie", async () => {
    vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, undefined);
    const { cookie } = await seedConfirmedSession("operator");
    const { proxy, recorded } = await interceptorOverTheFigure();
    world.calls.length = 0;

    const answer = proxy(requestTo(A_DESIGN_PAGE, { cookie }));

    expect(answer).not.toBeInstanceOf(Promise);
    expect(recorded).not.toHaveBeenCalled();
    expect(world.calls).toEqual([]);
  });
});

describe("a lookup that is late, rejected or cannot be reached never turns a refusal into a pass", () => {
  /** The first refusal loads the exemption's module chain, which is not done under faked timers. */
  async function warmedInterceptor(cookie: string) {
    const interceptor = await interceptorOverTheFigure();
    await interceptor.proxy(requestTo(A_DESIGN_PAGE, { cookie }));
    vi.useFakeTimers({
      toFake: ["Date", "setTimeout", "clearTimeout"],
      now: AN_INSTANT,
    });
    return interceptor;
  }

  async function answerAfter(
    proxy: (request: NextRequest) => NextResponse | Promise<NextResponse>,
    cookie: string,
    milliseconds: number,
  ) {
    const pending = Promise.resolve(
      proxy(requestTo(A_DESIGN_PAGE, { cookie })),
    );
    await vi.advanceTimersByTimeAsync(milliseconds);
    return pending;
  }

  it("refuses when the lookup finds a live operator, but only after the deadline has passed", async () => {
    const visitor = await visitorsRefusal();
    const { cookie } = await seedConfirmedSession("operator");
    const { proxy } = await warmedInterceptor(cookie);
    makeTheExemptionLookupAnswerAfter(LIMIT_EXEMPTION_DEADLINE_MS + 50);

    const answer = await answerAfter(
      proxy,
      cookie,
      LIMIT_EXEMPTION_DEADLINE_MS + 100,
    );

    expect(answer.status).toBe(429);
    expect(await wireWithoutNonce(answer)).toBe(visitor);
  });

  it("serves when the same live answer arrives just inside the deadline", async () => {
    const { cookie } = await seedConfirmedSession("operator");
    const { proxy } = await warmedInterceptor(cookie);
    makeTheExemptionLookupAnswerAfter(LIMIT_EXEMPTION_DEADLINE_MS - 20);

    const answer = await answerAfter(
      proxy,
      cookie,
      LIMIT_EXEMPTION_DEADLINE_MS,
    );

    expect(answer.status).toBe(200);
  });

  it.each([
    ["an Error", () => new Error("lookup down")],
    ["a string", () => "lookup down"],
    ["undefined", () => undefined],
    ["an object with no name", () => ({ message: "x" })],
  ])(
    "refuses, with the visitor's wire, when the lookup rejects with %s",
    async (_what, makeRejection) => {
      const visitor = await visitorsRefusal();
      const { cookie } = await seedConfirmedSession("administrator");
      const { proxy } = await interceptorOverTheFigure();
      world.intercept(EXEMPTION_LOOKUP, () =>
        Promise.reject(makeRejection() as Error),
      );

      const answer = await proxy(requestTo(A_DESIGN_PAGE, { cookie }));

      expect(answer.status).toBe(429);
      expect(await wireWithoutNonce(answer)).toBe(visitor);
    },
  );

  it("refuses when the lookup throws synchronously instead of rejecting", async () => {
    const { cookie } = await seedConfirmedSession("administrator");
    const { proxy } = await interceptorOverTheFigure();
    world.intercept(EXEMPTION_LOOKUP, () => {
      throw new RangeError("thrown, not rejected");
    });

    const answer = await proxy(requestTo(A_DESIGN_PAGE, { cookie }));

    expect(answer.status).toBe(429);
  });

  it("refuses, with the visitor's wire, when the helper itself rejects after loading", async () => {
    const visitor = await visitorsRefusal();
    vi.doMock("@/lib/server/rate-limit/limits-unless-exempt", () => ({
      isExemptFromTheCustomerLimits: () =>
        Promise.reject(new TypeError("HELPER-MARKER-9917")),
    }));
    const { cookie } = await seedConfirmedSession("administrator");
    const { proxy } = await interceptorOverTheFigure();

    const answer = await proxy(requestTo(A_DESIGN_PAGE, { cookie }));

    expect(answer.status).toBe(429);
    expect(await wireWithoutNonce(answer)).toBe(visitor);
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(
      "MARKER",
    );
  });

  it("refuses when the helper throws before it returns a promise", async () => {
    vi.doMock("@/lib/server/rate-limit/limits-unless-exempt", () => ({
      isExemptFromTheCustomerLimits: () => {
        throw new TypeError("HELPER-MARKER-9918");
      },
    }));
    const { cookie } = await seedConfirmedSession("administrator");
    const { proxy } = await interceptorOverTheFigure();

    const answer = await proxy(requestTo(A_DESIGN_PAGE, { cookie }));

    expect(answer.status).toBe(429);
  });

  it("refuses when the helper module lacks the function it is asked for", async () => {
    vi.doMock("@/lib/server/rate-limit/limits-unless-exempt", () => ({}));
    const { cookie } = await seedConfirmedSession("administrator");
    const { proxy } = await interceptorOverTheFigure();

    const answer = await proxy(requestTo(A_DESIGN_PAGE, { cookie }));

    expect(answer.status).toBe(429);
  });

  it("refuses when the helper answers undefined instead of a boolean", async () => {
    vi.doMock("@/lib/server/rate-limit/limits-unless-exempt", () => ({
      isExemptFromTheCustomerLimits: () => Promise.resolve(undefined),
    }));
    const { cookie } = await seedConfirmedSession("operator");
    const { proxy } = await interceptorOverTheFigure();

    const answer = await proxy(requestTo(A_DESIGN_PAGE, { cookie }));

    expect(answer.status).toBe(429);
  });
});

describe("refusals decided together are each decided by their own request", () => {
  it("serves only the live operator among an operator, a client, a forged cookie and a visitor refused at once", async () => {
    const operator = await seedConfirmedSession("operator");
    const client = await seedVerifiedAccount({ email: "client@example.test" });
    const clientCookie = (await seedSession(client)).cookie;
    const { proxy } = await interceptorOverTheFigure();
    await proxy(requestTo(A_DESIGN_PAGE, { cookie: operator.cookie }));
    world.calls.length = 0;

    const answers = await Promise.all([
      proxy(requestTo(A_DESIGN_PAGE, { cookie: clientCookie })),
      proxy(requestTo(A_DESIGN_PAGE, { cookie: operator.cookie })),
      proxy(requestTo(A_DESIGN_PAGE, { cookie: cookieOf(A_FORGED_VALUE) })),
      proxy(requestTo(A_DESIGN_PAGE)),
    ]);

    expect(answers.map(({ status }) => status)).toEqual([429, 200, 429, 429]);
    expect(exemptionLookupCount()).toBe(3);
  });
});

describe("the two failure lines of the interceptor are kept apart", () => {
  it("logs a limiter failure and an exemption failure of the same error name once each, and never again for either", async () => {
    let limiterWorks = false;
    vi.doMock("@/lib/server/rate-limit/page-limit-response", () => ({
      refusalOfPageRead: () => {
        if (!limiterWorks) throw new TypeError("LIMITER-MARKER-6601");
        return Promise.resolve(new NextResponse(null, { status: 429 }));
      },
    }));
    vi.doMock("@/lib/server/rate-limit/limits-unless-exempt", () => ({
      isExemptFromTheCustomerLimits: () => {
        throw new TypeError("EXEMPTION-MARKER-6602");
      },
    }));
    vi.resetModules();
    const { proxy } = await import("@/proxy");

    const limiterFails = [
      await proxy(requestTo(A_DESIGN_PAGE)),
      await proxy(requestTo(A_DESIGN_PAGE)),
    ];
    limiterWorks = true;
    const exemptionFails = [
      await proxy(requestTo(A_DESIGN_PAGE)),
      await proxy(requestTo(A_DESIGN_PAGE)),
    ];

    expect(limiterFails.map(({ status }) => status)).toEqual([200, 200]);
    expect(exemptionFails.map(({ status }) => status)).toEqual([429, 429]);
    expect(warnedEvents().sort()).toEqual(
      [EXEMPTION_FAILURE_EVENT, LIMITER_FAILURE_EVENT].sort(),
    );
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(
      "MARKER",
    );
  });
});
