import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ALL_LIMIT_POLICIES } from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";

import {
  DRIVER_FAILURE_MARKER,
  captureConsole,
  freshAccountWorld,
  limiterLedger,
} from "../../../support/account-world";
import {
  freshStaffActionsWorld,
  signedInStaffNamed,
} from "../../../support/staff-actions-world";
import {
  freshSeenWorld,
  type SeenWorld,
} from "../../../support/staff-seen-world";
import {
  NOTES_ROUTE,
  SEEN_ROUTE,
  STATUS_ROUTE,
  UNHIDE_ROUTE,
  type WriteRoute,
} from "../../../support/staff-write-routes";
import { freshStaffWorld, type StaffWorld } from "../../../support/staff-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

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
vi.mock("@/lib/server/staff/kitchen-change-store-instance", () =>
  import("../../../support/staff-seen-world").then((world) =>
    world.kitchenChangeStoreModule(),
  ),
);

/**
 * The note, status, unhide and seen routes consult no limiter, whatever state the limiter's store is in. The whole
 * store is spied, so a call that reuses a purpose that exists is caught as well as one that names a purpose that does
 * not.
 */

const WRITES_PER_ROUTE = 7;

let staffWorld: StaffWorld;
let seenWorld: SeenWorld;
let console_: ReturnType<typeof captureConsole>;

beforeEach(() => {
  freshAccountWorld();
  staffWorld = freshStaffWorld();
  freshStaffActionsWorld();
  seenWorld = freshSeenWorld();
  console_ = captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type StoreSpies = Readonly<
  Record<
    "recordHits" | "totalsOfWindow" | "pruneExpired",
    ReturnType<typeof vi.fn>
  >
>;

function failure(): Error {
  return new Error(DRIVER_FAILURE_MARKER);
}

const NEVER_SETTLES = () => new Promise<never>(() => undefined);

/** Every way the limiter's store can misbehave, installed over all three of its methods. */
const STORE_BEHAVIOURS: readonly (readonly [
  string,
  (spies: StoreSpies) => void,
])[] = [
  [
    "rejects every call",
    (spies) => {
      for (const spy of Object.values(spies)) {
        spy.mockImplementation(() => Promise.reject(failure()));
      }
    },
  ],
  [
    "throws synchronously from every call",
    (spies) => {
      for (const spy of Object.values(spies)) {
        spy.mockImplementation(() => {
          throw failure();
        });
      }
    },
  ],
  [
    "never answers",
    (spies) => {
      for (const spy of Object.values(spies)) {
        spy.mockImplementation(NEVER_SETTLES);
      }
    },
  ],
  [
    "answers every bucket with a count far past any figure",
    (spies) => {
      spies.recordHits.mockImplementation((buckets: readonly unknown[]) =>
        Promise.resolve(buckets.map(() => 1_000_000)),
      );
    },
  ],
];

function spiesOnTheLimiterStore(): StoreSpies {
  const store = getRateLimitStore(LEMNARIA_ORGANIZATION_ID);
  return {
    recordHits: vi.spyOn(store, "recordHits") as never,
    totalsOfWindow: vi.spyOn(store, "totalsOfWindow") as never,
    pruneExpired: vi.spyOn(store, "pruneExpired") as never,
  };
}

function callsOf(spies: StoreSpies): number {
  return Object.values(spies).reduce(
    (total, spy) => total + spy.mock.calls.length,
    0,
  );
}

async function signedInOperator() {
  return signedInStaffNamed({ role: "operator" }, "operator@example.test");
}

interface WriteUnderTest {
  readonly route: WriteRoute<string, string>;
  /** The audit action each served write leaves. */
  readonly action: string;
  readonly heldRows: () => readonly {
    readonly action: string;
    readonly designId?: string | null | undefined;
  }[];
}

const WRITES_UNDER_TEST: readonly WriteUnderTest[] = [
  {
    route: NOTES_ROUTE,
    action: "note-added",
    heldRows: () => staffWorld.audit.heldEvents(),
  },
  {
    route: STATUS_ROUTE,
    action: "status-changed",
    heldRows: () => staffWorld.audit.heldEvents(),
  },
  {
    route: UNHIDE_ROUTE,
    action: "kitchen-unhidden",
    heldRows: () => staffWorld.audit.heldEvents(),
  },
  {
    route: SEEN_ROUTE,
    action: "kitchen-seen",
    heldRows: () => seenWorld.ledger.heldEvents(),
  },
];

/** Plants a fresh kitchen on which the write is a real change, and asks the route once for it. */
async function writeOnce(
  route: WriteRoute<string, string>,
  cookie: string,
): Promise<{ readonly status: number; readonly designId: string }> {
  const designId = route.plantReady();
  return { status: (await route.ask(designId, { cookie })).status, designId };
}

describe.each(WRITES_UNDER_TEST)(
  "the $route.name route",
  ({ route, action, heldRows }) => {
    describe.each(STORE_BEHAVIOURS)(
      "when the limiter's store %s",
      (_behaviour, install) => {
        it("serves every write, asks the limiter nothing, and leaves exactly one audit row per change, on the kitchen changed", async () => {
          const { session } = await signedInOperator();
          const spies = spiesOnTheLimiterStore();
          install(spies);
          const outcomes: { status: number; designId: string }[] = [];

          for (let asked = 0; asked < WRITES_PER_ROUTE; asked += 1) {
            outcomes.push(await writeOnce(route, session.cookie));
          }

          expect(outcomes.filter(({ status }) => status >= 300)).toEqual([]);
          expect(callsOf(spies)).toBe(0);
          const rows = heldRows();
          expect(rows.map((row) => row.action)).toEqual(
            Array.from({ length: WRITES_PER_ROUTE }, () => action),
          );
          expect(rows.map((row) => row.designId)).toEqual(
            outcomes.map(({ designId }) => designId),
          );
          expect(
            console_
              .accountLines()
              .filter((line) => line.event === route.event),
          ).toHaveLength(WRITES_PER_ROUTE);
        });
      },
    );

    it("serves when the ledger marks every policy as refusing, and again when every policy is unavailable", async () => {
      const { session } = await signedInOperator();
      for (const policy of ALL_LIMIT_POLICIES) {
        limiterLedger.refusing.set(policy.name, 1);
      }
      const whileRefusing = await writeOnce(route, session.cookie);
      limiterLedger.refusing.clear();
      for (const policy of ALL_LIMIT_POLICIES) {
        limiterLedger.unavailable.add(policy.name);
      }
      const whileUnavailable = await writeOnce(route, session.cookie);

      expect(whileRefusing.status).toBeLessThan(300);
      expect(whileUnavailable.status).toBeLessThan(300);
      expect(limiterLedger.counted).toEqual([]);
      expect(heldRows()).toHaveLength(2);
    });

    it("is never answered 429 or 503 with every policy's counter already at its figure", async () => {
      const { session } = await signedInOperator();
      for (const policy of ALL_LIMIT_POLICIES) {
        limiterLedger.preload(policy.name, policy.figure);
      }
      const statuses: number[] = [];

      for (let asked = 0; asked < WRITES_PER_ROUTE; asked += 1) {
        statuses.push((await writeOnce(route, session.cookie)).status);
      }

      expect(
        statuses.filter((status) => status === 429 || status >= 500),
      ).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
    });
  },
);
