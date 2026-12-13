import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  FakeDesignClaimRepository,
  FakeDesignClaimTables,
} from "../src/fake-design-claim-repository.js";
import { describeDesignClaimsOfTwoOrganizations } from "./support/configuration-repository-two-organizations.js";
import type {
  ClaimWorld,
  Organization,
} from "./support/configuration-repository-two-organizations.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import { rejectionOf } from "./support/rejection-of.js";

const SEED = 20261213;
const NUMBER_OF_RUNS = 200;
const LONGEST_INTERLEAVING = 30;
const SLOTS = 3;
const VISITOR = "1".repeat(64);
const ACCOUNT = "A".repeat(21);
const ANOTHER_ACCOUNT = "B".repeat(21);

function repositoriesOverOneTable() {
  const tables = new FakeDesignClaimTables();
  return {
    a: new FakeDesignClaimRepository(FAKE_ORGANIZATION_A, tables),
    b: new FakeDesignClaimRepository(FAKE_ORGANIZATION_B, tables),
    tables,
  };
}

/** The fake's arm of the claim contract: A's and B's repositories over one table. */
function newFakeClaimWorld(): ClaimWorld {
  const { a, b, tables } = repositoriesOverOneTable();
  let nextId = 0;
  return {
    organizationOfA: FAKE_ORGANIZATION_A,
    organizationOfB: FAKE_ORGANIZATION_B,
    repositoryOfA: a,
    repositoryOfB: b,
    plant(organization, { visitorHash, accountId }) {
      nextId += 1;
      const id = `fake-claim-design-${String(nextId)}`;
      (organization === "a" ? a : b).seed({ id, visitorHash, accountId });
      return Promise.resolve({ id, revision: "1" });
    },
    rawRow(id) {
      const row = tables.rawRow(id);
      return Promise.resolve(
        row === undefined
          ? undefined
          : {
              organizationId: row.organizationId,
              visitorHash: row.visitorHash,
              accountId: row.accountId,
              held: row,
            },
      );
    },
  };
}

describe("FakeDesignClaimRepository", () => {
  it("counts the visitor's unclaimed designs and claims them for the account, once", async () => {
    const repository = new FakeDesignClaimRepository(FAKE_ORGANIZATION_A);
    repository.seed({ id: "first", visitorHash: VISITOR });
    repository.seed({ id: "second", visitorHash: VISITOR });
    repository.seed({
      id: "held",
      visitorHash: VISITOR,
      accountId: ANOTHER_ACCOUNT,
    });

    const before = await repository.countClaimable(VISITOR);
    const claimed = await repository.claimVisitorDesigns({
      visitorHash: VISITOR,
      accountId: ACCOUNT,
    });
    const claimedAgain = await repository.claimVisitorDesigns({
      visitorHash: VISITOR,
      accountId: ANOTHER_ACCOUNT,
    });

    expect(before).toBe(2);
    expect(claimed).toEqual(["first", "second"]);
    expect(claimedAgain).toEqual([]);
    expect(repository.accountOf("first")).toBe(ACCOUNT);
    expect(repository.accountOf("held")).toBe(ANOTHER_ACCOUNT);
  });

  it("refuses a malformed visitor hash and a malformed account id, as the Neon repository does", async () => {
    const repository = new FakeDesignClaimRepository(FAKE_ORGANIZATION_A);

    const failures = await Promise.all([
      rejectionOf(repository.countClaimable("short")),
      rejectionOf(
        repository.claimVisitorDesigns({
          visitorHash: "short",
          accountId: ACCOUNT,
        }),
      ),
      rejectionOf(
        repository.claimVisitorDesigns({
          visitorHash: VISITOR,
          accountId: "short",
        }),
      ),
    ]);

    for (const failure of failures) expect(failure).toBeInstanceOf(Error);
  });

  it("refuses to seed a design id another organization holds, and leaves that row as it was", () => {
    const { a, b, tables } = repositoriesOverOneTable();
    b.seed({ id: "shared-id", visitorHash: VISITOR });
    const rowOfB = tables.rawRow("shared-id");
    expect(rowOfB?.organizationId, "B's planted design").toBe(
      FAKE_ORGANIZATION_B,
    );

    expect(() => {
      a.seed({ id: "shared-id", visitorHash: VISITOR, accountId: ACCOUNT });
    }).toThrow(/Another organization holds a design/);

    expect(tables.rawRow("shared-id")).toEqual(rowOfB);
  });

  describeDesignClaimsOfTwoOrganizations(() =>
    Promise.resolve(newFakeClaimWorld()),
  );
});

