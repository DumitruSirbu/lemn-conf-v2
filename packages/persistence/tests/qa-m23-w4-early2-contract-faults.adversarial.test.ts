import { describe, expect, it } from "vitest";

import { SignUpStoreError } from "../src/provisioning-sign-up-store.js";
import { fakeProvisioningWorld } from "./support/fake-provisioning-world.js";
import { PLANTED_FAULTS } from "./support/planted-provisioning-faults.js";
import {
  ContractCheckSkipped,
  PROVISIONING_CONTRACT,
} from "./support/provisioning-contract.js";
import {
  ConsumesOnFailureStore,
  DeletesALiveHoldSignUps,
  DeploymentFlagsOnStore,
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
  AlwaysRomanianRedirectStore,
  AlwaysRomanianRowsStore,
  worldWith,
} from "./support/qa-m23-w4-early2-support.js";
import type { WorldParts } from "./support/qa-m23-w4-early2-support.js";

/**
 * M23 W4 early stores, adversarial: faults of this review's own, planted one at a time into the fakes and run through the
 * contract. Each fault names the check that must catch it. A check that is skipped is neither a pass nor a failure: a
 * world that cannot make a check is reported as skipped, so a fault is never "caught" by a check that did not run, and
 * an honest world is never "passing" one that did not.
 */
interface Outcome {
  readonly passed: string[];
  readonly skipped: string[];
  readonly failed: { readonly name: string; readonly error: unknown }[];
}

async function outcomeOf(
  makeWorld: () => ReturnType<typeof worldWith>,
): Promise<Outcome> {
  const outcome: Outcome = { passed: [], skipped: [], failed: [] };
  for (const { name, run } of PROVISIONING_CONTRACT) {
    try {
      await run(makeWorld);
      outcome.passed.push(name);
    } catch (error) {
      if (error instanceof ContractCheckSkipped) outcome.skipped.push(name);
      else outcome.failed.push({ name, error });
    }
  }
  return outcome;
}

const outcomeWith = (parts: WorldParts) => outcomeOf(() => worldWith(parts));

interface Fault {
  readonly name: string;
  readonly parts: WorldParts;
  /** The check that must fail on it, named by a piece of its name. */
  readonly caughtBy: RegExp;
}

const FAULTS: readonly Fault[] = [
  {
    name: "the organization and its host are written in capitals",
    parts: { makeStore: (db, o) => new SlugInCapitalsStore(db, o) },
    caughtBy: /makes the organization/,
  },
  {
    name: "the new organization's language rows always say Romanian",
    parts: { makeStore: (db, o) => new AlwaysRomanianRowsStore(db, o) },
    caughtBy: /carry the sign-up's own language/,
  },
  {
    name: "the redirect always names Romanian",
    parts: { makeStore: (db, o) => new AlwaysRomanianRedirectStore(db, o) },
    caughtBy: /carry the sign-up's own language/,
  },
  {
    name: "two administrators",
    parts: { makeStore: (db, o) => new TwoAdministratorsStore(db, o) },
    caughtBy: /makes the organization/,
  },
  {
    name: "the three deployment flags set true",
    parts: { makeStore: (db, o) => new DeploymentFlagsOnStore(db, o) },
    caughtBy: /makes the organization/,
  },
  {
    name: "a settlement that reads another link's row (found by slug)",
    parts: { makeStore: (db, o) => new SettlesByTheSlugStore(db, o) },
    caughtBy: /judged by its own row/,
  },
  {
    name: "an erase that skips email_normal_form",
    parts: { makeStore: (db, o) => new ErasesButTheNormalFormStore(db, o) },
    caughtBy: /consumes the row and erases/,
  },
  {
    name: "an organization number reused after a failure",
    parts: { makeDatabase: (clock) => new ReusingIdsDatabase(clock) },
    caughtBy: /never drawn again/,
  },
  {
    name: "a failed batch is sent again once",
    parts: { makeStore: (db, o) => new RetriesOnceStore(db, o) },
    caughtBy: /sent at most once/,
  },
  {
    name: "a link that expires at this very instant is still live",
    parts: { makeStore: (db, o) => new LiveAtTheInstantStore(db, o) },
    caughtBy: /expired at the very instant/,
  },
  {
    name: "a failed batch still consumes the sign-up",
    parts: { makeStore: (db, o) => new ConsumesOnFailureStore(db, o) },
    caughtBy: /a failure at any statement/,
  },
  {
    name: "a hold deletes another visitor's live hold",
    parts: { makeSignUps: (db) => new DeletesALiveHoldSignUps(db) },
    caughtBy: /a live name is held once/,
  },
  {
    name: "the prune deletes live rows",
    parts: { makeSignUps: (db) => new PrunesLiveRowsSignUps(db) },
    caughtBy: /the prune deletes expired rows/,
  },
  {
    name: "a row lives a day and an hour",
    parts: { makeSignUps: (db) => new HoldsForTwentyFiveHoursSignUps(db) },
    caughtBy: /an expired row holds no name/,
  },
  {
    name: "a consumed row's name is held as well",
    parts: { makeSignUps: (db) => new HoldsConsumedNamesSignUps(db) },
    caughtBy: /a consumed row's name is not held/,
  },
];

describe("the honest fakes", () => {
  it("pass every check of the contract and skip none: the world offers everything the contract asks", async () => {
    const outcome = await outcomeWith({});

    expect(outcome.failed.map(({ name }) => name)).toEqual([]);
    expect(outcome.skipped).toEqual([]);
    expect(outcome.passed).toHaveLength(PROVISIONING_CONTRACT.length);
  });
});

