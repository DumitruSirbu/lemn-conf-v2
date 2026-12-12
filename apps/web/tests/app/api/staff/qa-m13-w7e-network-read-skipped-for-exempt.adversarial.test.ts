import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerOfReadJudgement } from "@/lib/server/account/account-responses";
import {
  ALL_LIMIT_POLICIES,
  READ_POLICY,
  STAFF_CHANGED_COUNT_POLICY,
} from "@/lib/server/rate-limit/limit-policy";
import {
  refusalOfNetworkReadBlockUnlessExempt,
  refusalOfChangedCountLimitUnlessExempt,
} from "@/lib/server/rate-limit/limits-unless-exempt";

import { limiterLedger, wireOf } from "../../../support/account-world";
import {
  expectTheFigureThIsServedAndTheNextRefused,
  expectTheFirstRefusedWhenTheFigureIsSpent,
  type KeptCap,
} from "../../../support/kept-cap-proof";
import { DASHBOARD_ROUTES } from "../../../support/price-dashboard-requests";
import {
  countedBy,
  exemptAdministratorCookie,
  keptReadCaps,
  spendBothNetworkBlocks,
  spendTheNetworkBlock,
  staffGet,
  staffReadRoutes,
  startStaffReadWorld,
  type KeptReadCap,
} from "../../../support/staff-read-routes";
import { signedInAs } from "../../../support/staff-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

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
 * The staff reads judge the network's block before they admit anyone (ADR 0187 decisions 2 to 4): an exempt session
 * skips that judgement and is not counted by it, and every other caller is still judged by it. What they count after
 * admission binds an exempt administrator as it did. The price dashboard has no read or draft bucket.
 */

const RATE_LIMITED_BODY = { status: "rate-limited" };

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

describe("the table of staff reads", () => {
  it("holds nine distinct routes: eight under the pages' block and the poll under its own", () => {
    const reads = eachRoute();

    expect(new Set(reads.map(({ name }) => name)).size).toBe(9);
    expect(
      reads.filter(({ networkPolicy }) => networkPolicy === READ_POLICY),
    ).toHaveLength(8);
    expect(
      reads.filter(
        ({ networkPolicy }) => networkPolicy === STAFF_CHANGED_COUNT_POLICY,
      ),
    ).toHaveLength(1);
  });
});

describe("an exempt administrator, with the network's block spent", () => {
  it("is served by every staff read that judges the block before admission, and is not counted by it", async () => {
    const cookie = await exemptAdministratorCookie();
    const unserved: string[] = [];
    const countedByTheBlock: string[] = [];

    for (const { name, networkPolicy, ask } of eachRoute()) {
      spendTheNetworkBlock(networkPolicy);
      limiterLedger.counted.length = 0;

      const answer = await ask({ cookie });

      if (answer.status !== 200) {
        unserved.push(`${name}: ${String(answer.status)}`);
      }
      if (countedBy(networkPolicy) > 0) countedByTheBlock.push(name);
    }

    expect({ unserved, countedByTheBlock }).toEqual({
      unserved: [],
      countedByTheBlock: [],
    });
  });
});

describe("a client with the network's block spent", () => {
  it("is refused 429 by every one of those reads, as a visitor is, byte for byte as the account answers refuse", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    const client = (await signedInAs({ role: "client" })).session.cookie;
    const departures: string[] = [];

    for (const { name, networkPolicy, ask } of eachRoute()) {
      spendTheNetworkBlock(networkPolicy);
      limiterLedger.counted.length = 0;

      const visitor = await ask();
      const signedIn = await ask({ cookie: client });

      const retryAfterSeconds = Number(visitor.headers.get("retry-after"));
      const expected = answerOfReadJudgement({
        kind: "refuse",
        retryAfterSeconds,
      });
      if (
        expected === undefined ||
        visitor.status !== 429 ||
        (await wireOf(visitor)) !== (await wireOf(expected)) ||
        (await wireOf(signedIn)) !== (await wireOf(expected)) ||
        countedBy(networkPolicy) !== 2
      ) {
        departures.push(name);
      }
    }

    expect(departures).toEqual([]);
  });
});

