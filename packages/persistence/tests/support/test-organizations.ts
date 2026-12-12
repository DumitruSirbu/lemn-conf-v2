import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";

import { parseOrganizationId } from "../../src/organization-directory.js";
import type { OrganizationId } from "../../src/organization-directory.js";

/** Two organizations a live suite makes for itself (ADR 0151): `kind = 'manufacturer'`, a slug of its own marker, ids from 3. */
export interface TestOrganizationPair {
  readonly a: OrganizationId;
  readonly b: OrganizationId;
}

const SLUG_RANDOM_BYTES = 5;
const FIRST_TEST_ORGANIZATION_ID = 3;

/**
 * Makes the pair after removing what an earlier, interrupted run of the same `slugMarker` left: a marker names one
 * suite, so a suite never sweeps another's rows. Organization 2 is never named, and a statement here cannot reach an id
 * below 3.
 */
export async function createTestOrganizations(
  connectionUrl: string,
  slugMarker: string,
): Promise<TestOrganizationPair> {
  await removeMarkedOrganizations(connectionUrl, slugMarker);
  const slugBase = `${slugMarker}${randomBytes(SLUG_RANDOM_BYTES).toString("hex")}`;
  const [a, b] = await Promise.all(
    ["a", "b"].map((suffix) =>
      insertOrganization(connectionUrl, `${slugBase}-${suffix}`),
    ),
  );
  if (a === undefined || b === undefined) {
    throw new Error("the test organizations were not created");
  }
  return { a, b };
}

async function insertOrganization(
  connectionUrl: string,
  slug: string,
): Promise<OrganizationId> {
  const rows = (await neon(connectionUrl)`
    insert into organizations (slug, kind, display_name)
    values (${slug}, 'manufacturer', 'M18 live test')
    returning id::text as id
  `) as { id: string }[];
  return parseOrganizationId(rows[0]?.id);
}

/** Removes every tenant row the marked organizations hold in `tables`, then the organizations themselves. */
export async function removeMarkedOrganizations(
  connectionUrl: string,
  slugMarker: string,
  tables: readonly string[] = [],
): Promise<void> {
  const sql = neon(connectionUrl);
  const pattern = `${slugMarker}%`;
  for (const table of tables) {
    await sql.query(
      `delete from ${table}
       where organization_id in (select id from organizations where slug like $1 and id >= ${String(FIRST_TEST_ORGANIZATION_ID)})`,
      [pattern],
    );
  }
  await sql.query(
    `delete from organizations where slug like $1 and id >= ${String(FIRST_TEST_ORGANIZATION_ID)}`,
    [pattern],
  );
}
