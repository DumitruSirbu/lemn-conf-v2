import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STAFF_PRESET_LIST_CEILING } from "@lemnaria/persistence";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  aDesignId,
  captureConsole,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
  wireOf,
} from "../../../support/account-world";
import {
  freshStaffPresetWorld,
  plantStaffPreset,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
import {
  MOVE_WRITE_ROUTE,
  VISIBILITY_WRITE_ROUTE,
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

// The two write bodies, swept, and what they do to the library (M13 P-2, P-3; ADR 0186 decision 6).

let presetWorld: StaffPresetWorld;
let cookie = "";

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(Date.UTC(2026, 10, 16, 10, 30, 0)));
  freshAccountWorld();
  presetWorld = freshStaffPresetWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  cookie = (await signedInAs({ role: "administrator" })).session.cookie;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function setVisibilityText(id: string, text: string) {
  return VISIBILITY_WRITE_ROUTE.ask(id, { cookie, json: text });
}

function moveText(id: string, text: string) {
  return MOVE_WRITE_ROUTE.ask(id, { cookie, json: text });
}

function move(id: string, toPosition: number, expectedOrder: string[]) {
  return MOVE_WRITE_ROUTE.ask(id, {
    cookie,
    json: { toPosition, expectedOrder },
  });
}

function plantPlaced(count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => plantStaffPreset({ sortPosition: index + 1 }).id,
  );
}

async function liveOrder(): Promise<string[]> {
  const listing = await presetWorld.fake.listLive();
  if (listing.kind !== "listed") throw new Error("the fake listed too many");
  return listing.presets.map(({ id }) => id);
}

function resetCounts(): void {
  limiterLedger.counted.length = 0;
  presetWorld.calls.length = 0;
}

function objectTextOf(
  entries: readonly (readonly [string, unknown])[],
): string {
  return `{${entries
    .map(([key, value]) => `${JSON.stringify(key)}:${JSON.stringify(value)}`)
    .join(",")}}`;
}

const MEMBER_NAMES = fc.oneof(
  fc.constantFrom(
    "status",
    "Status",
    "status ",
    "__proto__",
    "constructor",
    "prototype",
    "toString",
    "hasOwnProperty",
    "expectedOrder",
    "toPosition",
    "id",
  ),
  fc.string({ maxLength: 8 }),
);

const MEMBER_VALUES = fc.oneof(
  fc.constantFrom(
    "hidden",
    "published",
    "Hidden",
    "PUBLISHED",
    " hidden",
    "hidden\u0000",
    "deleted",
    "",
  ),
  fc.jsonValue({ maxDepth: 2 }),
);

