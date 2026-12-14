import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import {
  FakePresetRepository,
  type PresetToRecord,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_IMAGE_PER_ACCOUNT_HOUR_FIGURE,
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
  imageBytesOf,
  plantStaffPreset,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { signedInAs } from "../../../support/staff-world";

const publicPresets = vi.hoisted(() => ({ current: undefined as unknown }));

vi.mock("@/lib/server/preset/preset-repository-instance", () => ({
  getPresetRepository: () => publicPresets.current,
}));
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

const { GET: STAFF_IMAGE } = await import(
  "@/app/api/staff/presets/[id]/image/route"
);
const { GET: PUBLIC_IMAGE } = await import(
  "@/app/api/presets/[id]/image/route"
);

// `GET /api/staff/presets/{id}/image` through the real route and limiter, with the persistence package's fakes for the
// staff store and the public repository (P-18: the public route's headers except `Cache-Control`).

const IMAGE_POLICY_NAME = STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY.name;

let presetWorld: StaffPresetWorld;
let publicRepository: FakePresetRepository;

beforeEach(() => {
  freshAccountWorld();
  presetWorld = freshStaffPresetWorld();
  publicRepository = new FakePresetRepository(LEMNARIA_ORGANIZATION_ID);
  publicPresets.current = publicRepository;
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function staffImage(id: string, cookie: string | undefined) {
  return STAFF_IMAGE(
    accountRequest(`/api/staff/presets/${id}/image`, {
      ...(cookie === undefined ? {} : { cookie }),
      headers: { "x-forwarded-for": "192.0.2.10" },
    }),
    { params: Promise.resolve({ id }) },
  );
}

function publicImage(id: string) {
  return PUBLIC_IMAGE(
    accountRequest(`/api/presets/${id}/image`, {
      headers: { "x-forwarded-for": "192.0.2.10" },
    }),
    { params: Promise.resolve({ id }) },
  );
}

async function signedInAdministrator(email = "administrator@example.test") {
  return signedInAs({ role: "administrator" }, email);
}

function aPresetToRecord(label: string): PresetToRecord {
  return {
    shape: "L",
    walls: { aMm: 3560, bMm: 2920 },
    heightMm: 2600,
    design: KITCHEN_L_DESIGN,
    thumbnail: imageBytesOf(label),
    thumbnailType: "image/png",
  };
}

/** A preset both stores hold under one id: the public repository's own, hidden there, and the staff store's. */
async function aHiddenPresetBothStoresHold(): Promise<string> {
  const { id } = await publicRepository.record(aPresetToRecord("hidden"));
  publicRepository.hide(id);
  plantStaffPreset({
    id,
    status: "hidden",
    thumbnail: imageBytesOf("hidden"),
  });
  return id;
}

async function bytesOf(answer: Response): Promise<Uint8Array> {
  return new Uint8Array(await answer.clone().arrayBuffer());
}

function headersOf(answer: Response): Record<string, string> {
  return Object.fromEntries(answer.headers.entries());
}

describe("the image", () => {
  it("serves a published preset's stored bytes under the type they were stored as", async () => {
    const { session } = await signedInAdministrator();
    const { id } = plantStaffPreset({
      thumbnail: imageBytesOf("published"),
      thumbnailType: "image/webp",
    });

    const answer = await staffImage(id, session.cookie);

    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe("image/webp");
    expect(await bytesOf(answer)).toEqual(imageBytesOf("published"));
  });

  it("serves a hidden preset,, which the public route still answers 404", async () => {
    const { session } = await signedInAdministrator();
    const id = await aHiddenPresetBothStoresHold();

    const forStaff = await staffImage(id, session.cookie);
    const forEveryoneElse = await publicImage(id);

    expect(forStaff.status).toBe(200);
    expect(await bytesOf(forStaff)).toEqual(imageBytesOf("hidden"));
    expect(forEveryoneElse.status).toBe(404);
  });

  it("keeps the public route's headers in every respect but Cache-Control (P-18)", async () => {
    const { session } = await signedInAdministrator();
    const published = await publicRepository.record(
      aPresetToRecord("published"),
    );
    plantStaffPreset({
      id: published.id,
      thumbnail: imageBytesOf("published"),
    });

    const forStaff = await staffImage(published.id, session.cookie);
    const forThePublic = await publicImage(published.id);

    const { "cache-control": staffCache, ...staffRest } = headersOf(forStaff);
    const { "cache-control": publicCache, ...publicRest } =
      headersOf(forThePublic);
    expect(forThePublic.status).toBe(200);
    expect(staffRest).toEqual(publicRest);
    expect(staffRest).toMatchObject({
      "content-disposition": "inline",
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "same-origin",
    });
    expect([staffCache, publicCache]).toEqual([
      "private, no-store",
      "public, max-age=60",
    ]);
  });

  it("answers one 404, byte for byte, for an unknown id, a malformed id and a stored type outside the closed list", async () => {
    const { session } = await signedInAdministrator();
    const offTheList = plantStaffPreset({
      thumbnailType: "image/svg+xml" as "image/png",
    });

    const unknown = await staffImage(aDesignId(), session.cookie);
    const malformed = await staffImage("not-an-id", session.cookie);
    const wrongType = await staffImage(offTheList.id, session.cookie);

    for (const answer of [unknown, malformed, wrongType]) {
      expect(answer.status).toBe(404);
      expect(await jsonOf(answer)).toEqual({ status: "not-found" });
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
    }
    expect(headersOf(unknown)).toEqual(headersOf(malformed));
    expect(headersOf(unknown)).toEqual(headersOf(wrongType));
  });
});

describe("the account's image bucket", () => {
  it("is 6,000 an hour over one UTC hour, so a retune is a decision made here", () => {
    expect(STAFF_PRESET_IMAGE_PER_ACCOUNT_HOUR_FIGURE).toBe(6000);
    expect(STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY.window).toEqual({
      kind: "utc-minutes",
      minutes: 60,
    });
  });

  it("answers 429 with a wait when the bucket is spent, asking no store and sparing an administrator", async () => {
    const { session } = await signedInAdministrator();
    const { id } = plantStaffPreset();
    limiterLedger.refusing.set(IMAGE_POLICY_NAME, 1);

    const refused = await staffImage(id, session.cookie);

    expect(refused.status).toBe(429);
    expectAWaitWithinTheWindowOf(refused, IMAGE_POLICY_NAME);
    expect(await jsonOf(refused)).toEqual({ status: "rate-limited" });
    expect(presetWorld.calls).toEqual([]);
    expect(limiterLedger.counted).toEqual([IMAGE_POLICY_NAME]);
  });

  it("counts a well-formed id that names nothing, since it asks the store, and a malformed id never", async () => {
    const { session } = await signedInAdministrator();

    await staffImage(aDesignId(), session.cookie);
    await staffImage("abc", session.cookie);
    await staffImage("A".repeat(22), session.cookie);

    expect(limiterLedger.counted).toEqual([IMAGE_POLICY_NAME]);
    expect(presetWorld.calls).toEqual(["store.loadImage"]);
  });

  it("fails closed: a bucket that cannot be counted serves no image, asks no store and leaks no driver text", async () => {
    const { session } = await signedInAdministrator();
    const console_ = captureConsole();
    const { id } = plantStaffPreset();
    limiterLedger.unavailable.add(IMAGE_POLICY_NAME);

    const answer = await staffImage(id, session.cookie);

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    expect(presetWorld.calls).toEqual([]);
    expect(console_.everything()).not.toContain(DRIVER_FAILURE_MARKER);
  });
});

describe("a store that does not answer", () => {
  it("answers any other failure with 503 and writes none of its text", async () => {
    const { session } = await signedInAdministrator();
    const console_ = captureConsole();
    const { id } = plantStaffPreset();
    presetWorld.failWith = new Error(DRIVER_FAILURE_MARKER);

    const answer = await staffImage(id, session.cookie);

    expect(answer.status).toBe(503);
    expect(console_.everything()).not.toContain(DRIVER_FAILURE_MARKER);
  });
});

describe("a cross-site request", () => {
  it("is refused before the session is read, and counts nothing", async () => {
    const { session } = await signedInAdministrator();
    const { id } = plantStaffPreset();

    const answer = await STAFF_IMAGE(
      accountRequest(`/api/staff/presets/${id}/image`, {
        cookie: session.cookie,
        secFetchSite: "cross-site",
      }),
      { params: Promise.resolve({ id }) },
    );

    expect(answer.status).toBe(403);
    expect(presetWorld.calls).toEqual([]);
    expect(limiterLedger.counted).toEqual([]);
  });
});
