import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY,
  STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY,
} from "@/lib/server/rate-limit/limit-policy";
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

const listModule = await import("@/app/api/staff/presets/route");
const imageModule = await import("@/app/api/staff/presets/[id]/image/route");

// The table of who may read the presets is written out, not derived from `isCapabilityHeld`, so a change to who may
// arrange them is made here on purpose. A refusal asks no store and counts no bucket.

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

interface StaffPresetRoute {
  readonly title: string;
  readonly path: () => string;
  readonly policyName: string;
  readonly get: (request: NextRequest) => Response | Promise<Response>;
}

const ROUTES: readonly StaffPresetRoute[] = [
  {
    title: "the list",
    path: () => "/api/staff/presets",
    policyName: STAFF_PRESETS_LIST_BY_ACCOUNT_POLICY.name,
    get: (request) => listModule.GET(request),
  },
  {
    title: "one image",
    path: () => `/api/staff/presets/${presetId}/image`,
    policyName: STAFF_PRESET_IMAGE_BY_ACCOUNT_POLICY.name,
    get: (request) =>
      imageModule.GET(request, { params: Promise.resolve({ id: presetId }) }),
  },
];

describe.each(ROUTES)("$title", (route) => {
  it.each(EXPECTED_STATUS)("answers %s with %i", async (name, status) => {
    const cookie = await cookieOf(name);
    const request = accountRequest(route.path(), {
      ...(cookie === undefined ? {} : { cookie }),
    });

    const answer = await route.get(request);

    expect(answer.status).toBe(status);
    if (status === 200) {
      expect(limiterLedger.counted).toEqual([route.policyName]);
      return;
    }
    expect(await jsonOf(answer)).toEqual({
      status: status === 401 ? "unauthenticated" : "forbidden",
    });
    expect(presetWorld.calls).toEqual([]);
    expect(limiterLedger.counted).toEqual([]);
  });

  it("lets no role, capability or account in the request change the answer", async () => {
    const operator = await signedInAs({ role: "operator" });
    const administrator = await signedInAs(
      { role: "administrator" },
      "admin@example.test",
    );
    const claims = {
      headers: {
        "x-role": "administrator",
        "x-capabilities": "preset.manage",
        authorization: `Bearer ${administrator.account.id}`,
      },
      search: "?role=administrator&capabilities=preset.manage",
    };

    const asOperator = await route.get(
      accountRequest(route.path(), { cookie: operator.session.cookie }),
    );
    const asOperatorClaiming = await route.get(
      accountRequest(route.path(), {
        cookie: operator.session.cookie,
        ...claims,
      }),
    );
    const asAdministratorClaiming = await route.get(
      accountRequest(route.path(), {
        cookie: administrator.session.cookie,
        headers: { "x-role": "client" },
      }),
    );

    expect([asOperator.status, asOperatorClaiming.status]).toEqual([403, 403]);
    expect(asAdministratorClaiming.status).toBe(200);
  });
});

/** The handler is declared with no parameters; the framework hands every handler the request and its context, so a
 *  handler that delegated to `GET` would have both to work with, and is called with both here. */
type FrameworkHandler = (
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) => Response | Promise<Response>;

describe("HEAD", () => {
  function headOf(
    handler: FrameworkHandler,
    path: string,
    cookie: string | undefined,
  ) {
    const request = accountRequest(path, {
      method: "HEAD",
      ...(cookie === undefined ? {} : { cookie }),
    });
    return handler(request, { params: Promise.resolve({ id: presetId }) });
  }

  const HEAD_CASES: readonly (readonly [
    string,
    () => string,
    FrameworkHandler,
  ])[] = [
    ["the list", () => "/api/staff/presets", listModule.HEAD],
    [
      "one image",
      () => `/api/staff/presets/${presetId}/image`,
      imageModule.HEAD,
    ],
  ];

  it.each(HEAD_CASES)(
    "on %s answers 405 with no-store headers and no body, to an administrator and to nobody alike",
    async (_title, path, handler) => {
      const { session } = await signedInAs({ role: "administrator" });

      const signedIn = await headOf(handler, path(), session.cookie);
      const anonymous = await headOf(handler, path(), undefined);

      for (const answer of [signedIn, anonymous]) {
        expect(answer.status).toBe(405);
        expect(answer.headers.get("cache-control")).toBe("private, no-store");
        expect(answer.headers.get("allow")).toBe("GET");
        expect(await answer.text()).toBe("");
      }
    },
  );

  it("reads no session, counts no bucket and asks no store", async () => {
    const { session } = await signedInAs({ role: "administrator" });
    world.calls.length = 0;
    limiterLedger.counted.length = 0;

    await headOf(listModule.HEAD, "/api/staff/presets", session.cookie);
    await headOf(
      imageModule.HEAD,
      `/api/staff/presets/${presetId}/image`,
      session.cookie,
    );

    expect(world.calls).toEqual([]);
    expect(presetWorld.calls).toEqual([]);
    expect(limiterLedger.counted).toEqual([]);
  });
});
