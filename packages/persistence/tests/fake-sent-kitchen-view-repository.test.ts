import { fc } from "@fast-check/vitest";
import {
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
  canonicalSerializeDesign,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  FakeSentKitchenViewRepository,
  FakeSentKitchenViewTables,
} from "../src/fake-sent-kitchen-view-repository.js";
import { SentKitchenViewRepositoryError } from "../src/sent-kitchen-view-repository.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import {
  newFakeClientRequestId as newClientRequestId,
  newFakeSentKitchenViewWorld,
} from "./support/fake-sent-kitchen-view-world.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  ANOTHER_KITCHEN,
  aViewOf,
  describeSentKitchenViewRepositoryContract,
  describeSentKitchenViewRepositoryOfTwoOrganizations,
} from "./support/sent-kitchen-view-repository-contract.js";

const SEED = 20261213;
const NUMBER_OF_RUNS = 200;
const LONGEST_INTERLEAVING = 30;
const TOKEN_SLOTS = 3;

describe("FakeSentKitchenViewRepository", () => {
  describeSentKitchenViewRepositoryContract({
    createRepository: () =>
      new FakeSentKitchenViewRepository(FAKE_ORGANIZATION_A),
    newStoredClientRequestId: () => Promise.resolve(newClientRequestId()),
  });

  describeSentKitchenViewRepositoryOfTwoOrganizations(() =>
    Promise.resolve(newFakeSentKitchenViewWorld()),
  );

  it("holds the hash with the request it was recorded for, for a test to read", async () => {
    const repository = new FakeSentKitchenViewRepository(FAKE_ORGANIZATION_A);
    const view = aViewOf(newClientRequestId());

    await repository.record(view);

    expect(repository.heldViews()).toEqual([{ ...view, isRevoked: false }]);
  });

  it("answers none for a revoked view, and keeps holding it", async () => {
    const repository = new FakeSentKitchenViewRepository(FAKE_ORGANIZATION_A);
    const view = aViewOf(newClientRequestId());
    await repository.record(view);

    repository.revoke(view.tokenHash);

    expect(await repository.load(view.tokenHash)).toEqual({ kind: "none" });
    expect(repository.heldViews()).toEqual([{ ...view, isRevoked: true }]);
  });

  it("revokes only the view it is handed", async () => {
    const repository = new FakeSentKitchenViewRepository(FAKE_ORGANIZATION_A);
    const clientRequestId = newClientRequestId();
    const revoked = aViewOf(clientRequestId);
    const kept = aViewOf(clientRequestId);
    await repository.record(revoked);
    await repository.record(kept);

    repository.revoke(revoked.tokenHash);

    expect(await repository.load(kept.tokenHash)).toEqual({
      kind: "found",
      design: KITCHEN_L_DESIGN,
    });
  });

  it("refuses, as the repository error, a request its reference says is not stored, and holds nothing", async () => {
    const stored = newClientRequestId();
    const repository = new FakeSentKitchenViewRepository(FAKE_ORGANIZATION_A, {
      isRequestStored: (clientRequestId) => clientRequestId === stored,
    });

    const failure = await rejectionOf(
      repository.record(aViewOf(newClientRequestId())),
    );

    expect(failure).toBeInstanceOf(SentKitchenViewRepositoryError);
    expect((failure as SentKitchenViewRepositoryError).operation).toBe(
      "record a sent kitchen view",
    );
    expect(repository.heldViews()).toEqual([]);
    expect(await repository.record(aViewOf(stored))).toBe("recorded");
  });

  it("hands out copies, so what a test reads cannot change what it holds", async () => {
    const repository = new FakeSentKitchenViewRepository(FAKE_ORGANIZATION_A);
    const view = aViewOf(newClientRequestId());
    await repository.record(view);

    const [read] = repository.heldViews();
    (read as { isRevoked: boolean }).isRevoked = true;

    expect(await repository.load(view.tokenHash)).toEqual({
      kind: "found",
      design: KITCHEN_L_DESIGN,
    });
  });

  it("answers taken for a hash another organization holds even when it names that organization's own request", async () => {
    const { a: repositoryOfA, b: repositoryOfB } = repositoriesOverOneTable();
    const heldByB = aViewOf(newClientRequestId());
    await repositoryOfB.record(heldByB);

    expect(await repositoryOfA.record(heldByB)).toBe("taken");

    expect(repositoryOfA.heldViews()).toEqual([]);
    expect(await repositoryOfB.record(heldByB)).toBe("recorded");
  });

  it("holds only its own organization's rows to read, and revokes only its own", async () => {
    const world = newFakeSentKitchenViewWorld();
    const ofA = aViewOf(await world.newStoredClientRequestIdOf("a"));
    const ofB = aViewOf(await world.newStoredClientRequestIdOf("b"));
    await world.repositoryOfA.record(ofA);
    await world.repositoryOfB.record(ofB);
    const { repositoryOfA, repositoryOfB } = world;

    repositoryOfA.revoke(ofB.tokenHash);
    repositoryOfA.revoke(ofA.tokenHash);

    expect(repositoryOfA.heldViews()).toEqual([{ ...ofA, isRevoked: true }]);
    expect(repositoryOfB.heldViews()).toEqual([{ ...ofB, isRevoked: false }]);
    expect(await repositoryOfB.load(ofB.tokenHash)).toEqual({
      kind: "found",
      design: KITCHEN_L_DESIGN,
    });
  });
});

