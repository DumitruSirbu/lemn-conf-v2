import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { fc } from "@fast-check/vitest";
import {
  KITCHEN_L_DESIGN,
  MAX_DESIGN_BYTES,
  type Role,
} from "@lemnaria/configurator-domain";
import {
  DesignWriteConflictError,
  DesignWriteForbiddenError,
} from "@lemnaria/persistence";
import { type NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  READ_POLICY,
  SAVE_BY_BLOCK_POLICY,
  SHARE_WRITE_POLICY,
} from "@/lib/server/rate-limit/limit-policy";

import {
  DRIVER_FAILURE_MARKER,
  ORIGIN,
  captureConsole,
  cookieOfValue,
  currentAccountWorld,
  limiterLedger,
  seedSession,
  seedUnverifiedAccount,
  seedVerifiedAccount,
  wireOf,
} from "../../../support/account-world";
import {
  READ_ROUTES,
  ROUTES,
  SAVE_ROUTES,
  WRITE_ROUTES,
  type RouteUnderTest,
} from "../../../support/design-routes-table";
import {
  A_MINTED_ID,
  DESIGN_ID,
  EXEMPTION_LOOKUP,
  VISITOR_COOKIE,
  WRITE_COOKIE,
  behind,
  endDesignRoutesWorld,
  exemptionLookups,
  startDesignRoutesWorld,
  type Sent,
} from "../../../support/design-routes-world";

/**
 * The design routes' limit exemption (ADR 0187 decisions 2 to 4; A7-1 to A7-6, A7a-2), asked as a differential: the same
 * session with and without a working exemption lookup. The world test beside this file holds each route's baselines.
 * Owned here: PATCH as PUT, the exemption changing nothing but the limiter, a refusal reading the same whoever is
 * refused, where the lookup sits against earlier refusals, every later refusal standing for an exempt session, the
 * deadline's edges, nothing but a session exempting a request, and who may reach a limiter at all.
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

/** The contract's figure (ADR 0187 decision 3), written out: a test that read it from the module would move with it. */
const DEADLINE_MS = 250;
const FIXED_INSTANT = new Date("2026-11-15T10:00:00.000Z");
const UNKNOWN_ROLE = "janitor" as unknown as Role;

type Actor =
  | "visitor"
  | "client"
  | "operator"
  | "administrator"
  | "unconfirmed-operator"
  | "unconfirmed-administrator"
  | "unknown-role"
  | "unconfirmed-unknown-role";

const ACTOR_SEEDS: Record<
  Exclude<Actor, "visitor">,
  { role: Role; isConfirmed: boolean }
> = {
  client: { role: "client", isConfirmed: true },
  operator: { role: "operator", isConfirmed: true },
  administrator: { role: "administrator", isConfirmed: true },
  "unconfirmed-operator": { role: "operator", isConfirmed: false },
  "unconfirmed-administrator": { role: "administrator", isConfirmed: false },
  "unknown-role": { role: UNKNOWN_ROLE, isConfirmed: true },
  "unconfirmed-unknown-role": { role: UNKNOWN_ROLE, isConfirmed: false },
};

/** The `Cookie` pair of a live session of that kind of caller, or `undefined` for a visitor with none. */
async function sessionCookieOf(actor: Actor): Promise<string | undefined> {
  return actor === "visitor" ? undefined : signedInCookieOf(actor);
}

async function signedInCookieOf(
  actor: Exclude<Actor, "visitor">,
): Promise<string> {
  const { role, isConfirmed } = ACTOR_SEEDS[actor];
  const email = `${actor}@example.test`;
  const account = isConfirmed
    ? await seedVerifiedAccount({ email })
    : await seedUnverifiedAccount(email);
  currentAccountWorld().accounts.setRoleOf(account.id, role);
  return (await seedSession(account)).cookie;
}

function asOwner(route: RouteUnderTest, cookie: string | undefined): Sent {
  return {
    cookies: [...route.ownerCookies, ...(cookie === undefined ? [] : [cookie])],
  };
}

function forgetWhatWasDone(): void {
  limiterLedger.counted.length = 0;
  currentAccountWorld().calls.length = 0;
  behind.forgetCalls();
}

function hangTheExemptionLookup(): void {
  currentAccountWorld().intercept(
    EXEMPTION_LOOKUP,
    () => new Promise<never>(() => undefined),
  );
}

/** Sends with the clock frozen, so a `Retry-After` and a cookie's expiry cannot differ by a tick between two sends. */
async function sendFrozen(
  route: RouteUnderTest,
  sent: Sent,
): Promise<NextResponse> {
  vi.useFakeTimers({ now: FIXED_INSTANT });
  try {
    return await route.send(sent);
  } finally {
    vi.useRealTimers();
  }
}

