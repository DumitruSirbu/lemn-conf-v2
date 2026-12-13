import { SESSION_TOUCH_INTERVAL_SECONDS } from "@lemnaria/persistence";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { touchCurrentSession } from "@/lib/server/account/current-session";
import { admitStaff } from "@/lib/server/staff/staff-admission";

import {
  accountRequest,
  captureConsole,
  currentAccountWorld,
  freezeAppClock,
  freshAccountWorld,
} from "../../../support/account-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { signedInAs } from "../../../support/staff-world";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);

/**
 * An admitted staff request marks the session seen only when the store would write: the lookup that admitted it already
 * knows when the session was last seen, and the store writes only a session last seen more than the touch interval ago.
 */

const TOUCH_INTERVAL_MS = SESSION_TOUCH_INTERVAL_SECONDS * 1000;

beforeEach(() => {
  freshAccountWorld();
  captureConsole();
});

function touches(): number {
  return currentAccountWorld().calls.filter((call) => call === "sessions.touch")
    .length;
}

async function admitOperatorWith(cookie: string) {
  const { cookies } = accountRequest("/api/staff/kitchens", { cookie });
  return admitStaff({
    cookies,
    event: "staff-kitchens",
    capability: "design.read.any",
  });
}

describe("admitStaff", () => {
  it("sends no touch for a session seen within the touch interval", async () => {
    const { session } = await signedInAs({ role: "operator" });

    const admission = await admitOperatorWith(session.cookie);

    expect(admission.kind).toBe("admitted");
    expect(touches()).toBe(0);
  });

  it("sends a touch for a session last seen more than the touch interval ago", async () => {
    const { session } = await signedInAs({ role: "operator" });
    freezeAppClock();
    currentAccountWorld().advance(TOUCH_INTERVAL_MS + 1);

    await admitOperatorWith(session.cookie);

    expect(touches()).toBe(1);
  });

  it("sends no touch at exactly the touch interval and one at a millisecond more", async () => {
    freezeAppClock();
    const { session } = await signedInAs({ role: "operator" });
    currentAccountWorld().advance(TOUCH_INTERVAL_MS);
    await admitOperatorWith(session.cookie);
    const touchesAtTheInterval = touches();

    currentAccountWorld().advance(1);
    await admitOperatorWith(session.cookie);

    expect([touchesAtTheInterval, touches()]).toEqual([0, 1]);
  });

  it("sends no second touch once the first has marked the session seen", async () => {
    const { session } = await signedInAs({ role: "operator" });
    freezeAppClock();
    currentAccountWorld().advance(TOUCH_INTERVAL_MS + 1);

    await admitOperatorWith(session.cookie);
    await admitOperatorWith(session.cookie);

    expect(touches()).toBe(1);
  });
});

describe("touchCurrentSession", () => {
  it("still asks the store when its caller knows no last-seen time", async () => {
    const { session } = await signedInAs({ role: "operator" });
    const { cookies } = accountRequest("/api/account/session", {
      cookie: session.cookie,
    });

    await touchCurrentSession(LEMNARIA_ORGANIZATION_ID, cookies);

    expect(touches()).toBe(1);
  });

  it("asks the store when the last-seen time it was given is not a time", async () => {
    const { session } = await signedInAs({ role: "operator" });
    const { cookies } = accountRequest("/api/account/session", {
      cookie: session.cookie,
    });

    await touchCurrentSession(
      LEMNARIA_ORGANIZATION_ID,
      cookies,
      new Date(Number.NaN),
    );

    expect(touches()).toBe(1);
  });
});