/**
 * A-16: a repository bound to one organization answers as if the other did not exist. Each organization draws its token
 * hashes from a pool of its own and records only from it: a hash is a global key (ADR 0197 decision 10), so one both
 * recorded would be `taken` for the second, which is the key's own answer (R5) and not a leak. It may load from either
 * pool, and a hash of the other's pool must open nothing.
 */
type Organization = "a" | "b";

type Operation =
  | {
      kind: "record";
      organization: Organization;
      slot: number;
      request: number;
      kitchen: number;
    }
  | {
      kind: "load";
      organization: Organization;
      pool: Organization;
      slot: number;
    }
  | { kind: "revoke"; organization: Organization; slot: number };

const organizations = fc.constantFrom<Organization>("a", "b");
const slots = fc.integer({ min: 0, max: TOKEN_SLOTS - 1 });

const operations = fc.oneof(
  fc.record({
    kind: fc.constant("record" as const),
    organization: organizations,
    slot: slots,
    request: fc.integer({ min: 0, max: 1 }),
    kitchen: fc.integer({ min: 0, max: 1 }),
  }),
  fc.record({
    kind: fc.constant("load" as const),
    organization: organizations,
    pool: organizations,
    slot: slots,
  }),
  fc.record({
    kind: fc.constant("revoke" as const),
    organization: organizations,
    slot: slots,
  }),
);

function tokenHashOf(pool: Organization, slot: number): string {
  return `${pool}${String(slot)}`.padStart(64, "0");
}

async function answerOf(
  repository: FakeSentKitchenViewRepository,
  operation: Operation,
): Promise<unknown> {
  switch (operation.kind) {
    case "record":
      return rejectionOrValue(
        repository.record({
          tokenHash: tokenHashOf(operation.organization, operation.slot),
          clientRequestId: `request-view-000${String(operation.request)}`,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          document: canonicalSerializeDesign(
            operation.kitchen === 0 ? KITCHEN_L_DESIGN : ANOTHER_KITCHEN,
          ),
        }),
      );
    case "load":
      return repository.load(tokenHashOf(operation.pool, operation.slot));
    case "revoke":
      repository.revoke(tokenHashOf(operation.organization, operation.slot));
      return repository.heldViews();
  }
}

/** A's and B's repositories over one table, each holding every request, so a refusal is the table's and not the request's. */
function repositoriesOverOneTable(): Record<
  Organization,
  FakeSentKitchenViewRepository
> {
  const tables = new FakeSentKitchenViewTables();
  return {
    a: new FakeSentKitchenViewRepository(FAKE_ORGANIZATION_A, { tables }),
    b: new FakeSentKitchenViewRepository(FAKE_ORGANIZATION_B, { tables }),
  };
}

function rejectionOrValue(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    (value) => value,
    (failure: unknown) => failure,
  );
}

/** The answers of `organization`'s operations in `program`, run over `repositories` in the program's order. */
async function answersOf(
  program: readonly Operation[],
  organization: Organization,
  repositories: Record<Organization, FakeSentKitchenViewRepository>,
): Promise<unknown[]> {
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

describe("FakeSentKitchenViewRepository, bound to one of two organizations (A-16)", () => {
  it("answers each organization as a run of its own operations alone would, over any interleaving", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(operations, { maxLength: LONGEST_INTERLEAVING }),
        organizations,
        async (program, organization) => {
          const ofBoth = repositoriesOverOneTable();
          const ofOne = repositoriesOverOneTable();
          const own = program.filter(
            (operation) => operation.organization === organization,
          );

          const interleaved = await answersOf(program, organization, ofBoth);
          const solo = await answersOf(own, organization, ofOne);

          expect(interleaved).toEqual(solo);
        },
      ),
      { seed: SEED, numRuns: NUMBER_OF_RUNS },
    );
  });
});