/** Sends while the exemption lookup hangs; the clock advances the deadline and no more. */
async function sendWhileTheLookupHangs(
  route: RouteUnderTest,
  sent: Sent,
): Promise<NextResponse> {
  hangTheExemptionLookup();
  vi.useFakeTimers({ now: FIXED_INSTANT });
  try {
    const pending = route.send(sent);
    await vi.advanceTimersByTimeAsync(DEADLINE_MS);
    return await pending;
  } finally {
    vi.useRealTimers();
  }
}

beforeEach(startDesignRoutesWorld);

afterEach(endDesignRoutesWorld);

describe.each(ROUTES)(
  "$label: the exemption changes only the limiter",
  (route) => {
    it("an exempt session and the same session whose exemption lookup fails are answered alike, and reach the repository alike", async () => {
      const cookie = await sessionCookieOf("operator");
      const sent = asOwner(route, cookie);

      const exemptAnswer = await sendFrozen(route, sent);
      const exempt = await wireOf(exemptAnswer);
      const exemptReached = behind.reached();
      const exemptCounted = [...limiterLedger.counted];
      forgetWhatWasDone();
      currentAccountWorld().failOn(EXEMPTION_LOOKUP);
      const judged = await wireOf(await sendFrozen(route, sent));
      const judgedReached = behind.reached();

      expect(exemptCounted).toEqual([]);
      expect(limiterLedger.counted).toEqual(route.countedWhenJudged);
      expect(judged).toBe(exempt);
      expect(judgedReached).toBe(exemptReached);
      expect(exemptAnswer.status).toBe(route.succeeds);
    });

    it("an exempt session the limiter would refuse reaches the repository exactly as one the limiter allows", async () => {
      const cookie = await sessionCookieOf("operator");
      const sent = asOwner(route, cookie);
      const allowed = await wireOf(await sendFrozen(route, sent));
      const reachedWhenAllowed = behind.reached();
      forgetWhatWasDone();
      limiterLedger.refusing.set(route.policy, 1);

      const whenTheLimitRefuses = await wireOf(await sendFrozen(route, sent));

      expect(whenTheLimitRefuses).toBe(allowed);
      expect(behind.reached()).toBe(reachedWhenAllowed);
      expect(limiterLedger.counted).toEqual([]);
    });

    it("asks the exemption of exactly one lookup, whoever the caller is", async () => {
      for (const actor of [
        "client",
        "operator",
        "unconfirmed-operator",
      ] as const) {
        forgetWhatWasDone();
        const cookie = await sessionCookieOf(actor);

        await route.send(asOwner(route, cookie));

        expect(exemptionLookups()).toHaveLength(1);
      }
    });
  },
);

describe.each(ROUTES)(
  "$label: a refusal is the same refusal for everyone (A7-2, A7-3)",
  (route) => {
    const NOT_EXEMPT: readonly Actor[] = [
      "client",
      "unconfirmed-operator",
      "unconfirmed-administrator",
      "unknown-role",
      "unconfirmed-unknown-role",
    ];

    it("a 429 is byte for byte the visitor's, whichever kind of session asked, and a failed lookup does not change it", async () => {
      const operator = await sessionCookieOf("operator");
      const others = new Map<Actor, string | undefined>();
      for (const actor of NOT_EXEMPT) {
        others.set(actor, await sessionCookieOf(actor));
      }
      limiterLedger.refusing.set(route.policy, 1);
      const visitor = await sendFrozen(route, asOwner(route, undefined));
      const visitorWire = await wireOf(visitor);

      expect(visitor.status).toBe(429);
      expect(visitor.headers.get("retry-after")).not.toBeNull();
      for (const [actor, cookie] of others) {
        expect(
          await wireOf(await sendFrozen(route, asOwner(route, cookie))),
          actor,
        ).toBe(visitorWire);
      }
      currentAccountWorld().failOn(EXEMPTION_LOOKUP);
      const thrown = await sendFrozen(route, asOwner(route, operator));
      expect(await wireOf(thrown)).toBe(visitorWire);
      expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
        DRIVER_FAILURE_MARKER,
      );
      expect(await thrown.clone().text()).not.toContain(DRIVER_FAILURE_MARKER);
    });

    it("a 429 after a lookup that hangs past its deadline is the visitor's 429 byte for byte", async () => {
      const operator = await sessionCookieOf("operator");
      limiterLedger.refusing.set(route.policy, 1);
      const visitorWire = await wireOf(
        await sendFrozen(route, asOwner(route, undefined)),
      );

      const hung = await sendWhileTheLookupHangs(
        route,
        asOwner(route, operator),
      );

      expect(await wireOf(hung)).toBe(visitorWire);
    });
  },
);

