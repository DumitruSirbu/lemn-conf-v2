import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  answerOfJudgement,
  answerOfReadJudgement,
} from "@/lib/server/account/account-responses";
import { judgeAccountSubject } from "@/lib/server/rate-limit/judge-account-request";
import { judgeReadRequest } from "@/lib/server/rate-limit/judge-read-request";
import { LIMIT_EXEMPTION_DEADLINE_MS } from "@/lib/server/rate-limit/limit-exemption";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  DEFAULT_PASSWORD,
  EMAIL_CHANGE_BY_ACCOUNT_POLICY_NAME,
  EXPORT_POLICY_NAME,
  PASSWORD_CHECK_HOUR_POLICY_NAME,
  PROFILE_POLICY_NAME,
  PUBLIC_ORIGIN,
  READ_POLICY_NAME,
  accountRequest,
  captureConsole,
  currentAccountWorld,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
  seedKitchen,
  wireOf,
  type AccountWorld,
} from "../../../support/account-world";
import {
  EXEMPTION_LOOKUP,
  makeTheExemptionLookupAnswerAfter,
  makeTheExemptionLookupFail,
  makeTheExemptionLookupNeverAnswer,
  seedConfirmedSession,
  seedDemotedOperatorSession,
  seedRevokedOperatorSession,
  seedUnconfirmedSession,
} from "../../../support/exemption-sessions";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

const flag = vi.hoisted(() => ({ on: false }));

vi.mock("@/account/profile/email-change-enabled", () => ({
  get EMAIL_CHANGE_ENABLED() {
    return flag.on;
  },
}));
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/account-kitchen-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountKitchenStoreModule(),
  ),
);
vi.mock("next/server", async (original) => {
  const queue = await import("../../../support/after-queue");
  return queue.nextServerModule(await original<typeof import("next/server")>());
});
vi.mock("@/lib/server/mail/create-customer-mail-sender", () =>
  import("../../../support/account-world").then((world) =>
    world.customerMailSenderModule(),
  ),
);
vi.mock("@/lib/server/account/breached-password", () =>
  import("../../../support/account-world").then((world) =>
    world.breachedPasswordModule(),
  ),
);
vi.mock("@/lib/server/account/password-hash", async (original) => {
  const world = await import("../../../support/account-world");
  return world.passwordHashModule(
    await original<typeof import("@/lib/server/account/password-hash")>(),
  );
});

const { GET: readProfile, PATCH: saveProfile } = await import(
  "@/app/api/account/profile/route"
);
const { POST: exportAccount } = await import("@/app/api/account/export/route");
const { POST: changePassword } = await import(
  "@/app/api/account/password/route"
);
const { POST: changeEmail } = await import(
  "@/app/api/account/email-change/route"
);

/**
 * Who is exempt from the account's own limits (ADR 0187): only the profile read, the profile save and the data
 * export, and only for a live, confirmed staff session whose request is not cross-site. The password check and the
 * e-mail change are account protection (O-8) and stay counted for everyone, an administrator included.
 */

const AN_INSTANT = new Date("2026-11-16T12:00:00.000Z");
const A_NEW_PASSWORD = "a brand new passphrase 77";
const ROUTE_REFUSED_AS_CROSS_SITE = 403;

let world: AccountWorld;

