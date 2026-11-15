import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY } from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  accountRequest,
  captureConsole,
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

// A library past the staff list's ceiling is a `503` with ONE `TooManyPresets` line per process (M13 P-10). The
// once-memory is module state: this file must hold no earlier test that announces, or the first test below counts 0.

const CEILING = 250;
const LIST_POLICY = STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY.name;

let presetWorld: StaffPresetWorld;
let console_: ReturnType<typeof captureConsole>;
let cookie = "";

beforeEach(async () => {
  freshAccountWorld();
  presetWorld = freshStaffPresetWorld();
  console_ = captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  cookie = (await signedInAs({ role: "administrator" })).session.cookie;
  limiterLedger.counted.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function list() {
  return GET(accountRequest("/api/staff/presets", { cookie }));
}

function tooManyLinesWritten(): number {
  return console_.everything().split("TooManyPresets").length - 1;
}

function plantLibrary({
  published,
  hidden,
}: {
  published: number;
  hidden: number;
}) {
  const ids: string[] = [];
  for (let planted = 0; planted < published; planted += 1) {
    ids.push(plantStaffPreset().id);
  }
  for (let planted = 0; planted < hidden; planted += 1) {
    ids.push(plantStaffPreset({ status: "hidden" }).id);
  }
  return ids;
}

describe("a library of 251 live presets", () => {
  it("answers 503 to every request, with no list, and writes exactly one line for the process", async () => {
    const ids = plantLibrary({ published: CEILING + 1, hidden: 0 });

    const answers = [await list(), await list(), await list()];

    for (const answer of answers) {
      expect(answer.status).toBe(503);
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
      expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
    }
    expect(tooManyLinesWritten()).toBe(1);
    expect(
      console_
        .accountLines()
        .filter(
          ({ event, outcome }) =>
            event === "staff-presets" && outcome === "unavailable",
        ),
    ).toHaveLength(answers.length);
    const written = console_.everything();
    expect(written).toContain("staff-preset-list");
    expect(written).not.toContain(String(CEILING + 1));
    expect(written).not.toContain(ids[0] ?? "no-id");
    expect(limiterLedger.counted).toEqual([
      LIST_POLICY,
      LIST_POLICY,
      LIST_POLICY,
    ]);
  });

  it("counts hidden presets: 250 published and one hidden is past the ceiling too", async () => {
    plantLibrary({ published: CEILING, hidden: 1 });

    const answer = await list();

    expect(answer.status).toBe(503);
  });

  it("is 200 for 249 published and one hidden, and lists them all, hidden one included", async () => {
    plantLibrary({ published: CEILING - 1, hidden: 1 });

    const answer = await list();
    const { presets } = (await jsonOf(answer)) as {
      presets: { status: string }[];
    };

    expect(answer.status).toBe(200);
    expect(presets).toHaveLength(CEILING);
    expect(presets.filter(({ status }) => status === "hidden")).toHaveLength(1);
  });

  it("is not sticky: with one preset fewer the list serves 200 again, whatever the once-memory holds", async () => {
    plantLibrary({ published: CEILING + 1, hidden: 0 });
    expect((await list()).status).toBe(503);
    const world = freshStaffPresetWorld();
    for (const held of presetWorld.fake.heldPresets().slice(1)) {
      world.fake.plant(held);
    }

    const answer = await list();

    expect(answer.status).toBe(200);
    expect(
      ((await jsonOf(answer)) as { presets: unknown[] }).presets,
    ).toHaveLength(CEILING);
  });
});