describe.each(WRITE_ROUTES)(
  "$label: a limiter that cannot count (A7-1, A7-2)",
  (route) => {
    it("the 503 and its log are the visitor's for a client, an unconfirmed operator and an unknown role", async () => {
      limiterLedger.unavailable.add(route.policy);
      const visitor = await sendFrozen(route, asOwner(route, undefined));
      const visitorLog = JSON.stringify(vi.mocked(console.error).mock.calls);

      expect(visitor.status).toBe(503);
      expect(visitorLog).not.toBe("[]");
      for (const actor of [
        "client",
        "unconfirmed-operator",
        "unknown-role",
      ] as const) {
        vi.mocked(console.error).mockClear();
        const cookie = await sessionCookieOf(actor);

        const answer = await sendFrozen(route, asOwner(route, cookie));

        expect(await wireOf(answer), actor).toBe(await wireOf(visitor));
        expect(JSON.stringify(vi.mocked(console.error).mock.calls), actor).toBe(
          visitorLog,
        );
      }
    });

    it("an exempt session is served when the limiter cannot count, and is logged no differently from when it can", async () => {
      const cookie = await sessionCookieOf("operator");
      const everything = captureConsole();
      await sendFrozen(route, asOwner(route, cookie));
      const whenItCanCount = everything.everything();
      forgetWhatWasDone();
      limiterLedger.unavailable.add(route.policy);

      const answer = await sendFrozen(route, asOwner(route, cookie));

      expect(answer.status).toBe(route.succeeds);
      expect(JSON.parse(everything.everything())).toEqual([
        ...(JSON.parse(whenItCanCount) as unknown[]),
        ...(JSON.parse(whenItCanCount) as unknown[]),
      ]);
    });
  },
);

/** A read that cannot be judged is served and, once for the process, logged: the line is not per request, so what this
 *  can say is who was counted, not who was logged. */
describe.each(READ_ROUTES)(
  "$label: a read limiter that cannot count fails open (A7-1, A7-2)",
  (route) => {
    it("an exempt session is served and never asked of the limiter; a client's request is asked, and served unjudged", async () => {
      const operator = await sessionCookieOf("operator");
      const client = await sessionCookieOf("client");
      limiterLedger.unavailable.add(route.policy);

      const exempt = await sendFrozen(route, asOwner(route, operator));
      const exemptCounted = [...limiterLedger.counted];
      forgetWhatWasDone();
      const judged = await sendFrozen(route, asOwner(route, client));

      expect(exempt.status).toBe(route.succeeds);
      expect(exemptCounted).toEqual([]);
      expect(judged.status).toBe(route.succeeds);
      expect(limiterLedger.counted).toEqual([route.policy]);
    });
  },
);

describe.each(ROUTES)("$label: a request from another site (A7-4)", (route) => {
  const CROSS_SITE_SENT: readonly {
    name: string;
    sent: Partial<Sent>;
    origin?: string;
  }[] = [
    { name: "same-site", sent: { secFetchSite: "same-site" } },
    { name: "cross-site", sent: { secFetchSite: "cross-site" } },
    { name: "none", sent: { secFetchSite: "none" } },
    {
      name: "an unrecognised value",
      sent: { secFetchSite: "same-origin-ish" },
    },
    {
      name: "no Sec-Fetch-Site and a foreign Origin",
      sent: { secFetchSite: null, headers: { origin: "https://evil.example" } },
    },
  ];

  it.each(CROSS_SITE_SENT)(
    "$name: an operator's session performs no exemption lookup and is answered as a visitor is",
    async ({ sent: variation }) => {
      const cookie = await sessionCookieOf("operator");
      limiterLedger.refusing.set(route.policy, 1);
      const asVisitor = await sendFrozen(route, {
        ...asOwner(route, undefined),
        ...variation,
      });
      const visitorCounted = [...limiterLedger.counted];
      forgetWhatWasDone();

      const asOperator = await sendFrozen(route, {
        ...asOwner(route, cookie),
        ...variation,
      });

      expect(exemptionLookups()).toEqual([]);
      expect(await wireOf(asOperator)).toBe(await wireOf(asVisitor));
      expect(limiterLedger.counted).toEqual(visitorCounted);
      expect(asOperator.status).toBe(route.crossSiteWithOwnerStatus);
      expect(limiterLedger.counted).toEqual(
        route.crossSiteIsRefusedBeforeTheLimiter ? [] : [route.policy],
      );
    },
  );

  it("a foreign Origin beside Sec-Fetch-Site: same-origin is not cross-site, as the predicate says, so the operator is exempt", async () => {
    const cookie = await sessionCookieOf("operator");
    limiterLedger.refusing.set(route.policy, 1);

    const answer = await sendFrozen(route, {
      ...asOwner(route, cookie),
      secFetchSite: "same-origin",
      headers: { origin: "https://evil.example" },
    });

    expect(answer.status).toBe(route.succeeds);
    expect(limiterLedger.counted).toEqual([]);
  });

  it("no Sec-Fetch-Site and this site's own Origin is not cross-site either", async () => {
    const cookie = await sessionCookieOf("operator");
    limiterLedger.refusing.set(route.policy, 1);

    const answer = await sendFrozen(route, {
      ...asOwner(route, cookie),
      secFetchSite: null,
      headers: { origin: ORIGIN },
    });

    expect(answer.status).toBe(route.succeeds);
    expect(limiterLedger.counted).toEqual([]);
  });
});

