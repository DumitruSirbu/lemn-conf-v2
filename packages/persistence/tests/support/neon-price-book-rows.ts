import type { ItemRef } from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import type { NeonQueryFunction } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import type { OrganizationId } from "../../src/organization-directory.js";
import { LEMNARIA_ORGANIZATION } from "./lemnaria-organization.js";

/**
 * Owner-credential reads and plantings for the live suites of the price book and the usage reader. Since `0049` a test
 * organization numbers its versions from its own sequence, so a plant may sit at any number; `plantVersions` still
 * puts them far above Lemnaria's newest, where a read that ignored the organization would show them as Lemnaria's
 * newest, and `plantVersionsFromOne` puts them at 1, 2, 3 where they meet the numbers another organization holds.
 * Every table name here is a constant of this file.
 */

/**
 * How far above Lemnaria's newest version a planted version sits. The distance is what a whole-table maximum would
 * betray: a read of Lemnaria's newest that returned B's would answer a number no version of Lemnaria's holds.
 */
const PLANTED_OFFSET = 1_000_000_000;
const PLANTED_STRIDE = 1_000;

/** Lemnaria's newest sequence number, read from the owner's side. */
export async function lemnariaNewestSequence(
  connectionUrl: string,
): Promise<number> {
  const rows = (await neon(connectionUrl).query(
    `select coalesce(max(sequence_number), 0)::text as newest
     from price_book_versions where organization_id = $1::bigint`,
    [LEMNARIA_ORGANIZATION],
  )) as { newest: string }[];
  return Number(rows[0]?.newest ?? "0");
}

/**
 * `count` versions of `organizationId`, planted as the owner at sequence numbers far above Lemnaria's newest and not
 * adjacent to one another, and the ids they were given. The caller reads `lemnariaNewestSequence` once, here.
 */
export async function plantVersions(
  connectionUrl: string,
  organizationId: OrganizationId,
  count: number,
  publishedByAccountId: string,
): Promise<{ readonly ids: string[]; readonly sequenceNumbers: number[] }> {
  const base = (await lemnariaNewestSequence(connectionUrl)) + PLANTED_OFFSET;
  const ids: string[] = [];
  const sequenceNumbers: number[] = [];
  for (let index = 1; index <= count; index += 1) {
    const id = nanoid();
    const sequenceNumber = base + index * PLANTED_STRIDE;
    await neon(connectionUrl)`
      insert into price_book_versions
        (organization_id, id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id)
      values (${organizationId}::bigint, ${id}, ${sequenceNumber}, 'planted', '', '{"planted": true}'::jsonb,
        '[]'::jsonb, 0, ${publishedByAccountId})
    `;
    ids.push(id);
    sequenceNumbers.push(sequenceNumber);
  }
  return { ids, sequenceNumbers };
}

/**
 * `count` versions of `organizationId`, planted as the owner at sequence numbers 1 to `count`: the numbers another
 * organization holds too, which the per-organization key (`0049`) allows. The ids they were given, in number order.
 */
export async function plantVersionsFromOne(
  connectionUrl: string,
  organizationId: OrganizationId,
  count: number,
  publishedByAccountId: string,
): Promise<string[]> {
  const ids: string[] = [];
  for (let sequenceNumber = 1; sequenceNumber <= count; sequenceNumber += 1) {
    const id = nanoid();
    await neon(connectionUrl)`
      insert into price_book_versions
        (organization_id, id, sequence_number, label, note, book, change_summary, change_count, published_by_account_id)
      values (${organizationId}::bigint, ${id}, ${sequenceNumber}, 'planted', '', '{"planted": true}'::jsonb,
        '[]'::jsonb, 0, ${publishedByAccountId})
    `;
    ids.push(id);
  }
  return ids;
}

/** What `insertStoredDesigns` writes: `count` designs, each with `document` as its stored text. */
export interface StoredDesignsToPlant {
  readonly document: unknown;
  readonly count: number;
  /** Plants each as one its client has deleted. */
  readonly isDeletedByClient?: boolean;
}

/** `stored.count` designs of `organizationId` written through `sql`, in one statement; the ids they were given. */
export async function insertStoredDesigns(
  sql: NeonQueryFunction<false, false>,
  organizationId: OrganizationId,
  stored: StoredDesignsToPlant,
): Promise<string[]> {
  const ids = Array.from({ length: stored.count }, () => nanoid());
  await sql`
    insert into designs (organization_id, id, schema_version, document, deleted_by_client_at)
    select ${organizationId}::bigint, planted.id, 5, ${JSON.stringify(stored.document)}::jsonb,
      case when ${stored.isDeletedByClient === true}::boolean then now() end
    from unnest(${ids}::text[]) as planted(id)
  `;
  return ids;
}

/** `insertStoredDesigns` over the owner connection at `connectionUrl`. */
export function plantStoredDesigns(
  connectionUrl: string,
  organizationId: OrganizationId,
  stored: StoredDesignsToPlant,
): Promise<string[]> {
  return insertStoredDesigns(neon(connectionUrl), organizationId, stored);
}

/** A stored design of `organizationId` that names a tier or a body of a linked accessory, as the usage SQL reads it. */
export async function plantDesignNaming(
  connectionUrl: string,
  organizationId: OrganizationId,
  item: Extract<ItemRef, { kind: "material" | "hardware" | "accessory" }>,
  viaBuildId?: string,
): Promise<string> {
  const [id] = await plantStoredDesigns(connectionUrl, organizationId, {
    document: documentNaming(item, viaBuildId),
    count: 1,
  });
  if (id === undefined) throw new Error("no design was planted");
  return id;
}

function documentNaming(
  item: Extract<ItemRef, { kind: "material" | "hardware" | "accessory" }>,
  viaBuildId: string | undefined,
): unknown {
  switch (item.kind) {
    case "material":
      return { settings: { materialTierId: item.tierId }, placements: [] };
    case "hardware":
      return { settings: { hardwareTierId: item.tierId }, placements: [] };
    case "accessory":
      return {
        settings: {},
        placements: [{ id: "p0", body: { buildId: viaBuildId ?? "none" } }],
      };
  }
}

/** The slug of an organization the owner can read, which the seed names its organization by. */
export async function slugOfOrganization(
  connectionUrl: string,
  organizationId: OrganizationId,
): Promise<string> {
  const rows = (await neon(connectionUrl).query(
    `select slug from organizations where id = $1::bigint`,
    [organizationId],
  )) as { slug: string }[];
  const [row] = rows;
  if (row === undefined) throw new Error("the organization is not there");
  return row.slug;
}

/** Whether Lemnaria holds sequence number 1: the number the seed writes, which no longer stops another organization's. */
export async function lemnariaHoldsSequenceNumberOne(
  connectionUrl: string,
): Promise<boolean> {
  const rows = (await neon(connectionUrl).query(
    `select count(*)::int as n from price_book_versions where organization_id = $1::bigint and sequence_number = 1`,
    [LEMNARIA_ORGANIZATION],
  )) as { n: number }[];
  return (rows[0]?.n ?? 0) === 1;
}
