import { randomBytes } from "node:crypto";

import { generateAccountId } from "../../src/generate-account-id.js";
import type { LiveNameDirectory } from "../../src/live-name-directory.js";
import { NeonLiveNameDirectory } from "../../src/neon-live-name-directory.js";
import { NeonProvisioningStore } from "../../src/neon-provisioning-store.js";
import { NeonPublicSignUpStore } from "../../src/neon-public-sign-up-store.js";
import { openDatabase } from "../../src/open-database.js";
import { parseOrganizationId } from "../../src/organization-directory.js";
import {
  PROVISIONING_STEP_ORDER,
  provisioningStatements,
} from "../../src/provisioning-batch.js";
import type {
  NewSignUp,
  PublicSignUpStore,
} from "../../src/provisioning-sign-up-store.js";
import { scopedExecutorOver } from "../../src/scoped-executor.js";
import { provisioningRequestOf } from "./provisioning-contract.js";
import type {
  OrganizationRows,
  ProvisioningContractWorld,
  SignUpOwnerView,
} from "./provisioning-contract.js";
import { CONSENT_VERSION, PASSWORD_HASH } from "./provisioning-contract.js";
import type { ProvisioningFaults } from "./provisioning-fetch-faults.js";
import type { ProvisioningConnections } from "./provisioning-role-connections.js";
import {
  ORGANIZATION_CLEANUP_TABLES,
  removeMarkedOrganizations,
} from "./test-organizations.js";

/**
 * The contract's world on the real tables, with the real provisioning store as `app_provisioning`.
 *
 * The public side is the sign-up store as the application role. The provisioning store connects as the role and reads the
 * directory over the application role, as it will in production. The owner is only the owner's: it plants other
 * organizations (by running the real batch as the owner, so a planted organization has every table filled with the
 * batch's own rows), reads rows back, makes sign-up rows older and removes what the world made. A fault is a request at
 * the driver's network call (`provisioning-fetch-faults.ts`).
 *
 * Every slug of a world starts with its own prefix, `m23pv-<run tag>w<world number>-`, so that `organizationIds` speaks of
 * this world's organizations only, a run's leftovers are found by `m23pv-<run tag>` and an older run's by `m23pv-`. The
 * database's clock is real and drifts between calls, so a check that rests on an exact instant is skipped by name.
 */

/** The marker every organization and sign-up of this file's worlds carries, before the run's own tag. */
export const WORLD_MARKER = "m23pv-";

export const TENANT_APEX = "m23-prov.invalid";

const RUN_TAG = randomBytes(2).toString("hex");
/** What every world of this run starts its slugs with. */
export const RUN_MARKER = `${WORLD_MARKER}${RUN_TAG}`;

/** A sign-up for this host is told "taken": its label is a slug, so it carries the run's marker and is swept with it. */
export const PLATFORM_SIGN_UP_HOST = `${RUN_MARKER}-join.${TENANT_APEX}`;

const TOKEN_HASH_BYTES = 32;
const ONE_HOUR_SQL = "interval '1 hour'";
let worldsMade = 0;
let namesMade = 0;

const SQL_AGE_ROWS = `
  update organization_signups
  set created_at = created_at - ($1::double precision * interval '1 millisecond'),
      expires_at = expires_at - ($1::double precision * interval '1 millisecond'),
      consumed_at = consumed_at - ($1::double precision * interval '1 millisecond')
  where id = any($2::text[])`;

const SQL_PLANT_SIGN_UP = `
  insert into organization_signups (
    id, token_hash, slug, display_name, email, email_normal_form, locales, default_locale, expires_at
  ) values ($1, $2, $3, $4, $5, $5, array['ro', 'ru'], 'ro', now() + 24 * ${ONE_HOUR_SQL})`;

type OwnerQuery = (
  statement: string,
  values?: unknown[],
) => Promise<Record<string, unknown>[]>;

export interface LiveProvisioningWorld extends ProvisioningContractWorld {
  /** This world's slug prefix. */
  readonly prefix: string;
  /** The owner's connection: a statement and its rows. */
  readonly ownerQuery: OwnerQuery;
  /** The store a call under test goes through, for a test that needs a second one beside it. */
  newProvisioningStore(): NeonProvisioningStore;
}

export interface LiveWorldContext {
  readonly connections: ProvisioningConnections;
  readonly faults: ProvisioningFaults;
}

