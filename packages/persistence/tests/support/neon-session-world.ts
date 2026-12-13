import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import { NeonSessionStore } from "../../src/neon-session-store.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { openScopedExecutor } from "../../src/scoped-executor.js";
import type {
  SessionOrganizationWorld,
  TwoOrganizationSessionWorld,
} from "./session-two-organizations-contract.js";
import type { TestOrganizationPair } from "./test-organizations.js";

const PHC_SALT_LENGTH = 22;
const PHC_DIGEST_LENGTH = 43;

/** An argon2id PHC string of the shape the stores check, different on every call. */
function newPasswordHash(): string {
  const salt = randomBytes(11).toString("hex").toUpperCase();
  const digest = randomBytes(22).toString("hex").toUpperCase();
  return `$argon2id$v=19$m=19456,t=2,p=1$${salt.slice(0, PHC_SALT_LENGTH)}$${digest.slice(0, PHC_DIGEST_LENGTH).padEnd(PHC_DIGEST_LENGTH, "A")}`;
}

/** One organization of the database, over the owner's connection: the store, and the owner's hand for rows. */
function newNeonSessionWorldOf(
  connectionUrl: string,
  organizationId: OrganizationId,
): SessionOrganizationWorld {
  const sql = () => neon(connectionUrl);
  return {
    organizationId,
    sessions: new NeonSessionStore(
      openScopedExecutor(organizationId, connectionUrl),
    ),
    async plantAccount() {
      const accountId = nanoid();
      const passwordHash = newPasswordHash();
      const email = `w4b-session-${accountId.toLowerCase()}@example.invalid`;
      await sql()`
        insert into accounts (organization_id, id, email, email_normal_form, password_hash, locale,
          privacy_notice_version)
        values (${organizationId}::bigint, ${accountId}, ${email}, ${email}, ${passwordHash}, 'ro', '1')
      `;
      return { accountId, passwordHash };
    },
    async plantSession(
      accountId,
      { lastSeenSecondsAgo = 0, isRevoked = false } = {},
    ) {
      const tokenHash = randomBytes(32).toString("hex");
      await sql()`
        insert into account_sessions (organization_id, token_hash, account_id, absolute_expires_at, last_seen_at,
          revoked_at)
        values (${organizationId}::bigint, ${tokenHash}, ${accountId}, now() + interval '1 day',
          now() - ${lastSeenSecondsAgo}::double precision * interval '1 second',
          case when ${isRevoked}::boolean then now() end)
      `;
      return tokenHash;
    },
    async rawSession(tokenHash) {
      const [row] = (await sql()`
        select s.organization_id::text as organization_id, to_jsonb(s)::text as snapshot
        from account_sessions s where s.token_hash = ${tokenHash}
      `) as { organization_id: string; snapshot: string }[];
      return row === undefined
        ? undefined
        : {
            organizationId: Number(row.organization_id),
            snapshot: row.snapshot,
          };
    },
  };
}

/** Organizations A and B of one database, each with a store over its own executor. */
export function newTwoOrganizationNeonSessionWorld(
  connectionUrl: string,
  organizations: TestOrganizationPair,
): TwoOrganizationSessionWorld {
  return {
    a: newNeonSessionWorldOf(connectionUrl, organizations.a),
    b: newNeonSessionWorldOf(connectionUrl, organizations.b),
  };
}