describe.each(SAVE_ROUTES)(
  "$label: a session alone is no credential, from this site or another",
  (route) => {
    it.each(["same-origin", "same-site", "cross-site"])(
      "%s: an operator's session saves nothing, is answered 403, is not counted, and the exemption is never asked",
      async (secFetchSite) => {
        const cookie = await sessionCookieOf("operator");
        limiterLedger.refusing.set(route.policy, 1);

        const answer = await sendFrozen(route, {
          cookies: cookie === undefined ? [] : [cookie],
          secFetchSite,
        });

        expect(answer.status).toBe(403);
        expect(behind.saved).toEqual([]);
        expect(limiterLedger.counted).toEqual([]);
        expect(exemptionLookups()).toEqual([]);
      },
    );
  },
);

describe("no refusal that precedes the limiter is moved (A7-2)", () => {
  describe.each(SAVE_ROUTES)("$label", (route) => {
    it.each([null, "", "abc", "0", "-1", "1.5", "1e3"])(
      "revision header %j is refused 400 before the exemption is asked, for an operator holding the token",
      async (revision) => {
        const cookie = await sessionCookieOf("operator");
        limiterLedger.refusing.set(route.policy, 1);

        const answer = await sendFrozen(route, {
          ...asOwner(route, cookie),
          revision,
        });

        expect(answer.status).toBe(400);
        expect(exemptionLookups()).toEqual([]);
        expect(limiterLedger.counted).toEqual([]);
        expect(behind.saved).toEqual([]);
      },
    );

    it.each(["1", "2", "10", "9007199254740993", "9".repeat(18)])(
      "revision %s is a revision: an exempt session passes it, and it is the same answer a client gets",
      async (revision) => {
        const operator = await sessionCookieOf("operator");
        const client = await sessionCookieOf("client");
        const exempt = await sendFrozen(route, {
          ...asOwner(route, operator),
          revision,
        });
        forgetWhatWasDone();
        const judged = await sendFrozen(route, {
          ...asOwner(route, client),
          revision,
        });

        expect(exempt.status).toBe(200);
        expect(await wireOf(exempt)).toBe(await wireOf(judged));
      },
    );
  });

  it.each(
    WRITE_ROUTES.filter(({ label }) => /share|acknowledgement/.test(label)),
  )(
    "$label: an operator's session with no write token is no credential: 404, the exemption is not asked, nothing is counted",
    async (route) => {
      const cookie = await signedInCookieOf("operator");
      limiterLedger.refusing.set(route.policy, 1);
      const noCredential: Sent = { cookies: [cookie] };

      const answer = await sendFrozen(route, noCredential);

      expect(answer.status).toBe(404);
      expect(exemptionLookups()).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
      expect(behind.shareCalls).toEqual([]);
      expect(behind.noticeCalls).toEqual([]);
    },
  );

  it("the acknowledgement's bad id is refused before the exemption is asked; the notice read's is refused after, uncounted", async () => {
    const cookie = await sessionCookieOf("operator");
    limiterLedger.refusing.set(READ_POLICY.name, 1);
    limiterLedger.refusing.set(SAVE_BY_BLOCK_POLICY.name, 1);
    const [notice, acknowledgement] = ROUTES.slice(-2) as [
      RouteUnderTest,
      RouteUnderTest,
    ];

    const acknowledged = await sendFrozen(acknowledgement, {
      ...asOwner(acknowledgement, cookie),
      id: "short",
    });
    const acknowledgedLookups = exemptionLookups().length;
    forgetWhatWasDone();
    const read = await sendFrozen(notice, {
      ...asOwner(notice, cookie),
      id: "short",
    });

    expect(acknowledged.status).toBe(404);
    expect(acknowledgedLookups).toBe(0);
    expect(read.status).toBe(404);
    expect(exemptionLookups()).toHaveLength(1);
    expect(limiterLedger.counted).toEqual([]);
    expect(behind.noticeCalls).toEqual([]);
  });

  it("a caller with only part of the share credentials, an operator's session beside them or not, is refused 404 and never reaches the limiter for a write", async () => {
    const cookie = await signedInCookieOf("operator");
    for (const route of ROUTES.filter(({ label }) =>
      /^(POST|DELETE) the share/.test(label),
    )) {
      limiterLedger.refusing.set(route.policy, 1);
      for (const cookies of [
        [WRITE_COOKIE],
        [VISITOR_COOKIE],
        [WRITE_COOKIE, cookie],
      ]) {
        forgetWhatWasDone();

        const answer = await sendFrozen(route, { cookies });

        expect(answer.status, `${route.label} ${String(cookies.length)}`).toBe(
          404,
        );
        expect(limiterLedger.counted).toEqual([]);
        expect(behind.shareCalls).toEqual([]);
      }
    }
  });
});

