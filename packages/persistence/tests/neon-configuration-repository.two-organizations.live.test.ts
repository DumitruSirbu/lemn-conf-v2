import { randomBytes } from "node:crypto";

import {
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import type { DesignId } from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonConfigurationRepository } from "../src/neon-configuration-repository.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  describeConfigurationRepositoryOfTwoOrganizations,
  describeDesignClaimsOfTwoOrganizations,
} from "./support/configuration-repository-two-organizations.js";
import type {
  ConfigurationWorld,
  Organization,
  PlantedDesign,
  PlantedDesignSpec,
  RawDesignRow,
} from "./support/configuration-repository-two-organizations.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes rows under ids only it makes, asserts no whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "NeonConfigurationRepository, two organizations (live test database)";
const SLUG_MARKER = "w4a-configuration-live-";
const ORGANIZATION_TABLES = [
  "design_share_links",
  "design_thumbnails",
  "contact_submission_views",
  "designs",
] as const;
const FIRST_REVISION = "1";

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * F-1 on the database (M18 W4a plan A-5, A-7): B's designs are planted by the owner credential under B's organization
 * (ids from 3, never organization 2) carrying the visitor hash, write-token hash and account id A's caller presents,
 * and A's repository operates over them. This file plants no share link. `afterAll` removes the designs it planted by
 * id, then every row of its two organizations, then them (ADR 0151).
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  /** The test database's owner credential, opened per use: a skipped describe still runs this body. */
  const sql = () => neon(liveTestDatabaseUrl);
  const plantedIds: DesignId[] = [];
  let organizations: TestOrganizationPair;

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await sql()`delete from designs where id = any(${plantedIds})`;
    await removeMarkedOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
      ORGANIZATION_TABLES,
    );
  });

  const repositoryOf = (organization: TestOrganizationPair["a"]) =>
    new NeonConfigurationRepository(
      openScopedExecutor(organization, liveTestDatabaseUrl),
    );

  async function plant(
    organization: Organization,
    spec: PlantedDesignSpec,
  ): Promise<PlantedDesign> {
    const id = nanoid();
    plantedIds.push(id);
    await sql()`
      insert into designs (organization_id, id, schema_version, document, write_token_hash, visitor_hash, account_id,
        revision, updated_at)
      values (${organizations[organization]}::bigint, ${id}, ${CURRENT_SCHEMA_VERSION},
        ${JSON.stringify(KITCHEN_L_DESIGN)}::jsonb,
        ${spec.writeTokenHash ?? randomBytes(32).toString("hex")}, ${spec.visitorHash}, ${spec.accountId ?? null},
        ${FIRST_REVISION}::bigint,
        case when ${spec.isLatest === true}::boolean then now() + interval '1 day' else now() end)
    `;
    return { id, revision: FIRST_REVISION };
  }

  async function rawRow(id: DesignId): Promise<RawDesignRow | undefined> {
    const [row] = (await sql()`
      select d.organization_id::text as organization_id, d.visitor_hash, d.account_id, to_jsonb(d) as held
      from designs d where d.id = ${id}
    `) as {
      organization_id: string;
      visitor_hash: string | null;
      account_id: string | null;
      held: unknown;
    }[];
    return row === undefined
      ? undefined
      : {
          organizationId: parseOrganizationId(row.organization_id),
          visitorHash: row.visitor_hash ?? undefined,
          accountId: row.account_id ?? undefined,
          held: row.held,
        };
  }

  const newWorld = (): Promise<ConfigurationWorld> =>
    Promise.resolve({
      organizationOfA: organizations.a,
      organizationOfB: organizations.b,
      repositoryOfA: repositoryOf(organizations.a),
      repositoryOfB: repositoryOf(organizations.b),
      plant,
      rawRow,
    });

  describeDesignClaimsOfTwoOrganizations(newWorld);
  describeConfigurationRepositoryOfTwoOrganizations(newWorld);
});
