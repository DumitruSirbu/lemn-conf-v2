import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  accountRequest,
  captureConsole,
  freshAccountWorld,
  jsonOf,
} from "../../../support/account-world";
import {
  freshAuditPageWorld,
  type AuditPageWorld,
} from "../../../support/staff-audit-world";
import {
  auditNameColumnsOf,
  freshStaffPresetWorld,
  plantStaffPreset,
} from "../../../support/staff-preset-world";
import {
  DELETE_WRITE_ROUTE,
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
vi.mock("@/lib/server/staff/staff-audit-store-instance", () =>
  import("../../../support/staff-audit-world").then((world) =>
    world.staffAuditPageStoreModule(),
  ),
);

const { GET } = await import("@/app/api/staff/audit/route");

// The fake preset store commits its audit rows to the fake audit store, so after a delete the page reads every row of
// that preset as gone.

const TYPED_NAME = "Country kitchen";

let auditWorld: AuditPageWorld;

beforeEach(() => {
  freshAccountWorld();
  auditWorld = freshAuditPageWorld();
  freshStaffPresetWorld({ audit: auditWorld.store });
  auditWorld.presetColumnsOf = auditNameColumnsOf;
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

interface PresetEntryWire {
  readonly action: string;
  readonly preset?: { readonly kind: string; readonly name?: string };
}

async function presetEntriesOnThePage(
  cookie: string,
): Promise<readonly PresetEntryWire[]> {
  const answer = await GET(
    accountRequest("/api/staff/audit", {
      cookie,
      headers: { "x-forwarded-for": "192.0.2.10" },
    }),
  );
  expect(answer.status).toBe(200);
  const { events } = (await jsonOf(answer)) as {
    events: { entry: PresetEntryWire }[];
  };
  return events
    .map(({ entry }) => entry)
    .filter(({ action }) => action.startsWith("preset-"));
}

async function aPresetHiddenMovedAndDeleted() {
  const { session } = await signedInAs(
    { role: "administrator" },
    "administrator@example.test",
  );
  const first = plantStaffPreset({ sortPosition: 1, typedName: TYPED_NAME }).id;
  const second = plantStaffPreset({ sortPosition: 2 }).id;
  await VISIBILITY_WRITE_ROUTE.ask(first, {
    cookie: session.cookie,
    json: { status: "hidden" },
  });
  await MOVE_WRITE_ROUTE.ask(first, {
    cookie: session.cookie,
    json: { toPosition: 2, expectedOrder: [first, second] },
  });
  return { session, first, second };
}

describe("the staff audit read after a delete", () => {
  it("names the preset in the rows written before the delete", async () => {
    const { session } = await aPresetHiddenMovedAndDeleted();

    const entries = await presetEntriesOnThePage(session.cookie);

    expect(entries.map(({ action }) => action).sort()).toEqual([
      "preset-hidden",
      "preset-moved",
    ]);
    expect(entries.map(({ preset }) => preset)).toEqual([
      { kind: "named", name: TYPED_NAME },
      { kind: "named", name: TYPED_NAME },
    ]);
  });

  it("lists the preset-deleted row, and every earlier row of that preset, with the gone marker", async () => {
    const { session, first, second } = await aPresetHiddenMovedAndDeleted();

    const deleted = await DELETE_WRITE_ROUTE.ask(first, {
      cookie: session.cookie,
      json: { expectedOrder: [second, first] },
    });
    const entries = await presetEntriesOnThePage(session.cookie);

    expect(deleted.status).toBe(200);
    expect(entries.map(({ action }) => action).sort()).toEqual([
      "preset-deleted",
      "preset-hidden",
      "preset-moved",
    ]);
    expect(entries.map(({ preset }) => preset)).toEqual([
      { kind: "gone" },
      { kind: "gone" },
      { kind: "gone" },
    ]);
  });

  it("serves no row about a preset that a refused delete left in place", async () => {
    const { session, first, second } = await aPresetHiddenMovedAndDeleted();

    const refused = await DELETE_WRITE_ROUTE.ask(first, {
      cookie: session.cookie,
      json: { expectedOrder: [first, second] },
    });
    const entries = await presetEntriesOnThePage(session.cookie);

    expect(refused.status).toBe(409);
    expect(entries.map(({ action }) => action)).not.toContain("preset-deleted");
  });
});
