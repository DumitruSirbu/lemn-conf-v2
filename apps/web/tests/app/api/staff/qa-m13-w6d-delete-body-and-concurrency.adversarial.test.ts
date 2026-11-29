import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STAFF_PRESET_LIST_CEILING } from "@lemnaria/persistence";

import { STAFF_PRESET_DELETE_PER_ACCOUNT_HOUR_FIGURE } from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  aDesignId,
  captureConsole,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
} from "../../../support/account-world";
import {
  freshStaffPresetWorld,
  plantPlacedPresets,
  plantStaffPreset,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
import {
  DELETE_WRITE_ROUTE,
  MOVE_WRITE_ROUTE,
  VISIBILITY_WRITE_ROUTE,
  deletion,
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

// The body a hostile caller can send to the delete route, and the delete beside other writes at the same moment. The
// fake store runs one call at a time, so the races here are the route's; the SQL's are the live suite's.

const FIGURE = STAFF_PRESET_DELETE_PER_ACCOUNT_HOUR_FIGURE;
const COUNTED = DELETE_WRITE_ROUTE.countedPolicyNames;

let presetWorld: StaffPresetWorld;
let cookie = "";

beforeEach(async () => {
  freshAccountWorld();
  presetWorld = freshStaffPresetWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  cookie = (await signedInAs({ role: "administrator" })).session.cookie;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function rawDeletion(presetId: string, text: string): Promise<Response> {
  return DELETE_WRITE_ROUTE.ask(presetId, { cookie, json: text });
}

function livePositions(): readonly (readonly [string, number | null])[] {
  return [...presetWorld.fake.heldPresets()]
    .sort((left, right) => (left.sortPosition ?? 0) - (right.sortPosition ?? 0))
    .map(({ id, sortPosition }) => [id, sortPosition]);
}

function auditActions(): readonly string[] {
  return presetWorld.fake
    .heldAuditEvents()
    .map(({ entry }) => (entry as { action: string }).action);
}

function expectNothingDeleted(ids: readonly string[]): void {
  expect(presetWorld.fake.heldPresets().map(({ id }) => id)).toEqual(ids);
  expect(auditActions()).toEqual([]);
}

describe("an expectedOrder the route refuses, and what the refusal leaves", () => {
  it.each([
    ["an empty list", () => []],
    ["a list holding null", () => [null]],
    ["a list holding a number", () => [1]],
    ["a list holding an object", () => [{}]],
    ["a list holding a list", (ids: readonly string[]) => [ids]],
    ["a list holding a boolean", () => [true]],
    ["a list of ids and one null", (ids: readonly string[]) => [...ids, null]],
    ["a string", (ids: readonly string[]) => ids[0]],
    ["a number", () => 3],
    ["null", () => null],
    [
      "an object that looks like a list",
      (ids: readonly string[]) => ({ length: 1, "0": ids[0] }),
    ],
  ])(
    "answers %s with 400: the store is not asked, nothing is deleted, one delete is spent",
    async (_title, orderOf) => {
      const ids = plantPlacedPresets(3);

      const answer = await deletion(ids[0] ?? "", cookie, {
        expectedOrder: orderOf(ids),
      });

      expect(answer.status).toBe(400);
      expect(await jsonOf(answer)).toEqual({ status: "invalid-request" });
      expect(presetWorld.calls).toEqual([]);
      expect(limiterLedger.counted).toEqual(COUNTED);
      expectNothingDeleted(ids);
    },
  );

  it.each([
    ["a trailing newline", (id: string) => `${id}\n`],
    ["a leading space", (id: string) => ` ${id}`],
    [
      "a Cyrillic look-alike of a Latin letter",
      (id: string) => `А${id.slice(1)}`,
    ],
    ["a full-width letter", (id: string) => `Ａ${id.slice(1)}`],
    ["a NUL byte", (id: string) => `${id.slice(0, 20)}\u0000`],
    ["a path", () => "../".repeat(7)],
    ["__proto__", () => "__proto__"],
    ["constructor", () => "constructor"],
  ])(
    "refuses an order holding an id with %s as 400, though the target is in it, and deletes nothing",
    async (_title, spoil) => {
      const ids = plantPlacedPresets(2);

      const answer = await deletion(ids[0] ?? "", cookie, {
        expectedOrder: [...ids, spoil(ids[1] ?? "")],
      });

      expect(answer.status).toBe(400);
      expect(presetWorld.calls).toEqual([]);
      expectNothingDeleted(ids);
    },
  );

  it("treats ids that differ only by case as different ids: an order naming only the case variant of the target is 400", async () => {
    const target = "AbCdEfGhIjKlMnOpQrStU";
    plantStaffPreset({ id: target, sortPosition: 1 });

    const answer = await deletion(target, cookie, {
      expectedOrder: [target.toLowerCase()],
    });

    expect(answer.status).toBe(400);
    expectNothingDeleted([target]);
  });

  it("reaches the store with a case-variant duplicate, which answers 409 for an order that is not the live one, and deletes nothing", async () => {
    const target = "AbCdEfGhIjKlMnOpQrStU";
    plantStaffPreset({ id: target, sortPosition: 1 });

    const answer = await deletion(target, cookie, {
      expectedOrder: [target, target.toLowerCase()],
    });

    expect(answer.status).toBe(409);
    expect(presetWorld.calls).toEqual(["store.deletePreset"]);
    expectNothingDeleted([target]);
  });

  it("deletes only the target when a live preset's id is the case variant of it, and leaves the variant placed first", async () => {
    const target = "AbCdEfGhIjKlMnOpQrStU";
    const variant = target.toLowerCase();
    plantStaffPreset({ id: target, sortPosition: 1 });
    plantStaffPreset({ id: variant, sortPosition: 2 });

    const answer = await deletion(target, cookie, {
      expectedOrder: [target, variant],
    });

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({ order: [variant] });
    expect(livePositions()).toEqual([[variant, 1]]);
  });

  it("answers the id of another case than the live one with 404: it deletes no preset the URL did not name exactly", async () => {
    const live = "AbCdEfGhIjKlMnOpQrStU";
    plantStaffPreset({ id: live, sortPosition: 1 });
    const other = live.toLowerCase();

    const answer = await deletion(other, cookie, { expectedOrder: [other] });

    expect(answer.status).toBe(404);
    expectNothingDeleted([live]);
  });

  it.each([
    ["a subset of the live order", (ids: readonly string[]) => [ids[0] ?? ""]],
    [
      "the live order with its two ends swapped",
      (ids: readonly string[]) => [ids[2] ?? "", ids[1] ?? "", ids[0] ?? ""],
    ],
    [
      "the live order with a stranger",
      (ids: readonly string[]) => [...ids, aDesignId()],
    ],
    [
      "the live order without the target's neighbour",
      (ids: readonly string[]) => [ids[0] ?? "", ids[1] ?? ""],
    ],
  ])("answers %s with 409 and deletes nothing", async (_title, order) => {
    const ids = plantPlacedPresets(3);

    const answer = await deletion(ids[0] ?? "", cookie, {
      expectedOrder: order(ids),
    });

    expect(answer.status).toBe(409);
    expect(await jsonOf(answer)).toEqual({ status: "order-changed" });
    expectNothingDeleted(ids);
  });
});

describe("a body with members the route does not take (mass assignment)", () => {
  it.each([
    ["presetId", (other: string) => ({ presetId: other })],
    ["id", (other: string) => ({ id: other })],
    ["status", () => ({ status: "hidden" })],
    ["deleted", () => ({ deleted: true })],
    ["sortPosition", () => ({ sortPosition: 1 })],
    ["toPosition", () => ({ toPosition: 1 })],
    ["actor", (other: string) => ({ actor: other })],
    ["session", () => ({ session: { accountId: "x" } })],
    ["role", () => ({ role: "administrator" })],
    ["expectedOrders", (other: string) => ({ expectedOrders: [other] })],
    ["a member with an empty name", () => ({ "": 1 })],
  ])(
    "refuses a body that adds %s with 400, naming no other preset and deleting nothing",
    async (_title, extra) => {
      const ids = plantPlacedPresets(2);
      const [target, other] = ids;

      const answer = await deletion(target ?? "", cookie, {
        expectedOrder: ids,
        ...extra(other ?? ""),
      });

      expect(answer.status).toBe(400);
      expect(presetWorld.calls).toEqual([]);
      expectNothingDeleted(ids);
    },
  );

  it.each([
    [
      "a __proto__ object around the order",
      (id: string) => `{"__proto__":{"expectedOrder":["${id}"]}}`,
    ],
    [
      "a __proto__ member beside the order",
      (id: string) => `{"expectedOrder":["${id}"],"__proto__":{}}`,
    ],
    [
      "a constructor member beside the order",
      (id: string) => `{"expectedOrder":["${id}"],"constructor":{}}`,
    ],
    [
      "a prototype member beside the order",
      (id: string) => `{"expectedOrder":["${id}"],"prototype":{}}`,
    ],
    [
      "the order inherited from a __proto__ member",
      (id: string) => `{"__proto__":{"expectedOrder":["${id}"]}}`,
    ],
  ])("refuses %s with 400 and deletes nothing", async (_title, text) => {
    const [target] = plantPlacedPresets(1);

    const answer = await rawDeletion(target ?? "", text(target ?? ""));

    expect(answer.status).toBe(400);
    expect(presetWorld.calls).toEqual([]);
    expectNothingDeleted([target ?? ""]);
  });

  it("does not let the query string, a header or the URL's other forms name a different target than the segment", async () => {
    const ids = plantPlacedPresets(3);
    const [target, other] = [ids[0] ?? "", ids[1] ?? ""];

    const answer = await DELETE_WRITE_ROUTE.ask(target, {
      cookie,
      json: { expectedOrder: ids },
      search: `?presetId=${other}&id=${other}`,
      headers: { "x-preset-id": other, "x-forwarded-for": "192.0.2.10" },
    });

    expect(answer.status).toBe(200);
    expect(livePositions()).toEqual([
      [other, 1],
      [ids[2] ?? "", 2],
    ]);
  });
});

describe("a body at the edges of its size", () => {
  it("answers an order of 250 ids that names the target at its first place with 200 and renumbers 249", async () => {
    const ids = plantPlacedPresets(STAFF_PRESET_LIST_CEILING);

    const answer = await deletion(ids[0] ?? "", cookie, { expectedOrder: ids });

    expect(answer.status).toBe(200);
    expect(((await jsonOf(answer)) as { order: string[] }).order).toEqual(
      ids.slice(1),
    );
    expect(livePositions().map(([, position]) => position)).toEqual(
      Array.from(
        { length: STAFF_PRESET_LIST_CEILING - 1 },
        (_, index) => index + 1,
      ),
    );
  });

  it("answers a body of about 330 ids, which fits 8 KiB but is over 250, with 400 after one delete is spent", async () => {
    const ids = plantPlacedPresets(3);
    const tooMany = [...ids, ...Array.from({ length: 330 }, () => aDesignId())];

    const answer = await deletion(ids[0] ?? "", cookie, {
      expectedOrder: tooMany,
    });

    expect(answer.status).toBe(400);
    expect(limiterLedger.counted).toEqual(COUNTED);
    expect(presetWorld.calls).toEqual([]);
    expectNothingDeleted(ids);
  });

  it("answers a body of 10000 ids (about 240 KB) with 413, counting nothing and asking nothing", async () => {
    const ids = plantPlacedPresets(1);
    const huge = Array.from({ length: 10000 }, () => aDesignId());

    const answer = await deletion(ids[0] ?? "", cookie, {
      expectedOrder: [...ids, ...huge],
    });

    expect(answer.status).toBe(413);
    expect(limiterLedger.counted).toEqual([]);
    expect(presetWorld.calls).toEqual([]);
  });

  it("answers an order nested 4000 deep, which fits 8 KiB, with 400 and no failure of the route", async () => {
    const ids = plantPlacedPresets(1);
    const depth = 4000;
    const text = `{"expectedOrder":${"[".repeat(depth)}${"]".repeat(depth)}}`;
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(8192);

    const answer = await rawDeletion(ids[0] ?? "", text);

    expect(answer.status).toBe(400);
    expect(await jsonOf(answer)).toEqual({ status: "invalid-request" });
    expectNothingDeleted(ids);
  });

  it("answers a body that is a JSON text but no object (a number, null, a string, a list) with 400", async () => {
    const ids = plantPlacedPresets(1);

    const statuses = [];
    for (const text of ["3", "null", '"x"', "[]", "true"]) {
      statuses.push((await rawDeletion(ids[0] ?? "", text)).status);
    }

    expect(statuses).toEqual([400, 400, 400, 400, 400]);
    expectNothingDeleted(ids);
  });
});

describe("deletes beside other writes, at the same moment", () => {
  async function inBothOrders<Outcome>(
    race: (reversed: boolean) => Promise<Outcome>,
  ): Promise<readonly Outcome[]> {
    const outcomes: Outcome[] = [];
    for (const reversed of [false, true]) {
      freshAccountWorld();
      presetWorld = freshStaffPresetWorld();
      cookie = (await signedInAs({ role: "administrator" })).session.cookie;
      outcomes.push(await race(reversed));
    }
    return outcomes;
  }

  function atOnce(
    reversed: boolean,
    first: () => Promise<Response>,
    second: () => Promise<Response>,
  ): Promise<readonly number[]> {
    const started = reversed ? [second(), first()] : [first(), second()];
    return Promise.all(started).then((answers) =>
      reversed
        ? [answers[1]?.status ?? 0, answers[0]?.status ?? 0]
        : answers.map(({ status }) => status),
    );
  }

  function expectOneDeletionAndContiguousPositions(): void {
    expect(
      auditActions().filter((action) => action === "preset-deleted"),
    ).toHaveLength(1);
    const positions = livePositions().map(([, position]) => position);
    expect(positions).toEqual(positions.map((_, index) => index + 1));
  }

  it("serves exactly one of two deletes of different presets from one order; the other is 409 and nothing is lost twice", async () => {
    const outcomes = await inBothOrders(async (reversed) => {
      const [first, second, third] = plantPlacedPresets(3);
      const order = [first ?? "", second ?? "", third ?? ""];
      const statuses = await atOnce(
        reversed,
        () => deletion(second ?? "", cookie, { expectedOrder: order }),
        () => deletion(third ?? "", cookie, { expectedOrder: order }),
      );
      expectOneDeletionAndContiguousPositions();
      expect(livePositions()).toHaveLength(2);
      return statuses;
    });

    for (const statuses of outcomes)
      expect([...statuses].sort()).toEqual([200, 409]);
  });

  it("serves exactly one of two deletes of one preset; the other is 404, with one audit row", async () => {
    const outcomes = await inBothOrders(async (reversed) => {
      const order = plantPlacedPresets(3);
      const target = order[1] ?? "";
      const statuses = await atOnce(
        reversed,
        () => deletion(target, cookie, { expectedOrder: order }),
        () => deletion(target, cookie, { expectedOrder: order }),
      );
      expectOneDeletionAndContiguousPositions();
      return statuses;
    });

    for (const statuses of outcomes)
      expect([...statuses].sort()).toEqual([200, 404]);
  });

  it("serves exactly one of ten deletes of one preset, and answers the nine 404", async () => {
    const order = plantPlacedPresets(3);
    const target = order[1] ?? "";

    const answers = await Promise.all(
      Array.from({ length: 10 }, () =>
        deletion(target, cookie, { expectedOrder: order }),
      ),
    );

    expect(answers.map(({ status }) => status).sort()).toEqual([
      200, 404, 404, 404, 404, 404, 404, 404, 404, 404,
    ]);
    expectOneDeletionAndContiguousPositions();
  });

  it("serves exactly one of a delete and a move made from the same order, the other being 409", async () => {
    const outcomes = await inBothOrders(async (reversed) => {
      const order = plantPlacedPresets(3);
      const statuses = await atOnce(
        reversed,
        () => deletion(order[0] ?? "", cookie, { expectedOrder: order }),
        () =>
          MOVE_WRITE_ROUTE.ask(order[2] ?? "", {
            cookie,
            json: { toPosition: 1, expectedOrder: order },
          }),
      );
      expect(auditActions()).toHaveLength(1);
      const positions = livePositions().map(([, position]) => position);
      expect(positions).toEqual(positions.map((_, index) => index + 1));
      return statuses;
    });

    for (const statuses of outcomes)
      expect([...statuses].sort()).toEqual([200, 409]);
  });

  it("leaves a preset absent for good when a hide and a delete of it race: a hide that landed has its row before the delete's, one that came after is 404", async () => {
    const outcomes = await inBothOrders(async (reversed) => {
      const order = plantPlacedPresets(2);
      const target = order[0] ?? "";
      const statuses = await atOnce(
        reversed,
        () => deletion(target, cookie, { expectedOrder: order }),
        () =>
          VISIBILITY_WRITE_ROUTE.ask(target, {
            cookie,
            json: { status: "hidden" },
          }),
      );
      expect(presetWorld.fake.heldPresets().map(({ id }) => id)).toEqual([
        order[1],
      ]);
      expect(
        auditActions().filter((action) => action === "preset-deleted"),
      ).toHaveLength(1);
      const hideLanded = auditActions().includes("preset-hidden");
      if (hideLanded) {
        expect(auditActions()).toEqual(["preset-hidden", "preset-deleted"]);
      }
      return [statuses[0], statuses[1], hideLanded] as const;
    });

    for (const [deleteStatus, hideStatus, hideLanded] of outcomes) {
      expect(deleteStatus).toBe(200);
      expect(hideStatus).toBe(hideLanded ? 200 : 404);
    }
  });

  it("serves a delete and the hide of another preset together: a hide does not change the order a delete was made against", async () => {
    const order = plantPlacedPresets(3);

    const statuses = await Promise.all([
      deletion(order[0] ?? "", cookie, { expectedOrder: order }),
      VISIBILITY_WRITE_ROUTE.ask(order[2] ?? "", {
        cookie,
        json: { status: "hidden" },
      }),
    ]);

    expect(statuses.map(({ status }) => status)).toEqual([200, 200]);
    expect(livePositions().map(([id]) => id)).toEqual([order[1], order[2]]);
  });

  it("never serves more than the figure to one account's concurrent deletes: 20 at once are 10 served and 10 answered 429", async () => {
    const statuses = (
      await Promise.all(
        Array.from({ length: FIGURE + 10 }, () => {
          const absent = aDesignId();
          return deletion(absent, cookie, { expectedOrder: [absent] });
        }),
      )
    ).map(({ status }) => status);

    expect(statuses.filter((status) => status === 404)).toHaveLength(FIGURE);
    expect(statuses.filter((status) => status === 429)).toHaveLength(10);
  });
});