describe("the visibility body, swept over arbitrary JSON objects", () => {
  it("is a 200 exactly when the body's only member is a status of `published` or `hidden`: anything else is a 400 that counts no bucket, asks no store and changes nothing", async () => {
    const preset = plantStaffPreset();
    resetCounts();

    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(MEMBER_NAMES, MEMBER_VALUES), { maxLength: 4 }),
        async (entries) => {
          const text = objectTextOf(entries);
          const parsed = JSON.parse(text) as Record<string, unknown>;
          const isListed =
            parsed.status === "published" || parsed.status === "hidden";
          const isOnlyStatus = Object.keys(parsed).every(
            (name) => name === "status",
          );
          const isAccepted =
            isListed && isOnlyStatus && Object.hasOwn(parsed, "status");

          const answer = await setVisibilityText(preset.id, text);

          const held = presetWorld.fake
            .heldPresets()
            .find(({ id }) => id === preset.id);
          const sideEffects = {
            counted: limiterLedger.counted.length,
            asked: presetWorld.calls.length,
          };
          resetCounts();
          if (isAccepted) {
            const body = await jsonOf(answer);
            return (
              answer.status === 200 &&
              JSON.stringify(body) ===
                JSON.stringify({ id: preset.id, status: parsed.status }) &&
              held?.status === parsed.status &&
              sideEffects.counted === 1 &&
              sideEffects.asked === 1
            );
          }
          return (
            answer.status === 400 &&
            JSON.stringify(await jsonOf(answer)) ===
              JSON.stringify({ status: "invalid-request" }) &&
            sideEffects.counted === 0 &&
            sideEffects.asked === 0
          );
        },
      ),
      { numRuns: 300 },
    );
    expect(({} as Record<string, unknown>).status).toBeUndefined();
  });

  it.each([
    [
      "an own __proto__ member carrying a status",
      '{"__proto__":{"status":"hidden"}}',
    ],
    [
      "a status beside an own __proto__ member",
      '{"status":"hidden","__proto__":{}}',
    ],
    ["a constructor member", '{"status":"hidden","constructor":{}}'],
    ["a prototype member", '{"prototype":{"status":"hidden"}}'],
    ["a toString member", '{"toString":"hidden"}'],
  ])(
    "answers %s with 400, writing nothing and polluting no prototype",
    async (_title, text) => {
      const preset = plantStaffPreset();
      resetCounts();

      const answer = await setVisibilityText(preset.id, text);

      expect(answer.status).toBe(400);
      expect(presetWorld.calls).toEqual([]);
      expect(({} as Record<string, unknown>).status).toBeUndefined();
      expect(Object.prototype).not.toHaveProperty("status");
    },
  );

  it("takes the last of two `status` members, as JSON does, and answers the status it wrote", async () => {
    const preset = plantStaffPreset();

    const hiddenLast = await setVisibilityText(
      preset.id,
      '{"status":"published","status":"hidden"}',
    );
    const publishedLast = await setVisibilityText(
      preset.id,
      '{"status":"hidden","status":"published"}',
    );

    expect(await jsonOf(hiddenLast)).toEqual({
      id: preset.id,
      status: "hidden",
    });
    expect(await jsonOf(publishedLast)).toEqual({
      id: preset.id,
      status: "published",
    });
  });

  it("refuses a nested status, a status in an array and a status that is a number or null", async () => {
    const preset = plantStaffPreset();

    const answers = await Promise.all(
      [
        '{"status":{"value":"hidden"}}',
        '{"status":["hidden"]}',
        '{"status":0}',
        '{"status":null}',
        '[{"status":"hidden"}]',
        "null",
        "true",
        "12",
        '"hidden"',
      ].map((text) => setVisibilityText(preset.id, text)),
    );

    expect(answers.map(({ status }) => status)).toEqual(Array(9).fill(400));
    expect(presetWorld.calls).toEqual([]);
  });

  it("answers the unknown id and the malformed id with one 404, byte for byte, apart from the bucket one of them spent", async () => {
    plantStaffPreset();

    const unknown = await VISIBILITY_WRITE_ROUTE.ask(aDesignId(), {
      cookie,
      json: { status: "hidden" },
    });
    const malformed = await VISIBILITY_WRITE_ROUTE.ask("not-an-id", {
      cookie,
      json: { status: "hidden" },
    });

    expect(await wireOf(unknown)).toBe(await wireOf(malformed));
    expect(unknown.status).toBe(404);
  });
});