beforeEach(() => {
  flag.on = true;
  freshAccountWorld();
  world = currentAccountWorld();
  captureConsole();
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", PUBLIC_ORIGIN);
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  flag.on = false;
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Init = Parameters<typeof accountRequest>[1];

interface ExemptableRoute {
  readonly name: string;
  readonly policy: string;
  readonly ask: (init: Init) => Promise<Response>;
}

const EXEMPTABLE_ROUTES: readonly ExemptableRoute[] = [
  {
    name: "the profile read",
    policy: READ_POLICY_NAME,
    ask: (init) => readProfile(accountRequest("/api/account/profile", init)),
  },
  {
    name: "the profile save",
    policy: PROFILE_POLICY_NAME,
    ask: (init) =>
      saveProfile(
        accountRequest("/api/account/profile", {
          method: "PATCH",
          json: { name: "Nou" },
          ...init,
        }),
      ),
  },
  {
    name: "the data export",
    policy: EXPORT_POLICY_NAME,
    ask: (init) =>
      exportAccount(
        accountRequest("/api/account/export", {
          method: "POST",
          json: {},
          ...init,
        }),
      ),
  },
];

interface ProtectedRoute {
  readonly name: string;
  readonly policy: string;
  readonly ask: (init: Init) => Promise<Response>;
}

const PROTECTED_ROUTES: readonly ProtectedRoute[] = [
  {
    name: "the password change",
    policy: PASSWORD_CHECK_HOUR_POLICY_NAME,
    ask: (init) =>
      changePassword(
        accountRequest("/api/account/password", {
          method: "POST",
          json: {
            currentPassword: DEFAULT_PASSWORD,
            newPassword: A_NEW_PASSWORD,
          },
          ...init,
        }),
      ),
  },
  {
    name: "the e-mail change",
    policy: EMAIL_CHANGE_BY_ACCOUNT_POLICY_NAME,
    ask: (init) =>
      changeEmail(
        accountRequest("/api/account/email-change", {
          method: "POST",
          json: {
            newEmail: "new.address@example.test",
            currentPassword: DEFAULT_PASSWORD,
          },
          ...init,
        }),
      ),
  },
];

const WHO: readonly {
  who: string;
  isExempt: boolean;
  seed: () => Promise<{ cookie: string }>;
}[] = [
  {
    who: "a client",
    isExempt: false,
    seed: () => seedConfirmedSession("client"),
  },
  {
    who: "an operator",
    isExempt: true,
    seed: () => seedConfirmedSession("operator"),
  },
  {
    who: "an administrator",
    isExempt: true,
    seed: () => seedConfirmedSession("administrator"),
  },
  {
    who: "an operator whose address is unconfirmed",
    isExempt: false,
    seed: () => seedUnconfirmedSession("operator"),
  },
  {
    who: "an administrator whose address is unconfirmed",
    isExempt: false,
    seed: () => seedUnconfirmedSession("administrator"),
  },
];

describe("the three exempt routes lift the limit for confirmed staff and nobody else", () => {
  it.each(
    EXEMPTABLE_ROUTES.flatMap((route) => WHO.map((who) => ({ route, who }))),
  )(
    "$route.name for $who.who is exempt: $who.isExempt",
    async ({ route, who }) => {
      const { cookie } = await who.seed();
      limiterLedger.refusing.set(route.policy, 1);
      limiterLedger.counted.length = 0;
      world.calls.length = 0;

      const answer = await route.ask({ cookie });

      expect(answer.status, `${route.name} for ${who.who}`).toBe(
        who.isExempt ? 200 : 429,
      );
      expect(limiterLedger.counted, `${route.name} for ${who.who}`).toEqual(
        who.isExempt ? [] : [route.policy],
      );
      expect(
        world.calls.filter((call) => call === EXEMPTION_LOOKUP),
        `${route.name} for ${who.who}`,
      ).toHaveLength(1);
    },
  );
});

describe("the password check and the e-mail change are never exempt, whoever asks", () => {
  it.each(
    PROTECTED_ROUTES.flatMap((route) =>
      (["client", "operator", "administrator"] as const).map((role) => ({
        route,
        role,
      })),
    ),
  )(
    "counts and refuses $route.name for a $role, and never asks the exemption",
    async ({ route, role }) => {
      const { cookie } = await seedConfirmedSession(role);
      limiterLedger.refusing.set(route.policy, 1);
      world.calls.length = 0;

      const answer = await route.ask({ cookie });

      expect(answer.status).toBe(429);
      expect(limiterLedger.counted).toContain(route.policy);
      expect(world.calls).not.toContain(EXEMPTION_LOOKUP);
    },
  );

  it.each(
    PROTECTED_ROUTES.flatMap((route) =>
      (["operator", "administrator"] as const).map((role) => ({ route, role })),
    ),
  )(
    "never lifts $route.name for an unconfirmed $role, and never asks the exemption",
    async ({ route, role }) => {
      const { cookie } = await seedUnconfirmedSession(role);
      limiterLedger.refusing.set(route.policy, 1);
      world.calls.length = 0;

      const answer = await route.ask({ cookie });

      expect(answer.status).toBe(429);
      expect(limiterLedger.counted).toContain(route.policy);
      expect(world.calls).not.toContain(EXEMPTION_LOOKUP);
    },
  );

  it.each(PROTECTED_ROUTES)(
    "counts $name of an administrator when it is not refused, and asks no exemption",
    async (route) => {
      const { cookie } = await seedConfirmedSession("administrator");
      limiterLedger.counted.length = 0;
      world.calls.length = 0;

      await route.ask({ cookie });

      expect(limiterLedger.counted).toContain(route.policy);
      expect(world.calls).not.toContain(EXEMPTION_LOOKUP);
    },
  );
});

describe("a cross-site staff request is never exempt on any of the three routes", () => {
  const CROSS_SITE_SPELLINGS: readonly [string, Init][] = [
    ["cross-site", { secFetchSite: "cross-site" }],
    ["same-site", { secFetchSite: "same-site" }],
    ["none", { secFetchSite: "none" }],
    ["empty", { secFetchSite: "" }],
    ["Same-Origin", { secFetchSite: "Same-Origin" }],
    [
      "absent with a foreign origin",
      { secFetchSite: null, headers: { origin: "https://evil.test" } },
    ],
  ];

  it.each(
    EXEMPTABLE_ROUTES.flatMap((route) =>
      CROSS_SITE_SPELLINGS.map(([label, init]) => ({ route, label, init })),
    ),
  )(
    "answers $route.name from an administrator who says Sec-Fetch-Site $label with the cross-site refusal, reading and counting nothing",
    async ({ route, init }) => {
      const { cookie } = await seedConfirmedSession("administrator");
      limiterLedger.refusing.set(route.policy, 1);
      limiterLedger.counted.length = 0;
      world.calls.length = 0;

      const answer = await route.ask({ cookie, ...init });

      expect(answer.status).toBe(ROUTE_REFUSED_AS_CROSS_SITE);
      expect(await jsonOf(answer)).toEqual({ status: "cross-site" });
      expect(world.calls).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
    },
  );
});

describe("a staff session that is not live is not exempt", () => {
  it("refuses the profile read of a revoked operator session at the read limit, after one lookup", async () => {
    const { cookie } = await seedRevokedOperatorSession();
    limiterLedger.refusing.set(READ_POLICY_NAME, 1);
    world.calls.length = 0;

    const answer = await EXEMPTABLE_ROUTES[0]?.ask({ cookie });

    expect(answer?.status).toBe(429);
    expect(limiterLedger.counted).toEqual([READ_POLICY_NAME]);
    expect(
      world.calls.filter((call) => call === EXEMPTION_LOOKUP),
    ).toHaveLength(1);
  });

  it.each(EXEMPTABLE_ROUTES.slice(1))(
    "refuses $name of a revoked operator session at the session gate, before any limiter or exemption",
    async (route) => {
      const { cookie } = await seedRevokedOperatorSession();
      limiterLedger.refusing.set(route.policy, 1);
      world.calls.length = 0;

      const answer = await route.ask({ cookie });

      expect(answer.status).toBe(401);
      expect(limiterLedger.counted).toEqual([]);
      expect(world.calls).not.toContain(EXEMPTION_LOOKUP);
    },
  );

  it.each(EXEMPTABLE_ROUTES)(
    "counts and refuses $name for an operator demoted to client after the session began",
    async (route) => {
      const { cookie } = await seedDemotedOperatorSession();
      limiterLedger.refusing.set(route.policy, 1);

      const answer = await route.ask({ cookie });

      expect(answer.status).toBe(429);
      expect(limiterLedger.counted).toEqual([route.policy]);
    },
  );

  it.each(EXEMPTABLE_ROUTES)(
    "keeps the refusal of $name for an operator whose exemption lookup rejects: the rate-limited answer, the bucket counted, nothing written",
    async (route) => {
      const { cookie } = await seedConfirmedSession("operator");
      limiterLedger.refusing.set(route.policy, 1);
      makeTheExemptionLookupFail();

      const answer = await route.ask({ cookie });

      expect(answer.status).toBe(429);
      expect(await jsonOf(answer)).toEqual({ status: "rate-limited" });
      expect(limiterLedger.counted).toEqual([route.policy]);
      expect(world.calls).not.toContain("accounts.updateProfile");
    },
  );

  it("refuses the profile read when the live staff answer arrives after the deadline", async () => {
    const { cookie } = await seedConfirmedSession("administrator");
    limiterLedger.refusing.set(READ_POLICY_NAME, 1);
    makeTheExemptionLookupAnswerAfter(LIMIT_EXEMPTION_DEADLINE_MS + 50);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const pending = readProfile(
      accountRequest("/api/account/profile", { cookie }),
    );
    await vi.advanceTimersByTimeAsync(LIMIT_EXEMPTION_DEADLINE_MS + 100);
    const answer = await pending;

    expect(answer.status).toBe(429);
  });

  it("refuses the export when the lookup never answers", async () => {
    const { cookie } = await seedConfirmedSession("operator");
    limiterLedger.refusing.set(EXPORT_POLICY_NAME, 1);
    makeTheExemptionLookupNeverAnswer();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const pending = exportAccount(
      accountRequest("/api/account/export", {
        method: "POST",
        json: {},
        cookie,
      }),
    );
    await vi.advanceTimersByTimeAsync(LIMIT_EXEMPTION_DEADLINE_MS + 100);
    const answer = await pending;

    expect(answer.status).toBe(429);
    expect(limiterLedger.counted).toEqual([EXPORT_POLICY_NAME]);
  });
});

describe("a client's refusal is what the limiter alone would answer, byte for byte", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: AN_INSTANT });
  });

  it("is the read block's answer for a refused profile read, and a visitor's and a client's agree", async () => {
    const { cookie } = await seedConfirmedSession("client");
    limiterLedger.refusing.set(READ_POLICY_NAME, 1);
    const request = accountRequest("/api/account/profile", { cookie });
    const limiterAlone = answerOfReadJudgement(
      await judgeReadRequest(LEMNARIA_ORGANIZATION_ID, request.headers),
    );

    const answer = await readProfile(
      accountRequest("/api/account/profile", { cookie }),
    );
    const visitor = await readProfile(accountRequest("/api/account/profile"));

    expect(answer.status).toBe(429);
    expect(await wireOf(answer)).toBe(await wireOf(limiterAlone as Response));
    expect(await wireOf(answer)).toBe(await wireOf(visitor));
  });

  it("is the account's export bucket's answer for a refused export", async () => {
    const { account, cookie } = await seedConfirmedSession("client");
    limiterLedger.refusing.set(EXPORT_POLICY_NAME, 1);
    const request = accountRequest("/api/account/export", {
      method: "POST",
      json: {},
      cookie,
    });
    const limiterAlone = answerOfJudgement(
      await judgeAccountSubject({
        organization: LEMNARIA_ORGANIZATION_ID,
        purpose: "export",
        headers: request.headers,
        accountId: account.id,
      }),
    );
    limiterLedger.counted.length = 0;

    const answer = await exportAccount(
      accountRequest("/api/account/export", {
        method: "POST",
        json: {},
        cookie,
      }),
    );

    expect(answer.status).toBe(429);
    expect(await wireOf(answer)).toBe(await wireOf(limiterAlone as Response));
    expect(limiterLedger.counted).toEqual([EXPORT_POLICY_NAME]);
  });

  it("answers an unconfirmed administrator exactly as it answers a client, on the save and on the export", async () => {
    const client = await seedConfirmedSession("client");
    const unconfirmed = await seedUnconfirmedSession("administrator");
    limiterLedger.refusing.set(PROFILE_POLICY_NAME, 1);
    limiterLedger.refusing.set(EXPORT_POLICY_NAME, 1);

    for (const route of EXEMPTABLE_ROUTES.slice(1)) {
      const clientAnswer = await route.ask({ cookie: client.cookie });
      const unconfirmedAnswer = await route.ask({ cookie: unconfirmed.cookie });

      expect(clientAnswer.status, route.name).toBe(429);
      expect(await wireOf(unconfirmedAnswer), route.name).toBe(
        await wireOf(clientAnswer),
      );
    }
  });
});

