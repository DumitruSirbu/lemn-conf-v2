import type { Design, DesignId } from "@lemnaria/configurator-domain";
import { migrateDesign } from "@lemnaria/configurator-domain";

import type { NeonStatement, ScopedExecutor } from "./scoped-executor.js";
import { requireSha256Digest } from "./sha256-digest.js";
import {
  issueStatementsByAccount,
  issueStatementsByWriteToken,
  loadSharedStatement,
  revokeByAccountStatement,
  revokeByWriteTokenStatement,
  statusByAccountStatement,
  statusByWriteTokenStatement,
} from "./share-link-statements.js";

/**
 * What authorises a share-link operation (ADR 0114 Amendment G4, ADR 0172 D9): the pair of hashes the share route reads
 * off the request's cookies, or the id of the account that owns the design. Alternatives, never both: each arm is its
 * own statement, so one cannot widen the other. The account's id is the server's own session's.
 */
export type ShareCredential =
  | {
      readonly kind: "write-token";
      readonly writeTokenHash: string;
      readonly visitorHash: string;
    }
  | { readonly kind: "account"; readonly accountId: string };

/**
 * What every share-link operation but `loadShared` is authorised against: the design and a credential for it. Grouped so
 * the design and the credential cannot be swapped at a call site.
 */
export interface ShareLinkCredentials {
  readonly designId: DesignId;
  readonly credential: ShareCredential;
}

/** `issue`'s argument: the credentials that authorise minting a link, plus the hash of the link's token. */
export interface IssueShareLink extends ShareLinkCredentials {
  readonly tokenHash: string;
}

export type ShareLinkIssueOutcome = "issued" | "refused";
export type ShareLinkRevokeOutcome = "revoked" | "refused";

/** Whether some link on the named design is open, never which one nor its token or hash. */
export interface ShareLinkStatus {
  readonly active: boolean;
}

export type ShareLinkStatusOutcome = ShareLinkStatus | "refused";

export type LoadSharedOutcome =
  | { readonly kind: "found"; readonly design: Design }
  | { readonly kind: "none" };

/**
 * A second, narrower port beside `AuthorizedConfigurationRepository`, for `VisitorResumeRepository`'s reason: folding
 * it in would force every existing test double to fake share-link behaviour.
 *
 * Every method compares both hashes inside SQL, never in application code, and none writes to `designs`: sharing never
 * moves `designs.updated_at`, so it never reorders resume or touches the retention clock.
 */
export interface ShareLinkRepository {
  issue(issue: IssueShareLink): Promise<ShareLinkIssueOutcome>;
  revoke(credentials: ShareLinkCredentials): Promise<ShareLinkRevokeOutcome>;
  status(credentials: ShareLinkCredentials): Promise<ShareLinkStatusOutcome>;
  /** Reads by token hash alone: a share link opens for anyone holding it (ADR 0114 Amendment B). It selects no id,
   *  so the caller learns only the migrated document. */
  loadShared(tokenHash: string): Promise<LoadSharedOutcome>;
}

/** The row `issue`'s final statement returns only when its token names a link of the credentialed design. */
interface IssuedRow {
  token_hash: string;
}

/** `revoke`'s one query answers both questions from one snapshot: whether the credential authorised anything, and
 *  whether a row was revoked. An `update … returning` alone cannot tell "authorised, nothing active" from "not
 *  authorised": both return zero rows. */
interface RevokeRow {
  is_authorised: boolean;
}

interface StatusRow {
  is_authorised: boolean;
  active: boolean;
}

interface SharedDesignRow {
  schema_version: number;
  document: unknown;
}

/**
 * `ShareLinkRepository` on Neon Postgres, for the one organization its executor is bound to (ADR 0197 decision 7). Its
 * statements are `share-link-statements.ts`'s, which name that organization on every table they touch; every call names
 * the repeat policy it is safe under.
 */