describe("an exempt session with no credential is refused as a visitor with none is (A7-1)", () => {
  const READ_REFUSED_WITHOUT_CREDENTIAL = ROUTES.filter(({ label }) =>
    /^GET the (share|price)/.test(label),
  );

  it.each(READ_REFUSED_WITHOUT_CREDENTIAL)(
    "$label: 404 and nothing reaches the repository, and the exempt one is not counted where the visitor is",
    async (route) => {
      const operator = await signedInCookieOf("operator");
      const exempt = await sendFrozen(route, { cookies: [operator] });
      const exemptCounted = [...limiterLedger.counted];
      const exemptReached = [behind.shareCalls, behind.noticeCalls];
      forgetWhatWasDone();
      const judged = await sendFrozen(route, { cookies: [] });

      expect(exempt.status).toBe(404);
      expect(await wireOf(exempt)).toBe(await wireOf(judged));
      expect(exemptCounted).toEqual([]);
      expect(limiterLedger.counted).toEqual([route.policy]);
      expect(exemptReached).toEqual([[], []]);
      expect(behind.shareCalls).toEqual([]);
      expect(behind.noticeCalls).toEqual([]);
    },
  );
});

interface Scenario {
  readonly name: string;
  readonly status: number;
  readonly sent?: Partial<Sent>;
  readonly arrange?: () => void;
  /** Whether the repository (or the price notice's service) is reached. */
  readonly reachesRepository: boolean;
}

const OVERSIZED_DESIGN = JSON.stringify({
  ...KITCHEN_L_DESIGN,
  padding: "x".repeat(MAX_DESIGN_BYTES + 1),
});

const SAVE_SCENARIOS: readonly Scenario[] = [
  {
    name: "an oversized body",
    status: 413,
    sent: { body: OVERSIZED_DESIGN },
    reachesRepository: false,
  },
  {
    name: "a body that is not JSON",
    status: 400,
    sent: { body: "{" },
    reachesRepository: false,
  },
  {
    name: "an empty body",
    status: 400,
    sent: { body: "" },
    reachesRepository: false,
  },
  {
    name: "JSON that is not a design",
    status: 400,
    sent: { body: "{}" },
    reachesRepository: false,
  },
  {
    name: "null",
    status: 400,
    sent: { body: "null" },
    reachesRepository: false,
  },
  {
    name: "a repository that finds the revision stale",
    status: 409,
    arrange: () => {
      behind.saveFailure = new DesignWriteConflictError(DESIGN_ID as never);
    },
    reachesRepository: true,
  },
  {
    name: "a repository that finds the credential matches nothing",
    status: 403,
    arrange: () => {
      behind.saveFailure = new DesignWriteForbiddenError(DESIGN_ID as never);
    },
    reachesRepository: true,
  },
];

const SHARE_SCENARIOS: readonly Scenario[] = [
  {
    name: "a design the repository refuses for this credential",
    status: 404,
    arrange: () => {
      behind.shareRefused = true;
    },
    reachesRepository: true,
  },
];

const NOTICE_READ_SCENARIOS: readonly Scenario[] = [
  {
    name: "a design the notice does not let this credential edit",
    status: 404,
    arrange: () => {
      behind.noticeOutcome = { kind: "not-editable" };
    },
    reachesRepository: true,
  },
  {
    name: "a notice that could not be reached",
    status: 503,
    arrange: () => {
      behind.noticeOutcome = { kind: "unavailable" };
    },
    reachesRepository: true,
  },
];

const ACKNOWLEDGE_SCENARIOS: readonly Scenario[] = [
  {
    name: "a media type that is not JSON",
    status: 415,
    sent: { contentType: "text/plain" },
    reachesRepository: false,
  },
  {
    name: "no media type",
    status: 415,
    sent: { contentType: null },
    reachesRepository: false,
  },
  {
    name: "a body one byte over the bound",
    status: 413,
    sent: {
      body: `{"versionId":"${A_MINTED_ID}","availabilityRevision":"1"${" ".repeat(1024 - 61)}}`,
    },
    reachesRepository: false,
  },
  {
    name: "a body that is not JSON",
    status: 400,
    sent: { body: "{" },
    reachesRepository: false,
  },
  {
    name: "no members",
    status: 400,
    sent: { body: "{}" },
    reachesRepository: false,
  },
  {
    name: "an extra member",
    status: 400,
    sent: { bodyExtras: { exempt: true } },
    reachesRepository: false,
  },
  {
    name: "a version id of the wrong length",
    status: 400,
    sent: { body: '{"versionId":"short","availabilityRevision":"1"}' },
    reachesRepository: false,
  },
  {
    name: "a revision that is not a revision",
    status: 400,
    sent: {
      body: `{"versionId":"${A_MINTED_ID}","availabilityRevision":"abc"}`,
    },
    reachesRepository: false,
  },
  {
    name: "a pair the service finds invalid",
    status: 400,
    arrange: () => {
      behind.noticeOutcome = { kind: "invalid-pair" };
    },
    reachesRepository: true,
  },
  {
    name: "a design this credential may not edit",
    status: 404,
    arrange: () => {
      behind.noticeOutcome = { kind: "not-editable" };
    },
    reachesRepository: true,
  },
];

