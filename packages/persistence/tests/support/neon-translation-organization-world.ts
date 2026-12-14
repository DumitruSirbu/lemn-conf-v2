import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import { appendTranslationVersionForTests } from "../../src/append-translation-version-for-tests.js";
import { NeonTranslationStore } from "../../src/neon-translation-store.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { openScopedExecutor } from "../../src/scoped-executor.js";
import { createNeonDashboardStaffWorld } from "./neon-dashboard-world.js";
import { PLANTED_SEQUENCE_NUMBERS } from "./translation-planted-numbers.js";
import { documentsLabelled } from "./translation-cross-organization-contract.js";
import type { TranslationOrganizationWorld } from "./translation-cross-organization-contract.js";
import { removeMarkedOrganizations } from "./test-organizations.js";
import type { TestOrganizationPair } from "./test-organizations.js";

/** What one suite owns in the database: the connection and its two organizations. */
export interface TranslationSuiteRows {
  readonly connectionUrl: string;
  readonly organizations: TestOrganizationPair;
}

/** The tables a suite's organizations may hold rows of, in the order a delete may take them. */
const SUITE_TABLES = [
  "staff_audit_events",
  "translation_versions",
  "translation_draft",
  "account_sessions",
  "accounts",
] as const;

/**
 * The contract's arm over the database: a store bound to `organizationId`, staff signed in under it, and versions
 * planted through the test-only appender. It runs over the owner credential, which checks what the statements do with
 * rows and not what the application role is granted. `dispose` deletes, by the ids this world made, the versions it
 * planted and the accounts, sessions and audit rows of its staff, so no row outlives the organization it names.
 */
export function newNeonTranslationOrganizationWorld(
  rows: TranslationSuiteRows,
  organizationId: OrganizationId,
): TranslationOrganizationWorld {
  const { organizations, connectionUrl } = rows;
  const staff = createNeonDashboardStaffWorld(connectionUrl, organizationId);
  const plantedVersionIds: string[] = [];
  const rivalId =
    organizationId === organizations.a ? organizations.b : organizations.a;

  return {
    ...staff.world,
    organizationId,
    store: new NeonTranslationStore(
      openScopedExecutor(organizationId, connectionUrl),
    ),
    rival: () => newNeonTranslationOrganizationWorld(rows, rivalId),
    async plantVersion(label) {
      const documents = documentsLabelled(label);
      const appended = await appendTranslationVersionForTests(organizationId, {
        sequenceNumber: PLANTED_SEQUENCE_NUMBERS.shared.next(),
        ...documents,
        publishedByAccountId: nanoid(),
      });
      plantedVersionIds.push(appended.versionId);
      return { ...appended, ...documents };
    },
    async dispose() {
      await neon(
        connectionUrl,
      )`delete from translation_versions where id = any(${plantedVersionIds})`;
      plantedVersionIds.length = 0;
      await staff.removeTheRowsItMinted();
    },
  };
}

/** How many rows of the suite's tables name either organization: what must be none before the organizations go. */
export async function suiteRowsLeftOver(
  rows: TranslationSuiteRows,
): Promise<number> {
  const sql = neon(rows.connectionUrl);
  const { a, b } = rows.organizations;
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

/** The net under `dispose`: whatever a case that failed left of either organization, then the organizations. */
export function removeSuiteRows(
  connectionUrl: string,
  slugMarker: string,
): Promise<void> {
  return removeMarkedOrganizations(connectionUrl, slugMarker, SUITE_TABLES);
}
