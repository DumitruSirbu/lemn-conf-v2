import { CURRENT_SCHEMA_VERSION } from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import { NeonPresetRepository } from "../../src/neon-preset-repository.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { requireValidPresetToRecord } from "../../src/preset-validation.js";
import { openScopedExecutor } from "../../src/scoped-executor.js";
import { forcedEventId } from "./forced-event-id.js";
import { A_ROOM } from "./preset-library-contract.js";
import type { PresetWorld } from "./preset-library-contract.js";
import { ROOM_HEIGHT_MM, aPresetIn } from "./preset-order-model.js";
import { removeMarkedOrganizations } from "./test-organizations.js";
import type { TestOrganizationPair } from "./test-organizations.js";

/** What one suite owns in the database: the connection and its two organizations, whose rows it removes by organization. */
export interface PresetSuiteRows {
  readonly connectionUrl: string;
  readonly organizations: TestOrganizationPair;
}

/** The contract's arm over the database: a repository bound to `organizationId`, rows planted under it as the owner. */
export function newNeonPresetWorld(
  rows: PresetSuiteRows,
  organizationId: OrganizationId,
): PresetWorld {
  const { organizations, connectionUrl } = rows;
  const sql = () => neon(connectionUrl);
  const rivalId =
    organizationId === organizations.a ? organizations.b : organizations.a;
  return {
    organizationId,
    repository: new NeonPresetRepository(
      openScopedExecutor(organizationId, connectionUrl),
    ),
    rival: () => newNeonPresetWorld(rows, rivalId),
    plant: (count, options = {}) =>
      plantPresets(rows, organizationId, count, options),
    async rawRow(id) {
      const [row] = (await sql()`
        select to_jsonb(p) as row from presets p where id = ${id}
      `) as { row: unknown }[];
      return row?.row;
    },
    async organizationOfRow(id) {
      const [row] = (await sql()`
        select organization_id::text as organization_id from presets where id = ${id}
      `) as { organization_id: string }[];
      return row === undefined ? undefined : Number(row.organization_id);
    },
    async liveCount() {
      const [row] = (await sql()`
        select count(*)::int as live from presets
        where organization_id = ${organizationId}::bigint and status in ('published', 'hidden')
      `) as { live: number }[];
      return row?.live ?? 0;
    },
    forceNextId: (id) => {
      forcedEventId.next = id;
    },
  };
}

/** One insert: `count` presets of `organizationId` in the room's walls, at no position, the first `hidden` of them hidden. */
async function plantPresets(
  rows: PresetSuiteRows,
  organizationId: OrganizationId,
  count: number,
  { room = A_ROOM, hidden = 0 }: { room?: typeof A_ROOM; hidden?: number },
): Promise<string[]> {
  const ids = Array.from({ length: count }, () => nanoid());
  const preset = aPresetIn(room);
  await neon(rows.connectionUrl)`
    insert into presets (organization_id, id, shape, wall_a_mm, wall_b_mm, wall_c_mm, height_mm, schema_version,
      design_document, thumbnail, thumbnail_type, status)
    select ${organizationId}::bigint, planted.id, ${room.shape}, ${room.walls.aMm}::integer,
      ${room.walls.bMm ?? null}::integer, ${room.walls.cMm ?? null}::integer, ${ROOM_HEIGHT_MM}::integer,
      ${CURRENT_SCHEMA_VERSION}::integer, ${requireValidPresetToRecord(preset)}::jsonb, decode('010203', 'hex'),
      'image/png', case when planted.position <= ${hidden}::integer then 'hidden' else 'published' end
    from unnest(${ids}::text[]) with ordinality as planted(id, position)
  `;
  return ids;
}

const SUITE_TABLES = ["presets"] as const;

/** Removes every preset of the marked organizations, then the organizations: nothing may outlive them (0051's keys). */
export async function removePresetSuiteRows(
  connectionUrl: string,
  slugMarker: string,
): Promise<void> {
  await removeMarkedOrganizations(connectionUrl, slugMarker, SUITE_TABLES);
}

/** Removes the presets of both organizations, between cases, so every case counts from an empty library. */
export async function clearPresetSuiteRows(
  rows: PresetSuiteRows,
): Promise<void> {
  const { a, b } = rows.organizations;
  await neon(rows.connectionUrl)`
    delete from presets where organization_id = any(${[a, b]}::bigint[])
  `;
}

/** How many presets the two organizations hold, as the owner reads them: what `afterAll` asserts is zero. */
export async function presetsLeftOver(rows: PresetSuiteRows): Promise<number> {
  const { a, b } = rows.organizations;
  const [row] = (await neon(rows.connectionUrl)`
    select count(*)::int as left_over from presets where organization_id = any(${[a, b]}::bigint[])
  `) as { left_over: number }[];
  return row?.left_over ?? 0;
}