describe("the move's target, swept over numbers", () => {
  const TARGET_LITERALS = fc.oneof(
    fc.integer({ min: -4, max: 9 }).map(String),
    fc
      .double({ noNaN: true, noDefaultInfinity: true })
      .map((value) => JSON.stringify(value)),
    fc.constantFrom(
      "1e400",
      "-1e400",
      "1e21",
      "9007199254740993",
      "9007199254740991",
      "-0",
      "0.0",
      "1.0",
      "2.0",
      "1e0",
      "2E0",
      "0.2e1",
      "1.0000000000000001",
      "2.9999999999999999",
    ),
  );

  it("moves to a target exactly when it is an integer from 1 to the order's length, and answers the model's order; any other target is a 400 that writes nothing", async () => {
    const order = plantPlaced(4);
    const [movedId] = order;
    resetCounts();
    let previous = [...order];

    await fc.assert(
      fc.asyncProperty(
        TARGET_LITERALS,
        fc.integer({ min: 0, max: 3 }),
        async (literal, movedIndex) => {
          const id = previous[movedIndex] ?? movedId ?? "";
          const target = Number(literal);
          const isInOrder =
            Number.isInteger(target) &&
            target >= 1 &&
            target <= previous.length;
          const others = previous.filter((other) => other !== id);
          const modelOrder = isInOrder
            ? [...others.slice(0, target - 1), id, ...others.slice(target - 1)]
            : previous;
          const auditsBefore = presetWorld.fake.heldAuditEvents().length;
          const text = `{"toPosition":${literal},"expectedOrder":${JSON.stringify(previous)}}`;

          const answer = await moveText(id, text);

          const audits =
            presetWorld.fake.heldAuditEvents().length - auditsBefore;
          const isNoOp = isInOrder && modelOrder.join() === previous.join();
          const live = await liveOrder();
          const isCorrect = isInOrder
            ? answer.status === 200 &&
              JSON.stringify(await jsonOf(answer)) ===
                JSON.stringify({ order: modelOrder }) &&
              audits === (isNoOp ? 0 : 1)
            : answer.status === 400 && audits === 0;
          const sawModel = live.join() === modelOrder.join();
          previous = modelOrder;
          resetCounts();
          return isCorrect && sawModel;
        },
      ),
      { numRuns: 250 },
    );
  });

  it("writes the audit row of a move with the `#n` it left and the `#n` it reached", async () => {
    const order = plantPlaced(5);
    const mover = order[1] ?? "";

    await move(mover, 4, order);

    expect(presetWorld.fake.heldAuditEvents()).toMatchObject([
      {
        entry: {
          action: "preset-moved",
          detail: { presetId: mover, from: 2, to: 4 },
        },
      },
    ]);
  });

  it.each([
    ["a text target", '"1"'],
    ["a null target", "null"],
    ["a true target", "true"],
    ["a list target", "[1]"],
    ["an object target", '{"value":1}'],
  ])("answers %s with 400 and counts no bucket", async (_title, literal) => {
    const order = plantPlaced(3);
    resetCounts();

    const answer = await moveText(
      order[0] ?? "",
      `{"toPosition":${literal},"expectedOrder":${JSON.stringify(order)}}`,
    );

    expect(answer.status).toBe(400);
    expect(limiterLedger.counted).toEqual([]);
    expect(presetWorld.calls).toEqual([]);
  });
});

