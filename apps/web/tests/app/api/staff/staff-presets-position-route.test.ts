import { hasCapability } from "@lemnaria/configurator-domain";
import {
  STAFF_PRESET_LIST_CEILING,
  StaffPresetStoreError,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STAFF_PRESET_MOVE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_MOVE_PER_ACCOUNT_HOUR_FIGURE,
} from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  DRIVER_FAILURE_MARKER,
  accountRequest,
  aDesignId,
  captureConsole,
  expectAWaitWithinTheWindowOf,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
} from "../../../support/account-world";
import {
  freshStaffPresetWorld,
  plantStaffPreset,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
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

const { POST } = await import("@/app/api/staff/presets/[id]/position/route");

// `POST /api/staff/presets/{id}/position` through the real route and limiter and the fake staff preset store. The SQL is
// the store's own tests'; this file holds what the route makes of the answer.

const POLICY_NAME = STAFF_PRESET_MOVE_BY_ACCOUNT_POLICY.name;

let presetWorld: StaffPresetWorld;

beforeEach(() => {
  freshAccountWorld();
  presetWorld = freshStaffPresetWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function move(presetId: string, cookie: string, json: unknown) {
  return POST(
    accountRequest(`/api/staff/presets/${presetId}/position`, {
      method: "POST",
      cookie,
      json,
      headers: { "x-forwarded-for": "192.0.2.10" },
    }),
    { params: Promise.resolve({ id: presetId }) },
  );
}

async function signedInAdministrator() {
  return signedInAs({ role: "administrator" }, "administrator@example.test");
}

/** Three presets placed 1, 2 and 3: the order the person sees. */
function plantThreePlaced(): readonly [string, string, string] {
  return [
    plantStaffPreset({ sortPosition: 1 }).id,
    plantStaffPreset({ sortPosition: 2 }).id,
    plantStaffPreset({ sortPosition: 3 }).id,
  ];
}

async function liveOrder(): Promise<readonly string[]> {
  const listing = await presetWorld.fake.listLive();
  if (listing.kind !== "listed") throw new Error("the fake listed too many");
  return listing.presets.map(({ id }) => id);
}

describe("a move", () => {
  it("renumbers the order with the preset at its new #n, answers that order and commits one audit row naming the actor", async () => {
    const { account, session } = await signedInAdministrator();
    const [first, second, third] = plantThreePlaced();

    const answer = await move(third, session.cookie, {
      toPosition: 1,
      expectedOrder: [first, second, third],
    });

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({ order: [third, first, second] });
    expect(await liveOrder()).toEqual([third, first, second]);
    expect(presetWorld.fake.heldAuditEvents()).toMatchObject([
      {
        actorAccountId: account.id,
        entry: {
          action: "preset-moved",
          detail: { presetId: third, from: 3, to: 1 },
        },
      },
    ]);
  });

  it("answers a preset that already stands where it was asked as the order shown, writing no audit row", async () => {
    const { session } = await signedInAdministrator();
    const [first, second, third] = plantThreePlaced();

    const answer = await move(second, session.cookie, {
      toPosition: 2,
      expectedOrder: [first, second, third],
    });

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({ order: [first, second, third] });
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  });

  it("answers 409 order-changed when the live order is no longer the one shown, and writes nothing", async () => {
    const { session } = await signedInAdministrator();
    const [first, second, third] = plantThreePlaced();
    const before = presetWorld.fake.heldPresets();
    plantStaffPreset();

    const answer = await move(third, session.cookie, {
      toPosition: 1,
      expectedOrder: [first, second, third],
    });

    expect(answer.status).toBe(409);
    expect(await jsonOf(answer)).toEqual({ status: "order-changed" });
    expect(presetWorld.fake.heldPresets().slice(0, 3)).toEqual(before);
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  });

  it("lets exactly one of two moves from the same order win", async () => {
    const { session } = await signedInAdministrator();
    const [first, second, third] = plantThreePlaced();
    const expectedOrder = [first, second, third];

    const answers = await Promise.all([
      move(third, session.cookie, { toPosition: 1, expectedOrder }),
      move(first, session.cookie, { toPosition: 3, expectedOrder }),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(presetWorld.fake.heldAuditEvents()).toHaveLength(1);
  });

  it("answers a body no larger than the library bound: 250 presets move and the body is under the size cap", async () => {
    const { session } = await signedInAdministrator();
    const ids = Array.from(
      { length: STAFF_PRESET_LIST_CEILING },
      (_, index) => plantStaffPreset({ sortPosition: index + 1 }).id,
    );
    const last = ids.at(-1) ?? "";

    const answer = await move(last, session.cookie, {
      toPosition: 1,
      expectedOrder: ids,
    });

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({
      order: [last, ...ids.slice(0, -1)],
    });
  });

  it("is never kept by a browser or a cache", async () => {
    const { session } = await signedInAdministrator();
    const [first] = plantThreePlaced();

    const answer = await move(first, session.cookie, {
      toPosition: 1,
      expectedOrder: [first],
    });

    expect(answer.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("a request the store refuses", () => {
  it("answers an expectedOrder longer than the 250 the list can hold with 400, writing nothing", async () => {
    const { session } = await signedInAdministrator();
    const [first] = plantThreePlaced();
    const longOrder = Array.from(
      { length: STAFF_PRESET_LIST_CEILING + 1 },
      () => aDesignId(),
    );
    longOrder[0] = first;

    const answer = await move(first, session.cookie, {
      toPosition: 1,
      expectedOrder: longOrder,
    });

    expect(answer.status).toBe(400);
    expect(await jsonOf(answer)).toEqual({ status: "invalid-request" });
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
    expect(await liveOrder()).toHaveLength(3);
  });

  it("counts the bucket for that 400: the length is the store's to judge, after the bucket", async () => {
    const { session } = await signedInAdministrator();
    const [first] = plantThreePlaced();
    const longOrder = Array.from(
      { length: STAFF_PRESET_LIST_CEILING + 1 },
      () => aDesignId(),
    );
    longOrder[0] = first;

    await move(first, session.cookie, {
      toPosition: 1,
      expectedOrder: longOrder,
    });

    expect(limiterLedger.counted).toEqual([POLICY_NAME]);
    expect(presetWorld.calls).toEqual(["store.moveTo"]);
  });

  it("answers a preset the order does not name with 400", async () => {
    const { session } = await signedInAdministrator();
    const [first, second] = plantThreePlaced();

    const answer = await move(first, session.cookie, {
      toPosition: 1,
      expectedOrder: [second],
    });

    expect(answer.status).toBe(400);
    expect(await jsonOf(answer)).toEqual({ status: "invalid-request" });
  });

  const OUT_OF_ORDER_POSITIONS: readonly (readonly [string, number])[] = [
    ["zero", 0],
    ["one past the order's end", 4],
    ["a negative number", -1],
    ["a fraction", 1.5],
  ];

  it.each(OUT_OF_ORDER_POSITIONS)(
    "answers a target of %s with 400, writing nothing",
    async (_title, toPosition) => {
      const { session } = await signedInAdministrator();
      const order = plantThreePlaced();

      const answer = await move(order[0], session.cookie, {
        toPosition,
        expectedOrder: order,
      });

      expect(answer.status).toBe(400);
      expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
    },
  );

  it("answers an order that repeats a preset, or holds a malformed id, with 400", async () => {
    const { session } = await signedInAdministrator();
    const [first, second] = plantThreePlaced();

    const repeated = await move(first, session.cookie, {
      toPosition: 1,
      expectedOrder: [first, second, second],
    });
    const malformed = await move(first, session.cookie, {
      toPosition: 1,
      expectedOrder: [first, "not-an-id"],
    });

    expect([repeated.status, malformed.status]).toEqual([400, 400]);
  });
});

describe("a request that is not one this route reads", () => {
  it("answers a malformed id with 404, counting no bucket and asking no store", async () => {
    const { session } = await signedInAdministrator();

    const answer = await move("not-an-id", session.cookie, {
      toPosition: 1,
      expectedOrder: [],
    });

    expect(answer.status).toBe(404);
    expect(limiterLedger.counted).toEqual([]);
    expect(presetWorld.calls).toEqual([]);
  });

  const BODIES: readonly (readonly [string, unknown])[] = [
    ["no body members", {}],
    ["no toPosition", { expectedOrder: [] }],
    ["no expectedOrder", { toPosition: 1 }],
    ["a toPosition that is text", { toPosition: "1", expectedOrder: [] }],
    [
      "an expectedOrder that is not a list",
      { toPosition: 1, expectedOrder: "x" },
    ],
    [
      "an expectedOrder holding a number",
      { toPosition: 1, expectedOrder: [1] },
    ],
    [
      "a member the route does not take",
      { toPosition: 1, expectedOrder: [], direction: "up" },
    ],
    ["an array", [1, []]],
    ["text that is not JSON", "{toPosition: 1"],
  ];

  it.each(BODIES)(
    "answers %s with 400, counting no bucket and asking no store",
    async (_title, body) => {
      const { session } = await signedInAdministrator();
      const [first] = plantThreePlaced();

      const answer = await move(first, session.cookie, body);

      expect(answer.status).toBe(400);
      expect(await jsonOf(answer)).toEqual({ status: "invalid-request" });
      expect(limiterLedger.counted).toEqual([]);
      expect(presetWorld.calls).toEqual([]);
    },
  );
});

describe("the account's move bucket", () => {
  it("is 600 an hour over one UTC hour, so a retune is a decision made here", () => {
    expect(STAFF_PRESET_MOVE_PER_ACCOUNT_HOUR_FIGURE).toBe(600);
    expect(STAFF_PRESET_MOVE_BY_ACCOUNT_POLICY.window).toEqual({
      kind: "utc-minutes",
      minutes: 60,
    });
  });

  it("serves the 600th move and answers the 601st with 429 and a wait, moving nothing and sparing no administrator", async () => {
    expect(hasCapability("administrator", "rate-limit.exempt")).toBe(true);
    const { session } = await signedInAdministrator();
    const [first, second, third] = plantThreePlaced();
    limiterLedger.preload(
      POLICY_NAME,
      STAFF_PRESET_MOVE_PER_ACCOUNT_HOUR_FIGURE - 1,
    );

    const last = await move(third, session.cookie, {
      toPosition: 1,
      expectedOrder: [first, second, third],
    });
    presetWorld.calls.length = 0;
    const refused = await move(second, session.cookie, {
      toPosition: 1,
      expectedOrder: [third, first, second],
    });

    expect(last.status).toBe(200);
    expect(refused.status).toBe(429);
    expectAWaitWithinTheWindowOf(refused, POLICY_NAME);
    expect(await jsonOf(refused)).toEqual({ status: "rate-limited" });
    expect(presetWorld.calls).toEqual([]);
    expect(await liveOrder()).toEqual([third, first, second]);
    expect(presetWorld.fake.heldAuditEvents()).toHaveLength(1);
  });

  it("fails closed: a bucket that cannot be counted moves nothing, asks no store and leaks no driver text", async () => {
    const { session } = await signedInAdministrator();
    const order = plantThreePlaced();
    const console_ = captureConsole();
    limiterLedger.unavailable.add(POLICY_NAME);

    const answer = await move(order[2], session.cookie, {
      toPosition: 1,
      expectedOrder: order,
    });

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(answer.headers.get("retry-after")).toBeNull();
    expect(presetWorld.calls).toEqual([]);
    expect(await liveOrder()).toEqual(order);
    expect(console_.everything()).not.toContain(DRIVER_FAILURE_MARKER);
  });
});

describe("a store that does not answer as asked", () => {
  const STORE_FAILURES: readonly (readonly [
    "not-recorded" | "unavailable" | "unexpected-answer" | "database",
    number,
  ])[] = [
    ["not-recorded", 401],
    ["unavailable", 503],
    ["unexpected-answer", 503],
    ["database", 503],
  ];

  it.each(STORE_FAILURES)(
    "answers its %s failure with %i",
    async (failure, status) => {
      const { session } = await signedInAdministrator();
      const [first] = plantThreePlaced();
      presetWorld.failWith = new StaffPresetStoreError(
        "move a preset",
        failure,
      );

      const answer = await move(first, session.cookie, {
        toPosition: 1,
        expectedOrder: [first],
      });

      expect(answer.status).toBe(status);
    },
  );

  it("answers any other failure with 503, and writes none of its text", async () => {
    const { session } = await signedInAdministrator();
    const [first] = plantThreePlaced();
    const console_ = captureConsole();
    presetWorld.failWith = new Error(DRIVER_FAILURE_MARKER);

    const answer = await move(first, session.cookie, {
      toPosition: 1,
      expectedOrder: [first],
    });

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(console_.everything()).not.toContain(DRIVER_FAILURE_MARKER);
  });
});
