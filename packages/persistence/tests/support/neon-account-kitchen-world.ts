import { randomBytes } from "node:crypto";

import {
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import { NeonAccountKitchenStore } from "../../src/neon-account-kitchen-store.js";
import { NeonSentMarkStore } from "../../src/neon-account-kitchen-store.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { openScopedExecutor } from "../../src/scoped-executor.js";
import type { TestOrganizationPair } from "./test-organizations.js";

/** The tables a kitchen suite writes under its two organizations, children first, for `removeMarkedOrganizations`. */
export const KITCHEN_SUITE_TABLES = [
  "design_notes",
  "design_thumbnails",
  "design_share_links",
  "designs",
] as const;

/** What a kitchen suite owns in the database: the connection and its two organizations. */
export interface KitchenSuiteRows {
  readonly connectionUrl: string;
  readonly organizations: TestOrganizationPair;
}

export interface PlantedKitchenSpec {
  readonly accountId: string;
  readonly isSent?: boolean;
  readonly isHidden?: boolean;
  readonly isDeleted?: boolean;
  readonly name?: string;
}

const THUMBNAIL_REVISION = 1;

function sqlOver(rows: KitchenSuiteRows) {
  return neon(rows.connectionUrl);
}

export function kitchenStoreOf(
  rows: KitchenSuiteRows,
  organizationId: OrganizationId,
): NeonAccountKitchenStore {
  return new NeonAccountKitchenStore(
    openScopedExecutor(organizationId, rows.connectionUrl),
  );
}

export function sentMarkStoreOf(
  rows: KitchenSuiteRows,
  organizationId: OrganizationId,
): NeonSentMarkStore {
  return new NeonSentMarkStore(
    openScopedExecutor(organizationId, rows.connectionUrl),
  );
}

/** A kitchen of `organizationId`, planted as the owner credential could write it, and the id it was planted under. */
export async function plantKitchen(
  rows: KitchenSuiteRows,
  organizationId: OrganizationId,
  {
    accountId,
    isSent = false,
    isHidden = false,
    isDeleted = false,
    name,
  }: PlantedKitchenSpec,
): Promise<string> {
  const id = nanoid();
  await sqlOver(rows)`
    insert into designs (organization_id, id, schema_version, document, account_id, name, sent_at,
      hidden_by_client_at, deleted_by_client_at)
    values (${organizationId}::bigint, ${id}, ${CURRENT_SCHEMA_VERSION}, ${JSON.stringify(KITCHEN_L_DESIGN)}::jsonb,
      ${accountId}, ${name ?? null}, case when ${isSent}::boolean then now() end,
      case when ${isHidden}::boolean then now() end, case when ${isDeleted}::boolean then now() end)
  `;
  return id;
}

/** A card thumbnail of the kitchen, whose image bytes name it, so a read-back can tell it from another's. */
export async function plantThumbnail(
  rows: KitchenSuiteRows,
  organizationId: OrganizationId,
  designId: string,
): Promise<void> {
  await sqlOver(rows)`
    insert into design_thumbnails (organization_id, design_id, revision, image, image_type)
    values (${organizationId}::bigint, ${designId}, ${THUMBNAIL_REVISION}, decode(${randomBytes(8).toString("hex")}, 'hex'),
      'image/webp')
  `;
}

/** An active share link of the kitchen: the one the table allows per design. */
export async function plantShareLink(
  rows: KitchenSuiteRows,
  organizationId: OrganizationId,
  designId: string,
): Promise<string> {
  const tokenHash = randomBytes(32).toString("hex");
  await sqlOver(rows)`
    insert into design_share_links (organization_id, token_hash, design_id)
    values (${organizationId}::bigint, ${tokenHash}, ${designId})
  `;
  return tokenHash;
}

/** A note of `organizationId` on the kitchen, from a staff author that is only an id. */
export async function plantNote(
  rows: KitchenSuiteRows,
  organizationId: OrganizationId,
  designId: string,
): Promise<void> {
  await sqlOver(rows)`
    insert into design_notes (organization_id, id, design_id, author_account_id, body)
    values (${organizationId}::bigint, ${nanoid()}, ${designId}, ${nanoid()}, 'a note')
  `;
}

/** The kitchen's row exactly as stored: every column, as the owner reads it. */
export async function storedKitchen(
  rows: KitchenSuiteRows,
  designId: string,
): Promise<Record<string, unknown> | undefined> {
  const [row] = (await sqlOver(rows)`
    select to_jsonb(d) as stored from designs d where d.id = ${designId}
  `) as { stored: Record<string, unknown> }[];
  return row?.stored;
}

/** Every row the organization holds in the tables a kitchen mark can touch, every column, in a fixed order. */
export interface OrganizationSnapshot {
  readonly designs: readonly unknown[];
  readonly shareLinks: readonly unknown[];
  readonly thumbnails: readonly unknown[];
}

/** Read as the owner, so a statement that touched a row of another organization shows as a changed byte. */
export async function snapshotOfOrganization(
  rows: KitchenSuiteRows,
  organizationId: OrganizationId,
): Promise<OrganizationSnapshot> {
  const sql = sqlOver(rows);
  const [designs, shareLinks, thumbnails] = await Promise.all([
    sql`select to_jsonb(t) as stored from designs t where t.organization_id = ${organizationId}::bigint order by t.id`,
    sql`select to_jsonb(t) as stored from design_share_links t where t.organization_id = ${organizationId}::bigint order by t.token_hash`,
    sql`select to_jsonb(t) as stored from design_thumbnails t where t.organization_id = ${organizationId}::bigint order by t.design_id`,
  ]);
  return {
    designs: storedOf(designs),
    shareLinks: storedOf(shareLinks),
    thumbnails: storedOf(thumbnails),
  };
}

function storedOf(result: readonly Record<string, unknown>[]): unknown[] {
  return result.map(({ stored }) => stored);
}
