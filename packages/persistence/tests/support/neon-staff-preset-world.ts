import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import { NeonStaffPresetStore } from "../../src/neon-staff-preset-store.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { openScopedExecutor } from "../../src/scoped-executor.js";
import { forcedEventId } from "./forced-event-id.js";
import {
  LEMNARIA_ORGANIZATION_ID,
  newLivePresetsWorld,
} from "./staff-preset-live-world.js";
import type { LivePresetsWorld } from "./staff-preset-live-world.js";
import type { CrossOrganizationWorld } from "./staff-preset-cross-organization-contract.js";
import { A_PNG_HEX } from "./staff-preset-fixtures.js";
import { removeMarkedOrganizations } from "./test-organizations.js";
import type { TestOrganizationPair } from "./test-organizations.js";

/** What one suite owns in the database: the connection and its two organizations, whose rows it removes by organization. */
export interface StaffSuiteRows {
  readonly connectionUrl: string;
  readonly organizations: TestOrganizationPair;
}

/** Every table a staff world writes, in the order a delete may take them (a session names an account, an audit row its actor). */
const SUITE_TABLES = [
  "staff_audit_events",
  "preset_working_copies",
  "presets",
  "account_sessions",
  "accounts",
] as const;

const PLANTED_HEIGHT_MM = 2600;

export type NeonStaffWorld = CrossOrganizationWorld & LivePresetsWorld;

/**
 * The contract's arm over the database: a store bound to `organizationId`, accounts, sessions and presets planted under
 * it as the owner, and the whole-row readings around the store that show the other organization's rows were not touched.
 */
export function newNeonStaffPresetWorld(
  rows: StaffSuiteRows,
  organizationId: OrganizationId,
): NeonStaffWorld {
  const { organizations, connectionUrl } = rows;
  const sql = () => neon(connectionUrl);
  const store = () =>
    new NeonStaffPresetStore(openScopedExecutor(organizationId, connectionUrl));
  const rivalId =
    organizationId === organizations.a ? organizations.b : organizations.a;
  const base = newLivePresetsWorld({
    sql,
    store,
    emailPrefix: "w6b-staff",
    organizationId,
  });
  let rivalWorld: NeonStaffWorld | undefined;

  return {
    ...base,
    rival() {
      rivalWorld ??= newNeonStaffPresetWorld(rows, rivalId);
      return rivalWorld;
    },
    /** The positions of this organization's live rows: the world is one of two over one table. */
    async storedPositions() {
      const found = (await sql()`
        select id, sort_position from presets
        where organization_id = ${organizationId}::bigint and status in ('published', 'hidden')
      `) as { id: string; sort_position: number | null }[];
      return new Map(found.map((row) => [row.id, row.sort_position]));
    },
    async rawPresetRow(presetId) {
      const [row] = (await sql()`
        select to_jsonb(p) as row from presets p where id = ${presetId}
      `) as { row: unknown }[];
      return row?.row;
    },
    async organizationOfPreset(presetId) {
      const [row] = (await sql()`
        select organization_id::text as organization_id from presets where id = ${presetId}
      `) as { organization_id: string }[];
      return row === undefined ? undefined : Number(row.organization_id);
    },
    async rawBindingRow(designId) {
      const [row] = (await sql()`
        select to_jsonb(b) as row from preset_working_copies b where design_id = ${designId}
      `) as { row: unknown }[];
      return row?.row;
    },
    async organizationOfBinding(designId) {
      const [row] = (await sql()`
        select organization_id::text as organization_id from preset_working_copies where design_id = ${designId}
      `) as { organization_id: string }[];
      return row === undefined ? undefined : Number(row.organization_id);
    },
    async auditOrganizationsOf(actorAccountId) {
      const found = (await sql()`
        select organization_id::text as organization_id from staff_audit_events
        where actor_account_id = ${actorAccountId} order by occurred_at, id
      `) as { organization_id: string }[];
      return found.map((row) => Number(row.organization_id));
    },
    async liveCount() {
      const [row] = (await sql()`
        select count(*)::int as live from presets
        where organization_id = ${organizationId}::bigint and status in ('published', 'hidden')
      `) as { live: number }[];
      return row?.live ?? 0;
    },
    async plant(count, { hidden = 0 } = {}) {
      const ids = Array.from({ length: count }, () => nanoid());
      base.presetIds.push(...ids);
      await sql()`
        insert into presets (organization_id, id, shape, wall_a_mm, wall_b_mm, height_mm, schema_version,
          design_document, thumbnail, thumbnail_type, status)
        select ${organizationId}::bigint, planted.id, 'L', 3200, 2400, ${PLANTED_HEIGHT_MM}::integer, 1, '{}'::jsonb,
          decode(${A_PNG_HEX}::text, 'hex'), 'image/png',
          case when planted.position <= ${hidden}::integer then 'hidden' else 'published' end
        from unnest(${ids}::text[]) with ordinality as planted(id, position)
      `;
      return ids;
    },
    forceNextId(id) {
      forcedEventId.next = id;
    },
    async lemnariaPositionedLiveCount() {
      const [row] = (await sql()`
        select count(*)::int as positioned from presets
        where organization_id = ${LEMNARIA_ORGANIZATION_ID}::bigint and status in ('published', 'hidden')
          and sort_position is not null
      `) as { positioned: number }[];
      return row?.positioned ?? 0;
    },
  };
}

/** Removes every row of the marked organizations from the tables a staff world writes, then the organizations. */
export async function removeStaffSuiteRows(
  connectionUrl: string,
  slugMarker: string,
): Promise<void> {
  await removeMarkedOrganizations(connectionUrl, slugMarker, SUITE_TABLES);
}

/** How many rows of the two organizations the staff tables hold, as the owner reads them: what `afterAll` asserts is zero. */
export async function staffRowsLeftOver(rows: StaffSuiteRows): Promise<number> {
  const { a, b } = rows.organizations;
  const sql = neon(rows.connectionUrl);
  let total = 0;
  for (const table of SUITE_TABLES) {
    const [row] = await sql.query(
      `select count(*)::int as left_over from ${table} where organization_id = any($1::bigint[])`,
      [[a, b]],
    );
    total += (row?.["left_over"] as number | undefined) ?? 0;
  }
  return total;
}
