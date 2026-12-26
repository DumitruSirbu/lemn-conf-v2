import {
  FakeProvisioningDatabase,
  FakeProvisioningSignUpStore,
} from "@lemnaria/persistence";
import type {
  OrganizationDirectory,
  PublicSignUpStore,
} from "@lemnaria/persistence";
import { describe, expect, it } from "vitest";

import {
  pruneEveryOrganization,
  type PruneEveryOrganizationRequest,
  type SignUpPruneTarget,
} from "@/lib/server/rate-limit/prune-rate-limits";
import type { SignUpPruneFailedLine } from "@/lib/server/signup/signup-log";

import {
  HOUR_MS,
  PERSONAL_VALUES,
  plantSignUpRow,
  plantedIds,
} from "../../../support/signup-rows";
import { directoryOfLemnariaAlone } from "../organization/directory-for-tests";
import { QUIET_PLATFORM_PRUNE_TARGET } from "../../../support/quiet-platform-prune-target";
import { QUIET_SIGNUP_PRUNE_TARGET } from "../../../support/quiet-signup-prune-target";

/**
 * The sign-up step of a night, on the persistence package's fake sign-up store. What the store deletes is the
 * persistence tests' to prove; here the step is held to what it does with the store's answer: it counts, it reports
 * a failure once, it is independent of the platform step and of the organizations, and it never throws.
 */
const NOW_MS = Date.parse("2026-10-09T03:30:00.000Z");
const CONSUMED_KEPT_HOURS = 168;
const A_DAY_AGO_MS = NOW_MS - 24 * HOUR_MS;

const NO_ORGANIZATIONS: Pick<OrganizationDirectory, "listOrganizations"> = {
  listOrganizations: () => Promise.resolve([]),
};

function aNight(overrides: Partial<PruneEveryOrganizationRequest> = {}) {
  return pruneEveryOrganization({
    directory: NO_ORGANIZATIONS,
    storeOf: () => {
      throw new Error("no organization is listed");
    },
    instant: new Date(NOW_MS),
    report: () => undefined,
    platform: QUIET_PLATFORM_PRUNE_TARGET,
    signUps: QUIET_SIGNUP_PRUNE_TARGET,
    ...overrides,
  });
}

function fakeSignUpTable() {
  const database = new FakeProvisioningDatabase(() => NOW_MS);
  const store = new FakeProvisioningSignUpStore(database);
  const lines: SignUpPruneFailedLine[] = [];
  const target: SignUpPruneTarget = {
    store,
    report: (line) => lines.push(line),
  };
  return { database, store, lines, target };
}

describe("the sign-up step of a night, over the fake sign-up store", () => {
  it("removes a row that expired before this instant and keeps a live one, and answers how many it removed", async () => {
    const { database, target, lines } = fakeSignUpTable();
    plantSignUpRow(database, "live", {
      expiresAtMs: NOW_MS + HOUR_MS,
      consumedAtMs: null,
    });
    plantSignUpRow(database, "expired", {
      expiresAtMs: NOW_MS - HOUR_MS,
      consumedAtMs: null,
    });

    const outcome = await aNight({ signUps: target });

    expect(outcome.signUps).toEqual({ status: "pruned", removedAtLeast: 1 });
    expect(plantedIds(database)).toEqual(["live"]);
    expect(lines).toEqual([]);
  });

  it("removes a row that expires at this very instant: a row holds its name only while it is still ahead", async () => {
    const { database, target } = fakeSignUpTable();
    plantSignUpRow(database, "at-this-instant", {
      expiresAtMs: NOW_MS,
      consumedAtMs: null,
    });
    plantSignUpRow(database, "one-millisecond-ahead", {
      expiresAtMs: NOW_MS + 1,
      consumedAtMs: null,
    });

    const outcome = await aNight({ signUps: target });

    expect(outcome.signUps.removedAtLeast).toBe(1);
    expect(plantedIds(database)).toEqual(["one-millisecond-ahead"]);
  });

  it.each([
    ["167 hours ago, which an old link may still use", 167, true],
    ["168 hours ago, the whole week", CONSUMED_KEPT_HOURS, false],
    ["169 hours ago", 169, false],
  ])(
    "a row consumed %s (%s hours): kept is %s, whatever its own expiry says",
    async (_name, hoursAgo, isKept) => {
      const { database, target } = fakeSignUpTable();
      plantSignUpRow(database, "consumed", {
        expiresAtMs: A_DAY_AGO_MS,
        consumedAtMs: NOW_MS - hoursAgo * HOUR_MS,
      });

      const outcome = await aNight({ signUps: target });

      expect(plantedIds(database)).toEqual(isKept ? ["consumed"] : []);
      expect(outcome.signUps.removedAtLeast).toBe(isKept ? 0 : 1);
    },
  );

  it("leaves the night's own status and total to the counters: sign-up rows are counted in `signUps` alone", async () => {
    const { database, target } = fakeSignUpTable();
    plantSignUpRow(database, "expired", {
      expiresAtMs: NOW_MS - HOUR_MS,
      consumedAtMs: null,
    });

    const outcome = await aNight({
      directory: {
        listOrganizations: () => Promise.reject(new Error("down")),
      },
      signUps: target,
    });

    expect(outcome.removedAtLeast).toBe(0);
    expect(outcome.signUps.removedAtLeast).toBe(1);
  });
});