const SCENARIOS_BY_ROUTE: ReadonlyMap<string, readonly Scenario[]> = new Map([
  ...SAVE_ROUTES.map((route) => [route.label, SAVE_SCENARIOS] as const),
  ["POST the share link", SHARE_SCENARIOS],
  ["DELETE the share link", SHARE_SCENARIOS],
  ["GET the share link's status", SHARE_SCENARIOS],
  ["GET the price notice", NOTICE_READ_SCENARIOS],
  ["POST the price notice's acknowledgement", ACKNOWLEDGE_SCENARIOS],
]);

describe.each(ROUTES.filter(({ label }) => SCENARIOS_BY_ROUTE.has(label)))(
  "$label: every later refusal stands for an exempt session (A7-1)",
  (route) => {
    it.each(SCENARIOS_BY_ROUTE.get(route.label) ?? [])(
      "$name: the status is $status, the same as a client's, and the exempt session is not counted",
      async (scenario) => {
        const operator = await sessionCookieOf("operator");
        const client = await sessionCookieOf("client");
        limiterLedger.refusing.set(route.policy, 1);
        scenario.arrange?.();

        const exempt = await sendFrozen(route, {
          ...asOwner(route, operator),
          ...scenario.sent,
        });
        const exemptCounted = [...limiterLedger.counted];
        const exemptReachedRepository = behind.hasWritten();
        forgetWhatWasDone();
        limiterLedger.refusing.clear();
        const judged = await sendFrozen(route, {
          ...asOwner(route, client),
          ...scenario.sent,
        });

        expect(exempt.status).toBe(scenario.status);
        expect(await wireOf(exempt)).toBe(await wireOf(judged));
        expect(exemptCounted).toEqual([]);
        expect(exemptReachedRepository).toBe(scenario.reachesRepository);
        expect(await exempt.clone().text()).not.toContain(
          DRIVER_FAILURE_MARKER,
        );
      },
    );
  },
);

describe.each(ROUTES)(
  "$label: the exemption's deadline is 250 ms (A7-3, A7a-2)",
  (route) => {
    async function sendWhenTheLookupAnswersAfter(
      delayMs: number,
      sent: Sent,
    ): Promise<NextResponse> {
      currentAccountWorld().intercept(
        EXEMPTION_LOOKUP,
        (real) =>
          new Promise((resolve) => {
            setTimeout(() => {
              resolve(real());
            }, delayMs);
          }),
      );
      vi.useFakeTimers({ now: FIXED_INSTANT });
      try {
        const pending = route.send(sent);
        await vi.advanceTimersByTimeAsync(delayMs + DEADLINE_MS + 50);
        return await pending;
      } finally {
        vi.useRealTimers();
      }
    }

    it.each([0, 1, 100, 248, 249])(
      "a lookup that answers after %i ms is heard: the operator is exempt, not counted",
      async (delayMs) => {
        const cookie = await sessionCookieOf("operator");
        limiterLedger.refusing.set(route.policy, 1);

        const answer = await sendWhenTheLookupAnswersAfter(
          delayMs,
          asOwner(route, cookie),
        );

        expect(answer.status).toBe(route.succeeds);
        expect(limiterLedger.counted).toEqual([]);
      },
    );

    it.each([251, 252, 300, 600, 3_000])(
      "a lookup that answers after %i ms is not heard: the operator is counted and refused as anyone is",
      async (delayMs) => {
        const cookie = await sessionCookieOf("operator");
        limiterLedger.refusing.set(route.policy, 1);

        const answer = await sendWhenTheLookupAnswersAfter(
          delayMs,
          asOwner(route, cookie),
        );

        expect(answer.status).toBe(429);
        expect(limiterLedger.counted).toEqual([route.policy]);
      },
    );

    it("a lookup that answers late, with the limiter allowing, still serves the request and counts it, as an operator is judged when the lookup fails", async () => {
      const cookie = await sessionCookieOf("operator");

      const answer = await sendWhenTheLookupAnswersAfter(
        400,
        asOwner(route, cookie),
      );

      expect(answer.status).toBe(route.succeeds);
      expect(limiterLedger.counted).toEqual(route.countedWhenJudged);
    });
  },
);

