import { describe, expect, it } from "vitest";

import type { ThumbnailToStore } from "../../src/design-thumbnail-store.js";
import type {
  PlantedDesign,
  ThumbnailWorld,
} from "./design-thumbnail-store-contract.js";
import { expectPlantRefusedBy } from "./refused-plant.js";
import type { ForbiddenState } from "./refused-plant.js";
import { taggedWebp } from "./valid-thumbnail-bytes.js";

const FIRST_TAG = 5;
const SECOND_TAG = 6;

function writeBy(
  design: PlantedDesign,
  credential: ThumbnailToStore["credential"],
  revision: string,
  tag: number,
): ThumbnailToStore {
  return {
    designId: design.id,
    credential,
    revision,
    image: taggedWebp(tag),
    type: "image/webp",
  };
}

const tokenOf = (design: PlantedDesign): ThumbnailToStore["credential"] => ({
  kind: "write-token",
  hash: design.tokenHash,
});

const THUMBNAIL_DESIGN_KEY = "design_thumbnails_organization_design_fkey";

/**
 * M18 W3-6 beyond F-1 and F-8 (`design-thumbnail-store-contract.ts`): the one state those cases do not plant, a
 * `design_thumbnails` row stamped with organization B under a design id that organization A's `designs` row holds.
 * `design_thumbnails` references the design by `(organization_id, design_id)` since 0051, so the database refuses the
 * state (23503) and only the fake keeps it, to pin the join (plan D12): a statement that trusts either table alone
 * would show or replace B's picture. Coordinator ruling (e): A's write over such a design answers `stored` and leaves
 * B's row unchanged.
 *
 * It also pins what an outsider can learn: a write to another organization's design id is answered exactly as one to a
 * design id nobody holds, so an organization's designs are not an oracle for another.
 *
 * `pictureOfAnotherOrganization` is stated by the caller: `"is-kept"` for the fake, which plants the state, and
 * `"is-refused"` for the database, which asserts the 23503 refusal instead.
 */
export function describeCrossStampedThumbnails(
  arm: string,
  newWorld: () => Promise<ThumbnailWorld>,
  pictureOfAnotherOrganization: ForbiddenState,
): void {
  if (pictureOfAnotherOrganization === "is-refused") {
    describeRefusedCrossStampedThumbnails(arm, newWorld);
  } else {
    describeKeptCrossStampedThumbnails(arm, newWorld);
  }
  describeWhatAnOutsiderLearns(arm, newWorld);
}

function describeKeptCrossStampedThumbnails(
  arm: string,
  newWorld: () => Promise<ThumbnailWorld>,
): void {
  describe(`${arm}: a picture stamped B under A's design, a state the database refuses since 0051; the fake keeps it to pin the join`, () => {
    async function aDesignOfAWithBsPicture() {
      const worldA = await newWorld();
      const worldB = await worldA.rival();
      const design = await worldA.aDesign({ revision: "5" });
      await worldB.plantThumbnail(design.id, "1");
      const rowOfB = await worldB.rawRow(design.id);
      expect(rowOfB?.organizationId, "the planted row is B's").toBe(
        worldB.organizationId,
      );
      return { worldA, worldB, design, rowOfB };
    }

    it("answers A's write `stored` and leaves B's row unchanged, for either credential (ruling (e))", async () => {
      const { worldA, design, rowOfB } = await aDesignOfAWithBsPicture();

      const withToken = await worldA.store.storeThumbnail(
        writeBy(design, tokenOf(design), "5", FIRST_TAG),
      );
      const withAccount = await worldA.store.storeThumbnail(
        writeBy(
          design,
          { kind: "account", accountId: design.accountId ?? "" },
          "5",
          SECOND_TAG,
        ),
      );

      expect(withToken).toEqual({ kind: "stored" });
      expect(withAccount).toEqual({ kind: "stored" });
      expect(await worldA.rawRow(design.id)).toEqual(rowOfB);
    });

    it("shows the picture to nobody: not to A, who owns the design, and not to B, who holds the picture", async () => {
      const { worldA, worldB, design } = await aDesignOfAWithBsPicture();
      const owner = { accountId: design.accountId ?? "", designId: design.id };

      expect(await worldA.store.loadOwnThumbnail(owner)).toEqual({
        kind: "none",
      });
      expect(await worldB.store.loadOwnThumbnail(owner)).toEqual({
        kind: "none",
      });
    });

    it("lets B's own write to A's design id through nothing, whichever credential it holds", async () => {
      const { worldB, design, rowOfB } = await aDesignOfAWithBsPicture();

      const withToken = await worldB.store.storeThumbnail(
        writeBy(design, tokenOf(design), "5", FIRST_TAG),
      );
      const withAccount = await worldB.store.storeThumbnail(
        writeBy(
          design,
          { kind: "account", accountId: design.accountId ?? "" },
          "5",
          SECOND_TAG,
        ),
      );

      expect(withToken).toEqual({ kind: "none" });
      expect(withAccount).toEqual({ kind: "none" });
      expect(await worldB.rawRow(design.id)).toEqual(rowOfB);
    });
  });
}

