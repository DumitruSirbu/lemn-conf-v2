import { randomBytes } from "node:crypto";

import type { DesignId } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import type { OrganizationId } from "../../src/organization-directory.js";
import type {
  ShareCredential,
  ShareLinkRepository,
} from "../../src/share-link-repository.js";
import { expectPlantRefusedBy } from "./refused-plant.js";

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
  /** An active link stamped with organization B's id under a design of A's: the state migration `0051` forbids. */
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

const SHARE_LINK_DESIGN_KEY = "design_share_links_organization_design_fkey";

/**
 * M18 W4a A-10 (plan R6) after `0051`: a `design_share_links` row stamped with organization B under a design id that
 * organization A's `designs` row holds is a state the database refuses (D12). `design_share_links` references the
 * design by `(organization_id, design_id)`, so the plant fails with 23503 on that key and no row is written. The
 * statements' joins that named both organizations are pinned by their text; what this arm keeps live is the refusal,
 * and that A's own link on the design still opens for A and for nobody else. Mirrors W3 ruling (e) for the thumbnail
 * store, whose fake arm keeps the plant. No fake arm exists here: the fake share store holds no cross-stamped link.
 */
export function describeCrossStampedShareLinksRefused(
  arm: string,
  newWorld: () => Promise<ShareCrossStampWorld>,
): void {
  describe(`${arm}: a link stamped B under A's design (refused since 0051)`, () => {
    it("refuses the plant with 23503 on the composite design key, and holds no link of B's under the design", async () => {
      const world = await newWorld();
      const design = await world.aDesignOfA();
      const [credential] = design.credentials;
      if (credential === undefined)
        throw new Error("the design has no credential");
      await world.repositoryOfA.issue({
        designId: design.designId,
        credential,
        tokenHash: newTokenHash(),
      });
      // Revoked, so that the refusal below is the foreign key's and not `0006`'s one-active-link index (23505).
      await world.repositoryOfA.revoke({
        designId: design.designId,
        credential,
      });
      expect(
        await world.rawLinks(design.designId),
        "A's own, revoked link is held",
      ).toHaveLength(1);

      await expectPlantRefusedBy(
        world.plantLinkOfBUnder(design.designId, newTokenHash()),
        SHARE_LINK_DESIGN_KEY,
      );

      const links = await world.rawLinks(design.designId);
      expect(links.map((link) => link.organizationId)).toEqual([
        world.organizationOfA,
      ]);
    });

    it("still opens A's own link for A alone, once the plant of B's was refused, by either credential", async () => {
      const world = await newWorld();
      const design = await world.aDesignOfA();
      expect(design.credentials).toHaveLength(2);
      await expectPlantRefusedBy(
        world.plantLinkOfBUnder(design.designId, newTokenHash()),
        SHARE_LINK_DESIGN_KEY,
      );

      for (const credential of design.credentials) {
        const tokenHash = newTokenHash();
        expect(
          await world.repositoryOfA.issue({
            designId: design.designId,
            credential,
            tokenHash,
          }),
        ).toBe("issued");

        expect(await world.repositoryOfA.loadShared(tokenHash)).toMatchObject({
          kind: "found",
        });
        expect(await world.repositoryOfB.loadShared(tokenHash)).toEqual({
          kind: "none",
        });
        const links = await world.rawLinks(design.designId);
        expect(links.filter((link) => link.isActive)).toHaveLength(1);
        expect(
          links.every((link) => link.organizationId === world.organizationOfA),
        ).toBe(true);
      }
    });
  });
}
