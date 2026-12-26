import { describe, expect, it } from "vitest";

import { fakeProvisioningWorld } from "./support/fake-provisioning-world.js";
import type { FakeWorldParts } from "./support/fake-provisioning-world.js";
import { PLANTED_FAULTS } from "./support/planted-provisioning-faults.js";
import {
  ContractCheckSkipped,
  PROVISIONING_CONTRACT,
} from "./support/provisioning-contract.js";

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

async function checksThatFailWith(parts: FakeWorldParts): Promise<string[]> {
  const failed: string[] = [];
  for (const { name, run } of PROVISIONING_CONTRACT) {
    try {
      await run(() => fakeProvisioningWorld(parts));
    } catch {
      failed.push(name);
    }
  }
  return failed;
}

describe("the contract fails on a planted fault", () => {
  it.each(PLANTED_FAULTS)("$fault", async ({ parts, caughtBy }) => {
    const failed = await checksThatFailWith(parts);

    expect(
      failed.some((name) => caughtBy.test(name)),
      failed.join(" | "),
    ).toBe(true);
    expect(failed.length).toBeLessThan(PROVISIONING_CONTRACT.length);
  });

  it("the honest fake fails none of the checks", async () => {
    expect(await checksThatFailWith({})).toEqual([]);
  });

  it("the faults are named once each", () => {
    const names = PLANTED_FAULTS.map(({ fault }) => fault);

    expect(new Set(names).size).toBe(names.length);
  });
});

describe("a world that cannot be exact about time", () => {
  it("is not passed on the checks that need an exact instant: they are skipped, by name", async () => {
    const skipped: string[] = [];
    const drifting = async () => ({
      ...(await fakeProvisioningWorld()),
      clockDrifts: true as const,
    });

    for (const { name, run } of PROVISIONING_CONTRACT) {
      try {
        await run(drifting);
      } catch (failure) {
        expect(failure).toBeInstanceOf(ContractCheckSkipped);
        skipped.push(name);
      }
    }

    expect(skipped).toHaveLength(2);
    expect(skipped.every((name) => name.includes("(an exact clock)"))).toBe(
      true,
    );
  });
});

describe("a world cleans up its own rows after every check, the failing ones too", () => {
  it("empties its database after a check that passes and after one that fails", async () => {
    const worlds: Awaited<ReturnType<typeof fakeProvisioningWorld>>[] = [];
    const tracked = async () => {
      const world = await fakeProvisioningWorld();
      worlds.push(world);
      return world;
    };
    const [passing] = PROVISIONING_CONTRACT;

    await passing?.run(tracked);
    const afterPassing = worlds.map(({ database }) => database.committed());
    expect(afterPassing.every(({ signUps }) => signUps.size === 0)).toBe(true);

    const failing = PROVISIONING_CONTRACT.find(({ name }) =>
      name.includes("a token hash is one row's"),
    );
    await expect(
      failing?.run(async () => {
        const world = await tracked();
        // A world that always counts a row of the name, so the check fails after the world has made its rows.
        return { ...world, signUpRowsOfSlug: () => Promise.resolve(1) };
      }),
    ).rejects.toThrow();
    expect(
      worlds.every(({ database }) => database.committed().signUps.size === 0),
    ).toBe(true);
  });
});
