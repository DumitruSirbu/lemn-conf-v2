import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";
import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import { READ_POLICY } from "@/lib/server/rate-limit/limit-policy";

import {
  DRIVER_FAILURE_MARKER,
  captureConsole,
  currentAccountWorld,
  limiterLedger,
  wireOf,
} from "../../../support/account-world";
import { EXEMPTION_LOOKUP } from "../../../support/design-routes-world";
import { expectTheCallerIsExempt } from "../../../support/kept-cap-proof";
import {
  failTheExemptionLookup,
  sendFrozen,
  sendWhileTheLookupHangs,
} from "../../../support/preset-exemption-world";
import {
  countedBy,
  exemptAdministratorCookie,
  forgetWhatWasDone,
  sessionCallsMade,
  spendBothNetworkBlocks,
  staffReadRoutes,
  startStaffReadWorld,
  type ReadInit,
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
 * What the staff reads do when the exemption cannot be read, and for every kind of caller who is not exempt: each is
 * judged by the network's block, byte for byte as a visitor is, and counted by it.
 */

const SESSION_LOOKUPS_OF_ONE_EXEMPT_ASK = [EXEMPTION_LOOKUP];
const RATE_LIMITED_BODY = '{"status":"rate-limited"}';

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

describe("an exemption lookup that cannot be read keeps the block's judgement, byte for byte as a visitor's", () => {
  type Failure = readonly [
    label: string,
    send: <Answer>(send: () => Promise<Answer>) => Promise<Answer>,
    prepare: () => void,
  ];

  const FAILURES: readonly Failure[] = [
    [
      "a lookup that rejects",
      (send) => sendFrozen(send),
      () => {
        failTheExemptionLookup();
      },
    ],
    [
      "a lookup that throws before it returns a promise",
      (send) => sendFrozen(send),
      () => {
        currentAccountWorld().intercept(EXEMPTION_LOOKUP, () => {
          throw new Error(DRIVER_FAILURE_MARKER);
        });
      },
    ],
    [
      "a lookup that never answers, until the deadline",
      (send) => sendWhileTheLookupHangs(send),
      () => undefined,
    ],
  ];

  it.each(FAILURES)(
    "%s: every read answers the exempt administrator as it answers a visitor, and the block counts it",
    async (_label, withClock, prepare) => {
      const cookie = await exemptAdministratorCookie();
      spendBothNetworkBlocks();
      const departures: string[] = [];

      for (const { name, networkPolicy, ask } of eachRoute()) {
        forgetWhatWasDone();
        const visitor = await sendFrozen(() => ask());
        prepare();
        forgetWhatWasDone();
        const exemptButUnread = await withClock(() => ask({ cookie }));
        const lookups = sessionCallsMade().filter(
          (call) => call === EXEMPTION_LOOKUP,
        );

        if (
          exemptButUnread.status !== 429 ||
          (await wireOf(exemptButUnread)) !== (await wireOf(visitor)) ||
          countedBy(networkPolicy) !== 1 ||
          lookups.length !== 1
        ) {
          departures.push(name);
        }
        currentAccountWorld().intercept(EXEMPTION_LOOKUP, (real) => real());
      }

      expect(departures).toEqual([]);
    },
  );

  it("leaks nothing of a lookup's failure to a response or a log, and never serves", async () => {
    const cookie = await exemptAdministratorCookie();
    const seen = captureConsole();
    failTheExemptionLookup();
    spendBothNetworkBlocks();

    const bodies: string[] = [];
    for (const { ask } of eachRoute()) {
      bodies.push(await (await ask({ cookie })).text());
    }

    expect(bodies.join("")).not.toContain(DRIVER_FAILURE_MARKER);
    expect(seen.everything()).not.toContain(DRIVER_FAILURE_MARKER);
  });

  it("serves an administrator whose lookup fails when the block is not spent, and counts the request in the block", async () => {
    const cookie = await exemptAdministratorCookie();
    failTheExemptionLookup();
    const departures: string[] = [];

    for (const { name, networkPolicy, ask } of eachRoute()) {
      forgetWhatWasDone();

      const answer = await ask({ cookie });

      if (answer.status !== 200 || countedBy(networkPolicy) !== 1) {
        departures.push(`${name}: ${String(answer.status)}`);
      }
    }

    expect(departures).toEqual([]);
  });

  it("remembers no failure: the next request, once the store answers, is exempt again", async () => {
    const cookie = await exemptAdministratorCookie();
    spendBothNetworkBlocks();
    failTheExemptionLookup();
    const [firstRead] = eachRoute();
    await firstRead?.ask({ cookie });
    currentAccountWorld().intercept(EXEMPTION_LOOKUP, (real) => real());
    forgetWhatWasDone();

    const recovered = await firstRead?.ask({ cookie });

    expect(recovered?.status).toBe(200);
    expect(limiterLedger.counted).not.toContain(READ_POLICY.name);
  });
});

describe("a caller who is not exempt is judged by the block on every read, whatever they carry", () => {
  async function expectEveryReadRefusedAndCounted(
    init: ReadInit,
    lookupsExpected: (calls: string[]) => boolean,
  ): Promise<string[]> {
    const departures: string[] = [];
    for (const { name, networkPolicy, ask } of eachRoute()) {
      forgetWhatWasDone();

      const answer = await ask(init);

      if (
        answer.status !== 429 ||
        countedBy(networkPolicy) !== 1 ||
        !lookupsExpected(sessionCallsMade()) ||
        (await answer.text()) !== RATE_LIMITED_BODY
      ) {
        departures.push(name);
      }
    }
    return departures;
  }

  function askedTheExemptionOnce(calls: string[]): boolean {
    return calls.join() === SESSION_LOOKUPS_OF_ONE_EXEMPT_ASK.join();
  }

  it.each(["administrator", "operator"] as const)(
    "an unconfirmed %s is refused 429 and counted by each read",
    async (role) => {
      const { session } = await signedInAs({ role, isVerified: false });
      spendBothNetworkBlocks();

      const departures = await expectEveryReadRefusedAndCounted(
        { cookie: session.cookie },
        askedTheExemptionOnce,
      );

      expect(departures).toEqual([]);
    },
  );

  it("a forged session cookie of the right shape asks the exemption once, finds none, and is refused and counted", async () => {
    spendBothNetworkBlocks();
    const wellFormed = fc.stringMatching(/^[A-Za-z0-9_-]{43}$/);

    await fc.assert(
      fc.asyncProperty(wellFormed, async (value) => {
        const departures = await expectEveryReadRefusedAndCounted(
          { cookie: `${SESSION_COOKIE_NAME}=${value}` },
          askedTheExemptionOnce,
        );

        expect(departures).toEqual([]);
      }),
      { numRuns: 20 },
    );
  });

  it("a cookie of any other shape performs no session lookup at all and is refused and counted", async () => {
    spendBothNetworkBlocks();
    const notTheShape = fc
      .stringMatching(/^[A-Za-z0-9_.~+/-]{0,90}$/)
      .filter((value) => !/^[A-Za-z0-9_-]{43}$/.test(value));

    await fc.assert(
      fc.asyncProperty(notTheShape, async (value) => {
        const departures = await expectEveryReadRefusedAndCounted(
          { cookie: `${SESSION_COOKIE_NAME}=${value}` },
          (calls) => calls.length === 0,
        );

        expect(departures).toEqual([]);
      }),
      { numRuns: 20 },
    );
  });

  describe("a session that was exempt and no longer is", () => {
    type Undo = (accountId: string) => Promise<void>;
    const UNDOS: readonly (readonly [string, Undo])[] = [
      [
        "revoked",
        (accountId) =>
          currentAccountWorld().sessions.revokeAllForAccount(accountId),
      ],
      [
        "idle past its lifetime",
        () => {
          currentAccountWorld().advance(
            (IDLE_LIFETIME_SECONDS_BY_ROLE.administrator + 60) * 1000,
          );
          return Promise.resolve();
        },
      ],
      [
        "demoted to a client",
        (accountId) => {
          currentAccountWorld().accounts.setRoleOf(accountId, "client");
          return Promise.resolve();
        },
      ],
    ];

    it.each(UNDOS)(
      "%s is refused 429 and counted by each read",
      async (_how, undo) => {
        const { account, session } = await signedInAs({
          role: "administrator",
        });
        await expectTheCallerIsExempt(session.cookie);
        await undo(account.id);
        spendBothNetworkBlocks();

        const departures = await expectEveryReadRefusedAndCounted(
          { cookie: session.cookie },
          askedTheExemptionOnce,
        );

        expect(departures).toEqual([]);
      },
    );
  });
});
