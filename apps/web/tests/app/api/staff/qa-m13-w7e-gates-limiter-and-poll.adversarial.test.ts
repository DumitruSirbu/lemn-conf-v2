import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import {
  READ_POLICY,
  STAFF_CHANGED_COUNT_POLICY,
} from "@/lib/server/rate-limit/limit-policy";

import {
  currentAccountWorld,
  freezeAppClock,
  jsonOf,
  limiterLedger,
} from "../../../support/account-world";
import { EXEMPTION_LOOKUP } from "../../../support/design-routes-world";
import { expectTheCallerIsExempt } from "../../../support/kept-cap-proof";
import {
  countedBy,
  exemptAdministratorCookie,
  forgetWhatWasDone,
  keptReadCaps,
  routeNamed,
  spendBothNetworkBlocks,
  staffReadRoutes,
  startStaffReadWorld,
} from "../../../support/staff-read-routes";
import { signedInAs } from "../../../support/staff-world";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-kitchen-reader-instance", () =>
  import("../../../support/staff-world").then((world) =>
    world.staffKitchenReaderModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-audit-store-instance", () =>
  import("../../../support/staff-world").then((world) =>
    world.staffAuditStoreModule(),
  ),
);
vi.mock("@/lib/server/price-stores", () =>
  import("../../../support/price-dashboard-world").then((world) =>
    world.priceStoresModule(),
  ),
);
vi.mock("@/lib/server/price-dashboard/bulk-planner", () =>
  import("../../../support/test-bulk-planner").then((world) =>
    world.bulkPlannerModule(),
  ),
);

/**
 * What the exemption does not change on the staff reads: the capability gate, a limiter that cannot count, and the
 * menu counter's poll, which keeps no session alive.
 */

const SESSION_TOUCH = "sessions.touch";

/** What an operator is answered with by each read once admitted: the capability gate's own answer. */
const OPERATOR_IS_ANSWERED: Readonly<Record<string, number>> = {
  "GET /api/staff/prices": 403,
  "GET /api/staff/prices/versions": 403,
  "GET /api/staff/prices/versions/{id}": 403,
  "GET /api/staff/prices/defaults": 403,
  "GET /api/staff/kitchens": 200,
  "GET /api/staff/kitchens/{id}": 200,
  "GET /api/staff/kitchens/{id}/3d": 200,
  "GET /api/staff/audit": 403,
  "GET /api/staff/kitchens/changed-count": 200,
};

let kitchenId: string;

