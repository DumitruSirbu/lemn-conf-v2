import { randomBytes } from "node:crypto";

import { nanoid } from "nanoid";

import {
  FakeDesignThumbnailStore,
  FakeDesignThumbnailTables,
} from "../../src/fake-design-thumbnail-store.js";
import { parseOrganizationId } from "../../src/organization-directory.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import type {
  PlantedDesign,
  ThumbnailWorld,
} from "./design-thumbnail-store-contract.js";
import { tagOf } from "./valid-thumbnail-bytes.js";

export const FAKE_ORGANIZATION_A = parseOrganizationId(3);
export const FAKE_ORGANIZATION_B = parseOrganizationId(4);

/** The fake's arm of the thumbnail contract: a store bound to `organizationId`, over `tables` shared with its rival. */
export function newFakeThumbnailWorld(
  organizationId: OrganizationId = FAKE_ORGANIZATION_A,
  tables: FakeDesignThumbnailTables = new FakeDesignThumbnailTables(),
): ThumbnailWorld {
  const fake = new FakeDesignThumbnailStore(organizationId, tables);
  return {
    store: fake,
    organizationId,
    rival: () =>
      Promise.resolve(
        newFakeThumbnailWorld(
          organizationId === FAKE_ORGANIZATION_A
            ? FAKE_ORGANIZATION_B
            : FAKE_ORGANIZATION_A,
          tables,
        ),
      ),
    rawRow(designId) {
      const row = tables.rawRow(designId);
      return Promise.resolve(
        row === undefined
          ? undefined
          : {
              organizationId: row.organizationId,
              revision: row.revision,
              type: row.type,
              imageHex: Buffer.from(row.image).toString("hex"),
              capturedAt: String(row.capturedAt),
            },
      );
    },
    aDesign(spec = {}) {
      const design: PlantedDesign = {
        id: nanoid(),
        tokenHash: randomBytes(32).toString("hex"),
        accountId: spec.isClaimed === false ? undefined : nanoid(),
      };
      fake.seedDesign({
        id: design.id,
        revision: spec.revision,
        accountId: design.accountId,
        writeTokenHash: design.tokenHash,
        isHidden: spec.isHidden,
        isDeleted: spec.isDeletedByClient,
      });
      return Promise.resolve(design);
    },
    setRevision(designId, revision) {
      fake.setRevision(designId, revision);
      return Promise.resolve();
    },
    mark(designId, marks) {
      fake.mark(designId, {
        isHidden: marks.isHidden,
        isDeleted: marks.isDeletedByClient,
      });
      return Promise.resolve();
    },
    plantThumbnail(designId, revision) {
      fake.plant(designId, {
        revision,
        image: Uint8Array.of(0),
        type: "image/webp",
      });
      return Promise.resolve();
    },
    heldThumbnail(designId) {
      const held = fake.held(designId);
      return Promise.resolve(
        held === undefined
          ? undefined
          : {
              revision: held.revision,
              type: held.type,
              tagByte: tagOf(held.image),
            },
      );
    },
  };
}