describe("what an exempt session is still counted by, with the network's block spent too", () => {
  const CAP_CASES = keptReadCaps("").flatMap((cap) =>
    cap.roles.map((role) => [cap.label, role] as const),
  );

  async function theCapOf(
    label: string,
    role: "operator" | "administrator",
  ): Promise<{ readonly cap: KeptReadCap; readonly proof: KeptCap }> {
    const cap = keptReadCaps(kitchenId).find(
      (candidate) => candidate.label === label,
    );
    if (cap === undefined) throw new Error(`no cap labelled ${label}`);
    const { session } = await signedInAs({ role });
    spendBothNetworkBlocks();
    const proof: KeptCap = {
      policy: cap.policy,
      servedStatuses: [200],
      isRefusal: async (answer) =>
        JSON.stringify(await answer.clone().json()) ===
        JSON.stringify(RATE_LIMITED_BODY),
      send: () => cap.ask(session.cookie),
    };
    return { cap, proof };
  }

  it("is held to a cap for the kitchens list, a kitchen opened and in 3D, an audit page and an item-usage question", () => {
    expect(keptReadCaps(kitchenId).map(({ label }) => label)).toEqual([
      "the kitchens list",
      "a kitchen opened",
      "a kitchen opened in 3D",
      "an audit page",
      "an item-usage question",
    ]);
  });

  it.each(CAP_CASES)(
    "%s, asked by an exempt %s: the figure-th is served and the next refused, and the network's block is never counted",
    async (label, role) => {
      const { proof } = await theCapOf(label, role);

      await expectTheFigureThIsServedAndTheNextRefused(proof);

      expect(countedBy(READ_POLICY)).toBe(0);
    },
  );

  it.each(CAP_CASES)(
    "%s, asked by an exempt %s: the first request is refused when the figure is spent, by the account's bucket and not the network's",
    async (label, role) => {
      const { cap, proof } = await theCapOf(label, role);

      await expectTheFirstRefusedWhenTheFigureIsSpent(proof);

      expect(limiterLedger.counted).toEqual([cap.policy.name]);
    },
  );
});

describe("the price dashboard has no read or draft bucket", () => {
  it("lists no policy for either", () => {
    const names = ALL_LIMIT_POLICIES.map(({ name }) => name);

    expect(
      names.filter((name) => /^staff-prices?-(read|draft)\b/.test(name)),
    ).toEqual([]);
  });

  it("counts nothing for an exempt administrator on any read route or any draft route that deletes nothing", async () => {
    const cookie = await exemptAdministratorCookie();
    const counted: string[] = [];

    for (const { name, event, ask } of DASHBOARD_ROUTES) {
      if (event === "staff-price-usage") continue;
      limiterLedger.counted.length = 0;
      await ask(cookie);
      if (limiterLedger.counted.length > 0) counted.push(name);
    }

    expect(counted).toEqual([]);
  });
});

describe("the two account-style read helpers", () => {
  it("judge the poll under its own bucket and the reads under the pages': a spent poll bucket does not stop a read", async () => {
    spendTheNetworkBlock(STAFF_CHANGED_COUNT_POLICY);
    const visitor = () => staffGet("/api/staff/audit");

    const read = await refusalOfNetworkReadBlockUnlessExempt(
      LEMNARIA_ORGANIZATION_ID,
      visitor(),
    );
    const poll = await refusalOfChangedCountLimitUnlessExempt(
      LEMNARIA_ORGANIZATION_ID,
      visitor(),
    );

    expect([read, poll?.status]).toEqual([undefined, 429]);
  });

  it("answer a refusal with the whole body being the word rate-limited", async () => {
    spendTheNetworkBlock(READ_POLICY);

    const read = await refusalOfNetworkReadBlockUnlessExempt(
      LEMNARIA_ORGANIZATION_ID,
      staffGet("/api/staff/audit"),
    );

    expect(read?.status).toBe(429);
    expect(await read?.json()).toEqual(RATE_LIMITED_BODY);
  });
});
