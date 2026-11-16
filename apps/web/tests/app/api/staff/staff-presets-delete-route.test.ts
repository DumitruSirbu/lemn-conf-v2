import { hasCapability } from "@lemnaria/configurator-domain";
import {
  STAFF_PRESET_LIST_CEILING,
  StaffPresetStoreError,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STAFF_PRESET_DELETE_BY_ACCOUNT_DAY_POLICY,
  STAFF_PRESET_DELETE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_DELETE_PER_ACCOUNT_DAY_FIGURE,
  STAFF_PRESET_DELETE_PER_ACCOUNT_HOUR_FIGURE,
} from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  DRIVER_FAILURE_MARKER,
  aDesignId,
  captureConsole,
  expectAWaitWithinTheWindowOf,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
} from "../../../support/account-world";
import {
  freshStaffPresetWorld,
  plantPlacedPresets,
  plantStaffPreset,
  shownPresetOrder,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
import {
  DELETE_WRITE_ROUTE,
  MAX_WRITE_BODY_BYTES,
  deletion,
  expectNothingReached,
  paddedJsonOfLength,
} from "../../../support/staff-preset-write-routes";
import { administratorCookie, signedInAs } from "../../../support/staff-world";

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

// `POST /api/staff/presets/{id}/delete` through the real route and limiter and the fake store: each answer, the order
// of the checks and the buckets. Who may delete is `staff-presets-write-guards.test.ts`'s.

const POLICY_NAME = STAFF_PRESET_DELETE_BY_ACCOUNT_POLICY.name;
const DAY_POLICY_NAME = STAFF_PRESET_DELETE_BY_ACCOUNT_DAY_POLICY.name;
const COUNTED_PER_DELETE = DELETE_WRITE_ROUTE.countedPolicyNames;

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

/** Three presets placed 1, 2 and 3: the order the person sees. */
function plantThreePlaced(): readonly [string, string, string] {
  const [first = "", second = "", third = ""] = plantPlacedPresets(3);
  return [first, second, third];
}

describe("a delete the store carries out", () => {
  it("answers 200 with the ids left, removes the row, numbers the rest 1 to n-1 and commits one preset-deleted audit row", async () => {
    const cookie = await administratorCookie();
    const [first, second, third] = plantThreePlaced();

    const answer = await deletion(second, cookie, {
      expectedOrder: [first, second, third],
    });

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({ order: [first, third] });
    expect(presetWorld.fake.heldPresets().map(({ id }) => id)).not.toContain(
      second,
    );
    expect(
      presetWorld.fake
        .heldPresets()
        .map(({ id, sortPosition }) => [id, sortPosition]),
    ).toEqual([
      [first, 1],
      [third, 2],
    ]);
    expect(presetWorld.fake.heldAuditEvents()).toMatchObject([
      {
        entry: {
          action: "preset-deleted",
          detail: { presetId: second, from: 2 },
        },
      },
    ]);
  });

  it("answers the last preset with 200 and an empty order", async () => {
    const cookie = await administratorCookie();
    const only = plantStaffPreset().id;

    const answer = await deletion(only, cookie, { expectedOrder: [only] });

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({ order: [] });
  });

  it("is never kept by a browser or a cache", async () => {
    const cookie = await administratorCookie();
    const only = plantStaffPreset().id;

    const answer = await deletion(only, cookie, { expectedOrder: [only] });

    expect(answer.headers.get("cache-control")).toBe("private, no-store");
  });

  it("answers a delete of any preset that is hidden as it does a published one", async () => {
    const cookie = await administratorCookie();
    const hidden = plantStaffPreset({ status: "hidden", sortPosition: 1 }).id;

    const answer = await deletion(hidden, cookie, { expectedOrder: [hidden] });

    expect(answer.status).toBe(200);
    expect(presetWorld.fake.heldPresets()).toEqual([]);
  });
});

describe("each answer of the delete", () => {
  it("answers 404 not-found for a well-formed id no live preset has, and deletes nothing", async () => {
    const cookie = await administratorCookie();
    const present = plantThreePlaced();
    const absent = aDesignId();
    const before = presetWorld.fake.heldPresets();

    const answer = await deletion(absent, cookie, {
      expectedOrder: [...present, absent],
    });

    expect(answer.status).toBe(404);
    expect(await jsonOf(answer)).toEqual({ status: "not-found" });
    expect(presetWorld.fake.heldPresets()).toEqual(before);
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  });

  it("answers a repeated delete of the same preset with 404, and writes no second audit row", async () => {
    const cookie = await administratorCookie();
    const order = plantThreePlaced();
    const [, second] = order;
    await deletion(second, cookie, { expectedOrder: order });

    const again = await deletion(second, cookie, { expectedOrder: order });

    expect(again.status).toBe(404);
    expect(presetWorld.fake.heldAuditEvents()).toHaveLength(1);
  });

  it("answers a malformed id with 404, counting no bucket and asking no store", async () => {
    const cookie = await administratorCookie();

    const answer = await deletion("not-an-id", cookie, { expectedOrder: [] });

    expect(answer.status).toBe(404);
    expect(await jsonOf(answer)).toEqual({ status: "not-found" });
    expect(limiterLedger.counted).toEqual([]);
    expect(presetWorld.calls).toEqual([]);
  });

  it("answers 409 order-changed when the live order is no longer the one shown, and deletes nothing", async () => {
    const cookie = await administratorCookie();
    const [first, second, third] = plantThreePlaced();
    const before = presetWorld.fake.heldPresets();
    plantStaffPreset();

    const answer = await deletion(second, cookie, {
      expectedOrder: [first, second, third],
    });

    expect(answer.status).toBe(409);
    expect(await jsonOf(answer)).toEqual({ status: "order-changed" });
    expect(presetWorld.fake.heldPresets().slice(0, 3)).toEqual(before);
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  });

  it("answers a store that has no live session behind the call (not-recorded) with 401", async () => {
    const cookie = await administratorCookie();
    const [first] = plantThreePlaced();
    presetWorld.failWith = new StaffPresetStoreError(
      "delete a preset",
      "not-recorded",
    );

    const answer = await deletion(first, cookie, { expectedOrder: [first] });

    expect(answer.status).toBe(401);
    expect(await jsonOf(answer)).toEqual({ status: "unauthenticated" });
  });

  it("answers a request the store refuses (invalid-request) with 400", async () => {
    const cookie = await administratorCookie();
    const [first] = plantThreePlaced();
    presetWorld.failWith = new StaffPresetStoreError(
      "delete a preset",
      "invalid-request",
      { refusal: "ORDER_NOT_WELL_FORMED" },
    );

    const answer = await deletion(first, cookie, { expectedOrder: [first] });

    expect(answer.status).toBe(400);
    expect(await jsonOf(answer)).toEqual({ status: "invalid-request" });
  });

  it("answers a store that is unavailable with 503 and no detail", async () => {
    const cookie = await administratorCookie();
    const [first] = plantThreePlaced();
    presetWorld.failWith = new StaffPresetStoreError(
      "delete a preset",
      "unavailable",
    );

    const answer = await deletion(first, cookie, { expectedOrder: [first] });

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
  });

  it("answers a missing DELETE grant (42501) with 503, leaks nothing of it and deletes nothing", async () => {
    const cookie = await administratorCookie();
    const order = plantThreePlaced();
    const console_ = captureConsole();
    const before = presetWorld.fake.heldPresets();
    presetWorld.failWith = new StaffPresetStoreError(
      "delete a preset",
      "unavailable",
      {
        cause: Object.assign(new Error("permission denied"), { code: "42501" }),
      },
    );

    const answer = await deletion(order[1], cookie, { expectedOrder: order });
    const text = await answer.text();

    expect(answer.status).toBe(503);
    expect(JSON.parse(text)).toEqual({ status: "unavailable" });
    expect(`${text}${console_.everything()}`).not.toContain("42501");
    expect(presetWorld.fake.heldPresets()).toEqual(before);
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  });

  it("answers any other store failure with 503, and writes none of its text", async () => {
    const cookie = await administratorCookie();
    const [first] = plantThreePlaced();
    const console_ = captureConsole();
    presetWorld.failWith = new Error(DRIVER_FAILURE_MARKER);

    const answer = await deletion(first, cookie, { expectedOrder: [first] });

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(console_.everything()).not.toContain(DRIVER_FAILURE_MARKER);
  });

  it("answers an outcome the route does not know with 503, never as a deletion", async () => {
    const cookie = await administratorCookie();
    const [first] = plantThreePlaced();
    vi.spyOn(presetWorld.port, "deletePreset").mockResolvedValue({
      kind: "deleted-and-more",
    } as never);

    const answer = await deletion(first, cookie, { expectedOrder: [first] });

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
  });
});

describe("every answer of the delete", () => {
  type Answer = readonly [string, number, () => Promise<Response>];

  async function answerOfEach(): Promise<readonly Answer[]> {
    const cookie = await administratorCookie();
    const order = plantThreePlaced();
    const [first] = order;
    return [
      [
        "404",
        404,
        () => {
          const absent = aDesignId();
          return deletion(absent, cookie, { expectedOrder: [absent] });
        },
      ],
      ["409", 409, () => deletion(first, cookie, { expectedOrder: [first] })],
      ["400", 400, () => deletion(first, cookie, { expectedOrder: "x" })],
      [
        "429",
        429,
        () => {
          limiterLedger.preload(
            POLICY_NAME,
            STAFF_PRESET_DELETE_PER_ACCOUNT_HOUR_FIGURE,
          );
          return deletion(first, cookie, { expectedOrder: order });
        },
      ],
      [
        "503",
        503,
        () => {
          presetWorld.failWith = new Error(DRIVER_FAILURE_MARKER);
          return deletion(first, cookie, { expectedOrder: order });
        },
      ],
    ];
  }

  it.each(["404", "409", "400", "429", "503"])(
    "answers %s with private, no-store and a JSON object",
    async (kind) => {
      const answers = await answerOfEach();
      const [, status, ask] = answers.find(([name]) => name === kind) ?? [];

      const answer = await ask?.();

      expect(answer?.status).toBe(status);
      expect(answer?.headers.get("cache-control")).toBe("private, no-store");
      expect(await answer?.json()).toBeTypeOf("object");
    },
  );
});

describe("a request refused before the store is asked", () => {
  it("refuses a cross-site request with 403 before reading anything", async () => {
    const cookie = await administratorCookie();
    const [first] = plantThreePlaced();

    const answer = await DELETE_WRITE_ROUTE.ask(first, {
      cookie,
      json: { expectedOrder: [first] },
      secFetchSite: "cross-site",
    });

    expect(answer.status).toBe(403);
    expect(presetWorld.calls).toEqual([]);
    expect(limiterLedger.counted).toEqual([]);
    expect(presetWorld.fake.heldPresets()).toHaveLength(3);
  });

  it("refuses a body that is not JSON with 415, reading no session", async () => {
    const [first] = plantThreePlaced();

    const answer = await DELETE_WRITE_ROUTE.askRaw(first, {
      body: `expectedOrder=${first}`,
      contentType: "application/x-www-form-urlencoded",
    });

    expect(answer.status).toBe(415);
    expectNothingReached();
  });

  it("refuses a body over 8 KiB with 413, reading no session", async () => {
    const [first] = plantThreePlaced();

    const answer = await DELETE_WRITE_ROUTE.askRaw(first, {
      body: paddedJsonOfLength(
        { expectedOrder: [first] },
        MAX_WRITE_BODY_BYTES + 1,
      ),
      contentType: "application/json",
    });

    expect(answer.status).toBe(413);
    expectNothingReached();
  });

  it("refuses a member the route does not take with 400, whatever its name", async () => {
    const cookie = await administratorCookie();
    const [first] = plantThreePlaced();

    const answer = await deletion(first, cookie, {
      expectedOrder: [first],
      toPosition: 1,
    });

    expect(answer.status).toBe(400);
    expect(await jsonOf(answer)).toEqual({ status: "invalid-request" });
    expect(presetWorld.calls).toEqual([]);
    expect(presetWorld.fake.heldPresets()).toHaveLength(3);
  });

  it("refuses an expectedOrder of 251 ids with 400, though it names the target", async () => {
    const cookie = await administratorCookie();
    const [first] = plantThreePlaced();
    const tooLong = [
      first,
      ...Array.from({ length: STAFF_PRESET_LIST_CEILING }, () => aDesignId()),
    ];

    const answer = await deletion(first, cookie, { expectedOrder: tooLong });

    expect(answer.status).toBe(400);
    expect(await jsonOf(answer)).toEqual({ status: "invalid-request" });
    expect(presetWorld.calls).toEqual([]);
  });

  it("serves an expectedOrder of exactly 250 ids to the store", async () => {
    const cookie = await administratorCookie();
    const ids = Array.from(
      { length: STAFF_PRESET_LIST_CEILING },
      (_, index) => plantStaffPreset({ sortPosition: index + 1 }).id,
    );
    const last = ids.at(-1) ?? "";

    const answer = await deletion(last, cookie, { expectedOrder: ids });

    expect(answer.status).toBe(200);
    expect(presetWorld.calls).toEqual(["store.deletePreset"]);
  });

  it("refuses an expectedOrder that does not name the target with 400", async () => {
    const cookie = await administratorCookie();
    const [first, second] = plantThreePlaced();

    const answer = await deletion(first, cookie, { expectedOrder: [second] });

    expect(answer.status).toBe(400);
    expect(await jsonOf(answer)).toEqual({ status: "invalid-request" });
    expect(presetWorld.calls).toEqual([]);
    expect(presetWorld.fake.heldPresets()).toHaveLength(3);
  });

  const BODIES: readonly (readonly [string, unknown])[] = [
    ["no body members", {}],
    ["an expectedOrder that is not a list", { expectedOrder: "x" }],
    ["an expectedOrder holding a number", { expectedOrder: [1] }],
    ["an array", [1, []]],
    ["text that is not JSON", "{expectedOrder: ["],
  ];

  it.each(BODIES)(
    "refuses %s with 400, asking no store",
    async (_title, body) => {
      const cookie = await administratorCookie();
      const [first] = plantThreePlaced();

      const answer = await deletion(first, cookie, body);

      expect(answer.status).toBe(400);
      expect(await jsonOf(answer)).toEqual({ status: "invalid-request" });
      expect(presetWorld.calls).toEqual([]);
    },
  );

  it("refuses an order that repeats an id or holds a malformed one with 400, asking no store", async () => {
    const cookie = await administratorCookie();
    const [first, second] = plantThreePlaced();

    const repeated = await deletion(first, cookie, {
      expectedOrder: [first, second, second],
    });
    const malformed = await deletion(first, cookie, {
      expectedOrder: [first, "not-an-id"],
    });

    expect([repeated.status, malformed.status]).toEqual([400, 400]);
    expect(presetWorld.calls).toEqual([]);
  });
});

describe("the order of the checks", () => {
  it("counts the bucket for a body it then refuses, which the move and the hide do not: the body is judged after the bucket", async () => {
    const cookie = await administratorCookie();
    const [first] = plantThreePlaced();

    const answer = await deletion(first, cookie, { expectedOrder: "x" });

    expect(answer.status).toBe(400);
    expect(limiterLedger.counted).toEqual(COUNTED_PER_DELETE);
  });

  it("answers a spent bucket with 429 before it reads the body, so a body that would be refused is not answered 400", async () => {
    const cookie = await administratorCookie();
    const [first] = plantThreePlaced();
    limiterLedger.preload(
      POLICY_NAME,
      STAFF_PRESET_DELETE_PER_ACCOUNT_HOUR_FIGURE,
    );

    const answer = await deletion(first, cookie, { expectedOrder: "x" });

    expect(answer.status).toBe(429);
  });
});

describe("the account's delete bucket", () => {
  it("is 10 an hour over one UTC hour, so a retune is a decision made here", () => {
    expect(STAFF_PRESET_DELETE_PER_ACCOUNT_HOUR_FIGURE).toBe(10);
    expect(STAFF_PRESET_DELETE_BY_ACCOUNT_POLICY.window).toEqual({
      kind: "utc-minutes",
      minutes: 60,
    });
  });

  it("serves the 10th delete and answers the 11th with 429 and a wait, deleting nothing and sparing no administrator", async () => {
    expect(hasCapability("administrator", "rate-limit.exempt")).toBe(true);
    const cookie = await administratorCookie();
    const [first, second, third] = plantThreePlaced();
    limiterLedger.preload(
      POLICY_NAME,
      STAFF_PRESET_DELETE_PER_ACCOUNT_HOUR_FIGURE - 1,
    );

    const sixtieth = await deletion(first, cookie, {
      expectedOrder: [first, second, third],
    });
    presetWorld.calls.length = 0;
    const refused = await deletion(second, cookie, {
      expectedOrder: [second, third],
    });

    expect(sixtieth.status).toBe(200);
    expect(refused.status).toBe(429);
    expectAWaitWithinTheWindowOf(refused, POLICY_NAME);
    expect(await jsonOf(refused)).toEqual({ status: "rate-limited" });
    expect(presetWorld.calls).toEqual([]);
    expect(await shownPresetOrder()).toEqual([second, third]);
    expect(presetWorld.fake.heldAuditEvents()).toHaveLength(1);
  });

  it("counts each account's deletes apart: one account's 11th in an hour is 429 while another account's first is served", async () => {
    const spender = await signedInAs(
      { role: "administrator" },
      "a@example.test",
    );
    const other = await signedInAs({ role: "administrator" }, "b@example.test");
    for (
      let count = 0;
      count < STAFF_PRESET_DELETE_PER_ACCOUNT_HOUR_FIGURE;
      count += 1
    ) {
      const { id } = plantStaffPreset();
      await deletion(id, spender.session.cookie, { expectedOrder: [id] });
    }
    const spentId = plantStaffPreset().id;
    const otherId = plantStaffPreset().id;
    const shownOrder = await shownPresetOrder();

    const refused = await deletion(spentId, spender.session.cookie, {
      expectedOrder: shownOrder,
    });
    const served = await deletion(otherId, other.session.cookie, {
      expectedOrder: shownOrder,
    });

    expect(refused.status).toBe(429);
    expect(served.status).toBe(200);
    expect(await shownPresetOrder()).toEqual([spentId]);
  });

  it("counts an exempt administrator's request: the exemption does not lift it", async () => {
    const cookie = await administratorCookie();
    const [first] = plantThreePlaced();

    await deletion(first, cookie, { expectedOrder: [first] });

    expect(limiterLedger.counted).toEqual(COUNTED_PER_DELETE);
  });

  it("fails closed: a bucket that cannot be counted deletes nothing, asks no store and leaks no driver text", async () => {
    const cookie = await administratorCookie();
    const order = plantThreePlaced();
    const console_ = captureConsole();
    limiterLedger.unavailable.add(POLICY_NAME);

    const answer = await deletion(order[1], cookie, { expectedOrder: order });

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(answer.headers.get("retry-after")).toBeNull();
    expect(presetWorld.calls).toEqual([]);
    expect(await shownPresetOrder()).toEqual(order);
    expect(console_.everything()).not.toContain(DRIVER_FAILURE_MARKER);
  });
});

describe("the account's daily delete cap", () => {
  it("is 30 a UTC day over one UTC day, so a retune is a decision made here", () => {
    expect(STAFF_PRESET_DELETE_PER_ACCOUNT_DAY_FIGURE).toBe(30);
    expect(STAFF_PRESET_DELETE_BY_ACCOUNT_DAY_POLICY.window).toEqual({
      kind: "utc-minutes",
      minutes: 1440,
    });
  });

  it("serves the 30th delete of the day and answers the 31st with 429 though the hour's bucket has room", async () => {
    const cookie = await administratorCookie();
    limiterLedger.preload(
      DAY_POLICY_NAME,
      STAFF_PRESET_DELETE_PER_ACCOUNT_DAY_FIGURE - 1,
    );
    const [first = "", second = "", third = ""] = plantPlacedPresets(3);

    const thirtieth = await deletion(first, cookie, {
      expectedOrder: [first, second, third],
    });
    presetWorld.calls.length = 0;
    const refused = await deletion(second, cookie, {
      expectedOrder: [second, third],
    });

    expect(thirtieth.status).toBe(200);
    expect(refused.status).toBe(429);
    expectAWaitWithinTheWindowOf(refused, DAY_POLICY_NAME);
    expect(limiterLedger.counted.at(-1)).toBe(DAY_POLICY_NAME);
    expect(presetWorld.calls).toEqual([]);
    expect(await shownPresetOrder()).toEqual([second, third]);
  });

  it("answers the day's wait when both buckets are spent, and counts only the day", async () => {
    const cookie = await administratorCookie();
    const [first = ""] = plantPlacedPresets(1);
    limiterLedger.preload(
      DAY_POLICY_NAME,
      STAFF_PRESET_DELETE_PER_ACCOUNT_DAY_FIGURE,
    );
    limiterLedger.preload(
      POLICY_NAME,
      STAFF_PRESET_DELETE_PER_ACCOUNT_HOUR_FIGURE,
    );

    const refused = await deletion(first, cookie, { expectedOrder: [first] });

    expect(refused.status).toBe(429);
    expectAWaitWithinTheWindowOf(refused, DAY_POLICY_NAME);
    expect(limiterLedger.counted).toEqual([DAY_POLICY_NAME]);
  });

  it("counts an exempt administrator's delete in the day's bucket too", async () => {
    expect(hasCapability("administrator", "rate-limit.exempt")).toBe(true);
    const cookie = await administratorCookie();
    const [first = ""] = plantPlacedPresets(1);

    await deletion(first, cookie, { expectedOrder: [first] });

    expect(limiterLedger.counted).toContain(DAY_POLICY_NAME);
  });

  it("fails closed: a day bucket that cannot be counted deletes nothing and asks no store", async () => {
    const cookie = await administratorCookie();
    const order = plantThreePlaced();
    limiterLedger.unavailable.add(DAY_POLICY_NAME);

    const answer = await deletion(order[1], cookie, { expectedOrder: order });

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(presetWorld.calls).toEqual([]);
    expect(await shownPresetOrder()).toEqual(order);
  });
});