describe("the move's expectedOrder, against the live order", () => {
  it("is a 409 for every order a person could have seen that is not the live one, and writes nothing; the live order is a 200 and every other id-set is not", async () => {
    const live = plantPlaced(5);
    const mover = live[2] ?? "";
    resetCounts();

    await fc.assert(
      fc.asyncProperty(
        fc.shuffledSubarray(live, { minLength: 0, maxLength: 5 }),
        async (seen) => {
          const rowsBefore = presetWorld.fake.heldPresets();
          const auditsBefore = presetWorld.fake.heldAuditEvents().length;

          const answer = await move(mover, 1, seen);

          const isLive = seen.join() === live.join();
          const holdsMover = seen.includes(mover);
          const expectedStatus = isLive ? 200 : holdsMover ? 409 : 400;
          const wroteNothing =
            presetWorld.fake.heldAuditEvents().length === auditsBefore &&
            JSON.stringify(presetWorld.fake.heldPresets()) ===
              JSON.stringify(rowsBefore);
          const bodyIsRight =
            expectedStatus !== 409 ||
            JSON.stringify(await jsonOf(answer)) ===
              JSON.stringify({ status: "order-changed" });
          if (isLive) {
            // Put it back, so the next order is judged against the same library.
            await move(mover, 3, [mover, ...live.filter((id) => id !== mover)]);
          }
          resetCounts();
          return (
            answer.status === expectedStatus &&
            (isLive || wroteNothing) &&
            bodyIsRight
          );
        },
      ),
      { numRuns: 120 },
    );
  });

  it("answers 409 with exactly the order-changed body and leaves every row and the audit untouched", async () => {
    const live = plantPlaced(3);
    const before = presetWorld.fake.heldPresets();
    const reordered = [live[1] ?? "", live[0] ?? "", live[2] ?? ""];

    const answer = await move(live[2] ?? "", 1, reordered);

    expect(answer.status).toBe(409);
    expect(await jsonOf(answer)).toEqual({ status: "order-changed" });
    expect(Object.keys((await jsonOf(answer)) as object)).toEqual(["status"]);
    expect(presetWorld.fake.heldPresets()).toEqual(before);
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  });

  it("counts a hidden preset in the order: an expectedOrder that leaves it out is a 409, and one that holds it moves", async () => {
    const [first, second] = plantPlaced(2);
    const hidden = plantStaffPreset({ status: "hidden", sortPosition: 3 }).id;
    const published = [first ?? "", second ?? ""];

    const without = await move(second ?? "", 1, published);
    const withIt = await move(second ?? "", 1, [...published, hidden]);

    expect(without.status).toBe(409);
    expect(withIt.status).toBe(200);
    expect(await jsonOf(withIt)).toEqual({ order: [second, first, hidden] });
  });

  it("moves a hidden preset like any other and leaves its status hidden", async () => {
    const [first] = plantPlaced(1);
    const hidden = plantStaffPreset({ status: "hidden", sortPosition: 2 }).id;

    const answer = await move(hidden, 1, [first ?? "", hidden]);

    expect(answer.status).toBe(200);
    expect(await liveOrder()).toEqual([hidden, first]);
    expect(
      presetWorld.fake.heldPresets().find(({ id }) => id === hidden)?.status,
    ).toBe("hidden");
  });

  it("answers an order that names a well-formed id no live preset has with 409, not 400", async () => {
    const live = plantPlaced(2);

    const answer = await move(live[0] ?? "", 1, [...live, aDesignId()]);

    expect(answer.status).toBe(409);
  });

  it("answers an unknown preset named in an order of live presets with 400, and one named in an order that has it with 409", async () => {
    const live = plantPlaced(2);
    const stranger = aDesignId();

    const absent = await move(stranger, 1, live);
    const present = await move(stranger, 1, [...live, stranger]);

    expect([absent.status, present.status]).toEqual([400, 409]);
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  });

  it("answers an empty order with 400 whether the library is empty or not", async () => {
    const empty = await move(aDesignId(), 1, []);
    const live = plantPlaced(2);
    const nonEmpty = await move(live[0] ?? "", 1, []);

    expect([empty.status, nonEmpty.status]).toEqual([400, 400]);
  });

  it("answers a one-preset library's only move, to #1, as that order with no audit row", async () => {
    const [only] = plantPlaced(1);

    const answer = await move(only ?? "", 1, [only ?? ""]);

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({ order: [only] });
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  });

  it("refuses an id of another letter case: ids are case-sensitive, so it names no live preset", async () => {
    const upper = plantStaffPreset({
      id: "ABCDEFGHIJKLMNOPQRSTU",
      sortPosition: 1,
    }).id;
    const other = plantStaffPreset({
      id: "VWXYZabcdefghijklmnop",
      sortPosition: 2,
    }).id;

    const answer = await move(upper, 1, [upper.toLowerCase(), other]);

    expect(answer.status).toBe(400);
  });

  it("refuses a duplicate of the moved id, a trailing-newline id and a look-alike Unicode id as not well formed, writing nothing", async () => {
    const live = plantPlaced(2);
    const mover = live[0] ?? "";
    const orders = [
      [mover, mover],
      [`${mover}\n`, live[1] ?? ""],
      [mover.replace(/^./, String.fromCodePoint(0xff21)), live[1] ?? ""],
      [` ${mover}`, live[1] ?? ""],
      [mover, (live[1] ?? "") + String.fromCodePoint(0x200b)],
    ];

    const answers = await Promise.all(
      orders.map((seen) => move(mover, 1, seen)),
    );

    expect(answers.map(({ status }) => status)).toEqual([
      400, 400, 400, 400, 400,
    ]);
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  });
});