describe("the sign-up step failing", () => {
  it.each([
    ["rejects", () => Promise.reject(new Error(PERSONAL_VALUES.email))],
    [
      "throws before it returns a promise",
      () => {
        throw new Error(PERSONAL_VALUES.slug);
      },
    ],
  ])(
    "answers failed with nothing removed and one line holding only the count when the store %s, and the night does not throw",
    async (_name, pruneExpired) => {
      const lines: SignUpPruneFailedLine[] = [];

      const outcome = await aNight({
        signUps: {
          store: { pruneExpired },
          report: (line) => lines.push(line),
        },
      });

      expect(outcome.signUps).toEqual({ status: "failed", removedAtLeast: 0 });
      expect(lines).toEqual([
        { event: "signup-prune-failed", removedAtLeast: 0 },
      ]);
    },
  );

  it("answers failed when the store cannot even be made, which the route's thunk throws inside the step", async () => {
    const lines: SignUpPruneFailedLine[] = [];
    const construct = (): Pick<PublicSignUpStore, "pruneExpired"> => {
      throw new Error("the store cannot be made");
    };

    const outcome = await aNight({
      signUps: {
        store: { pruneExpired: () => construct().pruneExpired() },
        report: (line) => lines.push(line),
      },
    });

    expect(outcome.signUps.status).toBe("failed");
    expect(lines).toHaveLength(1);
  });

  it("answers failed, and does not throw, when the report throws as well", async () => {
    const outcome = await aNight({
      signUps: {
        store: { pruneExpired: () => Promise.reject(new Error("down")) },
        report: () => {
          throw new Error("the line cannot be written");
        },
      },
    });

    expect(outcome.signUps).toEqual({ status: "failed", removedAtLeast: 0 });
  });

  it("does not change the counters' answer: a night whose counters were pruned still says `pruned` of them", async () => {
    const outcome = await aNight({
      directory: directoryOfLemnariaAlone(),
      storeOf: () => ({
        pruneExpired: () => Promise.resolve(0),
        totalsOfWindow: () =>
          Promise.resolve({ buckets: 0, aboveFigure: 0, largestCount: 0 }),
      }),
      signUps: {
        store: { pruneExpired: () => Promise.reject(new Error("down")) },
        report: () => undefined,
      },
    });

    expect(outcome.status).toBe("pruned");
    expect(outcome.platform.status).toBe("pruned");
    expect(outcome.signUps.status).toBe("failed");
  });
});

describe("the sign-up step beside the other steps", () => {
  it("still prunes the sign-up table when the platform step fails", async () => {
    const { database, target } = fakeSignUpTable();
    plantSignUpRow(database, "expired", {
      expiresAtMs: NOW_MS - HOUR_MS,
      consumedAtMs: null,
    });

    const outcome = await aNight({
      platform: {
        store: { pruneExpired: () => Promise.reject(new Error("down")) },
        report: () => undefined,
      },
      signUps: target,
    });

    expect(outcome.platform.status).toBe("failed");
    expect(outcome.status).toBe("failed");
    expect(outcome.signUps).toEqual({ status: "pruned", removedAtLeast: 1 });
    expect(plantedIds(database)).toEqual([]);
  });

  it("still prunes the platform's counter when the sign-up step fails, and runs the platform step first", async () => {
    const order: string[] = [];

    const outcome = await aNight({
      platform: {
        store: {
          pruneExpired: () => {
            order.push("platform");
            return Promise.resolve(2);
          },
        },
        report: () => undefined,
      },
      signUps: {
        store: {
          pruneExpired: () => {
            order.push("signUps");
            return Promise.reject(new Error("down"));
          },
        },
        report: () => undefined,
      },
    });

    expect(outcome.platform.status).toBe("pruned");
    expect(outcome.platform.removedAtLeast).toBeGreaterThan(0);
    expect(outcome.signUps.status).toBe("failed");
    expect(order.at(-1)).toBe("signUps");
    expect(order.filter((step) => step === "signUps")).toHaveLength(1);
    expect(order.indexOf("signUps")).toBeGreaterThan(
      order.lastIndexOf("platform"),
    );
  });

  it("still prunes the sign-up table when the directory cannot list the organizations", async () => {
    const { database, target } = fakeSignUpTable();
    plantSignUpRow(database, "expired", {
      expiresAtMs: NOW_MS - HOUR_MS,
      consumedAtMs: null,
    });

    const outcome = await aNight({
      directory: {
        listOrganizations: () => Promise.reject(new Error("the directory")),
      },
      signUps: target,
    });

    expect(outcome.status).toBe("failed");
    expect(outcome.organizations).toEqual([]);
    expect(outcome.signUps).toEqual({ status: "pruned", removedAtLeast: 1 });
  });

  it("does not compile for a night that is not handed the step", () => {
    const aNightWithoutTheStep = () =>
      // @ts-expect-error -- `signUps` is required: a night without it would answer without a sign-up result.
      pruneEveryOrganization({
        directory: NO_ORGANIZATIONS,
        storeOf: () => {
          throw new Error("unused");
        },
        instant: new Date(NOW_MS),
        report: () => undefined,
        platform: QUIET_PLATFORM_PRUNE_TARGET,
      });

    expect(aNightWithoutTheStep).toBeTypeOf("function");
  });
});
