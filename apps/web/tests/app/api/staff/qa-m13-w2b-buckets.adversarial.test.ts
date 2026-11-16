import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StaffPresetStoreError } from "@lemnaria/persistence";

import {
  STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_MOVE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_MOVE_PER_ACCOUNT_HOUR_FIGURE,
  STAFF_PRESET_VISIBILITY_BY_ACCOUNT_POLICY,
  STAFF_PRESET_VISIBILITY_PER_ACCOUNT_HOUR_FIGURE,
  STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY,
} from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  accountRequest,
  aDesignId,
  captureConsole,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
  seedSession,
} from "../../../support/account-world";
import {
  freshStaffPresetWorld,
  plantStaffPreset,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
import {
  MOVE_WRITE_ROUTE,
  PRESET_WRITE_ROUTES,
  VISIBILITY_WRITE_ROUTE,
  type PresetWriteRoute,
} from "../../../support/staff-preset-write-routes";
import { signedInAs } from "../../../support/staff-world";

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

// The two write buckets: one account's own, counted once after the checks, never lifted (M13 P-16; ADR 0187 decision 5).

const VISIBILITY_POLICY = STAFF_PRESET_VISIBILITY_BY_ACCOUNT_POLICY.name;
const MOVE_POLICY = STAFF_PRESET_MOVE_BY_ACCOUNT_POLICY.name;
const VISIBILITY_FIGURE = STAFF_PRESET_VISIBILITY_PER_ACCOUNT_HOUR_FIGURE;
const MOVE_FIGURE = STAFF_PRESET_MOVE_PER_ACCOUNT_HOUR_FIGURE;
const NO_STORE = "private, no-store";

let presetWorld: StaffPresetWorld;
let presetId = "";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(Date.UTC(2026, 10, 16, 10, 30, 0)));
  freshAccountWorld();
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

function askList(cookie: string) {
  return listModule.GET(accountRequest("/api/staff/presets", { cookie }));
}

function askImage(cookie: string) {
  return imageModule.GET(
    accountRequest(`/api/staff/presets/${presetId}/image`, { cookie }),
    { params: Promise.resolve({ id: presetId }) },
  );
}

async function repeatedWrites(
  route: PresetWriteRoute,
  cookie: string,
  times: number,
): Promise<number[]> {
  const statuses: number[] = [];
  for (let attempt = 0; attempt < times; attempt += 1) {
    const answer = await route.ask(presetId, {
      cookie,
      json: route.validBodyFor(presetId),
    });
    statuses.push(answer.status);
  }
  return statuses;
}

/** A request that is valid for a well-formed id no live preset has, so the store answers it. */
function askUnknownPreset(route: PresetWriteRoute, cookie: string) {
  const unknown = aDesignId();
  return route.ask(unknown, { cookie, json: route.validBodyFor(unknown) });
}

