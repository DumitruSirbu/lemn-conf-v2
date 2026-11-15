import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  captureConsole,
  freshAccountWorld,
  limiterLedger,
  seedSession,
} from "../../../support/account-world";
import {
  freshStaffActionsWorld,
  signedInStaffNamed,
  type StaffActionsWorld,
} from "../../../support/staff-actions-world";
import {
  MANY_WRITES,
  WRITE_ROUTES,
  type WriteRoute,
} from "../../../support/staff-write-routes";
import {
  freshStaffWorld,
  signedInAs,
  type StaffWorld,
} from "../../../support/staff-world";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-kitchen-actions-store-instance", () =>
  import("../../../support/staff-actions-world").then((world) =>
    world.staffKitchenActionsStoreModule(),
  ),
);

/**
 * The staff write routes (note, status, unhide) count nothing in any bucket: an admitted, valid write is never answered
 * `429`, whichever session or account sends it, and each one the store accepts leaves its audit row. A caller refused
 * before admission is refused and writes nothing.
 */

let staffWorld: StaffWorld;
let actions: StaffActionsWorld;

beforeEach(() => {
  freshAccountWorld();
  staffWorld = freshStaffWorld();
  actions = freshStaffActionsWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function signedInOperator(email = "operator@example.test") {
  return signedInStaffNamed({ role: "operator" }, email);
}

async function askMany(
  route: WriteRoute,
  id: string,
  cookie: string,
  count: number,
): Promise<number[]> {
  const statuses: number[] = [];
  for (let asked = 0; asked < count; asked += 1) {
    statuses.push((await route.ask(id, { cookie })).status);
  }
  return statuses;
}

describe.each(WRITE_ROUTES)("$name", (route) => {
  it("is never answered 429 however many writes are made, counts no bucket, and asks the store every time", async () => {
    const { session } = await signedInOperator();
    const id = route.plantReady();

    const statuses = await askMany(route, id, session.cookie, MANY_WRITES);

    expect(statuses.filter((status) => status === 429)).toEqual([]);
    expect(statuses.filter((status) => status >= 500)).toEqual([]);
    expect(statuses[0]).toBeLessThan(300);
    expect(limiterLedger.counted).toEqual([]);
    expect(actions.calls).toHaveLength(MANY_WRITES);
    expect(staffWorld.audit.heldEvents()).toHaveLength(
      statuses.filter((status) => status < 300).length,
    );
  });

  it("is not limited for a second session of the same account, nor for a second account", async () => {
    const first = await signedInOperator("first@example.test");
    const second = await signedInOperator("second@example.test");
    const otherSessionOfFirst = await seedSession(first.account);
    const id = route.plantReady();

    const statuses = [
      ...(await askMany(route, id, first.session.cookie, MANY_WRITES)),
      ...(await askMany(route, id, otherSessionOfFirst.cookie, MANY_WRITES)),
      ...(await askMany(route, id, second.session.cookie, MANY_WRITES)),
    ];

    expect(statuses).not.toContain(429);
    expect(limiterLedger.counted).toEqual([]);
  });

  it("still refuses a caller that is refused before admission, and writes nothing for it", async () => {
    const client = await signedInAs({ role: "client" });
    const id = route.plantReady();

    const asClient = await route.ask(id, { cookie: client.session.cookie });
    const anonymous = await route.ask(id, { cookie: "" });

    expect([asClient.status, anonymous.status]).toEqual([403, 401]);
    expect(actions.calls).toEqual([]);
    expect(staffWorld.audit.heldEvents()).toEqual([]);
  });
});
