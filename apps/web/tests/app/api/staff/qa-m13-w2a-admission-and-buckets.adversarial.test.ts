import { hasCapability } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { limitExemptionOf } from "@/lib/server/rate-limit/limit-exemption";
import {
  STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_IMAGE_PER_ACCOUNT_HOUR_FIGURE,
  STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY,
  STAFF_PRESETS_LIST_PER_ACCOUNT_HOUR_FIGURE,
} from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  DRIVER_FAILURE_MARKER,
  accountRequest,
  captureConsole,
  freezeAppClock,
  freshAccountWorld,
  hashOf,
  jsonOf,
  limiterLedger,
  seedSession,
  type AccountWorld,
} from "../../../support/account-world";
import {
  freshStaffPresetWorld,
  plantStaffPreset,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
import { signedInAs } from "../../../support/staff-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-preset-store-instance", () =>
  import("../../../support/staff-preset-world").then((world) =>
    world.staffPresetStoreModule(),
  ),
);

const listModule = await import("@/app/api/staff/presets/route");
const imageModule = await import("@/app/api/staff/presets/[id]/image/route");

// Admission before any bucket or store, the cross-site refusals, and the two account buckets: figures, independence and
// keying by account, with an administrator who is exempt from the customer limits (ADR 0187 decision 5).

const LIST_POLICY = STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY.name;
const IMAGE_POLICY = STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY.name;
const LIST_FIGURE = STAFF_PRESETS_LIST_PER_ACCOUNT_HOUR_FIGURE;
const IMAGE_FIGURE = STAFF_PRESET_IMAGE_PER_ACCOUNT_HOUR_FIGURE;
const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;

let world: AccountWorld;
let presetWorld: StaffPresetWorld;
let presetId = "";

