import { randomBytes } from "node:crypto";

import type { DesignId } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import type { OrganizationId } from "../../src/organization-directory.js";
import type {
  ShareCredential,
  ShareLinkRepository,
} from "../../src/share-link-repository.js";

/** A design of organization A, with both credentials its owner holds: each is its own statement, so each is tried. */
export interface DesignOfA {
  readonly designId: DesignId;
  readonly credentials: readonly ShareCredential[];
}

/** One `design_share_links` row as the owner reads it: the organization that stamped it, and the whole row. */
export interface RawLinkRow {
  readonly organizationId: OrganizationId;
  readonly isActive: boolean;
  readonly held: unknown;
}

/** Two repositories over one database, and the owner's way to plant and read link rows under either organization. */
export interface ShareCrossStampWorld {
  readonly organizationOfA: OrganizationId;
  readonly organizationOfB: OrganizationId;
  readonly repositoryOfA: ShareLinkRepository;
  readonly repositoryOfB: ShareLinkRepository;
  readonly aDesignOfA: () => Promise<DesignOfA>;
  /** An active link stamped with organization B's id under a design of A's: the state a global `design_id` permits
   *  before migration `0051`. */
  readonly plantLinkOfBUnder: (
    designId: DesignId,
    tokenHash: string,
  ) => Promise<void>;
  /** Every link row naming `designId`, by token hash, whichever organization stamped it. */
  readonly rawLinks: (designId: DesignId) => Promise<readonly RawLinkRow[]>;
}

/** A fresh digest per call, so one case's row never answers another's read. */
function newTokenHash(): string {
  return randomBytes(32).toString("hex");
}

/**
 * M18 W4a A-10 (plan R6), the state the two-organization cases of `share-link-repository.test.ts` do not plant: a
 * `design_share_links` row stamped with organization B under a design id that organization A's `designs` row holds.
 * `design_id` is a global key until `0051`, so the state can exist before it, and a statement that trusts either table
 * alone would open the link, report it active, or revoke it. The link opens on neither organization, A's status
 * reports no link, and A's revoke leaves the row byte-identical. Mirrors W3 ruling (e) for the thumbnail store.
 */
export function describeCrossStampedShareLinks(
  arm: string,
  newWorld: () => Promise<ShareCrossStampWorld>,
): void {
  describe(`${arm}: a link stamped B under A's design (before 0051)`, () => {
    async function aDesignOfAWithBsLink() {
      const world = await newWorld();
      const design = await world.aDesignOfA();
      const tokenHash = newTokenHash();
      await world.plantLinkOfBUnder(design.designId, tokenHash);
      const linksBefore = await world.rawLinks(design.designId);
      expect(linksBefore, "the planted link is held").toHaveLength(1);
      expect(linksBefore[0]?.organizationId, "and is B's").toBe(
        world.organizationOfB,
      );
      expect(linksBefore[0]?.isActive, "and is active").toBe(true);
      return { world, design, tokenHash, linksBefore };
    }

    it("opens on neither organization: A's read is none, because the join names A on both tables", async () => {
      const { world, tokenHash } = await aDesignOfAWithBsLink();

      expect(await world.repositoryOfA.loadShared(tokenHash)).toEqual({
        kind: "none",
      });
    });

    it("opens on neither organization: B's read is none, because the design it joins is A's", async () => {
      const { world, tokenHash } = await aDesignOfAWithBsLink();

      expect(await world.repositoryOfB.loadShared(tokenHash)).toEqual({
        kind: "none",
      });
    });

    it("reports A no active link, by either credential: A's status is authorised and inactive", async () => {
      const { world, design } = await aDesignOfAWithBsLink();
      expect(design.credentials).toHaveLength(2);

      for (const credential of design.credentials) {
        const status = await world.repositoryOfA.status({
          designId: design.designId,
          credential,
        });

        expect(status).toEqual({ active: false });
      }
    });

    it("leaves the link byte-identical under A's revoke by either credential, which still answers revoked for A's own design", async () => {
      const { world, design, linksBefore } = await aDesignOfAWithBsLink();
      expect(design.credentials).toHaveLength(2);

      for (const credential of design.credentials) {
        const outcome = await world.repositoryOfA.revoke({
          designId: design.designId,
          credential,
        });

        expect(outcome).toBe("revoked");
        expect(await world.rawLinks(design.designId)).toEqual(linksBefore);
      }
    });
  });
}