interface SentRows {
  readonly ids: string[];
  readonly tokenHashes: string[];
}

export function makeLiveProvisioningWorld(
  context: LiveWorldContext,
): Promise<LiveProvisioningWorld> {
  worldsMade += 1;
  const prefix = `${RUN_MARKER}w${String(worldsMade)}-`;
  const { connections, faults } = context;
  const ownerSql = openDatabase(connections.ownerUrl, "MIGRATION_DATABASE_URL");
  const ownerQuery = ownerQueryOver(connections.ownerUrl);
  const sent: SentRows = { ids: [], tokenHashes: [] };
  const liveDirectory = new NeonLiveNameDirectory(connections.applicationUrl);
  let afterNextDirectoryRead: (() => Promise<void>) | undefined;
  const directory: LiveNameDirectory = {
    holdsSlugOrHost: async (names) => {
      const answer = await liveDirectory.holdsSlugOrHost(names);
      const action = afterNextDirectoryRead;
      afterNextDirectoryRead = undefined;
      await action?.();
      return answer;
    },
  };
  const newStore = (reads: LiveNameDirectory) =>
    new NeonProvisioningStore({
      tenantApex: TENANT_APEX,
      platformSignUpHost: PLATFORM_SIGN_UP_HOST,
      directory: reads,
      connectionUrl: connections.provisioningUrl,
    });

  return Promise.resolve({
    prefix,
    ownerQuery,
    newProvisioningStore: () => newStore(liveDirectory),
    signUps: recordingSignUps(
      new NeonPublicSignUpStore(connections.applicationUrl),
      sent,
    ),
    provisioning: newStore(directory),
    tenantApex: TENANT_APEX,
    platformSignUpHost: PLATFORM_SIGN_UP_HOST,
    statementsPerBatch: PROVISIONING_STEP_ORDER.length + 1,
    clockDrifts: true,
    freshName: (base) => {
      namesMade += 1;
      return `${prefix}${base}${String(namesMade)}`;
    },
    advanceTimeMs: async (milliseconds) => {
      await ownerQuery(SQL_AGE_ROWS, [milliseconds, sent.ids]);
    },
    cleanUp: async () => {
      await ownerQuery(
        "delete from organization_signups where id = any($1::text[]) or token_hash = any($2::text[])",
        [sent.ids, sent.tokenHashes],
      );
      await removeEverythingOfTheRun(connections.ownerUrl, ownerQuery);
    },
    plantOrganization: (slug, planted) =>
      plantAsOwner({
        ownerQuery,
        ownerSql,
        slug,
        hostLabel: planted?.hostLabel,
      }),
    organizationIds: async () =>
      (
        await ownerQuery(
          "select id::int as id from organizations where slug like $1 order by id",
          [`${prefix}%`],
        )
      ).map((row) => Number(row["id"])),
    rowsOf: (organizationId) => rowsOfOrganization(ownerSql, organizationId),
    signUpOf: (tokenHash) => ownerViewOf(ownerQuery, tokenHash),
    signUpRowsOfSlug: async (slug) => {
      const [row] = await ownerQuery(
        "select count(*)::int as rows from organization_signups where slug = $1::text",
        [slug],
      );
      return Number(row?.["rows"]);
    },
    failAtStatement: (statementIndex, kind) => {
      faults.failAtStatement(statementIndex, kind);
      return Promise.resolve();
    },
    dropNextReply: () => {
      faults.dropNextReply();
      return Promise.resolve();
    },
    commitBetweenSettlementReads: (tokenHash) => {
      const otherCall = newStore(liveDirectory);
      afterNextDirectoryRead = async () => {
        await otherCall.provisionOrganization(provisioningRequestOf(tokenHash));
      };
      return Promise.resolve();
    },
    batchesSent: () => Promise.resolve(faults.sentBatches.length),
  });
}

/** The store under test, remembering what it was sent so that the world can age and remove its own rows by id. */
function recordingSignUps(
  store: PublicSignUpStore,
  sent: SentRows,
): PublicSignUpStore {
  return {
    holdName: (signUp: NewSignUp) => {
      sent.ids.push(signUp.id);
      sent.tokenHashes.push(signUp.tokenHash);
      return store.holdName(signUp);
    },
    isNameHeld: (slug) => store.isNameHeld(slug),
    pruneExpired: () => store.pruneExpired(),
  };
}

