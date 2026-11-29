import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_MOVE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_UPDATE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_VISIBILITY_BY_ACCOUNT_POLICY,
  STAFF_PRESET_WORKING_COPY_BY_ACCOUNT_POLICY,
  STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY,
  STAFF_PRESET_DELETE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_DELETE_PER_ACCOUNT_HOUR_FIGURE,
} from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  aDesignId,
  captureConsole,
  expectAWaitWithinTheWindowOf,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
  seedSession,
  wireOf,
} from "../../../support/account-world";
import {
  freshStaffPresetWorld,
  plantStaffPreset,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
import {
  DELETE_WRITE_ROUTE,
  MAX_WRITE_BODY_BYTES,
  MOVE_WRITE_ROUTE,
  VISIBILITY_WRITE_ROUTE,
  chunksOf,
  expectNothingReached,
  paddedJsonOfLength,
  pulledStreamOf,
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

// What a refusal before admission costs, whose buckets a delete spends, and what the refusals show. The delete counts
// its buckets before it judges its body, which the W2b tables for the other writes do not assume.

const POLICY = STAFF_PRESET_DELETE_BY_ACCOUNT_POLICY.name;
const FIGURE = STAFF_PRESET_DELETE_PER_ACCOUNT_HOUR_FIGURE;
const COUNTED = DELETE_WRITE_ROUTE.countedPolicyNames;
const NO_STORE = "private, no-store";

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

/** A delete the store answers 404: a well-formed id no live preset has, so it spends one delete and plants no row. */
function deleteOfAnAbsentPreset(cookie: string): Promise<Response> {
  const absent = aDesignId();
  return DELETE_WRITE_ROUTE.ask(absent, {
    cookie,
    json: { expectedOrder: [absent] },
  });
}

async function deleteOfAbsentPresets(
  cookie: string,
  times: number,
): Promise<number[]> {
  const statuses: number[] = [];
  for (let attempt = 0; attempt < times; attempt += 1) {
    statuses.push((await deleteOfAnAbsentPreset(cookie)).status);
  }
  return statuses;
}

describe("a refusal before admission spends none of the delete bucket", () => {
  async function refusalsBeforeAdmission(
    presetId: string,
    adminCookie: string,
  ): Promise<readonly (() => Promise<Response>)[]> {
    const operator = await signedInAs({ role: "operator" }, "op@example.test");
    const client = await signedInAs({ role: "client" }, "client@example.test");
    const unconfirmed = await signedInAs(
      { role: "administrator", isVerified: false },
      "unconfirmed@example.test",
    );
    const valid = { expectedOrder: [presetId] };
    const oversize = paddedJsonOfLength(valid, MAX_WRITE_BODY_BYTES + 1);
    const streamedPast = () => {
      const oneKiB = new TextEncoder().encode(" ".repeat(1024));
      return pulledStreamOf(
        Array.from({ length: 5000 }, () => oneKiB),
        () => undefined,
      );
    };
    return [
      () => DELETE_WRITE_ROUTE.ask(presetId, { json: valid }),
      () => DELETE_WRITE_ROUTE.ask(presetId, { cookie: "x", json: valid }),
      () =>
        DELETE_WRITE_ROUTE.ask(presetId, {
          cookie: operator.session.cookie,
          json: valid,
        }),
      () =>
        DELETE_WRITE_ROUTE.ask(presetId, {
          cookie: client.session.cookie,
          json: valid,
        }),
      () =>
        DELETE_WRITE_ROUTE.ask(presetId, {
          cookie: unconfirmed.session.cookie,
          json: valid,
        }),
      () =>
        DELETE_WRITE_ROUTE.ask("not-an-id", {
          cookie: adminCookie,
          json: valid,
        }),
      () =>
        DELETE_WRITE_ROUTE.ask(presetId, {
          cookie: adminCookie,
          json: valid,
          secFetchSite: "cross-site",
        }),
      () =>
        DELETE_WRITE_ROUTE.ask(presetId, {
          cookie: adminCookie,
          json: JSON.stringify(valid),
          contentType: "text/plain",
        }),
      () =>
        DELETE_WRITE_ROUTE.ask(presetId, {
          cookie: adminCookie,
          json: oversize,
        }),
      () =>
        DELETE_WRITE_ROUTE.askRaw(presetId, {
          cookie: adminCookie,
          contentType: "application/json",
          body: streamedPast(),
        }),
    ];
  }

  it("leaves the whole figure after a figure's worth of each, then serves 10 deletes and answers the 11th with 429", async () => {
    const adminCookie = await administratorCookie();
    const present = plantStaffPreset({ sortPosition: 1 }).id;
    const refusals = await refusalsBeforeAdmission(present, adminCookie);

    for (let attempt = 0; attempt <= FIGURE; attempt += 1) {
      for (const refuse of refusals) await refuse();
    }
    expect(limiterLedger.counted).toEqual([]);
    expect(presetWorld.calls).toEqual([]);
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);

    const served = await deleteOfAbsentPresets(adminCookie, FIGURE);
    const refused = await deleteOfAnAbsentPreset(adminCookie);

    expect(served.every((status) => status === 404)).toBe(true);
    expect(refused.status).toBe(429);
    expect(presetWorld.fake.heldPresets().map(({ id }) => id)).toEqual([
      present,
    ]);
  });

  it("answers every one of them each with its own status and no store call", async () => {
    const adminCookie = await administratorCookie();
    const present = plantStaffPreset({ sortPosition: 1 }).id;
    const refusals = await refusalsBeforeAdmission(present, adminCookie);

    const statuses: number[] = [];
    for (const refuse of refusals) statuses.push((await refuse()).status);

    expect(statuses).toEqual([
      401, 401, 403, 403, 403, 404, 403, 415, 413, 413,
    ]);
    expect(presetWorld.calls).toEqual([]);
  });
});

describe("a body the route refuses after the bucket", () => {
  it("costs one delete for an empty body and one for bytes that are not UTF-8 (the reader replaces them, so the route sees text that is not JSON); both answer the same 400", async () => {
    const cookie = await administratorCookie();

    const notUtf8 = await DELETE_WRITE_ROUTE.askRaw(aDesignId(), {
      cookie,
      contentType: "application/json",
      body: Uint8Array.from([0xff]),
    });
    const afterNotUtf8 = [...limiterLedger.counted];
    const empty = await DELETE_WRITE_ROUTE.askRaw(aDesignId(), {
      cookie,
      contentType: "application/json",
      body: "",
    });
    const afterEmpty = [...limiterLedger.counted];

    expect([notUtf8.status, empty.status]).toEqual([400, 400]);
    expect(await wireOf(notUtf8)).toBe(await wireOf(empty));
    expect(afterNotUtf8).toEqual(COUNTED);
    expect(afterEmpty).toEqual([...COUNTED, ...COUNTED]);
    expect(presetWorld.calls).toEqual([]);
  });

  it("spends one delete per refused body and no more: ten of them leave an 11th that is 429", async () => {
    const cookie = await administratorCookie();
    const target = plantStaffPreset({ sortPosition: 1 }).id;

    const refused: number[] = [];
    for (let attempt = 0; attempt < FIGURE; attempt += 1) {
      refused.push(
        (
          await DELETE_WRITE_ROUTE.ask(target, {
            cookie,
            json: { nonsense: 1 },
          })
        ).status,
      );
    }
    const eleventh = await DELETE_WRITE_ROUTE.ask(target, {
      cookie,
      json: { expectedOrder: [target] },
    });

    expect(refused.every((status) => status === 400)).toBe(true);
    expect(eleventh.status).toBe(429);
    expect(presetWorld.fake.heldPresets()).toHaveLength(1);
    expect(presetWorld.calls).toEqual([]);
  });
});

describe("whose bucket a delete spends", () => {
  it("is one account's, over two sessions: 5 on each leaves both at 429, and another account's first delete is served", async () => {
    const first = await signedInAs({ role: "administrator" }, "a@example.test");
    const secondSession = await seedSession(first.account);
    const other = await signedInAs({ role: "administrator" }, "b@example.test");

    const byFirst = await deleteOfAbsentPresets(
      first.session.cookie,
      FIGURE / 2,
    );
    const bySecond = await deleteOfAbsentPresets(
      secondSession.cookie,
      FIGURE / 2,
    );
    const afterFirst = await deleteOfAnAbsentPreset(first.session.cookie);
    const afterSecond = await deleteOfAnAbsentPreset(secondSession.cookie);
    const byOther = await deleteOfAnAbsentPreset(other.session.cookie);

    expect([...byFirst, ...bySecond].every((status) => status === 404)).toBe(
      true,
    );
    expect([afterFirst.status, afterSecond.status]).toEqual([429, 429]);
    expect(byOther.status).toBe(404);
  });

  it("is not the address's: the same address serves a second account while the first is spent", async () => {
    const spender = await signedInAs(
      { role: "administrator" },
      "a@example.test",
    );
    const other = await signedInAs({ role: "administrator" }, "b@example.test");
    await deleteOfAbsentPresets(spender.session.cookie, FIGURE);

    const refused = await deleteOfAnAbsentPreset(spender.session.cookie);
    const served = await deleteOfAnAbsentPreset(other.session.cookie);

    expect([refused.status, served.status]).toEqual([429, 404]);
  });

  it("counts its two policies once per admitted request, the day's first", async () => {
    const cookie = await administratorCookie();

    await deleteOfAnAbsentPreset(cookie);

    expect(limiterLedger.counted).toEqual(COUNTED);
  });

  it.each([
    ["the list's", STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY.name],
    ["the image's", STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY.name],
    ["the visibility's", STAFF_PRESET_VISIBILITY_BY_ACCOUNT_POLICY.name],
    ["the move's", STAFF_PRESET_MOVE_BY_ACCOUNT_POLICY.name],
    ["the update's", STAFF_PRESET_UPDATE_BY_ACCOUNT_POLICY.name],
    ["the working copy's", STAFF_PRESET_WORKING_COPY_BY_ACCOUNT_POLICY.name],
  ])(
    "is served while %s bucket is spent, and counts its own policy alone",
    async (_title, spent) => {
      const cookie = await administratorCookie();
      const only = plantStaffPreset({ sortPosition: 1 }).id;
      limiterLedger.refusing.set(spent, 1);

      const answer = await DELETE_WRITE_ROUTE.ask(only, {
        cookie,
        json: { expectedOrder: [only] },
      });

      expect(answer.status).toBe(200);
      expect(limiterLedger.counted).toEqual(COUNTED);
    },
  );

  it("spends nothing of the visibility and move buckets when it is spent itself, and they still serve", async () => {
    const cookie = await administratorCookie();
    const only = plantStaffPreset({ sortPosition: 1 }).id;
    limiterLedger.refusing.set(POLICY, 1);

    const refused = await DELETE_WRITE_ROUTE.ask(only, {
      cookie,
      json: { expectedOrder: [only] },
    });
    const hidden = await VISIBILITY_WRITE_ROUTE.ask(only, {
      cookie,
      json: { status: "hidden" },
    });
    const moved = await MOVE_WRITE_ROUTE.ask(only, {
      cookie,
      json: { toPosition: 1, expectedOrder: [only] },
    });

    expect([refused.status, hidden.status, moved.status]).toEqual([
      429, 200, 200,
    ]);
  });

  it("answers a spent bucket with 429, a wait inside the hour, no-store, no store call and no audit row, however the request is shaped", async () => {
    const cookie = await administratorCookie();
    const only = plantStaffPreset({ sortPosition: 1 }).id;
    limiterLedger.preload(POLICY, FIGURE);

    const answer = await DELETE_WRITE_ROUTE.ask(only, {
      cookie,
      json: { expectedOrder: [only] },
    });

    expect(answer.status).toBe(429);
    expectAWaitWithinTheWindowOf(answer, POLICY);
    expect(answer.headers.get("cache-control")).toBe(NO_STORE);
    expect(presetWorld.calls).toEqual([]);
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
    expect(presetWorld.fake.heldPresets()).toHaveLength(1);
  });
});

describe("the media type and the 8 KiB bound, which stand before the session and the bucket", () => {
  it.each([
    "application/merge-patch+json",
    "application/problem+json",
    "text/json",
    "application/jsonx",
    "application/json, text/plain",
    "text/plain; application/json",
    "multipart/form-data; boundary=application/json",
    "application/",
    "json",
  ])(
    "refuses %s with 415 and reaches no session, no bucket and no store",
    async (contentType) => {
      const cookie = await administratorCookie();
      const only = plantStaffPreset({ sortPosition: 1 }).id;
      const { calls } = (
        await import("../../../support/account-world")
      ).currentAccountWorld();
      calls.length = 0;

      const answer = await DELETE_WRITE_ROUTE.ask(only, {
        cookie,
        json: JSON.stringify({ expectedOrder: [only] }),
        contentType,
      });

      expect(answer.status).toBe(415);
      expectNothingReached();
    },
  );

  it.each([
    "application/json",
    "APPLICATION/JSON",
    "Application/Json; charset=utf-8",
    "  application/json  ",
    "application/json;",
  ])("accepts %s and deletes", async (contentType) => {
    const cookie = await administratorCookie();
    const only = plantStaffPreset({ sortPosition: 1 }).id;

    const answer = await DELETE_WRITE_ROUTE.ask(only, {
      cookie,
      json: JSON.stringify({ expectedOrder: [only] }),
      contentType,
    });

    expect(answer.status).toBe(200);
    expect(presetWorld.fake.heldPresets()).toEqual([]);
  });

  it("reads a body of exactly 8192 bytes, and one that arrives in 97-byte chunks, and deletes", async () => {
    const cookie = await administratorCookie();
    const first = plantStaffPreset({ sortPosition: 1 }).id;
    const second = plantStaffPreset({ sortPosition: 2 }).id;
    const padded = (order: readonly string[]) =>
      paddedJsonOfLength({ expectedOrder: order }, MAX_WRITE_BODY_BYTES);

    const whole = await DELETE_WRITE_ROUTE.ask(first, {
      cookie,
      json: padded([first, second]),
    });
    const chunked = await DELETE_WRITE_ROUTE.askRaw(second, {
      cookie,
      contentType: "application/json",
      body: pulledStreamOf(
        chunksOf(new TextEncoder().encode(padded([second])), 97),
        () => undefined,
      ),
    });

    expect([whole.status, chunked.status]).toEqual([200, 200]);
    expect(presetWorld.fake.heldPresets()).toEqual([]);
  });

  it("counts bytes, not characters: 8200 bytes of two-byte characters are 413 with nothing counted, and 8000 reach the body's judgement and cost one delete", async () => {
    const cookie = await administratorCookie();
    const only = plantStaffPreset({ sortPosition: 1 }).id;
    const withText = (count: number) =>
      JSON.stringify({ expectedOrder: [only], note: "é".repeat(count) });

    const over = await DELETE_WRITE_ROUTE.ask(only, {
      cookie,
      json: withText(4100),
    });
    const countedAfterOver = [...limiterLedger.counted];
    const under = await DELETE_WRITE_ROUTE.ask(only, {
      cookie,
      json: withText(4000),
    });

    expect([over.status, under.status]).toEqual([413, 400]);
    expect(countedAfterOver).toEqual([]);
    expect(limiterLedger.counted).toEqual(COUNTED);
    expect(presetWorld.calls).toEqual([]);
  });

  it("stops reading a body of no declared length soon after the bound", async () => {
    const cookie = await administratorCookie();
    const only = plantStaffPreset({ sortPosition: 1 }).id;
    const oneKiB = new TextEncoder().encode(" ".repeat(1024));
    let pulled = 0;

    const answer = await DELETE_WRITE_ROUTE.askRaw(only, {
      cookie,
      contentType: "application/json",
      body: pulledStreamOf(
        Array.from({ length: 5000 }, () => oneKiB),
        () => {
          pulled += 1;
        },
      ),
    });

    expect(answer.status).toBe(413);
    expect(pulled).toBeLessThan(MAX_WRITE_BODY_BYTES / 1024 + 5);
    expectNothingReached();
  });

  it.each([
    ["a lone continuation byte", [0x80]],
    ["an overlong lead byte", [0xc0, 0xaf]],
    ["a truncated three-byte sequence", [0xe2, 0x82]],
    ["a byte that is never UTF-8", [0xff, 0xfe]],
  ])(
    "answers a body of %s with 400, after counting one delete, and writes nothing",
    async (_title, bytes) => {
      const cookie = await administratorCookie();
      const only = plantStaffPreset({ sortPosition: 1 }).id;

      const answer = await DELETE_WRITE_ROUTE.askRaw(only, {
        cookie,
        contentType: "application/json",
        body: Uint8Array.from(bytes),
      });

      expect(answer.status).toBe(400);
      expect(limiterLedger.counted).toEqual(COUNTED);
      expect(presetWorld.calls).toEqual([]);
      expect(presetWorld.fake.heldPresets()).toHaveLength(1);
    },
  );

  it("does not let a byte that is not UTF-8 stand in for an id character: an order that names the target and one more id ending in such a byte is 400 from the route, before the store", async () => {
    const cookie = await administratorCookie();
    const only = plantStaffPreset({ sortPosition: 1 }).id;
    const encoder = new TextEncoder();
    const bytes = Uint8Array.from([
      ...encoder.encode(`{"expectedOrder":["${only}","${"A".repeat(20)}`),
      0xff,
      ...encoder.encode('"]}'),
    ]);

    const answer = await DELETE_WRITE_ROUTE.askRaw(only, {
      cookie,
      contentType: "application/json",
      body: bytes,
    });

    expect(answer.status).toBe(400);
    expect(presetWorld.calls).toEqual([]);
    expect(presetWorld.fake.heldPresets()).toHaveLength(1);
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  });
});

describe("what every refusal shows", () => {
  it("answers the malformed id and the id of no live preset with one 404, byte for byte, apart from the bucket the second spent", async () => {
    const cookie = await administratorCookie();
    const live = plantStaffPreset({ sortPosition: 1 }).id;
    const absent = aDesignId();

    const malformed = await DELETE_WRITE_ROUTE.ask("not-an-id", {
      cookie,
      json: { expectedOrder: [live] },
    });
    const unknown = await DELETE_WRITE_ROUTE.ask(absent, {
      cookie,
      json: { expectedOrder: [live, absent] },
    });

    expect(malformed.status).toBe(404);
    expect(await wireOf(malformed)).toBe(await wireOf(unknown));
  });

  it.each([
    ["401", "anonymous"],
    ["403 role", "operator"],
    ["403 origin", "cross-site"],
    ["404 malformed id", "malformed"],
    ["413", "oversize"],
    ["415", "text/plain"],
  ])(
    "answers %s with private, no-store and a JSON object",
    async (_title, kind) => {
      const adminCookie = await administratorCookie();
      const operator = await signedInAs(
        { role: "operator" },
        "op@example.test",
      );
      const only = plantStaffPreset({ sortPosition: 1 }).id;
      const valid = { expectedOrder: [only] };
      const asked: Record<string, () => Promise<Response>> = {
        anonymous: () => DELETE_WRITE_ROUTE.ask(only, { json: valid }),
        operator: () =>
          DELETE_WRITE_ROUTE.ask(only, {
            cookie: operator.session.cookie,
            json: valid,
          }),
        "cross-site": () =>
          DELETE_WRITE_ROUTE.ask(only, {
            cookie: adminCookie,
            json: valid,
            secFetchSite: "cross-site",
          }),
        malformed: () =>
          DELETE_WRITE_ROUTE.ask("not-an-id", {
            cookie: adminCookie,
            json: valid,
          }),
        oversize: () =>
          DELETE_WRITE_ROUTE.ask(only, {
            cookie: adminCookie,
            json: paddedJsonOfLength(valid, MAX_WRITE_BODY_BYTES + 1),
          }),
        "text/plain": () =>
          DELETE_WRITE_ROUTE.ask(only, {
            cookie: adminCookie,
            json: JSON.stringify(valid),
            contentType: "text/plain",
          }),
      };

      const answer = await (
        asked[kind] ?? (() => Promise.reject(new Error(kind)))
      )();

      expect(answer.headers.get("cache-control")).toBe(NO_STORE);
      expect(await jsonOf(answer)).toBeTypeOf("object");
    },
  );

  it("names no preset id, no driver text and no member of the request in a 200, a 404, a 409, a 400 and a 503, in the body, the headers or the log", async () => {
    const cookie = await administratorCookie();
    const log = captureConsole();
    const [first, second, third] = [
      plantStaffPreset({ sortPosition: 1 }).id,
      plantStaffPreset({ sortPosition: 2 }).id,
      plantStaffPreset({ sortPosition: 3 }).id,
    ];
    const absent = aDesignId();
    const stranger = aDesignId();

    const answers = [
      await DELETE_WRITE_ROUTE.ask(absent, {
        cookie,
        json: { expectedOrder: [first, second, third, absent] },
      }),
      await DELETE_WRITE_ROUTE.ask(first, {
        cookie,
        json: { expectedOrder: [first, second, stranger] },
      }),
      await DELETE_WRITE_ROUTE.ask(first, {
        cookie,
        json: { expectedOrder: [first, second, third], note: stranger },
      }),
      await DELETE_WRITE_ROUTE.ask(first, {
        cookie,
        json: { expectedOrder: [first, second, third] },
      }),
    ];
    presetWorld.failWith = new Error("DRIVER_TEXT_AT_" + second);
    answers.push(
      await DELETE_WRITE_ROUTE.ask(second, {
        cookie,
        json: { expectedOrder: [second, third] },
      }),
    );

    expect(answers.map(({ status }) => status)).toEqual([
      404, 409, 400, 200, 503,
    ]);
    const shownBy = await Promise.all(
      answers.map(
        async (answer) =>
          `${[...answer.headers].join(";")}${await answer.clone().text()}`,
      ),
    );
    const [notFound, orderChanged, refusedBody, deleted, unavailable] = shownBy;
    const logged = log.everything();
    const ids = [first, second, third, absent, stranger];
    for (const refusal of [notFound, orderChanged, refusedBody, unavailable]) {
      for (const id of ids) expect(refusal).not.toContain(id);
      expect(refusal).not.toContain("DRIVER_TEXT_AT_");
    }
    for (const id of ids) expect(logged).not.toContain(id);
    expect(logged).not.toContain("DRIVER_TEXT_AT_");
    expect(deleted).toContain(`"order":["${second}","${third}"]`);
  });
});
