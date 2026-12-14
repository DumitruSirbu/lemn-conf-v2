import type { ItemRef } from "@lemnaria/configurator-domain";
import type { NeonQueryFunction } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import type { ItemUsageProbe } from "../../src/m10-ports.js";
import { NeonKitchenUsageReader } from "../../src/neon-kitchen-usage-reader.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { openScopedExecutor } from "../../src/scoped-executor.js";
import type { SavedDesignsWorld } from "./dashboard-contract-support.js";
import { LEMNARIA_ORGANIZATION } from "./lemnaria-organization.js";

/**
 * Saved designs on the live test database, for the contracts that check the publish's guard: a design that names an
 * item, written to `designs` as the stored document the usage SQL reads, and the usage reader's count of the designs
 * using it. Every row names an id this world minted at random, and `removeTheRowsItPlanted` deletes by those ids
 * alone, on the test database alone. The connection is the test database's owner, which may delete from `designs`. Every
 * row names `organizationId`, which is Lemnaria's unless a suite names a test organization, and the reader counts as that
 * organization.
 */
export interface NeonSavedDesigns {
  readonly world: SavedDesignsWorld;
  /**
   * A stored row as it is, for the arms that plant the usage fixtures: the schema version, the document, the mark.
   * Answers the id it minted, which is how an arm counts its own designs alone (`countPlantedDesignsUsing`) while
   * other writers move the organization-wide count.
   */
  plantStoredDesign(stored: {
    readonly schemaVersion: number;
    readonly document: unknown;
    readonly isDeletedByClient: boolean;
  }): Promise<string>;
  removeTheRowsItPlanted(): Promise<void>;
}

export function createNeonSavedDesigns(
  sql: () => NeonQueryFunction<false, false>,
  connectionUrl: string,
  organizationId: OrganizationId = LEMNARIA_ORGANIZATION,
): NeonSavedDesigns {
  const designIds: string[] = [];

  function documentNaming(item: ItemRef, viaBuildId: string | undefined) {
    switch (item.kind) {
      case "material":
        return { settings: { materialTierId: item.tierId }, placements: [] };
      case "hardware":
        return { settings: { hardwareTierId: item.tierId }, placements: [] };
      case "accessory":
        if (viaBuildId === undefined) {
          throw new Error("a linked accessory is named through a body");
        }
        return {
          settings: {},
          placements: [{ id: "p0", body: { buildId: viaBuildId } }],
        };
      default:
        throw new Error(`a design is not planted to name a ${item.kind}`);
    }
  }

  function probeFor(
    item: ItemRef,
    buildIds: readonly string[],
  ): ItemUsageProbe {
    if (item.kind === "accessory") {
      return { via: "placed-bodies", item, buildIds };
    }
    if (item.kind === "material" || item.kind === "hardware") {
      return { via: "settings-tier", item, isFallback: false };
    }
    throw new Error(`a ${item.kind} is not counted here`);
  }

  async function plantStoredDesign({
    schemaVersion,
    document,
    isDeletedByClient,
  }: Parameters<NeonSavedDesigns["plantStoredDesign"]>[0]): Promise<string> {
    const designId = nanoid();
    designIds.push(designId);
    await sql()`
      insert into designs (organization_id, id, schema_version, document, deleted_by_client_at)
      values (${organizationId}::bigint, ${designId}, ${schemaVersion}, ${JSON.stringify(document)}::jsonb,
        case when ${isDeletedByClient}::boolean then now() end)
    `;
    return designId;
  }

  return {
    plantStoredDesign,
    world: {
      aDesignNaming: async (
        item,
        { viaBuildId, isDeletedByClient = false } = {},
      ) => {
        await plantStoredDesign({
          schemaVersion: 5,
          document: documentNaming(item, viaBuildId),
          isDeletedByClient,
        });
      },
      async countDesignsUsing(item, buildIds) {
        const reader = new NeonKitchenUsageReader(
          openScopedExecutor(organizationId, connectionUrl),
        );
        const { counts } = await reader.countEach([probeFor(item, buildIds)]);
        return counts[0]?.designCount ?? NaN;
      },
    },
    async removeTheRowsItPlanted() {
      if (designIds.length === 0) return;
      await sql()`delete from designs where id = any(${designIds})`;
    },
  };
}
