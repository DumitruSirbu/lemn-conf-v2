import { randomBytes } from "node:crypto";

import {
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import type { DesignId } from "@lemnaria/configurator-domain";
import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonConfigurationRepository } from "../src/neon-configuration-repository.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: this file writes rows under ids only it makes, asserts no whole-table figure and needs the schema intact.
holdSharedTestSchemaLock();

/** The id the next mint draws, when a test sets one: a draw that lands on a key another organization already holds. */
const drawn = vi.hoisted(() => ({ next: undefined as string | undefined }));

vi.mock("../src/generate-design-id.js", () => ({
  generateDesignId: (): string =>
    drawn.next ?? `fallback-${String(Math.random())}`,
}));

const SUITE_NAME =
  "NeonConfigurationRepository.mint over another organization's key (live test database)";
const SLUG_MARKER = "w4a-mint-foreign-id-live-";
const ORGANIZATION_TABLES = [
  "design_share_links",
  "design_thumbnails",
  "contact_submission_views",
  "designs",
] as const;

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * `designs.id` stays a global key (ADR 0197 decision 10, SEC S5): `designs_pkey` is `(id)` alone, and a row of B planted
 * under an id A holds is refused 23505. A mint draws its id on the server, so the one way an id reaches another
 * organization's row is a draw that collides. This pins what then happens (QA charge, M18 W4a): the mint answers no
 * row of its own, never B's id and revision, and B's row is untouched. B's row carries the very visitor hash A mints
 * under, which is not a key and so legal: it is the one value that would let a final read that dropped the
 * organization find B's row and adopt it. Every row here is one of two organizations this file creates (ids from 3,
 * never organization 2).
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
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
    drawn.next = undefined;
    await sql()`delete from designs where id = any(${plantedIds})`;
    await removeMarkedOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
      ORGANIZATION_TABLES,
    );
  });

  const repositoryOfA = () =>
    new NeonConfigurationRepository(
      openScopedExecutor(organizations.a, liveTestDatabaseUrl),
    );

  async function plantRowOfB(visitorHash: string): Promise<DesignId> {
    const id = nanoid();
    plantedIds.push(id);
    await sql()`
      insert into designs (organization_id, id, schema_version, document, write_token_hash, visitor_hash)
      values (${organizations.b}::bigint, ${id}, ${CURRENT_SCHEMA_VERSION},
        ${JSON.stringify(KITCHEN_L_DESIGN)}::jsonb, ${randomBytes(32).toString("hex")}, ${visitorHash})
    `;
    return id;
  }

  async function rowsUnder(id: DesignId) {
    return (await sql()`
      select d.organization_id::text as organization_id, to_jsonb(d) as held from designs d where d.id = ${id}
    `) as { organization_id: string; held: unknown }[];
  }

  it("answers no row of its own, and leaves B's row byte-identical, when the draw is B's id", async () => {
    const visitorHash = randomBytes(32).toString("hex");
    const idOfB = await plantRowOfB(visitorHash);
    const before = await rowsUnder(idOfB);
    expect(before, "B's row is planted").toHaveLength(1);
    drawn.next = idOfB;

    const refusal = await rejectionOf(
      repositoryOfA().mint({
        design: KITCHEN_L_DESIGN,
        writeTokenHash: randomBytes(32).toString("hex"),
        visitor: { kind: "fresh", visitorHash },
      }),
    );

    expect(refusal).toBeInstanceOf(Error);
    expect(await rowsUnder(idOfB)).toEqual(before);
    expect(before[0]?.organization_id).toBe(String(organizations.b));
  });

  it("answers no row of its own for a rotating mint either, and B's row keeps its organization and visitor", async () => {
    const visitorHash = randomBytes(32).toString("hex");
    const idOfB = await plantRowOfB(visitorHash);
    const before = await rowsUnder(idOfB);
    expect(before, "B's row is planted").toHaveLength(1);
    drawn.next = idOfB;

    const refusal = await rejectionOf(
      repositoryOfA().mint({
        design: KITCHEN_L_DESIGN,
        writeTokenHash: randomBytes(32).toString("hex"),
        visitor: {
          kind: "rotate",
          visitorHash,
          fromVisitorHash: randomBytes(32).toString("hex"),
        },
      }),
    );

    expect(refusal).toBeInstanceOf(Error);
    expect(await rowsUnder(idOfB)).toEqual(before);
  });

  it("control: a draw no organization holds is minted, stamped A and answered with its own revision", async () => {
    const freshId = nanoid();
    plantedIds.push(freshId);
    drawn.next = freshId;

    const minted = await repositoryOfA().mint({
      design: KITCHEN_L_DESIGN,
      writeTokenHash: randomBytes(32).toString("hex"),
      visitor: { kind: "fresh", visitorHash: randomBytes(32).toString("hex") },
    });

    expect(minted.id).toBe(freshId);
    const rows = await rowsUnder(freshId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.organization_id).toBe(String(organizations.a));
  });
});
