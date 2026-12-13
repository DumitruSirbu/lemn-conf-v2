import { fc } from "@fast-check/vitest";
import {
  DesignNotFoundError,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import type { Design, DesignId } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  FakeConfigurationRepository,
  FakeConfigurationTables,
} from "../src/fake-configuration-repository.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import { rejectionOf } from "./support/rejection-of.js";

describe("FakeConfigurationRepository", () => {
  it("mints a new id on save(null, design) and loads the same design back", async () => {
    const repository = new FakeConfigurationRepository(FAKE_ORGANIZATION_A);

    const id = await repository.save(null, KITCHEN_L_DESIGN);
    const loaded = await repository.load(id);

    expect(id).toBeTruthy();
    expect(loaded).toEqual(KITCHEN_L_DESIGN);
  });

  it("mints different ids across repeated saves of null", async () => {
    const repository = new FakeConfigurationRepository(FAKE_ORGANIZATION_A);

    const firstId = await repository.save(null, KITCHEN_L_DESIGN);
    const secondId = await repository.save(null, KITCHEN_L_DESIGN);

    expect(firstId).not.toBe(secondId);
  });

  it("overwrites the existing row when save is called with an existing id", async () => {
    const repository = new FakeConfigurationRepository(FAKE_ORGANIZATION_A);
    const id = await repository.save(null, KITCHEN_L_DESIGN);
    const updated = { ...KITCHEN_L_DESIGN, presetId: "updated-preset" };

    const returnedId = await repository.save(id, updated);
    const loaded = await repository.load(id);

    expect(returnedId).toBe(id);
    expect(loaded).toEqual(updated);
  });

  it("throws DesignNotFoundError when loading a missing id", async () => {
    const repository = new FakeConfigurationRepository(FAKE_ORGANIZATION_A);

    await expect(repository.load("missing-id")).rejects.toThrow(
      DesignNotFoundError,
    );
  });

  it("throws DesignNotFoundError when saving to an id that was never minted", async () => {
    const repository = new FakeConfigurationRepository(FAKE_ORGANIZATION_A);

    await expect(
      repository.save("never-minted", KITCHEN_L_DESIGN),
    ).rejects.toThrow(DesignNotFoundError);
  });

  it("persists nothing when a save to an unknown id is rejected", async () => {
    const repository = new FakeConfigurationRepository(FAKE_ORGANIZATION_A);

    await expect(
      repository.save("never-minted", KITCHEN_L_DESIGN),
    ).rejects.toThrow(DesignNotFoundError);
    await expect(repository.load("never-minted")).rejects.toThrow(
      DesignNotFoundError,
    );
  });
});

const SEED = 20261213;
const NUMBER_OF_RUNS = 200;
const LONGEST_INTERLEAVING = 30;
const SLOTS = 3;
const UNMINTED_ID = "an-id-no-organization-minted";
const ANOTHER_KITCHEN: Design = {
  ...KITCHEN_L_DESIGN,
  presetId: "fake-configuration-another",
};

function repositoriesOverOneTable() {
  const tables = new FakeConfigurationTables();
  return {
    a: new FakeConfigurationRepository(FAKE_ORGANIZATION_A, tables),
    b: new FakeConfigurationRepository(FAKE_ORGANIZATION_B, tables),
    tables,
  };
}

describe("FakeConfigurationRepository, bound to one of two organizations (A-7)", () => {
  it("refuses a design B holds on load, save and markByClient as it refuses an unknown id", async () => {
    const { a, b, tables } = repositoriesOverOneTable();
    const idOfB = await b.save(null, ANOTHER_KITCHEN);
    const rowOfB = tables.rawRow(idOfB);
    expect(rowOfB?.organizationId, "B's planted design").toBe(
      FAKE_ORGANIZATION_B,
    );

    const refusals = await Promise.all([
      rejectionOf(a.load(idOfB)),
      rejectionOf(a.save(idOfB, KITCHEN_L_DESIGN)),
      rejectionOf(a.load(UNMINTED_ID)),
    ]);
    const markRefusal = (() => {
      try {
        a.markByClient(idOfB, { hiddenAt: new Date(0) });
      } catch (error) {
        return error;
      }
      return undefined;
    })();

    for (const refusal of [...refusals, markRefusal]) {
      expect(refusal).toBeInstanceOf(DesignNotFoundError);
    }
    expect(tables.rawRow(idOfB)).toEqual(rowOfB);
    expect(await b.load(idOfB)).toEqual(ANOTHER_KITCHEN);
  });

  it("stamps what each organization saves with that organization, and leaves the other's design as it was", async () => {
    const { a, b, tables } = repositoriesOverOneTable();
    const idOfB = await b.save(null, ANOTHER_KITCHEN);
    const rowOfB = tables.rawRow(idOfB);
    expect(rowOfB, "B's planted design").toBeDefined();

    const idOfA = await a.save(null, KITCHEN_L_DESIGN);
    await a.save(idOfA, ANOTHER_KITCHEN);

    expect(tables.rawRow(idOfA)?.organizationId).toBe(FAKE_ORGANIZATION_A);
    expect(tables.rawRow(idOfB)).toEqual(rowOfB);
    await expect(b.load(idOfA)).rejects.toThrow(DesignNotFoundError);
  });
});

