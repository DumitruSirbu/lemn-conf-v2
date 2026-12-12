import type { ItemRef } from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import type { OrganizationId } from "../../src/organization-directory.js";
import { LEMNARIA_ORGANIZATION } from "./lemnaria-organization.js";

/**
 * Owner-credential reads and plantings for the live suites of the price book and the usage reader, in the expand window
 * of M18 (plan W6a section 5.9): a test organization cannot hold a draft or a head before `0049`, so what such a suite
 * shows of the isolation is what a test organization's statements do against Lemnaria's rows and against the versions
 * and designs a second test organization holds. Every table name here is a constant of this file.
 */

/**
 * How far above Lemnaria's newest version a planted version sits. Lemnaria's publish and `appendPriceVersionForTests` take
 * the whole-table `max + 1` while the old key is global, so a planted version at its newest + 1 would take its next number
 * for good; a version this far above, and never adjacent to another, cannot.
 */
const PLANTED_OFFSET = 1_000_000_000;
const PLANTED_STRIDE = 1_000;

/** The organization's versions as `row_to_json` writes them, one text, equal exactly when nothing changed. */
export async function versionsOfOrganizationAsJson(
  connectionUrl: string,
  organizationId: OrganizationId,
): Promise<string> {
  const rows = (await neon(connectionUrl).query(
    `select coalesce(json_agg(row_to_json(t) order by t.sequence_number), '[]'::json)::text as rows
     from price_book_versions t where t.organization_id = $1::bigint`,
    [organizationId],
  )) as { rows: string }[];
  return rows[0]?.rows ?? "";
}

export async function versionCountOfOrganization(
  connectionUrl: string,
  organizationId: OrganizationId,
): Promise<number> {
  const rows = (await neon(connectionUrl).query(
    `select count(*)::int as n from price_book_versions where organization_id = $1::bigint`,
    [organizationId],
  )) as { n: number }[];
  return rows[0]?.n ?? 0;
}

/** Lemnaria's newest sequence number, read from the owner's side. */
export async function lemnariaNewestSequence(
  connectionUrl: string,
): Promise<number> {
  const rows = (await neon(connectionUrl).query(
    `select coalesce(max(sequence_number), 0)::text as newest from price_book_versions where organization_id = $1::bigint`,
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

/** `count` stored designs of `organizationId`, each with `document` as the stored text, in one statement; their ids. */
export async function plantStoredDesigns(
  connectionUrl: string,
  organizationId: OrganizationId,
  stored: { readonly document: unknown; readonly count: number },
): Promise<string[]> {
  const ids = Array.from({ length: stored.count }, () => nanoid());
  await neon(connectionUrl)`
    insert into designs (organization_id, id, schema_version, document)
    select ${organizationId}::bigint, planted.id, 5, ${JSON.stringify(stored.document)}::jsonb
    from unnest(${ids}::text[]) as planted(id)
  `;
  return ids;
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

export async function designCountOfOrganization(
  connectionUrl: string,
  organizationId: OrganizationId,
): Promise<number> {
  const rows = (await neon(connectionUrl).query(
    `select count(*)::int as n from designs where organization_id = $1::bigint`,
    [organizationId],
  )) as { n: number }[];
  return rows[0]?.n ?? 0;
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

/** Whether Lemnaria holds sequence number 1: the number the seed writes, taken for good under the old global key. */
export async function lemnariaHoldsSequenceNumberOne(
  connectionUrl: string,
): Promise<boolean> {
  const rows = (await neon(connectionUrl).query(
    `select count(*)::int as n from price_book_versions where organization_id = $1::bigint and sequence_number = 1`,
    [LEMNARIA_ORGANIZATION],
  )) as { n: number }[];
  return (rows[0]?.n ?? 0) === 1;
}
