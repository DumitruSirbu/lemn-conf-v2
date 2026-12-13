import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import { AccountStoreError } from "../../src/account-store.js";
import {
  confirmEmailChange,
  findRevertAddress,
  isAddressReserved,
  issueEmailChangeToken,
  retireEmailChangeTokens,
  revertEmailChange,
} from "../../src/neon-account-email-change.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { openScopedExecutor } from "../../src/scoped-executor.js";
import type {
  NeonStatement,
  ScopedExecutor,
} from "../../src/scoped-executor.js";
import type {
  EmailChangeOperations,
  EmailChangeWorld,
  PlantedAccount,
  Side,
} from "./account-email-change-contract.js";
import type { TestOrganizationPair } from "./test-organizations.js";

/** The six functions, bound to one organization's executor: what `NeonAccountStore` forwards to. */
export function neonEmailChangeOperations(
  executor: ScopedExecutor<NeonStatement>,
): EmailChangeOperations {
  return {
    issueEmailChangeToken: (token) => issueEmailChangeToken(executor, token),
    retireEmailChangeTokens: (accountId) =>
      retireEmailChangeTokens(executor, accountId),
    confirmEmailChange: (confirmation) =>
      confirmEmailChange(executor, confirmation),
    revertEmailChange: (revert) => revertEmailChange(executor, revert),
    findRevertAddress: (tokenHash) => findRevertAddress(executor, tokenHash),
    isAddressReserved: (question) => isAddressReserved(executor, question),
  };
}

/** What one suite owns in the database: the connection, its two organizations and every account id it has planted. */
export interface EmailChangeSuiteRows {
  readonly connectionUrl: string;
  readonly organizations: TestOrganizationPair;
  readonly accountIds: string[];
}

const SALT_BYTES = 11;
const DIGEST_BYTES = 22;
const SESSION_HASH_BYTES = 32;

function aPasswordHash(): string {
  const salt = randomBytes(SALT_BYTES).toString("hex");
  const digest = randomBytes(DIGEST_BYTES).toString("hex").slice(0, 43);
  return `$argon2id$v=19$m=19456,t=2,p=1$${salt}$${digest}`;
}

/** The e-mail change's two-organization contract over the database, as the owner credential, with no policy. */
export function newNeonEmailChangeWorld(
  rows: EmailChangeSuiteRows,
): EmailChangeWorld {
  const { connectionUrl, organizations } = rows;
  const sql = () => neon(connectionUrl);
  const organizationOf = (side: Side): OrganizationId => organizations[side];

  async function plantAccount(
    side: Side,
    email: string,
  ): Promise<PlantedAccount> {
    const account = {
      accountId: nanoid(),
      email,
      passwordHash: aPasswordHash(),
    };
    rows.accountIds.push(account.accountId);
    await sql()`
      insert into accounts (organization_id, id, email, email_normal_form, password_hash, locale,
        privacy_notice_version, email_verified_at)
      values (${organizationOf(side)}::bigint, ${account.accountId}, ${email}, ${email}, ${account.passwordHash},
        'ro', '2026-10-draft', now())
    `;
    await sql()`
      insert into account_sessions (organization_id, token_hash, account_id, absolute_expires_at)
      values (${organizationOf(side)}::bigint, ${randomBytes(SESSION_HASH_BYTES).toString("hex")}, ${account.accountId},
        now() + interval '1 day')
    `;
    return account;
  }

  async function snapshot(side: Side): Promise<readonly string[]> {
    const organization = organizationOf(side);
    const held = await Promise.all([
      sql()`select 'account' as kind, to_jsonb(a)::text as row from accounts a
        where a.organization_id = ${organization}::bigint order by a.id`,
      sql()`select 'token' as kind, to_jsonb(t)::text as row from account_email_tokens t
        where t.organization_id = ${organization}::bigint order by t.token_hash`,
      sql()`select 'session' as kind, to_jsonb(s)::text as row from account_sessions s
        where s.organization_id = ${organization}::bigint order by s.token_hash`,
    ]);
    return held
      .flat()
      .map((row) => `${String(row["kind"])} ${String(row["row"])}`);
  }

  async function organizationOfToken(
    tokenHash: string,
  ): Promise<Side | undefined> {
    const [row] = await sql()`
      select organization_id::text as organization_id from account_email_tokens where token_hash = ${tokenHash}
    `;
    if (row === undefined) return undefined;
    return String(row["organization_id"]) === String(organizations.a)
      ? "a"
      : "b";
  }

  return {
    operations: (side) =>
      neonEmailChangeOperations(
        openScopedExecutor(organizationOf(side), connectionUrl),
      ),
    plantAccount,
    snapshot,
    organizationOfToken,
    heldRevertHashFailure: AccountStoreError,
  };
}
