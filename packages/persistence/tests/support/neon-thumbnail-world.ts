import { randomBytes } from "node:crypto";

import {
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import type { DesignThumbnailType } from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import { NeonDesignThumbnailStore } from "../../src/neon-design-thumbnail-store.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { openScopedExecutor } from "../../src/scoped-executor.js";
import type {
  DesignSpec,
  PlantedDesign,
  ThumbnailWorld,
} from "./design-thumbnail-store-contract.js";
import { removeMarkedOrganizations } from "./test-organizations.js";
import type { TestOrganizationPair } from "./test-organizations.js";

export interface PlantableDesignSpec extends DesignSpec {
  readonly isSent?: boolean;
}

/** What one suite owns in the database: the connection, its two organizations and every design id it has planted. */
export interface ThumbnailSuiteRows {
  readonly connectionUrl: string;
  readonly organizations: TestOrganizationPair;
  readonly designIds: string[];
}

function sqlOver(connectionUrl: string) {
  return neon(connectionUrl);
}

const THUMBNAIL_SUITE_TABLES = ["design_thumbnails", "designs"] as const;

/** Removes the suite's own rows by the ids it planted, then every row of its organizations, then them. */
export async function removeThumbnailSuiteRows(
  rows: ThumbnailSuiteRows,
  slugMarker: string,
): Promise<void> {
  const sql = sqlOver(rows.connectionUrl);
  await sql`delete from design_thumbnails where design_id = any(${rows.designIds})`;
  await sql`delete from designs where id = any(${rows.designIds})`;
  await removeMarkedOrganizations(
    rows.connectionUrl,
    slugMarker,
    THUMBNAIL_SUITE_TABLES,
  );
}

/** A design of `organizationId`, planted as the owner credential could write it. Its id is recorded before it is inserted. */
export async function plantThumbnailDesign(
  rows: ThumbnailSuiteRows,
  organizationId: OrganizationId,
  {
    isClaimed = true,
    revision = "1",
    isHidden = false,
    isDeletedByClient = false,
    isSent = false,
  }: PlantableDesignSpec = {},
): Promise<PlantedDesign> {
  const design: PlantedDesign = {
    id: nanoid(),
    tokenHash: randomBytes(32).toString("hex"),
    accountId: isClaimed ? nanoid() : undefined,
  };
  rows.designIds.push(design.id);
  await sqlOver(rows.connectionUrl)`
    insert into designs (organization_id, id, schema_version, document, write_token_hash, account_id, revision,
      hidden_by_client_at, deleted_by_client_at, sent_at)
    values (${organizationId}::bigint, ${design.id}, ${CURRENT_SCHEMA_VERSION},
      ${JSON.stringify(KITCHEN_L_DESIGN)}::jsonb, ${design.tokenHash}, ${design.accountId ?? null}, ${revision}::bigint,
      case when ${isHidden}::boolean then now() end, case when ${isDeletedByClient}::boolean then now() end,
      case when ${isSent}::boolean then now() end)
  `;
  return design;
}

/** The thumbnail contract's arm over the database: a store bound to `organizationId`, rows planted under it. */
export function newNeonThumbnailWorld(
  rows: ThumbnailSuiteRows,
  organizationId: OrganizationId,
): ThumbnailWorld {
  const { organizations, connectionUrl } = rows;
  const sql = () => sqlOver(connectionUrl);
  const rivalId =
    organizationId === organizations.a ? organizations.b : organizations.a;
  return {
    store: new NeonDesignThumbnailStore(
      openScopedExecutor(organizationId, connectionUrl),
    ),
    organizationId,
    rival: () => Promise.resolve(newNeonThumbnailWorld(rows, rivalId)),
    aDesign: (spec) => plantThumbnailDesign(rows, organizationId, spec),
    async rawRow(designId) {
      const [row] = (await sql()`
        select organization_id::text as organization_id, revision::text as revision, image_type,
          encode(image, 'hex') as image_hex, captured_at::text as captured_at
        from design_thumbnails where design_id = ${designId}
      `) as {
        organization_id: string;
        revision: string;
        image_type: DesignThumbnailType;
        image_hex: string;
        captured_at: string;
      }[];
      return row === undefined
        ? undefined
        : {
            organizationId: Number(row.organization_id),
            revision: row.revision,
            type: row.image_type,
            imageHex: row.image_hex,
            capturedAt: row.captured_at,
          };
    },
    async setRevision(designId, revision) {
      await sql()`update designs set revision = ${revision}::bigint where id = ${designId}`;
    },
    async mark(designId, { isHidden, isDeletedByClient }) {
      await sql()`
        update designs set
          hidden_by_client_at = case when ${isHidden ?? null}::boolean then now() else hidden_by_client_at end,
          deleted_by_client_at = case when ${isDeletedByClient ?? null}::boolean then now() else deleted_by_client_at end
        where id = ${designId}
      `;
    },
    async plantThumbnail(designId, revision) {
      await sql()`
        insert into design_thumbnails (organization_id, design_id, revision, image, image_type)
        values (${organizationId}::bigint, ${designId}, ${revision}::bigint, decode('00', 'hex'), 'image/webp')
        on conflict (design_id) do update set revision = excluded.revision
      `;
    },
    async heldThumbnail(designId) {
      const [row] = (await sql()`
        select revision::text as revision, image_type, get_byte(image, length(image) - 1) as tag_byte
        from design_thumbnails where design_id = ${designId} and organization_id = ${organizationId}::bigint
      `) as {
        revision: string;
        image_type: DesignThumbnailType;
        tag_byte: number;
      }[];
      return row === undefined
        ? undefined
        : {
            revision: row.revision,
            type: row.image_type,
            tagByte: row.tag_byte,
          };
    },
  };
}