describe("what an exempt request still has to pass", () => {
  it("still needs a session: a visitor is refused 401 or 429 on every route and nothing is lifted", async () => {
    limiterLedger.refusing.set(READ_POLICY_NAME, 1);
    limiterLedger.refusing.set(PROFILE_POLICY_NAME, 1);
    limiterLedger.refusing.set(EXPORT_POLICY_NAME, 1);

    const answers = await Promise.all(
      EXEMPTABLE_ROUTES.map((route) => route.ask({})),
    );

    expect(answers.map(({ status }) => status)).toEqual([429, 401, 401]);
    expect(world.calls).not.toContain(EXEMPTION_LOOKUP);
  });

  it("gives an exempt administrator's export their own data and no other account's", async () => {
    const administrator = await seedConfirmedSession("administrator");
    const client = await seedConfirmedSession("client");
    seedKitchen({ accountId: client.account.id, updatedAt: AN_INSTANT });
    limiterLedger.refusing.set(EXPORT_POLICY_NAME, 1);

    const answer = await exportAccount(
      accountRequest("/api/account/export", {
        method: "POST",
        json: {},
        cookie: administrator.cookie,
      }),
    );
    const file = (await jsonOf(answer)) as {
      account: { email: string };
      kitchens: unknown[];
    };

    expect(answer.status).toBe(200);
    expect(file.account.email).toBe(administrator.account.email);
    expect(file.kitchens).toEqual([]);
  });

  it("does not lift a client's bucket by a staff save, and does not count a staff save against the client", async () => {
    const staff = await seedConfirmedSession("operator");
    const client = await seedConfirmedSession("client");
    limiterLedger.refusing.set(PROFILE_POLICY_NAME, 1);

    const staffSave = await EXEMPTABLE_ROUTES[1]?.ask({ cookie: staff.cookie });
    const clientSave = await EXEMPTABLE_ROUTES[1]?.ask({
      cookie: client.cookie,
    });

    expect(staffSave?.status).toBe(200);
    expect(clientSave?.status).toBe(429);
    expect(limiterLedger.counted).toEqual([PROFILE_POLICY_NAME]);
  });
});
