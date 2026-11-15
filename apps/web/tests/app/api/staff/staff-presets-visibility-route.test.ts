import { hasCapability } from "@lemnaria/configurator-domain";
import { StaffPresetStoreError } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STAFF_PRESET_VISIBILITY_BY_ACCOUNT_POLICY,
  STAFF_PRESET_VISIBILITY_PER_ACCOUNT_HOUR_FIGURE,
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

const { POST } = await import("@/app/api/staff/presets/[id]/visibility/route");

// `POST /api/staff/presets/{id}/visibility` through the real route and limiter and the fake staff preset store. The SQL
// is the store's own tests'; this file holds what the route makes of the answer.

const POLICY_NAME = STAFF_PRESET_VISIBILITY_BY_ACCOUNT_POLICY.name;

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

function setVisibility(
  presetId: string,
  cookie: string,
  json: unknown = { status: "hidden" },
) {
  return POST(
    accountRequest(`/api/staff/presets/${presetId}/visibility`, {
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

function heldStatusOf(presetId: string): string | undefined {
  return presetWorld.fake.heldPresets().find(({ id }) => id === presetId)
    ?.status;
}

describe("a hide or a show", () => {
  it("hides a published preset, answers the status it has now, and commits one audit row naming the actor", async () => {
    const { account, session } = await signedInAdministrator();
    const preset = plantStaffPreset();

    const answer = await setVisibility(preset.id, session.cookie, {
      status: "hidden",
    });

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({ id: preset.id, status: "hidden" });
    expect(heldStatusOf(preset.id)).toBe("hidden");
    expect(presetWorld.fake.heldAuditEvents()).toMatchObject([
      {
        actorAccountId: account.id,
        entry: { action: "preset-hidden", detail: { presetId: preset.id } },
      },
    ]);
  });

  it("shows a hidden preset again, with its own audit row", async () => {
    const { session } = await signedInAdministrator();
    const preset = plantStaffPreset({ status: "hidden" });

    const answer = await setVisibility(preset.id, session.cookie, {
      status: "published",
    });

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({
      id: preset.id,
      status: "published",
    });
    expect(heldStatusOf(preset.id)).toBe("published");
    expect(
      presetWorld.fake.heldAuditEvents().map(({ entry }) => entry.action),
    ).toEqual(["preset-shown"]);
  });

  it("answers a preset that already has the status as the same 200 and writes no audit row", async () => {
    const { session } = await signedInAdministrator();
    const preset = plantStaffPreset({ status: "hidden" });

    const answer = await setVisibility(preset.id, session.cookie, {
      status: "hidden",
    });

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({ id: preset.id, status: "hidden" });
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  });

  it("changes nothing but the status of the one preset it names", async () => {
    const { session } = await signedInAdministrator();
    const named = plantStaffPreset({ sortPosition: 1 });
    const other = plantStaffPreset({ sortPosition: 2 });
    const before = presetWorld.fake.heldPresets();

    await setVisibility(named.id, session.cookie, { status: "hidden" });

    const after = presetWorld.fake.heldPresets();
    expect(after.find(({ id }) => id === other.id)).toEqual(
      before.find(({ id }) => id === other.id),
    );
    expect(after.find(({ id }) => id === named.id)).toEqual({
      ...before.find(({ id }) => id === named.id),
      status: "hidden",
    });
  });

  it("answers a well-formed id no live preset has with 404 and writes nothing", async () => {
    const { session } = await signedInAdministrator();
    plantStaffPreset();

    const answer = await setVisibility(aDesignId(), session.cookie);

    expect(answer.status).toBe(404);
    expect(await jsonOf(answer)).toEqual({ status: "not-found" });
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  });

  it("accepts the JSON media type with a parameter, in any case", async () => {
    const { session } = await signedInAdministrator();
    const preset = plantStaffPreset();

    const answer = await POST(
      accountRequest(`/api/staff/presets/${preset.id}/visibility`, {
        method: "POST",
        cookie: session.cookie,
        json: { status: "hidden" },
        contentType: "Application/JSON; charset=utf-8",
      }),
      { params: Promise.resolve({ id: preset.id }) },
    );

    expect(answer.status).toBe(200);
  });

  it("is never kept by a browser or a cache", async () => {
    const { session } = await signedInAdministrator();
    const preset = plantStaffPreset();

    const answer = await setVisibility(preset.id, session.cookie);

    expect(answer.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("a request that is not one this route reads", () => {
  it("answers a malformed id with 404, counting no bucket and asking no store", async () => {
    const { session } = await signedInAdministrator();

    const answer = await setVisibility("not-an-id", session.cookie);

    expect(answer.status).toBe(404);
    expect(limiterLedger.counted).toEqual([]);
    expect(presetWorld.calls).toEqual([]);
  });

  const BODIES: readonly (readonly [string, unknown])[] = [
    ["a status that is not listed", { status: "deleted" }],
    ["a status of another case", { status: "Hidden" }],
    ["no status", {}],
    ["a status that is not text", { status: true }],
    ["a member the route does not take", { status: "hidden", extra: 1 }],
    ["an array", [{ status: "hidden" }]],
    ["a bare JSON string", '"hidden"'],
    ["text that is not JSON", "{status: hidden"],
  ];

  it.each(BODIES)(
    "answers %s with 400, counting no bucket and asking no store",
    async (_title, body) => {
      const { session } = await signedInAdministrator();
      const preset = plantStaffPreset();

      const answer = await setVisibility(preset.id, session.cookie, body);

      expect(answer.status).toBe(400);
      expect(await jsonOf(answer)).toEqual({ status: "invalid-request" });
      expect(limiterLedger.counted).toEqual([]);
      expect(presetWorld.calls).toEqual([]);
      expect(heldStatusOf(preset.id)).toBe("published");
    },
  );
});

describe("the account's visibility bucket", () => {
  it("is 300 an hour over one UTC hour, so a retune is a decision made here", () => {
    expect(STAFF_PRESET_VISIBILITY_PER_ACCOUNT_HOUR_FIGURE).toBe(300);
    expect(STAFF_PRESET_VISIBILITY_BY_ACCOUNT_POLICY.window).toEqual({
      kind: "utc-minutes",
      minutes: 60,
    });
  });

  it("serves the 300th write and answers the 301st with 429 and a wait, writing nothing and sparing no administrator", async () => {
    expect(hasCapability("administrator", "rate-limit.exempt")).toBe(true);
    const { session } = await signedInAdministrator();
    const first = plantStaffPreset();
    const second = plantStaffPreset();
    limiterLedger.preload(
      POLICY_NAME,
      STAFF_PRESET_VISIBILITY_PER_ACCOUNT_HOUR_FIGURE - 1,
    );

    const last = await setVisibility(first.id, session.cookie);
    presetWorld.calls.length = 0;
    const refused = await setVisibility(second.id, session.cookie);

    expect(last.status).toBe(200);
    expect(refused.status).toBe(429);
    expectAWaitWithinTheWindowOf(refused, POLICY_NAME);
    expect(await jsonOf(refused)).toEqual({ status: "rate-limited" });
    expect(presetWorld.calls).toEqual([]);
    expect(heldStatusOf(second.id)).toBe("published");
    expect(presetWorld.fake.heldAuditEvents()).toHaveLength(1);
  });

  it("counts its own bucket once, and no other", async () => {
    const { session } = await signedInAdministrator();
    const preset = plantStaffPreset();

    await setVisibility(preset.id, session.cookie);

    expect(limiterLedger.counted).toEqual([POLICY_NAME]);
  });

  it("fails closed: a bucket that cannot be counted writes nothing, asks no store and leaks no driver text", async () => {
    const { session } = await signedInAdministrator();
    const preset = plantStaffPreset();
    const console_ = captureConsole();
    limiterLedger.unavailable.add(POLICY_NAME);

    const answer = await setVisibility(preset.id, session.cookie);

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(answer.headers.get("retry-after")).toBeNull();
    expect(presetWorld.calls).toEqual([]);
    expect(heldStatusOf(preset.id)).toBe("published");
    expect(console_.everything()).not.toContain(DRIVER_FAILURE_MARKER);
  });
});

describe("a store that does not answer as asked", () => {
  const STORE_FAILURES: readonly (readonly [
    "not-recorded" | "invalid-request" | "unavailable" | "database",
    number,
  ])[] = [
    ["not-recorded", 401],
    ["invalid-request", 400],
    ["unavailable", 503],
    ["database", 503],
  ];

  it.each(STORE_FAILURES)(
    "answers its %s failure with %i",
    async (failure, status) => {
      const { session } = await signedInAdministrator();
      const preset = plantStaffPreset();
      presetWorld.failWith = new StaffPresetStoreError(
        "set a preset's visibility",
        failure,
      );

      const answer = await setVisibility(preset.id, session.cookie);

      expect(answer.status).toBe(status);
    },
  );

  it("answers any other failure with 503, and writes none of its text", async () => {
    const { session } = await signedInAdministrator();
    const preset = plantStaffPreset();
    const console_ = captureConsole();
    presetWorld.failWith = new Error(DRIVER_FAILURE_MARKER);

    const answer = await setVisibility(preset.id, session.cookie);

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(console_.everything()).not.toContain(DRIVER_FAILURE_MARKER);
  });
});