describe("the move's expectedOrder at the library's ceiling", () => {
  it("answers an order of 251 well-formed ids with 400 and an order of 250 with a move, to the same body shape", async () => {
    const ids = Array.from(
      { length: STAFF_PRESET_LIST_CEILING },
      (_, index) => plantStaffPreset({ sortPosition: index + 1 }).id,
    );
    const last = ids.at(-1) ?? "";
    const tooLong = [...ids, aDesignId()];

    const refused = await move(last, 1, tooLong);
    const served = await move(last, 1, ids);

    expect([refused.status, served.status]).toEqual([400, 200]);
    expect(await jsonOf(refused)).toEqual({ status: "invalid-request" });
    expect(presetWorld.fake.heldAuditEvents()).toHaveLength(1);
  });

  it("pins, as an observation for the reviewer, that a 251-id order and an out-of-range target cost the move bucket while a non-number target does not", async () => {
    const live = plantPlaced(2);
    const tooLong = [
      ...live,
      ...Array.from({ length: 249 }, () => aDesignId()),
    ];
    resetCounts();

    await move(live[0] ?? "", 1, tooLong);
    const tooLongCounted = [...limiterLedger.counted];
    resetCounts();
    await move(live[0] ?? "", 99, live);
    const outOfRangeCounted = [...limiterLedger.counted];
    resetCounts();
    await moveText(
      live[0] ?? "",
      `{"toPosition":"1","expectedOrder":${JSON.stringify(live)}}`,
    );
    const nonNumberCounted = [...limiterLedger.counted];

    expect(tooLongCounted).toHaveLength(1);
    expect(outOfRangeCounted).toHaveLength(1);
    expect(nonNumberCounted).toEqual([]);
  });

  it("holds a body of 250 maximum-length ids under the 8 KiB bound, so the longest honest order is never a 413", () => {
    const body = JSON.stringify({
      toPosition: 1,
      expectedOrder: Array.from({ length: STAFF_PRESET_LIST_CEILING }, () =>
        aDesignId(),
      ),
    });

    expect(new TextEncoder().encode(body).length).toBeLessThanOrEqual(8 * 1024);
  });
});

describe("concurrent writes", () => {
  it("lets exactly one of five simultaneous moves from the same order win, the other four being 409, with one audit row", async () => {
    const live = plantPlaced(5);

    const answers = await Promise.all(
      live.map((id, index) => move(id, index === 0 ? 5 : 1, live)),
    );

    const statuses = answers.map(({ status }) => status).sort();
    expect(statuses).toEqual([200, 409, 409, 409, 409]);
    expect(presetWorld.fake.heldAuditEvents()).toHaveLength(1);
    const positions = presetWorld.fake
      .heldPresets()
      .map(({ sortPosition }) => sortPosition)
      .sort();
    expect(positions).toEqual([1, 2, 3, 4, 5]);
  });

  it("answers two simultaneous hides of one preset with two 200s and writes one audit row", async () => {
    const preset = plantStaffPreset();

    const answers = await Promise.all([
      VISIBILITY_WRITE_ROUTE.ask(preset.id, {
        cookie,
        json: { status: "hidden" },
      }),
      VISIBILITY_WRITE_ROUTE.ask(preset.id, {
        cookie,
        json: { status: "hidden" },
      }),
    ]);

    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect(presetWorld.fake.heldAuditEvents()).toHaveLength(1);
  });

  it("ends a simultaneous hide and show in the state of the audit row written last", async () => {
    const preset = plantStaffPreset();

    await Promise.all([
      VISIBILITY_WRITE_ROUTE.ask(preset.id, {
        cookie,
        json: { status: "hidden" },
      }),
      VISIBILITY_WRITE_ROUTE.ask(preset.id, {
        cookie,
        json: { status: "published" },
      }),
    ]);

    const audits = presetWorld.fake.heldAuditEvents();
    const last = audits.at(-1)?.entry.action;
    const held = presetWorld.fake.heldPresets()[0]?.status;
    expect(audits.length).toBeLessThanOrEqual(2);
    expect(held).toBe(last === "preset-hidden" ? "hidden" : "published");
  });
});
