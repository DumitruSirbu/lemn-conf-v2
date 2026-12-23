import { describe, expect, it } from "vitest";

import { FakeProvisioningStore } from "../src/fake-provisioning-store.js";
import { fakeProvisioningWorld } from "./support/fake-provisioning-world.js";
import type { MakeProvisioningStore } from "./support/fake-provisioning-world.js";
import {
  ConsumedRowKeepsItsHashStore,
  PartlyMadeOrganizationStore,
  SecondOrganizationFromOneLinkStore,
  TakenAfterLostReplyStore,
  TouchesAnotherOrganizationStore,
} from "./support/planted-provisioning-faults.js";
import { PROVISIONING_CONTRACT } from "./support/provisioning-contract.js";

/**
 * The sign-up store and provisioning store contract, run on the in-memory fakes, and then on fakes with one planted
 * defect each to show the contract fails on them. A Neon implementation is run through the same list when one exists.
 */
const honestWorld = () => fakeProvisioningWorld();

describe("the fakes meet the contract", () => {
  it.each(PROVISIONING_CONTRACT.map(({ name, run }) => [name, run] as const))(
    "%s",
    async (_name, run) => {
      await run(honestWorld);
    },
  );
});

const PLANTED_FAULTS: readonly {
  readonly fault: string;
  readonly store: MakeProvisioningStore;
  readonly caughtBy: RegExp;
}[] = [
  {
    fault: "a partly made organization",
    store: (database, options) =>
      new PartlyMadeOrganizationStore(database, options),
    caughtBy: /a failure at any statement/,
  },
  {
    fault: "a consumed row that keeps its hash",
    store: (database, options) =>
      new ConsumedRowKeepsItsHashStore(database, options),
    caughtBy: /consumes the row and erases/,
  },
  {
    fault: "'taken' after a lost reply",
    store: (database, options) =>
      new TakenAfterLostReplyStore(database, options),
    caughtBy: /reply is lost is told success/,
  },
  {
    fault: "a second organization from one link",
    store: (database, options) =>
      new SecondOrganizationFromOneLinkStore(database, options),
    caughtBy: /the same link twice/,
  },
  {
    fault: "a write into another organization",
    store: (database, options) =>
      new TouchesAnotherOrganizationStore(database, options),
    caughtBy: /leaves every other organization's rows/,
  },
];

async function checksThatFailWith(
  store: MakeProvisioningStore,
): Promise<string[]> {
  const failed: string[] = [];
  for (const { name, run } of PROVISIONING_CONTRACT) {
    try {
      await run(() => fakeProvisioningWorld(store));
    } catch {
      failed.push(name);
    }
  }
  return failed;
}

describe("the contract fails on a planted fault", () => {
  it.each(PLANTED_FAULTS)("$fault", async ({ store, caughtBy }) => {
    const failed = await checksThatFailWith(store);

    expect(
      failed.some((name) => caughtBy.test(name)),
      failed.join(" | "),
    ).toBe(true);
  });

  it("and each fault is caught by its own check, not by every check at once", async () => {
    for (const { store, caughtBy } of PLANTED_FAULTS) {
      const failed = await checksThatFailWith(store);

      expect(failed.length).toBeLessThan(PROVISIONING_CONTRACT.length);
      expect(failed.some((name) => caughtBy.test(name))).toBe(true);
    }
  });

  it("the honest fake fails none of them", async () => {
    const failed = await checksThatFailWith(
      (database, options) => new FakeProvisioningStore(database, options),
    );

    expect(failed).toEqual([]);
  });
});