/** What the database arm runs of ruling (e): the plant is refused, and A's own writes then store. */
function describeRefusedCrossStampedThumbnails(
  arm: string,
  newWorld: () => Promise<ThumbnailWorld>,
): void {
  describe(`${arm}: a picture stamped B under A's design (refused since 0051)`, () => {
    it("refuses the plant with 23503 on the composite design key and holds no picture under the design, and A's own writes by either credential then store", async () => {
      const worldA = await newWorld();
      const worldB = await worldA.rival();
      const design = await worldA.aDesign({ revision: "5" });

      await expectPlantRefusedBy(
        worldB.plantThumbnail(design.id, "1"),
        THUMBNAIL_DESIGN_KEY,
      );

      expect(await worldB.rawRow(design.id)).toBeUndefined();
      const withToken = await worldA.store.storeThumbnail(
        writeBy(design, tokenOf(design), "5", FIRST_TAG),
      );
      const withAccount = await worldA.store.storeThumbnail(
        writeBy(
          design,
          { kind: "account", accountId: design.accountId ?? "" },
          "5",
          SECOND_TAG,
        ),
      );
      expect([withToken, withAccount]).toEqual([
        { kind: "stored" },
        { kind: "stored" },
      ]);
      expect((await worldA.rawRow(design.id))?.organizationId).toBe(
        worldA.organizationId,
      );
    });
  });
}

function describeWhatAnOutsiderLearns(
  arm: string,
  newWorld: () => Promise<ThumbnailWorld>,
): void {
  describe(`${arm}: what another organization's design id tells an outsider`, () => {
    it("answers a write to B's design id as it answers a write to a design id nobody holds", async () => {
      const worldA = await newWorld();
      const worldB = await worldA.rival();
      const designOfB = await worldB.aDesign({ revision: "2" });
      const ghost: PlantedDesign = {
        id: "G".repeat(21),
        tokenHash: designOfB.tokenHash,
        accountId: designOfB.accountId,
      };

      const toB = await worldA.store.storeThumbnail(
        writeBy(designOfB, tokenOf(designOfB), "2", FIRST_TAG),
      );
      const toNobody = await worldA.store.storeThumbnail(
        writeBy(ghost, tokenOf(ghost), "2", FIRST_TAG),
      );

      expect(toB).toEqual(toNobody);
      expect(toB).toEqual({ kind: "none" });
      expect(await worldB.rawRow(designOfB.id)).toBeUndefined();
    });

    it("answers a read of B's design as it answers a read of a design nobody holds", async () => {
      const worldA = await newWorld();
      const worldB = await worldA.rival();
      const designOfB = await worldB.aDesign({ revision: "2" });
      await worldB.store.storeThumbnail(
        writeBy(designOfB, tokenOf(designOfB), "2", FIRST_TAG),
      );

      const ofB = await worldA.store.loadOwnThumbnail({
        accountId: designOfB.accountId ?? "",
        designId: designOfB.id,
      });
      const ofNobody = await worldA.store.loadOwnThumbnail({
        accountId: designOfB.accountId ?? "",
        designId: "G".repeat(21),
      });

      expect(ofB).toEqual(ofNobody);
    });
  });
}