type Organization = "a" | "b";

type Operation =
  | { kind: "mint"; organization: Organization; kitchen: number }
  | {
      kind: "save";
      organization: Organization;
      pool: Organization;
      slot: number;
      kitchen: number;
    }
  | {
      kind: "load";
      organization: Organization;
      pool: Organization;
      slot: number;
    }
  | {
      kind: "mark";
      organization: Organization;
      pool: Organization;
      slot: number;
      isMarked: boolean;
    };

const organizations = fc.constantFrom<Organization>("a", "b");
const slots = fc.integer({ min: 0, max: SLOTS - 1 });
const kitchens = fc.integer({ min: 0, max: 1 });

const operations = fc.oneof(
  fc.record({
    kind: fc.constant("mint" as const),
    organization: organizations,
    kitchen: kitchens,
  }),
  fc.record({
    kind: fc.constant("save" as const),
    organization: organizations,
    pool: organizations,
    slot: slots,
    kitchen: kitchens,
  }),
  fc.record({
    kind: fc.constant("load" as const),
    organization: organizations,
    pool: organizations,
    slot: slots,
  }),
  fc.record({
    kind: fc.constant("mark" as const),
    organization: organizations,
    pool: organizations,
    slot: slots,
    isMarked: fc.boolean(),
  }),
);

const kitchenOf = (index: number): Design =>
  index === 0 ? KITCHEN_L_DESIGN : ANOTHER_KITCHEN;

/** A failure as its class: the message names the id, which differs between two runs that minted different ones. */
function nameOfFailure(failure: unknown): string {
  return failure instanceof Error ? failure.name : String(failure);
}

function settled(work: () => Promise<unknown>): Promise<unknown> {
  return work().then(
    (value) => value,
    (failure: unknown) => nameOfFailure(failure),
  );
}

/** Runs `program` over the repositories, answering each organization's operations. Ids are minted at random, so the
 *  n-th mint of an organization is what a slot names, and a slot nothing was minted into names an id nobody holds. */
async function answersOf(
  program: readonly Operation[],
  organization: Organization,
  repositories: ReturnType<typeof repositoriesOverOneTable>,
): Promise<unknown[]> {
  const minted: Record<Organization, DesignId[]> = { a: [], b: [] };
  const idOf = (pool: Organization, slot: number): DesignId =>
    minted[pool][slot] ?? UNMINTED_ID;
  const answers: unknown[] = [];
  for (const operation of program) {
    const repository = repositories[operation.organization];
    const answer = await settled(async () => {
      switch (operation.kind) {
        case "mint":
          minted[operation.organization].push(
            await repository.save(null, kitchenOf(operation.kitchen)),
          );
          return "minted";
        case "save":
          await repository.save(
            idOf(operation.pool, operation.slot),
            kitchenOf(operation.kitchen),
          );
          return "saved";
        case "load":
          return repository.load(idOf(operation.pool, operation.slot));
        case "mark":
          repository.markByClient(
            idOf(operation.pool, operation.slot),
            operation.isMarked ? { hiddenAt: new Date(0) } : {},
          );
          return "marked";
      }
    });
    if (operation.organization === organization) answers.push(answer);
  }
  return answers;
}

describe("FakeConfigurationRepository, bound to one of two organizations (A-16)", () => {
  it("answers each organization as a run of its own operations alone would, over any interleaving", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(operations, { maxLength: LONGEST_INTERLEAVING }),
        organizations,
        async (program, organization) => {
          const own = program.filter(
            (operation) => operation.organization === organization,
          );

          const interleaved = await answersOf(
            program,
            organization,
            repositoriesOverOneTable(),
          );
          const solo = await answersOf(
            own,
            organization,
            repositoriesOverOneTable(),
          );

          expect(interleaved).toEqual(solo);
        },
      ),
      { seed: SEED, numRuns: NUMBER_OF_RUNS },
    );
  });
});
