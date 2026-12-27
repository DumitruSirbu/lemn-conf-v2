import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";

import { NeonPublicSignUpStore } from "../../src/neon-public-sign-up-store.js";
import type {
  NewSignUp,
  PublicSignUpStore,
} from "../../src/provisioning-sign-up-store.js";
import type {
  ProvisioningOutcome,
  ProvisioningRequest,
} from "../../src/provisioning-store.js";
import type { PublicSideWorld } from "./provisioning-contract.js";
import { insertOrganization, randomSlugSuffix } from "./test-organizations.js";

/**
 * The public side of the sign-up contract on the real table: the sign-up store under test, and the owner's views and
 * controls the checks need (a count by slug, a row's state, a row made older, the removal of this world's rows).
 *
 * **The provisioning store is a stand-in.** This world connects as the application role, not as `app_provisioning`, and
 * some public checks consume a row to see what the public side does with a consumed one. The stand-in does what the
 * provisioning batch's last step does to the row (sets `consumed_at` and `organization_id`, erases both addresses) over an organization it makes with a slug of
 * its own marker, as the owner. It proves nothing about provisioning.
 *
 * A world speaks only of rows it held: it records the id and the token hash of every row it sends, and counts, ages and
 * removes by those, never by a slug alone (a row of another run or of a visitor is never touched). The owner's
 * connection reads the database's own clock, so a time is moved by shifting this world's rows, not set.
 */

/** The marker of the organizations the stand-in makes; the live file removes them by it. */
export const STAND_IN_ORGANIZATION_MARKER = "m23su-live-";

const RUN_TAG = randomBytes(3).toString("hex");
let namesMade = 0;

const SQL_AGE_ROWS = `
  update organization_signups
  set created_at = created_at - ($1::double precision * interval '1 millisecond'),
      expires_at = expires_at - ($1::double precision * interval '1 millisecond'),
      consumed_at = consumed_at - ($1::double precision * interval '1 millisecond')
  where id = any($2::text[])`;

const SQL_CONSUME_ROW = `
  update organization_signups
  set consumed_at = now(), organization_id = $2::bigint, email = null, email_normal_form = null
  where token_hash = $1::text and token_hash = any($3::text[]) and consumed_at is null`;

/** A row the world sent, by the two values that are its own: its id and its token hash. */
interface SentRows {
  readonly ids: string[];
  readonly tokenHashes: string[];
}

export function makeLivePublicSideWorld(
  connectionUrl: string,
): Promise<PublicSideWorld> {
  const owner = neon(connectionUrl);
  const sent: SentRows = { ids: [], tokenHashes: [] };
  const store = new NeonPublicSignUpStore(connectionUrl);
  const query = async (statement: string, values: unknown[] = []) =>
    (await owner.query(statement, values)) as Record<string, unknown>[];

  return Promise.resolve({
    signUps: recordingSignUps(store, sent),
    provisioning: {
      provisionOrganization: (request) =>
        consumeAsTheBatchWould({ connectionUrl, query, sent, request }),
    },
    clockDrifts: true,
    freshName: (base) => {
      namesMade += 1;
      return `${base}${RUN_TAG}${String(namesMade)}`;
    },
    advanceTimeMs: async (milliseconds) => {
      await query(SQL_AGE_ROWS, [milliseconds, sent.ids]);
    },
    cleanUp: async () => {
      await query(
        "delete from organization_signups where id = any($1::text[]) or token_hash = any($2::text[])",
        [sent.ids, sent.tokenHashes],
      );
    },
    signUpRowsOfSlug: async (slug) => {
      const [row] = await query(
        "select count(*)::int as rows from organization_signups where slug = $1::text and id = any($2::text[])",
        [slug, sent.ids],
      );
      return Number(row?.["rows"]);
    },
    signUpOf: async (tokenHash) => {
      const [row] = await query(
        `select consumed_at is not null as is_consumed, organization_id::int as organization_id,
           (email is not null or email_normal_form is not null) as holds_email
         from organization_signups where token_hash = $1::text and token_hash = any($2::text[])`,
        [tokenHash, sent.tokenHashes],
      );
      if (row === undefined) return undefined;
      return {
        isConsumed: row["is_consumed"] === true,
        organizationId: (row["organization_id"] as number | null) ?? null,
        holdsEmail: row["holds_email"] === true,
      };
    },
  });
}

/** The store under test, remembering what it was sent so that the world can count, age and remove its own rows. */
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

interface Consumption {
  readonly connectionUrl: string;
  readonly query: (
    statement: string,
    values?: unknown[],
  ) => Promise<Record<string, unknown>[]>;
  readonly sent: SentRows;
  readonly request: ProvisioningRequest;
}

async function consumeAsTheBatchWould({
  connectionUrl,
  query,
  sent,
  request,
}: Consumption): Promise<ProvisioningOutcome> {
  const slug = `${STAND_IN_ORGANIZATION_MARKER}${randomSlugSuffix()}`;
  const organizationId = await insertOrganization(connectionUrl, slug);
  await query(SQL_CONSUME_ROW, [
    request.tokenHash,
    organizationId,
    sent.tokenHashes,
  ]);
  return {
    kind: "go-to-login",
    host: `${slug}.stand-in.invalid`,
    locale: "ro",
  };
}
