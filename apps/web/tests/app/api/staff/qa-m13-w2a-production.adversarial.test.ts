import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import { ACME } from "../../../lib/server/organization/directory-for-tests";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  DRIVER_FAILURE_MARKER,
  accountRequest,
  aDesignId,
  captureConsole,
  freshAccountWorld,
  jsonOf,
} from "../../../support/account-world";
import { signedInAs } from "../../../support/staff-world";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);

// The two read routes through the REAL `getStaffPresetStore`, with no `DATABASE_URL`: only the session store is
// mocked, as `price-dashboard-usage-production.test.ts` does for the price reads.

const { GET: LIST } = await import("@/app/api/staff/presets/route");
const { GET: IMAGE } = await import("@/app/api/staff/presets/[id]/image/route");

let console_: ReturnType<typeof captureConsole>;

beforeEach(() => {
  freshAccountWorld();
  console_ = captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  vi.stubEnv("DATABASE_URL", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function list(cookie?: string) {
  return LIST(
    accountRequest("/api/staff/presets", {
      ...(cookie === undefined ? {} : { cookie }),
    }),
  );
}

function image(cookie?: string) {
  const id = aDesignId();
  return IMAGE(
    accountRequest(`/api/staff/presets/${id}/image`, {
      ...(cookie === undefined ? {} : { cookie }),
    }),
    { params: Promise.resolve({ id }) },
  );
}

describe("a read with no database to connect to", () => {
  it.each([
    ["the list", list],
    ["one image", image],
  ])(
    "answers an administrator's %s with 503, no detail, and no list or image",
    async (_title, ask) => {
      const { session } = await signedInAs({ role: "administrator" });

      const answer = await ask(session.cookie);

      expect(answer.status).toBe(503);
      expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
      expect(console_.everything()).not.toMatch(
        new RegExp(`${DRIVER_FAILURE_MARKER}|DATABASE_URL|postgres|neon`, "i"),
      );
    },
  );

  it.each([
    ["the list", list],
    ["one image", image],
  ])(
    "still refuses an operator with 403 and an anonymous caller with 401 on %s, never reaching the store",
    async (_title, ask) => {
      const { session } = await signedInAs({ role: "operator" });

      const operator = await ask(session.cookie);
      const anonymous = await ask();

      expect([operator.status, anonymous.status]).toEqual([403, 401]);
    },
  );

  it("hands every caller of one organization the one store instance, and another organization another", async () => {
    const instance = await import(
      "@/lib/server/staff/staff-preset-store-instance"
    );
    vi.stubEnv("DATABASE_URL", "postgresql://user:secret@localhost:1/none");

    const first = instance.getStaffPresetStore(LEMNARIA_ORGANIZATION_ID);
    const second = instance.getStaffPresetStore(LEMNARIA_ORGANIZATION_ID);

    expect(first).toBe(second);
    expect(instance.getStaffPresetStore(ACME.id)).not.toBe(first);
  });
});