beforeEach(() => {
  // Mid-hour and standing still: the buckets are UTC hours, and a counting loop must not straddle the next one.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(Date.UTC(2026, 10, 16, 10, 30, 0)));
  world = freshAccountWorld();
  presetWorld = freshStaffPresetWorld();
  presetId = plantStaffPreset().id;
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

interface Asked {
  readonly cookie?: string;
  readonly secFetchSite?: string | null;
  readonly headers?: Record<string, string>;
  readonly id?: string;
}

function askList({ cookie, secFetchSite, headers }: Asked = {}) {
  return listModule.GET(
    accountRequest("/api/staff/presets", {
      ...(cookie === undefined ? {} : { cookie }),
      ...(secFetchSite === undefined ? {} : { secFetchSite }),
      ...(headers === undefined ? {} : { headers }),
    }),
  );
}

function askImage({
  cookie,
  secFetchSite,
  headers,
  id = presetId,
}: Asked = {}) {
  return imageModule.GET(
    accountRequest(`/api/staff/presets/${id}/image`, {
      ...(cookie === undefined ? {} : { cookie }),
      ...(secFetchSite === undefined ? {} : { secFetchSite }),
      ...(headers === undefined ? {} : { headers }),
    }),
    { params: Promise.resolve({ id }) },
  );
}

const ASKS = [
  ["the list", askList],
  ["one image", askImage],
] as const;

function expectNothingWasReadOrCounted(): void {
  expect(world.calls).toEqual([]);
  expect(presetWorld.calls).toEqual([]);
  expect(limiterLedger.counted).toEqual([]);
}

describe.each(ASKS)(
  "%s: session states beyond the idle and revoked ones",
  (_title, ask) => {
    it("ends with a password change: the old session is 401, a session made after it is served", async () => {
      const { account, session } = await signedInAs({ role: "administrator" });
      expect((await ask({ cookie: session.cookie })).status).toBe(200);
      const changed = await world.accounts.changePassword({
        accountId: account.id,
        expectedPasswordHash: account.passwordHash,
        passwordHash: await hashOf("another long passphrase 17"),
      });
      expect(changed.kind).toBe("changed");
      limiterLedger.counted.length = 0;
      presetWorld.calls.length = 0;

      const old = await ask({ cookie: session.cookie });

      expect(old.status).toBe(401);
      expect(await jsonOf(old)).toEqual({ status: "unauthenticated" });
      expect(presetWorld.calls).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
      const fresh = await seedSession(account);
      expect((await ask({ cookie: fresh.cookie })).status).toBe(200);
    });

    it("is demoted with the account: an administrator made an operator mid-session is 403 from the next request on", async () => {
      const { account, session } = await signedInAs({ role: "administrator" });
      expect((await ask({ cookie: session.cookie })).status).toBe(200);
      world.accounts.setRoleOf(account.id, "operator");
      limiterLedger.counted.length = 0;
      presetWorld.calls.length = 0;

      const demoted = await ask({ cookie: session.cookie });

      expect(demoted.status).toBe(403);
      expect(await jsonOf(demoted)).toEqual({ status: "forbidden" });
      expect(presetWorld.calls).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
      world.accounts.setRoleOf(account.id, "administrator");
      expect((await ask({ cookie: session.cookie })).status).toBe(200);
    });

    it("holds a kept-alive session until its absolute expiry to the millisecond, and not one millisecond longer", async () => {
      const { session } = await signedInAs({ role: "administrator" });
      freezeAppClock();
      const [held] = world.sessions.heldSessions();
      const expiresAtMs = held?.absoluteExpiresAt.getTime() ?? 0;
      const keepAliveStepMs = 10 * MILLISECONDS_PER_HOUR;
      while (expiresAtMs - world.now().getTime() > keepAliveStepMs) {
        world.advance(keepAliveStepMs);
        expect((await askList({ cookie: session.cookie })).status).toBe(200);
      }
      world.advance(expiresAtMs - world.now().getTime() - 1);

      const lastMillisecond = await ask({ cookie: session.cookie });
      world.advance(2);
      const atExpiry = await ask({ cookie: session.cookie });

      expect(lastMillisecond.status).toBe(200);
      expect(atExpiry.status).toBe(401);
    });
  },
);

describe.each(ASKS)(
  "%s: admission comes before the id's shape and before every bucket",
  (title, ask) => {
    it.each([
      [undefined, 401],
      ["operator", 403],
      ["client", 403],
    ] as const)(
      "answers %s with %i, never the 404 of a malformed id, asking nothing and counting nothing",
      async (role, status) => {
        const cookie =
          role === undefined
            ? undefined
            : (await signedInAs({ role })).session.cookie;

        const answer = await ask({
          ...(cookie === undefined ? {} : { cookie }),
          id: "not-an-id",
        });

        expect(answer.status, title).toBe(status);
        expect(presetWorld.calls).toEqual([]);
        expect(limiterLedger.counted).toEqual([]);
      },
    );

    it("answers a session store that fails with 503 and no detail: not a 401 and not an anonymous reading", async () => {
      const { session } = await signedInAs({ role: "administrator" });
      const console_ = captureConsole();
      world.failOn("sessions.findLive");
      world.failOn("sessions.findLiveWithoutRetry");
      limiterLedger.counted.length = 0;

      const answer = await ask({ cookie: session.cookie });

      expect(answer.status).toBe(503);
      expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
      expect(presetWorld.calls).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
      expect(console_.everything()).not.toContain(DRIVER_FAILURE_MARKER);
    });
  },
);

describe.each(ASKS)("%s: a cross-site request", (_title, ask) => {
  it.each([
    ["Sec-Fetch-Site: same-site", { secFetchSite: "same-site" }],
    ["Sec-Fetch-Site: cross-site", { secFetchSite: "cross-site" }],
    ["Sec-Fetch-Site: none", { secFetchSite: "none" }],
    [
      "a foreign Origin and no Sec-Fetch-Site",
      { secFetchSite: null, headers: { origin: "https://evil.example" } },
    ],
    [
      "Sec-Fetch-Site: cross-site that an Origin of ours cannot overrule",
      {
        secFetchSite: "cross-site",
        headers: { origin: "https://lemnaria.test" },
      },
    ],
  ] as const)(
    "with %s is refused with 403 before any session is read, for a signed-in administrator and for nobody",
    async (_case, kind) => {
      const { session } = await signedInAs({ role: "administrator" });
      world.calls.length = 0;

      const signedIn = await ask({ cookie: session.cookie, ...kind });
      const anonymous = await ask({ ...kind });

      expect([signedIn.status, anonymous.status]).toEqual([403, 403]);
      expectNothingWasReadOrCounted();
    },
  );

  it.each([
    ["no Sec-Fetch-Site and no Origin", { secFetchSite: null }],
    [
      "no Sec-Fetch-Site and our own Origin",
      { secFetchSite: null, headers: { origin: "https://lemnaria.test" } },
    ],
  ] as const)(
    "serves an administrator with %s, as every same-origin caller",
    async (_case, kind) => {
      const { session } = await signedInAs({ role: "administrator" });

      const answer = await ask({ cookie: session.cookie, ...kind });

      expect(answer.status).toBe(200);
    },
  );
});

describe("an administrator is limited by these two buckets, whatever the exemption does elsewhere (ADR 0187 d5)", () => {
  it("is exempt from the customer limits in this very world, and is still refused once either bucket's figure is spent", async () => {
    const { session } = await signedInAs({ role: "administrator" });
    const operator = await signedInAs({ role: "operator" }, "op@example.test");
    const exemptionOf = (cookie: string) =>
      limitExemptionOf(
        LEMNARIA_ORGANIZATION_ID,
        accountRequest("/x", { cookie }).cookies,
      );
    expect(hasCapability("administrator", "rate-limit.exempt")).toBe(true);
    expect(await exemptionOf(session.cookie)).toBe(true);
    expect(await exemptionOf(operator.session.cookie)).toBe(
      hasCapability("operator", "rate-limit.exempt"),
    );
    limiterLedger.preload(LIST_POLICY, LIST_FIGURE);
    limiterLedger.preload(IMAGE_POLICY, IMAGE_FIGURE);

    const listRefused = await askList({ cookie: session.cookie });
    const imageRefused = await askImage({ cookie: session.cookie });

    expect(await exemptionOf(session.cookie)).toBe(true);
    expect([listRefused.status, imageRefused.status]).toEqual([429, 429]);
  });

  it.each([
    ["list", LIST_POLICY, LIST_FIGURE, askList],
    ["image", IMAGE_POLICY, IMAGE_FIGURE, askImage],
  ] as const)(
    "serves the last %s the figure allows and refuses the next, asking the store for the served one only",
    async (_name, policy, figure, ask) => {
      const { session } = await signedInAs({ role: "administrator" });
      limiterLedger.preload(policy, figure - 1);

      const lastAllowed = await ask({ cookie: session.cookie });
      const refused = await ask({ cookie: session.cookie });

      expect([lastAllowed.status, refused.status]).toEqual([200, 429]);
      expect(presetWorld.calls).toHaveLength(1);
    },
  );

  it("counts the account, not the session: two sessions of one account share the figure, a second account has its own", async () => {
    const first = await signedInAs({ role: "administrator" }, "a@example.test");
    const second = await seedSession(first.account);
    const other = await signedInAs({ role: "administrator" }, "b@example.test");
    for (let load = 1; load <= LIST_FIGURE / 2; load += 1) {
      expect((await askList({ cookie: first.session.cookie })).status).toBe(
        200,
      );
      expect((await askList({ cookie: second.cookie })).status).toBe(200);
    }

    const byFirst = await askList({ cookie: first.session.cookie });
    const bySecond = await askList({ cookie: second.cookie });
    const byOther = await askList({ cookie: other.session.cookie });

    expect([byFirst.status, bySecond.status, byOther.status]).toEqual([
      429, 429, 200,
    ]);
  });
});

describe("the two buckets are independent of each other", () => {
  it("serves an image while the list's bucket is spent, counting the image's bucket alone", async () => {
    const { session } = await signedInAs({ role: "administrator" });
    limiterLedger.refusing.set(LIST_POLICY, 1);

    const list = await askList({ cookie: session.cookie });
    const image = await askImage({ cookie: session.cookie });

    expect([list.status, image.status]).toEqual([429, 200]);
    expect(limiterLedger.counted).toEqual([LIST_POLICY, IMAGE_POLICY]);
  });

  it("serves the list while the image's bucket is spent, counting the list's bucket alone", async () => {
    const { session } = await signedInAs({ role: "administrator" });
    limiterLedger.refusing.set(IMAGE_POLICY, 1);

    const image = await askImage({ cookie: session.cookie });
    const list = await askList({ cookie: session.cookie });

    expect([image.status, list.status]).toEqual([429, 200]);
    expect(limiterLedger.counted).toEqual([IMAGE_POLICY, LIST_POLICY]);
  });

  it("spends no list load on an image: the last list load of the hour is still served after one", async () => {
    const { session } = await signedInAs({ role: "administrator" });
    limiterLedger.preload(LIST_POLICY, LIST_FIGURE - 1);

    const image = await askImage({ cookie: session.cookie });
    const list = await askList({ cookie: session.cookie });

    expect([image.status, list.status]).toEqual([200, 200]);
  });
});

describe("under no usable network source", () => {
  it.each([
    ["no source at all", undefined],
    ["an unrecognised source", "not-a-source-we-know"],
    ["an empty source", ""],
  ])(
    "still counts each account's own bucket, and still refuses, with %s",
    async (_label, source) => {
      vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, source);
      const { session } = await signedInAs({ role: "administrator" });

      await askList({ cookie: session.cookie });
      await askImage({ cookie: session.cookie });
      expect(limiterLedger.counted).toEqual([LIST_POLICY, IMAGE_POLICY]);
      limiterLedger.refusing.set(LIST_POLICY, 1);
      limiterLedger.refusing.set(IMAGE_POLICY, 1);
      const list = await askList({ cookie: session.cookie });
      const image = await askImage({ cookie: session.cookie });

      expect([list.status, image.status]).toEqual([429, 429]);
    },
  );

  it("fails closed under no source too: a bucket that cannot be counted serves nothing", async () => {
    vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, undefined);
    const { session } = await signedInAs({ role: "administrator" });
    limiterLedger.unavailable.add(LIST_POLICY);
    limiterLedger.unavailable.add(IMAGE_POLICY);

    const list = await askList({ cookie: session.cookie });
    const image = await askImage({ cookie: session.cookie });

    expect([list.status, image.status]).toEqual([503, 503]);
    expect(presetWorld.calls).toEqual([]);
  });
});
