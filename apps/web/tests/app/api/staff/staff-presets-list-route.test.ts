import { hasCapability } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY,
  STAFF_PRESETS_LIST_PER_ACCOUNT_HOUR_FIGURE,
} from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  DRIVER_FAILURE_MARKER,
  accountRequest,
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

const { GET } = await import("@/app/api/staff/presets/route");

// `GET /api/staff/presets` through the real route and limiter and the persistence package's fake staff preset store.
// The SQL is held by `neon-staff-preset-store.statements.test.ts`; this file holds what the route makes of the answer.

const LIST_POLICY_NAME = STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY.name;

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

function list(cookie: string | undefined) {
  return GET(
    accountRequest("/api/staff/presets", {
      ...(cookie === undefined ? {} : { cookie }),
      headers: { "x-forwarded-for": "192.0.2.10" },
    }),
  );
}

async function signedInAdministrator(email = "administrator@example.test") {
  return signedInAs({ role: "administrator" }, email);
}

interface ListedPreset {
  readonly id: string;
  readonly position: number;
  readonly [member: string]: unknown;
}

async function listedBy(cookie: string): Promise<readonly ListedPreset[]> {
  const answer = await list(cookie);
  expect(answer.status).toBe(200);
  return ((await jsonOf(answer)) as { presets: ListedPreset[] }).presets;
}

describe("the list", () => {
  it("answers every live preset, hidden ones too, in Step 1's order with the contiguous #n from 1", async () => {
    const { session } = await signedInAdministrator();
    const newestUnplaced = plantStaffPreset();
    const placedThird = plantStaffPreset({ sortPosition: 9 });
    const hiddenPlacedFirst = plantStaffPreset({
      sortPosition: 5,
      status: "hidden",
    });
    const oldestUnplaced = plantStaffPreset({
      createdAt: new Date(Date.UTC(2020, 0, 1)),
    });

    const presets = await listedBy(session.cookie);

    expect(presets.map(({ id }) => id)).toEqual([
      hiddenPlacedFirst.id,
      placedThird.id,
      newestUnplaced.id,
      oldestUnplaced.id,
    ]);
    expect(presets.map(({ position }) => position)).toEqual([1, 2, 3, 4]);
    expect(presets.map(({ status }) => status)).toEqual([
      "hidden",
      "published",
      "published",
      "published",
    ]);
  });

  it("answers an empty library as an empty list", async () => {
    const { session } = await signedInAdministrator();

    const answer = await list(session.cookie);

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({ presets: [] });
  });

  it("names every member of a preset one by one: the room's columns, the name, the status, #n and the staff image address", async () => {
    const { session } = await signedInAdministrator();
    const named = plantStaffPreset({
      typedName: "Kitchen typed by hand",
      walls: { aMm: 3560, bMm: 2920 },
      sortPosition: 1,
    });
    const unnamed = plantStaffPreset({
      shape: "linear",
      walls: { aMm: 3000 },
    });

    const presets = await listedBy(session.cookie);

    expect(presets).toEqual([
      {
        id: named.id,
        position: 1,
        status: "published",
        shape: "L",
        walls: { aMm: 3560, bMm: 2920 },
        typedName: "Kitchen typed by hand",
        nameFacts: { shape: "L", wallsMm: [3560, 2920] },
        imageUrl: `/api/staff/presets/${named.id}/image`,
      },
      {
        id: unnamed.id,
        position: 2,
        status: "published",
        shape: "linear",
        walls: { aMm: 3000 },
        nameFacts: { shape: "linear", wallsMm: [3000] },
        imageUrl: `/api/staff/presets/${unnamed.id}/image`,
      },
    ]);
  });

  it("carries neither the stored document nor the image bytes nor their type", async () => {
    const { session } = await signedInAdministrator();
    plantStaffPreset({ thumbnailType: "image/jpeg" });
    const answer = await list(session.cookie);
    const text = await answer.clone().text();
    const [preset] = ((await jsonOf(answer)) as { presets: object[] }).presets;

    expect(Object.keys(preset ?? {}).sort()).toEqual([
      "id",
      "imageUrl",
      "nameFacts",
      "position",
      "shape",
      "status",
      "walls",
    ]);
    expect(text).not.toMatch(/design|document|thumbnail|IMAGE-|image\/jpeg/i);
  });

  it("is never kept by a browser or a cache", async () => {
    const { session } = await signedInAdministrator();

    const answer = await list(session.cookie);

    expect(answer.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("the account's list bucket", () => {
  it("is 300 an hour over one UTC hour, so a retune is a decision made here", () => {
    expect(STAFF_PRESETS_LIST_PER_ACCOUNT_HOUR_FIGURE).toBe(300);
    expect(STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY.window).toEqual({
      kind: "utc-minutes",
      minutes: 60,
    });
  });

  it("serves the last load the figure allows and answers the next with 429 and a wait, asking no store and sparing no administrator", async () => {
    // An administrator holds the exemption from the customer limits, and the staff preset buckets are not lifted by it
    // (ADR 0187 decision 5): the refusal below is the only thing that can tell the two apart.
    expect(hasCapability("administrator", "rate-limit.exempt")).toBe(true);
    const { session } = await signedInAdministrator();
    limiterLedger.preload(
      LIST_POLICY_NAME,
      STAFF_PRESETS_LIST_PER_ACCOUNT_HOUR_FIGURE - 1,
    );

    const lastAllowed = await list(session.cookie);
    presetWorld.calls.length = 0;
    const refused = await list(session.cookie);

    expect(lastAllowed.status).toBe(200);
    expect(refused.status).toBe(429);
    expectAWaitWithinTheWindowOf(refused, LIST_POLICY_NAME);
    expect(await jsonOf(refused)).toEqual({ status: "rate-limited" });
    expect(presetWorld.calls).toEqual([]);
  });

  it("counts its bucket before the store is asked, and the network's read bucket never", async () => {
    const { session } = await signedInAdministrator();
    limiterLedger.refusing.set(LIST_POLICY_NAME, 1);

    const answer = await list(session.cookie);

    expect(answer.status).toBe(429);
    expect(presetWorld.calls).toEqual([]);
    expect(limiterLedger.counted).toEqual([LIST_POLICY_NAME]);
  });

  it("fails closed: a bucket that cannot be counted serves nothing, asks no store and leaks no driver text", async () => {
    const { session } = await signedInAdministrator();
    const console_ = captureConsole();
    limiterLedger.unavailable.add(LIST_POLICY_NAME);

    const answer = await list(session.cookie);

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(answer.headers.get("retry-after")).toBeNull();
    expect(presetWorld.calls).toEqual([]);
    expect(console_.everything()).not.toContain(DRIVER_FAILURE_MARKER);
  });
});

describe("a store that does not answer", () => {
  it("answers any other failure with 503, and writes none of its text", async () => {
    const { session } = await signedInAdministrator();
    const console_ = captureConsole();
    presetWorld.failWith = new Error(DRIVER_FAILURE_MARKER);

    const answer = await list(session.cookie);

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(console_.everything()).not.toContain(DRIVER_FAILURE_MARKER);
  });
});

describe("a cross-site request", () => {
  it("is refused before the session is read, and counts nothing", async () => {
    const { session } = await signedInAdministrator();

    const answer = await GET(
      accountRequest("/api/staff/presets", {
        cookie: session.cookie,
        secFetchSite: "cross-site",
      }),
    );

    expect(answer.status).toBe(403);
    expect(presetWorld.calls).toEqual([]);
    expect(limiterLedger.counted).toEqual([]);
  });
});