beforeEach(async () => {
  ({ kitchenId } = await startStaffReadWorld());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function eachRoute() {
  return staffReadRoutes(kitchenId);
}

describe("the exemption never lifts a capability gate", () => {
  it("answers an exempt operator exactly as it does with the block unspent: the gate's own answer, and no block counted", async () => {
    const { session } = await signedInAs({ role: "operator" });
    await expectTheCallerIsExempt(session.cookie);
    const unspent: Record<string, number> = {};
    for (const { name, ask } of eachRoute()) {
      unspent[name] = (await ask({ cookie: session.cookie })).status;
    }
    spendBothNetworkBlocks();
    forgetWhatWasDone();

    const spent: Record<string, number> = {};
    for (const { name, ask } of eachRoute()) {
      spent[name] = (await ask({ cookie: session.cookie })).status;
    }

    expect(Object.keys(OPERATOR_IS_ANSWERED).sort()).toEqual(
      eachRoute()
        .map(({ name }) => name)
        .sort(),
    );
    expect(unspent).toEqual(OPERATOR_IS_ANSWERED);
    expect(spent).toEqual(OPERATOR_IS_ANSWERED);
    expect(countedBy(READ_POLICY)).toBe(0);
    expect(countedBy(STAFF_CHANGED_COUNT_POLICY)).toBe(0);
  });
});

describe("a limiter that cannot count", () => {
  it("leaves the reads as they were, failing open before admission: a visitor is 401, a client and an unconfirmed administrator 403, the exempt administrator 200 uncounted", async () => {
    const client = (await signedInAs({ role: "client" })).session.cookie;
    const unconfirmed = (
      await signedInAs(
        { role: "administrator", isVerified: false },
        "unconfirmed@example.test",
      )
    ).session.cookie;
    const exempt = await exemptAdministratorCookie();
    limiterLedger.unavailable.add(READ_POLICY.name);
    limiterLedger.unavailable.add(STAFF_CHANGED_COUNT_POLICY.name);
    const departures: string[] = [];

    for (const { name, networkPolicy, ask } of eachRoute()) {
      forgetWhatWasDone();
      const statuses = [
        (await ask()).status,
        (await ask({ cookie: client })).status,
        (await ask({ cookie: unconfirmed })).status,
      ];
      const attemptedForTheOthers = countedBy(networkPolicy);
      forgetWhatWasDone();
      const exemptStatus = (await ask({ cookie: exempt })).status;
      const countedForTheExempt = countedBy(networkPolicy);

      const observed = [
        ...statuses,
        exemptStatus,
        attemptedForTheOthers,
        countedForTheExempt,
      ];
      if (observed.join() !== [401, 403, 403, 200, 3, 0].join()) {
        departures.push(`${name}: ${observed.join()}`);
      }
    }

    expect(departures).toEqual([]);
  });

  it("fails closed on a kept per-account bucket that cannot count, for the exempt administrator too, and never counts the block", async () => {
    const cookie = await exemptAdministratorCookie();
    const caps = keptReadCaps(kitchenId);
    for (const { policy } of caps) limiterLedger.unavailable.add(policy.name);
    spendBothNetworkBlocks();

    const answers = [];
    for (const { ask } of caps) {
      const answer = await ask(cookie);
      answers.push([answer.status, await jsonOf(answer)]);
    }

    expect(answers).toEqual(caps.map(() => [503, { status: "unavailable" }]));
    expect(countedBy(READ_POLICY)).toBe(0);
  });
});

describe("a poll keeps no session alive, an exempt administrator's included", () => {
  const IDLE_MS = IDLE_LIFETIME_SECONDS_BY_ROLE.administrator * 1000;
  const POLL = "GET /api/staff/kitchens/changed-count";
  const LIST = "GET /api/staff/kitchens";

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-16T10:00:00.000Z"));
  });

  function callsOf(call: string): number {
    return currentAccountWorld().calls.filter((made) => made === call).length;
  }

  it("asks the exemption for each poll, touches nothing, and once the session has lapsed the block that was skipped judges it", async () => {
    const cookie = await exemptAdministratorCookie();
    freezeAppClock();
    const poll = routeNamed(eachRoute(), POLL);
    spendBothNetworkBlocks();

    currentAccountWorld().advance(IDLE_MS - 60_000);
    const justInside = await poll.ask({ cookie });
    currentAccountWorld().advance(IDLE_MS - 60_000);
    const afterPollsOnly = await poll.ask({ cookie });

    expect([justInside.status, afterPollsOnly.status]).toEqual([200, 429]);
    expect(callsOf(SESSION_TOUCH)).toBe(0);
    expect(callsOf(EXEMPTION_LOOKUP)).toBe(2);
  });

  it("is exempt while live, then 401 once idle past its lifetime, with the block unspent", async () => {
    const cookie = await exemptAdministratorCookie();
    freezeAppClock();
    const poll = routeNamed(eachRoute(), POLL);

    currentAccountWorld().advance(IDLE_MS - 60_000);
    const justInside = await poll.ask({ cookie });
    currentAccountWorld().advance(IDLE_MS - 60_000);
    const afterPollsOnly = await poll.ask({ cookie });

    expect([justInside.status, afterPollsOnly.status]).toEqual([200, 401]);
    expect(callsOf(SESSION_TOUCH)).toBe(0);
    expect(callsOf(EXEMPTION_LOOKUP)).toBe(2);
  });

  it("contrasts with a person's own read by the same exempt administrator, which does touch the session", async () => {
    const cookie = await exemptAdministratorCookie();
    freezeAppClock();
    const list = routeNamed(eachRoute(), LIST);

    currentAccountWorld().advance(IDLE_MS - 60_000);
    const answer = await list.ask({ cookie });

    expect(answer.status).toBe(200);
    expect(callsOf(SESSION_TOUCH)).toBe(1);
  });
});
