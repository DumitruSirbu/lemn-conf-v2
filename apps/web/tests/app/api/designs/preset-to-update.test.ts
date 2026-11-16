import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  accountRequest,
  captureConsole,
  freshAccountWorld,
} from "../../../support/account-world";
import {
  EDITED_DESIGN,
  VISITOR_COOKIE,
  freshDesignTable,
  plantDesign,
  plantPresetOf,
  plantWorkingCopyOf,
  type WorkingCopy,
} from "../../../support/preset-update-world";
import {
  freshStaffPresetWorld,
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
vi.mock("@/lib/server/repository", () =>
  import("../../../support/preset-update-world").then((world) =>
    world.presetUpdateRepositoryModule(),
  ),
);

const { GET } = await import("@/app/api/designs/[id]/route");

// `presetToUpdate` in `GET /api/designs/{id}`: the server's decision, from the binding, of which preset the editor
// updates. It is null for everything but a bound working copy, read with its write token by a session holding
// `preset.manage`, in the preset's own room.

let presetWorld: StaffPresetWorld;
let signedInCount = 0;

beforeEach(() => {
  freshAccountWorld();
  presetWorld = freshStaffPresetWorld();
  freshDesignTable();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Session = Awaited<ReturnType<typeof signedInAs>>["session"];

async function signedIn(
  role: "client" | "operator" | "administrator",
  isVerified = true,
): Promise<Session> {
  signedInCount += 1;
  const email = `${role}-${String(signedInCount)}@example.test`;
  return (
    await signedInAs(isVerified ? { role } : { role, isVerified: false }, email)
  ).session;
}

async function readOf(id: string, cookies: readonly string[]) {
  const response = await GET(
    accountRequest(`/api/designs/${id}`, {
      cookie: cookies.join("; "),
      headers: { "x-forwarded-for": "192.0.2.10" },
    }),
    { params: Promise.resolve({ id }) },
  );
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

/** The cookies of the browser that holds the copy, with the session's beside them. */
function holding(copy: WorkingCopy, session?: Session): string[] {
  return [
    copy.credentialsCookie,
    ...(session === undefined ? [] : [session.cookie]),
  ];
}

describe("GET /api/designs/{id}: presetToUpdate", () => {
  it("names the bound preset, its #n, its name, its content revision and its picture, for the administrator who holds the working copy", async () => {
    const administrator = await signedIn("administrator");
    plantPresetOf(undefined, { sortPosition: 1 });
    const preset = plantPresetOf(undefined, {
      sortPosition: 2,
      typedName: "Nice kitchen",
      contentRevision: 5,
    });
    const copy = await plantWorkingCopyOf(preset.id, administrator);

    const body = await readOf(copy.id, holding(copy, administrator));

    expect(body.presetToUpdate).toEqual({
      id: preset.id,
      typedName: "Nice kitchen",
      position: 2,
      contentRevision: 5,
      thumbnailUrl: `/api/staff/presets/${preset.id}/image?v=5`,
    });
  });

  it("is the one answer for a client, an operator, an unconfirmed administrator, a visitor and a request without the write token: null, and no binding is read", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(preset.id, administrator);
    const withoutWriteToken = [VISITOR_COOKIE, administrator.cookie];
    const askers: readonly (readonly [string, string[]])[] = [
      ["a client", holding(copy, await signedIn("client"))],
      ["an operator", holding(copy, await signedIn("operator"))],
      [
        "an administrator whose address is not confirmed",
        holding(copy, await signedIn("administrator", false)),
      ],
      ["a visitor", holding(copy)],
      ["an administrator without the write token", withoutWriteToken],
    ];
    presetWorld.calls.length = 0;

    for (const [, cookies] of askers) {
      const body = await readOf(copy.id, cookies);
      expect(body).toHaveProperty("presetToUpdate", null);
    }

    expect(presetWorld.calls).toEqual([]);
  });

  it("is null for a design that no binding names, even when its own presetId names a real preset", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const copy = plantDesign({ ...EDITED_DESIGN, presetId: preset.id });

    const body = await readOf(copy.id, holding(copy, administrator));

    expect(body).toHaveProperty("presetToUpdate", null);
    expect(presetWorld.calls).toContain("store.bindingOf");
  });

  it("is null for a binding to a preset that was deleted", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(preset.id, administrator);
    presetWorld.fake.unplant(preset.id);

    const body = await readOf(copy.id, holding(copy, administrator));

    expect(body).toHaveProperty("presetToUpdate", null);
  });

  it("is null when the stored design's room is not the preset's, however slightly", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(preset.id, administrator, {
      ...EDITED_DESIGN,
      room: { ...EDITED_DESIGN.room, cornerDirection: "right" },
    });

    const body = await readOf(copy.id, holding(copy, administrator));

    expect(body).toHaveProperty("presetToUpdate", null);
  });

  it("is null, and the read still answers 200, when the preset store cannot be asked", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(preset.id, administrator);
    presetWorld.failWith = new Error("the store is down");

    const body = await readOf(copy.id, holding(copy, administrator));

    expect(body).toHaveProperty("presetToUpdate", null);
    expect(body).toHaveProperty("design");
  });

  it("reads the session once for both presets answers: a write token cookie adds one session lookup, not two", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(preset.id, administrator);
    const { sessions } = (
      await import("../../../support/account-world")
    ).currentAccountWorld();
    const lookups = vi.spyOn(sessions, "findLive");

    await readOf(copy.id, [VISITOR_COOKIE, administrator.cookie]);
    const withoutToken = lookups.mock.calls.length;
    lookups.mockClear();
    await readOf(copy.id, holding(copy, administrator));
    const withToken = lookups.mock.calls.length;

    expect(withToken - withoutToken).toBe(1);
  });

  it("is null when the session store cannot be asked", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(preset.id, administrator);
    const { sessions } = (
      await import("../../../support/account-world")
    ).currentAccountWorld();
    vi.spyOn(sessions, "findLive").mockRejectedValue(new Error("down"));
    presetWorld.calls.length = 0;

    const body = await readOf(copy.id, holding(copy, administrator));

    expect(body).toHaveProperty("presetToUpdate", null);
    expect(presetWorld.calls).toEqual([]);
  });
});