describe.each(PRESET_WRITE_ROUTES)("the $name write's bucket", (route) => {
  const figure = route.name === "visibility" ? VISIBILITY_FIGURE : MOVE_FIGURE;

  it("counts exactly its own policy once per admitted request, and no other", async () => {
    const { session } = await signedInAs({ role: "administrator" });

    await route.ask(presetId, {
      cookie: session.cookie,
      json: route.validBodyFor(presetId),
    });

    expect(limiterLedger.counted).toEqual(route.countedPolicyNames);
  });

  it.skipIf(!route.isRepeatable)(
    "serves exactly `figure` requests of one account in the hour, over two sessions, and refuses every one after; a second account is untouched",
    async () => {
      const first = await signedInAs(
        { role: "administrator" },
        "a@example.test",
      );
      const secondSession = await seedSession(first.account);
      const other = await signedInAs(
        { role: "administrator" },
        "b@example.test",
      );

      const byFirst = await repeatedWrites(
        route,
        first.session.cookie,
        figure / 2,
      );
      const bySecond = await repeatedWrites(
        route,
        secondSession.cookie,
        figure / 2,
      );
      const afterFirst = await route.ask(presetId, {
        cookie: first.session.cookie,
        json: route.validBodyFor(presetId),
      });
      const afterSecond = await route.ask(presetId, {
        cookie: secondSession.cookie,
        json: route.validBodyFor(presetId),
      });
      const byOther = await route.ask(presetId, {
        cookie: other.session.cookie,
        json: route.validBodyFor(presetId),
      });

      expect([...byFirst, ...bySecond].every((status) => status === 200)).toBe(
        true,
      );
      expect([afterFirst.status, afterSecond.status]).toEqual([429, 429]);
      expect(byOther.status).toBe(200);
    },
  );

  it.skipIf(route.bodyRefusalSpendsBucket)(
    "is not spent by requests refused before it: a figure's worth of unauthenticated, forbidden, malformed-id, bad-body and cross-site requests leaves the whole figure",
    async () => {
      const admin = await signedInAs({ role: "administrator" });
      const operator = await signedInAs(
        { role: "operator" },
        "op@example.test",
      );
      for (let attempt = 0; attempt <= figure; attempt += 1) {
        await route.ask(presetId, { json: route.validBodyFor(presetId) });
        await route.ask(presetId, {
          cookie: operator.session.cookie,
          json: route.validBodyFor(presetId),
        });
        await route.ask("not-an-id", {
          cookie: admin.session.cookie,
          json: route.validBodyFor(presetId),
        });
        await route.ask(presetId, {
          cookie: admin.session.cookie,
          json: { nonsense: true },
        });
        await route.ask(presetId, {
          cookie: admin.session.cookie,
          json: route.validBodyFor(presetId),
          secFetchSite: "cross-site",
        });
      }
      expect(limiterLedger.counted).toEqual([]);

      const statuses = await repeatedWrites(
        route,
        admin.session.cookie,
        figure,
      );
      const refused = await route.ask(presetId, {
        cookie: admin.session.cookie,
        json: route.validBodyFor(presetId),
      });

      expect(statuses.every((status) => status === 200)).toBe(true);
      expect(refused.status).toBe(429);
    },
  );

  it("refuses with 429 once spent, with a wait, the not-cached headers and no store call, whatever the request", async () => {
    const { session } = await signedInAs({ role: "administrator" });
    limiterLedger.preload(route.policy.name, figure);

    const answer = await route.ask(presetId, {
      cookie: session.cookie,
      json: route.validBodyFor(presetId),
    });

    expect(answer.status).toBe(429);
    expect(Number(answer.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(answer.headers.get("cache-control")).toBe(NO_STORE);
    expect(presetWorld.calls).toEqual([]);
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  });

  it.each([
    [
      "the other write's bucket",
      route.name === "visibility" ? MOVE_POLICY : VISIBILITY_POLICY,
    ],
    ["the list's bucket", STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY.name],
    ["the image's bucket", STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY.name],
  ])(
    "is served while %s is spent, and counts its own policy alone",
    async (_title, spent) => {
      const { session } = await signedInAs({ role: "administrator" });
      limiterLedger.refusing.set(spent, 1);

      const answer = await route.ask(presetId, {
        cookie: session.cookie,
        json: route.validBodyFor(presetId),
      });

      expect(answer.status).toBe(200);
      expect(limiterLedger.counted).toEqual(route.countedPolicyNames);
    },
  );

  it("spends nothing of the other buckets when it is spent itself", async () => {
    const { session } = await signedInAs({ role: "administrator" });
    limiterLedger.refusing.set(route.policy.name, 1);
    const otherRoute =
      route.name === "visibility" ? MOVE_WRITE_ROUTE : VISIBILITY_WRITE_ROUTE;

    const refused = await route.ask(presetId, {
      cookie: session.cookie,
      json: route.validBodyFor(presetId),
    });
    const other = await otherRoute.ask(presetId, {
      cookie: session.cookie,
      json: otherRoute.validBodyFor(presetId),
    });
    const list = await askList(session.cookie);
    const image = await askImage(session.cookie);

    expect([refused.status, other.status, list.status, image.status]).toEqual([
      429, 200, 200, 200,
    ]);
  });

  it("spends the write's bucket on a request the store answers 4xx to: the store was asked", async () => {
    const { session } = await signedInAs({ role: "administrator" });
    const unknown = aDesignId();

    const answer = await route.ask(unknown, {
      cookie: session.cookie,
      json: route.validBodyFor(unknown),
    });

    expect(answer.status).toBeGreaterThanOrEqual(400);
    expect(answer.status).toBeLessThan(500);
    expect(limiterLedger.counted).toEqual(route.countedPolicyNames);
    expect(presetWorld.calls).toHaveLength(1);
  });
});

describe("the other buckets do not spend a write's", () => {
  it("serves the last visibility write and the last move of the hour after a list and an image have been loaded", async () => {
    const { session } = await signedInAs({ role: "administrator" });
    limiterLedger.preload(VISIBILITY_POLICY, VISIBILITY_FIGURE - 1);
    limiterLedger.preload(MOVE_POLICY, MOVE_FIGURE - 1);
    await askList(session.cookie);
    await askImage(session.cookie);

    const visibility = await VISIBILITY_WRITE_ROUTE.ask(presetId, {
      cookie: session.cookie,
      json: { status: "hidden" },
    });
    const move = await MOVE_WRITE_ROUTE.ask(presetId, {
      cookie: session.cookie,
      json: MOVE_WRITE_ROUTE.validBodyFor(presetId),
    });

    expect([visibility.status, move.status]).toEqual([200, 200]);
  });
});

describe.each(PRESET_WRITE_ROUTES)(
  "the $name write: every answer is kept by no cache",
  (route) => {
    async function answerOf(kind: string): Promise<Response> {
      const admin = await signedInAs({ role: "administrator" });
      const operator = await signedInAs(
        { role: "operator" },
        "op@example.test",
      );
      const valid = { json: route.validBodyFor(presetId) };
      switch (kind) {
        case "200":
          return route.ask(presetId, {
            cookie: admin.session.cookie,
            ...valid,
          });
        case "401":
          return route.ask(presetId, valid);
        case "403 role":
          return route.ask(presetId, {
            cookie: operator.session.cookie,
            ...valid,
          });
        case "403 origin":
          return route.ask(presetId, {
            cookie: admin.session.cookie,
            secFetchSite: "cross-site",
            ...valid,
          });
        case "404":
          return route.ask("not-an-id", {
            cookie: admin.session.cookie,
            ...valid,
          });
        case "400":
          return route.ask(presetId, {
            cookie: admin.session.cookie,
            json: { nonsense: true },
          });
        case "413":
          return route.ask(presetId, {
            cookie: admin.session.cookie,
            json: " ".repeat(9000),
          });
        case "415":
          return route.ask(presetId, {
            cookie: admin.session.cookie,
            contentType: "text/plain",
            ...valid,
          });
        case "429":
          limiterLedger.refusing.set(route.policy.name, 1);
          return route.ask(presetId, {
            cookie: admin.session.cookie,
            ...valid,
          });
        case "store refuses":
          return route.name === "move"
            ? route.ask(presetId, {
                cookie: admin.session.cookie,
                json: { toPosition: 1, expectedOrder: [presetId, aDesignId()] },
              })
            : askUnknownPreset(route, admin.session.cookie);
        default:
          presetWorld.failWith = new StaffPresetStoreError(
            route.name === "move"
              ? "move a preset"
              : "set a preset's visibility",
            "database",
          );
          return route.ask(presetId, {
            cookie: admin.session.cookie,
            ...valid,
          });
      }
    }

    // The store's own refusal is the move's `409` and the visibility write's `404`.
    const storeRefusalStatus = route.name === "move" ? 409 : 404;
    const KINDS: readonly (readonly [string, number])[] = [
      ["200", 200],
      ["401", 401],
      ["403 role", 403],
      ["403 origin", 403],
      ["404", 404],
      ["400", 400],
      ["413", 413],
      ["415", 415],
      ["429", 429],
      ["store refuses", storeRefusalStatus],
      ["503", 503],
    ];

    it.each(KINDS)(
      "answers %s with private, no-store",
      async (kind, status) => {
        const answer = await answerOf(kind);

        expect(answer.status).toBe(status);
        expect(answer.headers.get("cache-control")).toBe(NO_STORE);
        expect((await answer.clone().text()).length).toBeGreaterThan(0);
        expect(await jsonOf(answer)).toBeTypeOf("object");
      },
    );
  },
);