type Operation =
  | {
      kind: "seed";
      organization: Organization;
      slot: number;
      visitor: number;
      isClaimed: boolean;
    }
  | { kind: "count"; organization: Organization; visitor: number }
  | {
      kind: "claim";
      organization: Organization;
      visitor: number;
      account: number;
    }
  | {
      kind: "accountOf";
      organization: Organization;
      pool: Organization;
      slot: number;
    };

const organizations = fc.constantFrom<Organization>("a", "b");
const slots = fc.integer({ min: 0, max: SLOTS - 1 });
// Two visitors and two accounts, shared by both organizations: a read that ignored the organization would see a rival.
const visitors = fc.integer({ min: 0, max: 1 });

const operations = fc.oneof(
  fc.record({
    kind: fc.constant("seed" as const),
    organization: organizations,
    slot: slots,
    visitor: visitors,
    isClaimed: fc.boolean(),
  }),
  fc.record({
    kind: fc.constant("count" as const),
    organization: organizations,
    visitor: visitors,
  }),
  fc.record({
    kind: fc.constant("claim" as const),
    organization: organizations,
    visitor: visitors,
    account: fc.integer({ min: 0, max: 1 }),
  }),
  fc.record({
    kind: fc.constant("accountOf" as const),
    organization: organizations,
    pool: organizations,
    slot: slots,
  }),
);

const visitorHashOf = (visitor: number): string => String(visitor).repeat(64);
const accountIdOf = (account: number): string =>
  (account === 0 ? "A" : "B").repeat(21);
const designIdOf = (pool: Organization, slot: number): string =>
  `${pool}-design-${String(slot)}`;

function answerOf(
  repository: FakeDesignClaimRepository,
  operation: Operation,
): Promise<unknown> {
  switch (operation.kind) {
    case "seed":
      repository.seed({
        id: designIdOf(operation.organization, operation.slot),
        visitorHash: visitorHashOf(operation.visitor),
        accountId: operation.isClaimed ? ACCOUNT : undefined,
      });
      return Promise.resolve("seeded");
    case "count":
      return repository.countClaimable(visitorHashOf(operation.visitor));
    case "claim":
      return repository.claimVisitorDesigns({
        visitorHash: visitorHashOf(operation.visitor),
        accountId: accountIdOf(operation.account),
      });
    case "accountOf":
      return Promise.resolve(
        repository.accountOf(designIdOf(operation.pool, operation.slot)),
      );
  }
}

async function answersOf(
  program: readonly Operation[],
  organization: Organization,
): Promise<unknown[]> {
  const { a, b } = repositoriesOverOneTable();
  const repositories = { a, b };
  const answers: unknown[] = [];
  for (const operation of program) {
    const answer = await answerOf(
      repositories[operation.organization],
      operation,
    );
    if (operation.organization === organization) answers.push(answer);
  }
  return answers;
}

describe("FakeDesignClaimRepository, bound to one of two organizations (A-16)", () => {
  it("answers each organization as a run of its own operations alone would, over any interleaving", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(operations, { maxLength: LONGEST_INTERLEAVING }),
        organizations,
        async (program, organization) => {
          const own = program.filter(
            (operation) => operation.organization === organization,
          );

          const interleaved = await answersOf(program, organization);
          const solo = await answersOf(own, organization);

          expect(interleaved).toEqual(solo);
        },
      ),
      { seed: SEED, numRuns: NUMBER_OF_RUNS },
    );
  });
});
