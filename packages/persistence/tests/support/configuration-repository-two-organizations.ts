import { randomBytes } from "node:crypto";

import {
  DesignNotFoundError,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import type { DesignId } from "@lemnaria/configurator-domain";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import type { DesignRevision } from "../../src/design-revision.js";
import {
  DesignWriteForbiddenError,
  NeonConfigurationRepository,
} from "../../src/neon-configuration-repository.js";
import type { DesignClaimRepository } from "../../src/neon-configuration-repository.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { rejectionOf } from "./rejection-of.js";

/** Which of the two organizations a call is made for. */
export type Organization = "a" | "b";

/** What a planted design holds. Visitor hash, write-token hash and account id are not keys, so one value of each is
 *  legal on a row of each organization until `0052`; the design's id is the key, and is always drawn here. */
export interface PlantedDesignSpec {
  readonly visitorHash: string;
  readonly writeTokenHash?: string;
  readonly accountId?: string;
  /** Updated strictly after anything a repository writes during the test, so a read that ignores the organization
   *  would answer this row first. */
  readonly isLatest?: boolean;
}

export interface PlantedDesign {
  readonly id: DesignId;
  readonly revision: DesignRevision;
}

/** A `designs` row as the owner credential reads it, whichever organization stamped it. */
export interface RawDesignRow {
  readonly organizationId: OrganizationId;
  readonly visitorHash: string | undefined;
  readonly accountId: string | undefined;
  /** The whole row, for "byte-identical" to compare: an owner arm reads every column, a fake every field it keeps. */
  readonly held: unknown;
}

/** Two repositories, A's and B's, over one database, and the owner's way to plant and read rows of either. */
export interface DesignWorld<Repository> {
  readonly organizationOfA: OrganizationId;
  readonly organizationOfB: OrganizationId;
  readonly repositoryOfA: Repository;
  readonly repositoryOfB: Repository;
  /** A design of the organization, planted as the owner credential could write it. */
  readonly plant: (
    organization: Organization,
    spec: PlantedDesignSpec,
  ) => Promise<PlantedDesign>;
  readonly rawRow: (id: DesignId) => Promise<RawDesignRow | undefined>;
}

export type ClaimWorld = DesignWorld<DesignClaimRepository>;
export type ConfigurationWorld = DesignWorld<NeonConfigurationRepository>;

/** Fresh per test: a value shared by both organizations within one test, and by no other, so one test's rows never
 *  answer another's read. */
interface SharedCredentials {
  readonly visitorHash: string;
  readonly writeTokenHash: string;
  readonly accountId: string;
}

function newSharedCredentials(): SharedCredentials {
  return {
    visitorHash: randomBytes(32).toString("hex"),
    writeTokenHash: randomBytes(32).toString("hex"),
    accountId: nanoid(),
  };
}

export function newVisitorHash(): string {
  return randomBytes(32).toString("hex");
}

export function newAccountId(): string {
  return nanoid();
}

/** The rows' own bytes: asserted held (never an empty set) and handed back for a later read to be compared with. */
async function heldRowsOf(
  world: DesignWorld<unknown>,
  ids: readonly DesignId[],
): Promise<RawDesignRow[]> {
  expect(ids.length, "at least one row is planted").toBeGreaterThan(0);
  const rows = await Promise.all(ids.map((id) => world.rawRow(id)));
  const held = rows.filter((row): row is RawDesignRow => row !== undefined);
  expect(held, "the planted rows are held").toHaveLength(ids.length);
  return held;
}

async function organizationOfRow(
  world: DesignWorld<unknown>,
  id: DesignId,
): Promise<OrganizationId | undefined> {
  return (await world.rawRow(id))?.organizationId;
}

/**
 * F-1 for the claim port (M18 W4a plan A-5): B's designs carry A's visitor hash, so a read or a write that ignored the
 * organization would reach them. Nothing here is a key. B holds three unclaimed rows and one claimed row under the
 * visitor hash A presents, and each arm asserts the planted rows are held before it compares them.
 */
export function describeDesignClaimsOfTwoOrganizations(
  newWorld: () => Promise<ClaimWorld>,
): void {
  async function worldWithSharedVisitor() {
    const world = await newWorld();
    const { visitorHash, accountId } = newSharedCredentials();
    const unclaimedOfA = [
      await world.plant("a", { visitorHash }),
      await world.plant("a", { visitorHash }),
    ];
    await world.plant("a", { visitorHash, accountId });
    const unclaimedOfB = [
      await world.plant("b", { visitorHash }),
      await world.plant("b", { visitorHash }),
      await world.plant("b", { visitorHash }),
    ];
    const claimedOfB = await world.plant("b", { visitorHash, accountId });
    const idsOfB = [...unclaimedOfB, claimedOfB].map(({ id }) => id);
    return {
      world,
      visitorHash,
      idsOfA: unclaimedOfA.map(({ id }) => id),
      unclaimedIdsOfB: unclaimedOfB.map(({ id }) => id),
      idsOfB,
      rowsOfBBefore: await heldRowsOf(world, idsOfB),
    };
  }

  describe("the claim port, bound to one of two organizations", () => {
    it("counts A's unclaimed designs of a visitor hash B shares, and B's own for B", async () => {
      const { world, visitorHash, idsOfA } = await worldWithSharedVisitor();

      expect(await world.repositoryOfA.countClaimable(visitorHash)).toBe(
        idsOfA.length,
      );
      expect(await world.repositoryOfB.countClaimable(visitorHash)).toBe(3);
    });

    it("claims A's designs alone, and leaves every row of B's byte-identical", async () => {
      const { world, visitorHash, idsOfA, idsOfB, rowsOfBBefore } =
        await worldWithSharedVisitor();
      const claimingAccount = newAccountId();

      const claimed = await world.repositoryOfA.claimVisitorDesigns({
        visitorHash,
        accountId: claimingAccount,
      });

      expect([...claimed].sort()).toEqual([...idsOfA].sort());
      expect(await heldRowsOf(world, idsOfB)).toEqual(rowsOfBBefore);
      for (const id of idsOfA) {
        expect((await world.rawRow(id))?.accountId).toBe(claimingAccount);
        expect(await organizationOfRow(world, id)).toBe(world.organizationOfA);
      }
    });

    it("leaves B's designs claimable by B after A's claim", async () => {
      const { world, visitorHash, unclaimedIdsOfB } =
        await worldWithSharedVisitor();
      await world.repositoryOfA.claimVisitorDesigns({
        visitorHash,
        accountId: newAccountId(),
      });

      const claimedByB = await world.repositoryOfB.claimVisitorDesigns({
        visitorHash,
        accountId: newAccountId(),
      });

      expect([...claimedByB].sort()).toEqual([...unclaimedIdsOfB].sort());
      expect(await world.repositoryOfA.countClaimable(visitorHash)).toBe(0);
    });
  });
}

/**
 * F-1 for the configuration repository (M18 W4a plan A-5 and A-7), Neon only: it holds the credentialed operations.
 * B's designs carry the very visitor hash, write-token hash and account id A's caller presents, and every arm presents
 * B's own valid credential for B's row. An arm that presented A's credentials would pass whether or not the statement
 * names the organization; these fail only if one statement omits it.
 */
export function describeConfigurationRepositoryOfTwoOrganizations(
  newWorld: () => Promise<ConfigurationWorld>,
): void {
  async function worldWithSharedCredentials() {
    const world = await newWorld();
    const credentials = newSharedCredentials();
    const { visitorHash, writeTokenHash, accountId } = credentials;
    const unclaimedOfA = await world.repositoryOfA.mint({
      design: KITCHEN_L_DESIGN,
      writeTokenHash,
      visitor: { kind: "fresh", visitorHash },
    });
    const claimedOfA = await world.repositoryOfA.mint({
      design: KITCHEN_L_DESIGN,
      writeTokenHash,
      visitor: { kind: "fresh", visitorHash },
      accountId,
    });
    const unclaimedOfB = await world.plant("b", {
      visitorHash,
      writeTokenHash,
      isLatest: true,
    });
    const claimedOfB = await world.plant("b", {
      ...credentials,
      isLatest: true,
    });
    const idsOfB = [unclaimedOfB, claimedOfB].map(({ id }) => id);
    return {
      world,
      ...credentials,
      unclaimedOfA,
      claimedOfA,
      unclaimedOfB,
      claimedOfB,
      idsOfB,
      rowsOfBBefore: await heldRowsOf(world, idsOfB),
    };
  }

  describe("the configuration repository, bound to one of two organizations", () => {
    it("resumes A's own newest design, though B holds a later one under the same visitor hash and account", async () => {
      const { world, visitorHash, accountId, claimedOfA } =
        await worldWithSharedCredentials();

      const byVisitor = await world.repositoryOfA.resume({ visitorHash });
      const byAccount = await world.repositoryOfA.resume({ accountId });
      const byBoth = await world.repositoryOfA.resume({
        visitorHash,
        accountId,
      });

      for (const outcome of [byVisitor, byAccount, byBoth]) {
        expect(outcome).toEqual({ kind: "found", id: claimedOfA.id });
      }
    });

    it("answers none for B's design id, whichever of B's valid credentials A presents, as for an unknown id", async () => {
      const {
        world,
        visitorHash,
        accountId,
        writeTokenHash,
        unclaimedOfA,
        unclaimedOfB,
        claimedOfB,
        idsOfB,
        rowsOfBBefore,
      } = await worldWithSharedCredentials();
      const repository = world.repositoryOfA;

      const answers = await Promise.all([
        repository.loadOwned({
          id: unclaimedOfB.id,
          accessor: { visitorHash },
        }),
        repository.loadOwned({
          id: claimedOfB.id,
          accessor: { accountId },
        }),
        repository.loadOwned({
          id: claimedOfB.id,
          accessor: { visitorHash, accountId },
        }),
        repository.loadAuthorized({
          id: unclaimedOfB.id,
          writeTokenHash,
          visitorHash,
        }),
        repository.loadEditable({
          id: unclaimedOfB.id,
          credential: { kind: "write-token", hash: writeTokenHash },
        }),
        repository.loadEditable({
          id: claimedOfB.id,
          credential: { kind: "account", accountId },
        }),
        repository.loadOwned({ id: "never-minted", accessor: { visitorHash } }),
      ]);

      for (const answer of answers) expect(answer).toEqual({ kind: "none" });
      expect(
        await repository.loadOwned({
          id: unclaimedOfA.id,
          accessor: { visitorHash },
        }),
        "A reads its own design under the same credential",
      ).toMatchObject({ kind: "found" });
      expect(await heldRowsOf(world, idsOfB)).toEqual(rowsOfBBefore);
    });

    it("refuses A's save to B's design as a forbidden write, never a conflict and never a write, on both credentials", async () => {
      const {
        world,
        visitorHash,
        accountId,
        writeTokenHash,
        unclaimedOfB,
        claimedOfB,
        idsOfB,
        rowsOfBBefore,
      } = await worldWithSharedCredentials();
      const edited = { ...KITCHEN_L_DESIGN, presetId: "edited-by-the-other" };

      const refusals = await Promise.all(
        [
          {
            ...unclaimedOfB,
            credential: { kind: "write-token", hash: writeTokenHash } as const,
          },
          {
            ...claimedOfB,
            credential: { kind: "account", accountId } as const,
          },
        ].map(({ id, revision, credential }) =>
          rejectionOf(
            world.repositoryOfA.saveAuthorized({
              id,
              design: edited,
              credential,
              expectedRevision: revision,
              requestVisitor: { kind: "present", visitorHash },
            }),
          ),
        ),
      );

      for (const refusal of refusals) {
        expect(refusal).toBeInstanceOf(DesignWriteForbiddenError);
      }
      expect(await heldRowsOf(world, idsOfB)).toEqual(rowsOfBBefore);
    });

    it("keeps A's own writes and B's apart: A's save lands stamped A, and B's rows stay as they were", async () => {
      const {
        world,
        visitorHash,
        writeTokenHash,
        unclaimedOfA,
        idsOfB,
        rowsOfBBefore,
      } = await worldWithSharedCredentials();

      const saved = await world.repositoryOfA.saveAuthorized({
        id: unclaimedOfA.id,
        design: { ...KITCHEN_L_DESIGN, presetId: "edited-by-a" },
        credential: { kind: "write-token", hash: writeTokenHash },
        expectedRevision: unclaimedOfA.revision,
        requestVisitor: { kind: "present", visitorHash },
      });

      expect(saved.id).toBe(unclaimedOfA.id);
      expect(await organizationOfRow(world, unclaimedOfA.id)).toBe(
        world.organizationOfA,
      );
      expect(await heldRowsOf(world, idsOfB)).toEqual(rowsOfBBefore);
    });

    it("rotates A's rows to the new visitor hash and leaves B's on the old one, the minted row stamped A", async () => {
      const {
        world,
        visitorHash,
        writeTokenHash,
        unclaimedOfA,
        claimedOfA,
        idsOfB,
        rowsOfBBefore,
      } = await worldWithSharedCredentials();
      const rotatedTo = newVisitorHash();

      const minted = await world.repositoryOfA.mint({
        design: KITCHEN_L_DESIGN,
        writeTokenHash,
        visitor: {
          kind: "rotate",
          visitorHash: rotatedTo,
          fromVisitorHash: visitorHash,
        },
      });

      for (const { id } of [unclaimedOfA, claimedOfA, minted]) {
        expect((await world.rawRow(id))?.visitorHash).toBe(rotatedTo);
        expect(await organizationOfRow(world, id)).toBe(world.organizationOfA);
      }
      expect(await heldRowsOf(world, idsOfB)).toEqual(rowsOfBBefore);
      for (const row of rowsOfBBefore)
        expect(row.visitorHash).toBe(visitorHash);
    });

    it("refuses the ungated read of B's design id with the error an unknown id gets, and serves B its own", async () => {
      const { world, unclaimedOfA, unclaimedOfB } =
        await worldWithSharedCredentials();

      const refusal = await rejectionOf(
        world.repositoryOfA.load(unclaimedOfB.id),
      );
      const unknown = await rejectionOf(
        world.repositoryOfA.load("never-minted"),
      );

      expect(refusal).toBeInstanceOf(DesignNotFoundError);
      expect(unknown).toBeInstanceOf(DesignNotFoundError);
      expect(await world.repositoryOfB.load(unclaimedOfB.id)).toMatchObject({
        design: KITCHEN_L_DESIGN,
      });
      expect(await world.repositoryOfA.load(unclaimedOfA.id)).toMatchObject({
        design: KITCHEN_L_DESIGN,
      });
    });
  });
}
