import { SINGLETON_TABLES } from "./m18-contract-catalogue.js";
import { LEMNARIA_ORGANIZATION } from "./lemnaria-organization.js";

/**
 * The tables that hold only the seeded row of organization 2 and are planted for another organization by copying it:
 * M18's five singletons (`0009`, `0024`, `0025`, `0029`, `0035`) and `organization_settings` (`0057`). The role cannot
 * insert into any of them, and a plant of theirs written by hand would have to guess columns the seed already fills.
 */
export const TABLES_CLONED_FROM_ORGANIZATION_TWO: readonly string[] = [
  ...SINGLETON_TABLES.map(({ table }) => table),
  "organization_settings",
];

/**
 * A row of a seeded table for another organization is a copy of organization 2's row with only the organization
 * changed: nothing else about it can be refused. Inserts nothing if organization 2 holds no row.
 */
export function clonedFromOrganizationTwo(
  table: string,
  organizationId: number,
): string {
  return `insert into ${table}
    select (jsonb_populate_record(null::${table},
      to_jsonb(seeded) || jsonb_build_object('organization_id', ${String(organizationId)}::bigint))).*
    from ${table} seeded where seeded.organization_id = ${String(LEMNARIA_ORGANIZATION)}`;
}