describe.each(ROUTES)(
  "$label: a role the table does not know, an unconfirmed address and an idle session (A7-1, A7-5)",
  (route) => {
    it.each([
      "unconfirmed-administrator",
      "unknown-role",
      "unconfirmed-unknown-role",
    ] as const)("%s is not exempt: counted and refused", async (actor) => {
      const cookie = await sessionCookieOf(actor);
      limiterLedger.refusing.set(route.policy, 1);

      const answer = await route.send(asOwner(route, cookie));

      expect(answer.status).toBe(429);
      expect(limiterLedger.counted).toEqual([route.policy]);
    });

    it("a session idle for longer than staff's twelve hours is no session, and so is no exemption", async () => {
      const cookie = await sessionCookieOf("operator");
      limiterLedger.refusing.set(route.policy, 1);
      currentAccountWorld().advance(12 * 60 * 60 * 1000 + 1_000);

      const answer = await route.send(asOwner(route, cookie));

      expect(answer.status).toBe(429);
      expect(limiterLedger.counted).toEqual([route.policy]);
    });

    it("a session idle for less than twelve hours is still exempt", async () => {
      const cookie = await sessionCookieOf("operator");
      limiterLedger.refusing.set(route.policy, 1);
      currentAccountWorld().advance(12 * 60 * 60 * 1000 - 60_000);

      const answer = await route.send(asOwner(route, cookie));

      expect(answer.status).toBe(route.succeeds);
      expect(limiterLedger.counted).toEqual([]);
    });
  },
);

describe("nothing a request carries but a live staff session exempts it (A7-4)", () => {
  const COOKIE_SAFE = /^[A-Za-z0-9_.~-]{0,80}$/;
  const HEADER_NAME = fc
    .stringMatching(/^x-[a-z]{1,12}$/)
    .filter(
      (name) =>
        !["x-forwarded-for", "x-expected-revision", "x-real-ip"].includes(name),
    );
  const HEADER_VALUE = fc.stringMatching(/^[!-~]{1,30}$/);
  const FORGED_MEMBERS = fc.dictionary(
    fc.constantFrom(
      "exempt",
      "role",
      "rate-limit.exempt",
      "capabilities",
      "isExempt",
      "constructor",
      "accountId",
    ),
    fc.jsonValue(),
  );

  it("a visitor's arbitrary session cookie values (well formed or not), headers, query and body members never lift a refusal, on any route", async () => {
    const forged = fc.record({
      sessionValue: fc.oneof(
        fc.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        fc.stringMatching(COOKIE_SAFE),
      ),
      cookieName: fc.constantFrom(
        "__Host-lemnaria_session",
        "lemnaria_session",
        "__Secure-lemnaria_session",
        "__host-lemnaria_session",
      ),
      headers: fc.dictionary(HEADER_NAME, HEADER_VALUE, { maxKeys: 4 }),
      query: fc.dictionary(
        fc.stringMatching(/^[a-z]{1,8}$/),
        fc.string({ maxLength: 12 }),
        { maxKeys: 3 },
      ),
      bodyExtras: FORGED_MEMBERS,
    });
    const refusals = new Map<string, string>();
    for (const route of ROUTES) {
      limiterLedger.refusing.set(route.policy, 1);
      refusals.set(
        route.label,
        await wireOf(await sendFrozen(route, asOwner(route, undefined))),
      );
    }

    await fc.assert(
      fc.asyncProperty(forged, async (forgery) => {
        for (const route of ROUTES) {
          forgetWhatWasDone();
          const search = new URLSearchParams(forgery.query).toString();

          const answer = await sendFrozen(route, {
            cookies: [
              ...route.ownerCookies,
              `${forgery.cookieName}=${forgery.sessionValue}`,
            ],
            headers: {
              ...forgery.headers,
              "x-rate-limit-exempt": "true",
              "x-lemnaria-role": "administrator",
            },
            search: search === "" ? "" : `?${search}`,
            bodyExtras: forgery.bodyExtras,
          });

          expect(answer.status).toBe(429);
          expect(await wireOf(answer)).toBe(refusals.get(route.label));
          expect(limiterLedger.counted).toEqual([route.policy]);
          expect(exemptionLookups().length).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 25 },
    );
  });

  it("a real operator's session value with any one character changed is no session and no exemption", async () => {
    const real = (await signedInCookieOf("operator")).split("=")[1] ?? "";
    const BASE64_URL =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    limiterLedger.refusing.set(READ_POLICY.name, 1);
    limiterLedger.refusing.set(SAVE_BY_BLOCK_POLICY.name, 1);
    limiterLedger.refusing.set(SHARE_WRITE_POLICY.name, 1);

    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: real.length - 1 }),
        fc.integer({ min: 1, max: BASE64_URL.length - 1 }),
        fc.constantFrom(...ROUTES),
        async (position, shift, route) => {
          forgetWhatWasDone();
          const replaced =
            BASE64_URL[
              (BASE64_URL.indexOf(real[position] ?? "") + shift) %
                BASE64_URL.length
            ] ?? "";
          const mutated = `${real.slice(0, position)}${replaced}${real.slice(position + 1)}`;

          const answer = await sendFrozen(
            route,
            asOwner(route, cookieOfValue(mutated)),
          );

          expect(mutated).not.toBe(real);
          expect(answer.status).toBe(429);
          expect(limiterLedger.counted).toEqual([route.policy]);
        },
      ),
      { numRuns: 60 },
    );
  });

  it("a client's session carrying the same forgeries is counted and refused, on every route", async () => {
    const client = await sessionCookieOf("client");
    await fc.assert(
      fc.asyncProperty(
        fc.dictionary(HEADER_NAME, HEADER_VALUE, { maxKeys: 4 }),
        FORGED_MEMBERS,
        async (headers, bodyExtras) => {
          for (const route of ROUTES) {
            forgetWhatWasDone();
            limiterLedger.refusing.set(route.policy, 1);

            const answer = await sendFrozen(route, {
              ...asOwner(route, client),
              headers: {
                ...headers,
                "x-rate-limit-exempt": "true",
                "x-lemnaria-role": "operator",
              },
              search: "?exempt=1&role=operator",
              bodyExtras,
            });

            expect(answer.status).toBe(429);
            expect(limiterLedger.counted).toEqual([route.policy]);
          }
        },
      ),
      { numRuns: 20 },
    );
  });
});