export class NeonShareLinkRepository implements ShareLinkRepository {
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  /**
   * Mints a new active link for a design, revoking whatever was active first. One transaction of four statements (see
   * `issueStatementsByWriteToken`), each carrying the full credential predicate because the predicate is the security
   * control.
   *
   * Repeating after a lost acknowledgement ends in the same rows and the same answer: `tokenHash` is fixed before the
   * repeated build, (2) revokes nothing once that token exists (a later issue or revoke by another tab stands), (3) is
   * `on conflict do nothing`, and (4) ignores `revoked_at`. A token owned by another design is refused untouched. On a
   * repeat only, (4) also drops the visitor condition (`scope.isRetry`).
   *
   * READ COMMITTED is load-bearing: a second issue blocked on (1) takes a fresh snapshot per statement, so it sees the
   * first's committed insert and revokes it before inserting its own. Under a stricter level its insert would collide
   * with `0006`'s one-active-link index. The executor sends no isolation level unless a call names one, so this call
   * does (ADR 0145).
   *
   * Every statement also carries the gate exclusion (ADR 0172 D9, plan S4): a design the client hid or deleted is
   * refused exactly like an unauthorised one. It is repeated in each statement rather than only in (1), because under
   * READ COMMITTED an issue blocked on (1) by a hide's row lock re-checks (1)'s predicate once the hide commits, and
   * (3) and (4) each read the committed marks again: no link is minted for a design hidden while the issue waited.
   */
  async issue({
    designId,
    credential,
    tokenHash,
  }: IssueShareLink): Promise<ShareLinkIssueOutcome> {
    requireSha256Digest(tokenHash, "token hash", "issue a share link");
    const results = await this.executor.queryAll(
      (scope) =>
        credential.kind === "write-token"
          ? issueStatementsByWriteToken(scope, {
              designId,
              credential,
              tokenHash,
            })
          : issueStatementsByAccount(scope, {
              designId,
              credential,
              tokenHash,
            }),
      { repeat: "any-transient", isolation: "ReadCommitted" },
    );
    const issued = (results.at(-1) ?? []) as unknown as readonly IssuedRow[];

    return issued.length > 0 ? "issued" : "refused";
  }

  /** One statement, one snapshot: `revoked` covers both "revoked something" and "authorised, nothing active"
   *  (idempotent); `refused` covers a credential naming no design of this organization and a design the client hid or
   *  deleted, whose link is already revoked. */
  async revoke({
    designId,
    credential,
  }: ShareLinkCredentials): Promise<ShareLinkRevokeOutcome> {
    const rows = (await this.executor.queryOne(
      (scope) =>
        credential.kind === "write-token"
          ? revokeByWriteTokenStatement(scope, { designId, credential })
          : revokeByAccountStatement(scope, { designId, credential }),
      { repeat: "any-transient" },
    )) as unknown as readonly RevokeRow[];

    return rowOrImpossible(rows, "revoke").is_authorised
      ? "revoked"
      : "refused";
  }

  /** One select, two independent `exists` checks: `active` is never reported without `is_authorised`, so a refused
   *  caller learns nothing about whether a link exists. */
  async status({
    designId,
    credential,
  }: ShareLinkCredentials): Promise<ShareLinkStatusOutcome> {
    const rows = (await this.executor.queryOne(
      (scope) =>
        credential.kind === "write-token"
          ? statusByWriteTokenStatement(scope, { designId, credential })
          : statusByAccountStatement(scope, { designId, credential }),
      { repeat: "any-transient" },
    )) as unknown as readonly StatusRow[];

    const row = rowOrImpossible(rows, "status");
    return row.is_authorised ? { active: row.active } : "refused";
  }

  /** No credential and no `requireSha256Digest`: a malformed token hash matches no row, because `0006`'s check
   *  constraint admits nothing else. A token opens only under the organization its link names, so on another
   *  organization's host it is `none`, like an unknown token (ADR 0002, plan R8). */
  async loadShared(tokenHash: string): Promise<LoadSharedOutcome> {
    const rows = (await this.executor.queryOne(
      (scope) => loadSharedStatement(scope, tokenHash),
      { repeat: "any-transient" },
    )) as unknown as readonly SharedDesignRow[];

    const row = rows[0];
    if (!row) return { kind: "none" };
    return {
      kind: "found",
      design: migrateDesign(row.schema_version, row.document),
    };
  }
}

/** Every query above raises or returns exactly one row; a missing row is an impossibility, not a refusal. */
function rowOrImpossible<Row>(rows: readonly Row[], operation: string): Row {
  const row = rows[0];
  if (!row)
    throw new Error(
      `Share-link ${operation} returned no row at all, which this statement cannot do — the ` +
        `database did not run the query this repository sent.`,
    );
  return row;
}