/**
 * In the order the rows depend on each other: the sign-up rows, then the tenant rows, the domains and the organizations
 * of every world of this run, found by their slug's marker and never by an id alone.
 */
export async function removeEverythingOfTheRun(
  ownerUrl: string,
  ownerQuery: OwnerQuery = ownerQueryOver(ownerUrl),
): Promise<void> {
  await ownerQuery("delete from organization_signups where slug like $1", [
    `${RUN_MARKER}%`,
  ]);
  await removeMarkedOrganizations(ownerUrl, RUN_MARKER);
}

function ownerQueryOver(ownerUrl: string): OwnerQuery {
  const owner = openDatabase(ownerUrl, "MIGRATION_DATABASE_URL");
  return async (statement, values = []) =>
    (await owner.query(statement, values)) as Record<string, unknown>[];
}

/** Removes what an earlier run of this file left, by the marker every run starts with. */
export async function removeLeftoversOfEarlierRuns(
  ownerUrl: string,
): Promise<void> {
  await ownerQueryOver(ownerUrl)(
    "delete from organization_signups where slug like $1",
    [`${WORLD_MARKER}%`],
  );
  await removeMarkedOrganizations(ownerUrl, WORLD_MARKER);
}

interface Planting {
  readonly ownerQuery: OwnerQuery;
  readonly ownerSql: ReturnType<typeof openDatabase>;
  readonly slug: string;
  readonly hostLabel: string | undefined;
}

/**
 * Another organization with every table filled, made as the owner by the real batch over a sign-up row the owner
 * inserts. Never through the role under test, so the plant is the same whether or not the database refuses the role
 * an insert for an existing organization.
 */
async function plantAsOwner({
  ownerQuery,
  ownerSql,
  slug,
  hostLabel,
}: Planting): Promise<number> {
  const signUpId = generateAccountId();
  await ownerQuery(SQL_PLANT_SIGN_UP, [
    signUpId,
    randomBytes(TOKEN_HASH_BYTES).toString("hex"),
    slug,
    `Planted ${slug}`,
    "planted@example.test",
  ]);
  const [drawn] = await ownerQuery(
    "select nextval('public.organizations_id_seq')::text as id",
  );
  const organizationId = parseOrganizationId(drawn?.["id"]);
  await scopedExecutorOver(organizationId, ownerSql).queryAll(
    (scope) =>
      provisioningStatements(scope, {
        signUpId,
        accountId: generateAccountId(),
        passwordHash: PASSWORD_HASH,
        consentVersion: CONSENT_VERSION,
        versionId: generateAccountId(),
        tenantApex: TENANT_APEX,
      }),
    { repeat: "never" },
  );
  if (hostLabel !== undefined) {
    await ownerQuery(
      "update organization_domains set host = $1::text where organization_id = $2::bigint",
      [`${hostLabel}.${TENANT_APEX}`, organizationId],
    );
  }
  return organizationId;
}

/** Every table that can hold a row of the organization, in one round trip, each row as the database's own JSON. */
async function rowsOfOrganization(
  ownerSql: ReturnType<typeof openDatabase>,
  organizationId: number,
): Promise<OrganizationRows> {
  const tables = ["organizations", ...ORGANIZATION_CLEANUP_TABLES];
  const results = (await ownerSql.transaction((transaction) =>
    tables.map((table) =>
      transaction.query(
        `select to_jsonb(t) as row from ${table} t
         where ${table === "organizations" ? "id" : "organization_id"} = $1::bigint
         order by to_jsonb(t)::text`,
        [organizationId],
      ),
    ),
  )) as Record<string, unknown>[][];
  return Object.fromEntries(
    tables.map((table, index) => [
      table,
      (results[index] ?? []).map(
        (result) => result["row"] as Record<string, unknown>,
      ),
    ]),
  );
}

async function ownerViewOf(
  ownerQuery: OwnerQuery,
  tokenHash: string,
): Promise<SignUpOwnerView | undefined> {
  const [row] = await ownerQuery(
    `select consumed_at is not null as is_consumed, organization_id::int as organization_id,
       (email is not null or email_normal_form is not null) as holds_email
     from organization_signups where token_hash = $1::text`,
    [tokenHash],
  );
  if (row === undefined) return undefined;
  return {
    isConsumed: row["is_consumed"] === true,
    organizationId: (row["organization_id"] as number | null) ?? null,
    holdsEmail: row["holds_email"] === true,
  };
}