describe("a fault of this review is failed by the check that must catch it", () => {
  it.each(FAULTS)("$name", async ({ parts, caughtBy }) => {
    const outcome = await outcomeWith(parts);

    expect(
      outcome.failed.some(({ name }) => caughtBy.test(name)),
      `failed: ${outcome.failed.map(({ name }) => name).join(" | ")}`,
    ).toBe(true);
    expect(outcome.skipped, "a skip is neither a pass nor a catch").toEqual([]);
    expect(outcome.passed.length).toBeGreaterThan(0);
  });

  it("names, for each fault, exactly one check of the contract by the piece of its name", () => {
    for (const { name, caughtBy } of FAULTS) {
      const matching = PROVISIONING_CONTRACT.filter((check) =>
        caughtBy.test(check.name),
      );

      expect(matching, name).toHaveLength(1);
    }
  });
});

describe("a skipped check counts as neither a pass nor a failure", () => {
  it("is reported as skipped by a world that cannot put a commit between a settlement's reads, and a fault that only that check catches is not failed on it", async () => {
    const withoutInterleaving = async () => {
      const world = await worldWith();
      return { ...world, commitBetweenSettlementReads: undefined };
    };

    const outcome = await outcomeOf(
      withoutInterleaving as unknown as () => ReturnType<typeof worldWith>,
    );

    expect(outcome.skipped).toEqual([
      expect.stringMatching(/reads the directory before the sign-up row/),
    ]);
    expect(outcome.failed).toEqual([]);
    expect(outcome.passed).toHaveLength(PROVISIONING_CONTRACT.length - 1);
  });
});

describe("the planted faults the developer added with the fixes are caught by the check each names, for the reason it names", () => {
  const NEW_FAULTS = [
    "a settlement that reads the row before the directory",
    "the platform's own sign-up host is provisioned as an ordinary name",
    "a hold that does not keep the process's own rules",
    "a hold that applies the tables' checks before it looks up the name",
  ];
  const planted = (fault: string) => {
    const found = PLANTED_FAULTS.find((candidate) => candidate.fault === fault);
    if (found === undefined) throw new Error(`no planted fault: ${fault}`);
    return found;
  };

  it.each(NEW_FAULTS)("%s", async (fault) => {
    const { parts, caughtBy } = planted(fault);

    const outcome = await outcomeWith(parts);
    const catching = outcome.failed.filter(({ name }) => caughtBy.test(name));

    expect(
      PROVISIONING_CONTRACT.filter(({ name }) => caughtBy.test(name)),
      "the piece of the name matches one check",
    ).toHaveLength(1);
    expect(catching).toHaveLength(1);
    expect(outcome.skipped).toEqual([]);
    expect(
      outcome.failed.map(({ name }) => name),
      "no other check is needed to catch it",
    ).toEqual(catching.map(({ name }) => name));
  });

  it("is told, by the row-before-directory fault, as 'taken' where success was owed", async () => {
    const { parts } = planted(NEW_FAULTS[0] ?? "");

    const [failure] = (await outcomeWith(parts)).failed;

    expect((failure?.error as Error).message).toMatch(/address-taken/);
    expect((failure?.error as Error).message).toMatch(/go-to-login/);
  });

  it("is told, by the sign-up-host fault, as a redirect where 'taken' was owed", async () => {
    const { parts } = planted(NEW_FAULTS[1] ?? "");

    const [failure] = (await outcomeWith(parts)).failed;

    expect((failure?.error as Error).message).toMatch(/go-to-login/);
    expect((failure?.error as Error).message).toMatch(/address-taken/);
  });

  it("is told, by the lenient-process fault, on the first row the process refuses and not on a later one", async () => {
    const { parts } = planted(NEW_FAULTS[2] ?? "");

    const [failure] = (await outcomeWith(parts)).failed;

    expect((failure?.error as Error).message).toMatch(
      /^a token hash of 63 characters/,
    );
  });

  it("is told, by the table-checks-first fault, as a refusal where 'already held' was owed", async () => {
    const { parts } = planted(NEW_FAULTS[3] ?? "");

    const [failure] = (await outcomeWith(parts)).failed;

    expect(failure?.error).toBeInstanceOf(SignUpStoreError);
  });
});

describe("every planted fault of the developer's is failed by a check its name matches, with an assertion and not with a crash", () => {
  it.each(PLANTED_FAULTS)("$fault", async ({ parts, caughtBy }) => {
    const outcome = await outcomeWith(parts);
    const catching = outcome.failed.filter(({ name }) => caughtBy.test(name));

    expect(catching.length).toBeGreaterThan(0);
    expect(outcome.skipped).toEqual([]);
    for (const { name, error } of catching) {
      const type = error instanceof Error ? error.constructor.name : "";
      expect(["AssertionError", "SignUpStoreError", "Error"], name).toContain(
        type,
      );
      expect(["TypeError", "ReferenceError", "RangeError"], name).not.toContain(
        type,
      );
    }
  });

  it("builds each world with the platform's sign-up host and the interleaving, as the honest world does", async () => {
    const world = await worldWith();

    expect(world.platformSignUpHost).toBe(`join.${world.tenantApex}`);
    expect(typeof world.commitBetweenSettlementReads).toBe("function");
    expect(await (await fakeProvisioningWorld()).organizationIds()).toEqual([]);
  });
});
