import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  accountRequest,
  aDesignId,
  captureConsole,
  freshAccountWorld,
  jsonOf,
  setCookieLinesOf,
  wireOf,
} from "../../../support/account-world";
import { plantPresetOf } from "../../../support/preset-update-world";
import {
  freshAuditPageWorld,
  type AuditPageWorld,
} from "../../../support/staff-audit-world";
import {
  auditNameColumnsOf,
  freshStaffPresetWorld,
  plantStaffPreset,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
import {
  DELETE_WRITE_ROUTE,
  VISIBILITY_WRITE_ROUTE,
} from "../../../support/staff-preset-write-routes";
import { signedInAs } from "../../../support/staff-world";
import {
  freshMintWorld,
  mintWorld,
} from "../../../support/working-copy-mint-world";
import {
  administrator,
  expectNoCookieSet,
  startWorkingCopy,
} from "../../../support/working-copy-route-world";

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
vi.mock("@/lib/server/staff/staff-audit-store-instance", () =>
  import("../../../support/staff-audit-world").then((world) =>
    world.staffAuditPageStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/working-copy-mint-world").then((world) =>
    world.mintRepositoryModule(),
  ),
);

const { GET: auditPage } = await import("@/app/api/staff/audit/route");
const { GET: listPage } = await import("@/app/api/staff/presets/route");

// After a delete the working-copy route cannot start update mode again, and the audit page marks only that preset's
// rows as gone. The `GET` and `PUT` of a bound working copy are in `staff-presets-delete-working-copies.test.ts`.

let presetWorld: StaffPresetWorld;
let auditWorld: AuditPageWorld;

beforeEach(() => {
  freshAccountWorld();
  auditWorld = freshAuditPageWorld();
  presetWorld = freshStaffPresetWorld({ audit: auditWorld.store });
  auditWorld.presetColumnsOf = auditNameColumnsOf;
  freshMintWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the working-copy route after the delete route has removed the preset", () => {
  it("answers the 404 of a preset that never was, byte for byte, sets no cookie, and mints and binds nothing more", async () => {
    const { session } = await administrator();
    const deleted = plantPresetOf(undefined, { sortPosition: 1 });
    const kept = plantPresetOf(undefined, { sortPosition: 2 });
    const first = await startWorkingCopy(deleted.id, {
      cookie: session.cookie,
    });
    expect(first.status).toBe(200);
    const mintedBefore = mintWorld.minted.length;
    const boundBefore = presetWorld.fake.heldWorkingCopies();

    const removal = await DELETE_WRITE_ROUTE.ask(deleted.id, {
      cookie: session.cookie,
      json: { expectedOrder: [deleted.id, kept.id] },
    });
    presetWorld.calls.length = 0;
    const again = await startWorkingCopy(deleted.id, {
      cookie: session.cookie,
    });
    const neverWas = await startWorkingCopy(aDesignId(), {
      cookie: session.cookie,
    });

    expect(removal.status).toBe(200);
    expect(again.status).toBe(404);
    expect(await jsonOf(again)).toEqual({ status: "not-found" });
    expect(await wireOf(again)).toBe(await wireOf(neverWas));
    expectNoCookieSet(again);
    expect(setCookieLinesOf(again)).toEqual([]);
    expect(mintWorld.minted).toHaveLength(mintedBefore);
    expect(presetWorld.fake.heldWorkingCopies()).toEqual(boundBefore);
    expect(presetWorld.calls).not.toContain("store.bindWorkingCopy");
  });

  it("still starts a working copy of a preset the delete left in place", async () => {
    const { session } = await administrator();
    const deleted = plantPresetOf(undefined, { sortPosition: 1 });
    const kept = plantPresetOf(undefined, { sortPosition: 2 });
    await DELETE_WRITE_ROUTE.ask(deleted.id, {
      cookie: session.cookie,
      json: { expectedOrder: [deleted.id, kept.id] },
    });

    const answer = await startWorkingCopy(kept.id, { cookie: session.cookie });

    expect(answer.status).toBe(200);
    expect(mintWorld.minted).toHaveLength(1);
  });

  it("leaves the binding of an earlier working copy in storage, inert: the delete never touches preset_working_copies", async () => {
    const { session } = await administrator();
    const deleted = plantPresetOf(undefined, { sortPosition: 1 });
    await startWorkingCopy(deleted.id, { cookie: session.cookie });
    const bound = presetWorld.fake.heldWorkingCopies();
    expect(bound).toHaveLength(1);

    await DELETE_WRITE_ROUTE.ask(deleted.id, {
      cookie: session.cookie,
      json: { expectedOrder: [deleted.id] },
    });

    expect(presetWorld.fake.heldWorkingCopies()).toEqual(bound);
  });
});

describe("the staff list after the delete route has removed a preset", () => {
  it("shows every other preset at #1 to #n-1 in the order the 200 answered, and no trace of the deleted one", async () => {
    const { session } = await signedInAs(
      { role: "administrator" },
      "administrator@example.test",
    );
    const [first, second, third] = [1, 2, 3].map(
      (position) => plantStaffPreset({ sortPosition: position }).id,
    );
    const removal = await DELETE_WRITE_ROUTE.ask(second ?? "", {
      cookie: session.cookie,
      json: { expectedOrder: [first, second, third] },
    });

    const listed = await listPage(
      accountRequest("/api/staff/presets", {
        cookie: session.cookie,
        headers: { "x-forwarded-for": "192.0.2.10" },
      }),
    );
    const text = await listed.text();
    const { presets } = JSON.parse(text) as {
      presets: { id: string; position: number }[];
    };

    expect(removal.status).toBe(200);
    expect(presets.map(({ id, position }) => [id, position])).toEqual([
      [first, 1],
      [third, 2],
    ]);
    expect(text).not.toContain(second ?? "");
  });
});

describe("the audit page after the delete route has removed a preset", () => {
  async function auditText(cookie: string): Promise<string> {
    const answer = await auditPage(
      accountRequest("/api/staff/audit", {
        cookie,
        headers: { "x-forwarded-for": "192.0.2.10" },
      }),
    );
    expect(answer.status).toBe(200);
    return answer.text();
  }

  async function presetEntries(cookie: string) {
    const parsed = JSON.parse(await auditText(cookie)) as {
      events: {
        entry: { action: string; preset?: { kind: string; name?: string } };
      }[];
    };
    return parsed.events
      .map(({ entry }) => entry)
      .filter(({ action }) => action.startsWith("preset-"));
  }

  async function twoPresetsEachHiddenThenOneDeleted() {
    const { session } = await signedInAs(
      { role: "administrator" },
      "administrator@example.test",
    );
    const doomed = plantStaffPreset({
      sortPosition: 1,
      typedName: "Doomed",
    }).id;
    const kept = plantStaffPreset({ sortPosition: 2, typedName: "Kept" }).id;
    for (const id of [doomed, kept]) {
      await VISIBILITY_WRITE_ROUTE.ask(id, {
        cookie: session.cookie,
        json: { status: "hidden" },
      });
    }
    const before = await presetEntries(session.cookie);
    const removal = await DELETE_WRITE_ROUTE.ask(doomed, {
      cookie: session.cookie,
      json: { expectedOrder: [doomed, kept] },
    });
    expect(removal.status).toBe(200);
    return { session, doomed, kept, before };
  }

  it("marks the deleted preset's rows gone and keeps the other preset's row named", async () => {
    const { session, before } = await twoPresetsEachHiddenThenOneDeleted();

    const after = await presetEntries(session.cookie);

    expect(before.map(({ preset }) => preset?.name).sort()).toEqual([
      "Doomed",
      "Kept",
    ]);
    expect(after.map(({ action }) => action).sort()).toEqual([
      "preset-deleted",
      "preset-hidden",
      "preset-hidden",
    ]);
    expect(
      after
        .map(({ preset }) => preset)
        .sort((a, b) => a?.kind.localeCompare(b?.kind ?? "") ?? 0),
    ).toEqual([
      { kind: "gone" },
      { kind: "gone" },
      { kind: "named", name: "Kept" },
    ]);
  });

  it("carries no id of the deleted preset, nor its name, anywhere in the page", async () => {
    const { session, doomed } = await twoPresetsEachHiddenThenOneDeleted();

    const text = await auditText(session.cookie);

    expect(text).not.toContain(doomed);
    expect(text).not.toContain("Doomed");
  });

  it("writes one preset-deleted row for a delete that was repeated, and none for one that was refused", async () => {
    const { session, doomed, kept } =
      await twoPresetsEachHiddenThenOneDeleted();

    const repeated = await DELETE_WRITE_ROUTE.ask(doomed, {
      cookie: session.cookie,
      json: { expectedOrder: [doomed, kept] },
    });
    const stale = await DELETE_WRITE_ROUTE.ask(kept, {
      cookie: session.cookie,
      json: { expectedOrder: [doomed, kept] },
    });
    const entries = await presetEntries(session.cookie);

    expect([repeated.status, stale.status]).toEqual([404, 409]);
    expect(
      entries.filter(({ action }) => action === "preset-deleted"),
    ).toHaveLength(1);
  });
});