describe("a route reaches a customer limiter only through the unless-exempt helpers (A7-1)", () => {
  const SOURCE_ROOT = fileURLToPath(
    new URL("../../../../src", import.meta.url),
  );
  const API_DIRECTORY = join(SOURCE_ROOT, "app/api");
  const HELPERS_FILE = join(
    SOURCE_ROOT,
    "lib/server/rate-limit/limits-unless-exempt.ts",
  );
  const WRAPPED_REFUSALS = /\brefusalOf(Read|Save|ShareWrite)Limit\b/;
  const HELPER_CALL = /\brefusalOf(Read|Save|ShareWrite)LimitUnlessExempt\(/g;
  const DESIGN_ROUTES: Readonly<Record<string, number>> = {
    "designs/[id]/route.ts": 2,
    "designs/[id]/share/route.ts": 3,
    "designs/[id]/price-notice/route.ts": 1,
    "designs/[id]/price-notice/acknowledge/route.ts": 1,
  };
  const PRESET_SAVE_ROUTE = "designs/[id]/preset/route.ts";

  function routeFilesUnder(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return routeFilesUnder(path);
      return entry.name === "route.ts" ? [path] : [];
    });
  }

  function relativeName(file: string): string {
    return file.slice(API_DIRECTORY.length + 1);
  }

  function sourceOf(relative: string): string {
    return readFileSync(join(API_DIRECTORY, relative), "utf8");
  }

  const routes = routeFilesUnder(API_DIRECTORY).map(relativeName);

  it("finds the design routes among the routes it scans, so the scan is not empty", () => {
    expect(routes).toEqual(
      expect.arrayContaining([
        ...Object.keys(DESIGN_ROUTES),
        PRESET_SAVE_ROUTE,
      ]),
    );
  });

  it("no route names a wrapped refusal, in an import or a call, except the preset save route", () => {
    const offenders = routes.filter(
      (route) =>
        route !== PRESET_SAVE_ROUTE && WRAPPED_REFUSALS.test(sourceOf(route)),
    );

    expect(offenders).toEqual([]);
  });

  it.each(Object.entries(DESIGN_ROUTES))(
    "%s asks the exemption through the helpers at each of its limiter calls",
    (route, expectedCalls) => {
      expect([...sourceOf(route).matchAll(HELPER_CALL)]).toHaveLength(
        expectedCalls,
      );
    },
  );

  it("the helpers file is where the three wrapped refusals are imported and called", () => {
    const helpers = readFileSync(HELPERS_FILE, "utf8");

    for (const name of [
      "refusalOfReadLimit",
      "refusalOfSaveLimit",
      "refusalOfShareWriteLimit",
    ]) {
      expect(helpers, name).toMatch(new RegExp(`\\b${name}\\(`));
    }
  });

  it("the helpers' one exemption check refuses a cross-site request before it reads the session cookie", () => {
    const helpers = readFileSync(HELPERS_FILE, "utf8");
    const asks = [...helpers.matchAll(/\blimitExemptionOf\(/g)];

    expect(asks).toHaveLength(1);
    expect(helpers.indexOf("!isCrossSiteRequest(request)")).toBeGreaterThan(-1);
    expect(helpers.indexOf("!isCrossSiteRequest(request)")).toBeLessThan(
      asks[0]?.index ?? 0,
    );
  });

  /** Flips when the preset save route moves onto the helpers: delete this test and the exception above with it. */
  it.fails(
    "owed by W7c: the preset save route still calls the save limiter directly",
    () => {
      expect(WRAPPED_REFUSALS.test(sourceOf(PRESET_SAVE_ROUTE))).toBe(false);
    },
  );
});
