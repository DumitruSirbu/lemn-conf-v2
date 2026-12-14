import { LEMNARIA_ORGANIZATION_ID } from "./m18-rehearsal-plants.js";

/**
 * The five singleton tables hold only the seeded row of organization 2, so a row for another organization is a copy of
 * that one with only the organization changed: nothing else about it can be refused. Inserts nothing if organization 2
 * holds no row.
 */
export function clonedFromOrganizationTwo(
  table: string,
  organizationId: number,
): string {
  return `insert into ${table}
    select (jsonb_populate_record(null::${table},
      to_jsonb(seeded) || jsonb_build_object('organization_id', ${String(organizationId)}::bigint))).*
    from ${table} seeded where seeded.organization_id = ${String(LEMNARIA_ORGANIZATION_ID)}`;
}
