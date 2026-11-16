import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  accountRequest,
  captureConsole,
  cookieOfValue,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
  type AccountWorld,
} from "../../../support/account-world";
import {
  freshStaffPresetWorld,
  plantStaffPreset,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
import {
  PRESET_WRITE_ROUTES,
  expectNothingReached,
} from "../../../support/staff-preset-write-routes";
import { signedInAs, type StaffCaller } from "../../../support/staff-world";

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

// Who may write the presets, and the methods the two write routes answer.

let world: AccountWorld;
let presetWorld: StaffPresetWorld;
let presetId = "";

beforeEach(() => {
  world = freshAccountWorld();
  presetWorld = freshStaffPresetWorld();
  presetId = plantStaffPreset().id;
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type CallerName =
  | "anonymous"
  | "a malformed cookie"
  | "a client with a confirmed address"
  | "a client with an unconfirmed address"
  | "an operator"
  | "an operator with an unconfirmed address"
  | "an administrator"
  | "an administrator with an unconfirmed address"
  | "an administrator idle past twelve hours"
  | "an administrator whose session was revoked";

const EXPECTED_STATUS: readonly [CallerName, 200 | 401 | 403][] = [
  ["anonymous", 401],
  ["a malformed cookie", 401],
  ["a client with a confirmed address", 403],
  ["a client with an unconfirmed address", 403],
  ["an operator", 403],
  ["an operator with an unconfirmed address", 403],
  ["an administrator", 200],
  ["an administrator with an unconfirmed address", 403],
  ["an administrator idle past twelve hours", 401],
  ["an administrator whose session was revoked", 401],
];

const CALLERS_WITH_A_SESSION: Readonly<
  Partial<Record<CallerName, StaffCaller>>
> = {
  "a client with a confirmed address": { role: "client" },
  "a client with an unconfirmed address": { role: "client", isVerified: false },
  "an operator": { role: "operator" },
  "an operator with an unconfirmed address": {
    role: "operator",
    isVerified: false,
  },
  "an administrator": { role: "administrator" },
  "an administrator with an unconfirmed address": {
    role: "administrator",
    isVerified: false,
  },
  "an administrator idle past twelve hours": { role: "administrator" },
  "an administrator whose session was revoked": { role: "administrator" },
};

async function cookieOf(name: CallerName): Promise<string | undefined> {
  if (name === "anonymous") return undefined;
  if (name === "a malformed cookie") return cookieOfValue("short");
  const caller = CALLERS_WITH_A_SESSION[name];
  if (caller === undefined) throw new Error(`no caller for ${name}`);
  const { account, session } = await signedInAs(
    caller,
    `${name.replaceAll(/[^a-z]+/g, "-")}@example.test`,
  );
  if (name === "an administrator idle past twelve hours") {
    world.advance(12 * 60 * 60 * 1000 + 1000);
  }
  if (name === "an administrator whose session was revoked") {
    await world.sessions.revokeAllForAccount(account.id);
  }
  return session.cookie;
}

describe.each(PRESET_WRITE_ROUTES)(
  "the $name write: who may write",
  (route) => {
    it.each(EXPECTED_STATUS)("answers %s with %i", async (name, status) => {
      const cookie = await cookieOf(name);

      const answer = await route.ask(presetId, {
        ...(cookie === undefined ? {} : { cookie }),
        json: route.validBodyFor(presetId),
      });

      expect(answer.status).toBe(status);
      if (status === 200) {
        expect(limiterLedger.counted).toEqual(route.countedPolicyNames);
        return;
      }
      expect(await jsonOf(answer)).toEqual({
        status: status === 401 ? "unauthenticated" : "forbidden",
      });
      expect(presetWorld.calls).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
      expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
    });

    it("lets no role, capability or account in the request change the answer", async () => {
      const operator = await signedInAs({ role: "operator" });

      const answer = await route.ask(presetId, {
        cookie: operator.session.cookie,
        json: route.validBodyFor(presetId),
        headers: {
          "x-role": "administrator",
          "x-capabilities": "preset.manage",
        },
        search: "?role=administrator&capabilities=preset.manage",
      });

      expect(answer.status).toBe(403);
      expect(presetWorld.calls).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
    });
  },
);

describe.each(PRESET_WRITE_ROUTES)(
  "the $name write: other methods",
  (route) => {
    it("answers HEAD with 405, no-store headers and no body, naming POST, to an administrator and to nobody alike", async () => {
      const { session } = await signedInAs({ role: "administrator" });
      world.calls.length = 0;

      for (const cookie of [session.cookie, undefined]) {
        const answer = await route.head(
          accountRequest(route.path(presetId), {
            method: "HEAD",
            ...(cookie === undefined ? {} : { cookie }),
          }),
          { params: Promise.resolve({ id: presetId }) },
        );

        expect(answer.status).toBe(405);
        expect(answer.headers.get("cache-control")).toBe("private, no-store");
        expect(answer.headers.get("allow")).toBe("POST");
        expect(await answer.text()).toBe("");
      }
      expectNothingReached();
    });

    it("exports POST and HEAD and no other method handler", () => {
      const methods = route.exportedNames.filter((name) =>
        ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(
          name,
        ),
      );

      expect(methods.sort()).toEqual(["HEAD", "POST"]);
    });
  },
);
