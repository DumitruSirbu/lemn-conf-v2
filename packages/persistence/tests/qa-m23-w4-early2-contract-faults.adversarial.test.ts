import { describe, expect, it } from "vitest";

import {
  AlwaysRomanianRedirectStore,
  AlwaysRomanianRowsStore,
  ConsumesOnFailureStore,
  DeletesALiveHoldSignUps,
  DeploymentFlagsOnStore,
  EXTRA_CONTRACT_CHECKS,
  ErasesButTheNormalFormStore,
  HoldsConsumedNamesSignUps,
  HoldsForTwentyFiveHoursSignUps,
  LiveAtTheInstantStore,
  PrunesLiveRowsSignUps,
  RetriesOnceStore,
  ReusingIdsDatabase,
  SettlesByTheSlugStore,
  SlugInCapitalsStore,
  TwoAdministratorsStore,
  worldWith,
} from "./support/qa-m23-w4-early2-support.js";
import type { WorldParts } from "./support/qa-m23-w4-early2-support.js";
import {
  PROVISIONING_CONTRACT,
  type ContractCheck,
} from "./support/provisioning-contract.js";

/**
 * M23 W4 early stores, adversarial: faults of this review's own, planted one at a time into the fakes, and run through
 * the contract the developer shipped. A fault the shipped contract does not fail is a defect the contract would let into
 * a real store. For those, the checks written here (`EXTRA_CONTRACT_CHECKS`) show what would catch it: they pass on the
 * honest fakes and fail on the fault.
 */
async function failedChecks(
  checks: readonly ContractCheck[],
  parts: WorldParts,
): Promise<string[]> {
  const failed: string[] = [];
  for (const { name, run } of checks) {
    try {
      await run(() => worldWith(parts));
    } catch {
      failed.push(name);
    }
  }
  return failed;
}

interface Fault {
  readonly name: string;
  readonly parts: WorldParts;
  /** Whether the checks of this review are needed to catch it. */
  readonly needsTheExtraChecks: boolean;
}

const FAULTS: readonly Fault[] = [
  {
    name: "the organization and its host are written in capitals",
    parts: { makeStore: (db, o) => new SlugInCapitalsStore(db, o) },
    needsTheExtraChecks: false,
  },
  {
    name: "the new organization's language rows always say Romanian",
    parts: { makeStore: (db, o) => new AlwaysRomanianRowsStore(db, o) },
    needsTheExtraChecks: true,
  },
  {
    name: "the redirect always names Romanian",
    parts: { makeStore: (db, o) => new AlwaysRomanianRedirectStore(db, o) },
    needsTheExtraChecks: true,
  },
  {
    name: "two administrators",
    parts: { makeStore: (db, o) => new TwoAdministratorsStore(db, o) },
    needsTheExtraChecks: false,
  },
  {
    name: "the three deployment flags set true",
    parts: { makeStore: (db, o) => new DeploymentFlagsOnStore(db, o) },
    needsTheExtraChecks: false,
  },
  {
    name: "a settlement that reads another link's row (found by slug)",
    parts: { makeStore: (db, o) => new SettlesByTheSlugStore(db, o) },
    needsTheExtraChecks: true,
  },
  {
    name: "an erase that skips email_normal_form",
    parts: { makeStore: (db, o) => new ErasesButTheNormalFormStore(db, o) },
    needsTheExtraChecks: false,
  },
  {
    name: "an organization number reused after a failure",
    parts: { makeDatabase: (clock) => new ReusingIdsDatabase(clock) },
    needsTheExtraChecks: true,
  },
  {
    name: "a failed batch is sent again once",
    parts: { makeStore: (db, o) => new RetriesOnceStore(db, o) },
    needsTheExtraChecks: false,
  },
  {
    name: "a link that expires at this very instant is still live",
    parts: { makeStore: (db, o) => new LiveAtTheInstantStore(db, o) },
    needsTheExtraChecks: false,
  },
  {
    name: "a failed batch still consumes the sign-up",
    parts: { makeStore: (db, o) => new ConsumesOnFailureStore(db, o) },
    needsTheExtraChecks: false,
  },
  {
    name: "a hold deletes another visitor's live hold",
    parts: { makeSignUps: (db) => new DeletesALiveHoldSignUps(db) },
    needsTheExtraChecks: false,
  },
  {
    name: "the prune deletes live rows",
    parts: { makeSignUps: (db) => new PrunesLiveRowsSignUps(db) },
    needsTheExtraChecks: false,
  },
  {
    name: "a row lives a day and an hour",
    parts: { makeSignUps: (db) => new HoldsForTwentyFiveHoursSignUps(db) },
    needsTheExtraChecks: false,
  },
  {
    name: "a consumed row's name is held as well",
    parts: { makeSignUps: (db) => new HoldsConsumedNamesSignUps(db) },
    needsTheExtraChecks: false,
  },
];

describe("the honest fakes", () => {
  it("meet the checks written in this review as well as the shipped contract", async () => {
    expect(await failedChecks(EXTRA_CONTRACT_CHECKS, {})).toEqual([]);
    expect(await failedChecks(PROVISIONING_CONTRACT, {})).toEqual([]);
  });
});

describe("a fault of this review is failed by the contract the developer shipped", () => {
  it.each(FAULTS)("$name", async ({ parts }) => {
    const failed = await failedChecks(PROVISIONING_CONTRACT, parts);

    expect(failed.length, "no shipped check fails on it").toBeGreaterThan(0);
    expect(failed.length).toBeLessThan(PROVISIONING_CONTRACT.length);
  });
});

describe("a fault the shipped contract misses is failed by the checks written here, which the honest fakes pass", () => {
  it.each(FAULTS.filter(({ needsTheExtraChecks }) => needsTheExtraChecks))(
    "$name",
    async ({ parts }) => {
      const failed = await failedChecks(EXTRA_CONTRACT_CHECKS, parts);

      expect(failed.length).toBeGreaterThan(0);
    },
  );
});
