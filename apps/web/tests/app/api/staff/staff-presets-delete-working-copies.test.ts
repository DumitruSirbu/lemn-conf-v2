import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { designNotFoundResponse } from "@/lib/server/design-errors";
import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import { ACME } from "../../../lib/server/organization/directory-for-tests";

import {
  accountRequest,
  captureConsole,
  freshAccountWorld,
  type SeededSession,
  wireOf,
} from "../../../support/account-world";
import {
  EDITED_DESIGN,
  cookieOf,
  freshDesignTable,
  plantPresetOf,
  plantWorkingCopyOf,
  storedDesignOf,
  updateRequestFor,
  type WorkingCopy,
} from "../../../support/preset-update-world";
import {
  freshStaffPresetWorld,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
import { DELETE_WRITE_ROUTE } from "../../../support/staff-preset-write-routes";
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
const { PUT } = await import("@/app/api/designs/[id]/preset/route");
const { presetUpdateCandidateOf } = await import(
  "@/lib/server/preset/preset-update-candidate"
);

// A working copy of a preset deleted through the route: its binding stays, inert, and the copy is private again.

let presetWorld: StaffPresetWorld;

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

async function deletedPresetWithItsWorkingCopy() {
  const { session } = await signedInAs(
    { role: "administrator" },
    "administrator@example.test",
  );
  const preset = plantPresetOf(undefined, { sortPosition: 1 });
  const copy = await plantWorkingCopyOf(preset.id, session);
  return { session, preset, copy };
}

function readOf(copy: WorkingCopy, session: SeededSession) {
  return GET(
    accountRequest(`/api/designs/${copy.id}`, {
      cookie: cookieOf(copy, session),
      headers: { "x-forwarded-for": "192.0.2.10" },
    }),
    { params: Promise.resolve({ id: copy.id }) },
  );
}

async function presetToUpdateOf(
  copy: WorkingCopy,
  session: SeededSession,
): Promise<unknown> {
  const answer = await readOf(copy, session);
  expect(answer.status).toBe(200);
  return ((await answer.json()) as Record<string, unknown>).presetToUpdate;
}

describe("a working copy of a preset that has been deleted", () => {
  it("is offered the preset to update while it exists, and answers presetToUpdate null once the route has deleted it", async () => {
    const { session, preset, copy } = await deletedPresetWithItsWorkingCopy();
    expect(await presetToUpdateOf(copy, session)).toMatchObject({
      id: preset.id,
    });

    const deleted = await DELETE_WRITE_ROUTE.ask(preset.id, {
      cookie: session.cookie,
      json: { expectedOrder: [preset.id] },
    });

    expect(deleted.status).toBe(200);
    expect(await presetToUpdateOf(copy, session)).toBeNull();
  });

  it("answers a PUT of its preset with designNotFoundResponse byte for byte and writes nothing", async () => {
    const { session, preset, copy } = await deletedPresetWithItsWorkingCopy();
    await DELETE_WRITE_ROUTE.ask(preset.id, {
      cookie: session.cookie,
      json: { expectedOrder: [preset.id] },
    });
    const auditRowsOfTheDeletion = presetWorld.fake.heldAuditEvents();
    presetWorld.calls.length = 0;

    const answer = await PUT(
      updateRequestFor(copy.id, { cookie: cookieOf(copy, session) }),
      { params: Promise.resolve({ id: copy.id }) },
    );

    expect(await wireOf(answer)).toBe(
      await wireOf(designNotFoundResponse(copy.id)),
    );
    expect(presetWorld.calls).not.toContain("store.replaceContent");
    expect(presetWorld.fake.heldPresets()).toEqual([]);
    expect(presetWorld.fake.heldAuditEvents()).toEqual(auditRowsOfTheDeletion);
    expect(storedDesignOf(copy.id)).toEqual(EDITED_DESIGN);
  });

  it("is no candidate for the design page's update chrome once the route has deleted its preset", async () => {
    const { session, preset, copy } = await deletedPresetWithItsWorkingCopy();
    const cookies = {
      get: (name: string) =>
        name === SESSION_COOKIE_NAME ? { value: session.value } : undefined,
    };
    expect(
      await presetUpdateCandidateOf({
        designId: copy.id,
        organization: ACME.id,
        cookies,
      }),
    ).toBe(true);

    await DELETE_WRITE_ROUTE.ask(preset.id, {
      cookie: session.cookie,
      json: { expectedOrder: [preset.id] },
    });

    expect(
      await presetUpdateCandidateOf({
        designId: copy.id,
        organization: ACME.id,
        cookies,
      }),
    ).toBe(false);
  });
});
