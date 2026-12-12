import { sqlFragment, statementFrom } from "./sql-fragment.js";
import type { SqlFragment } from "./sql-fragment.js";
import type { StatementScope } from "./scoped-executor.js";
import type { SaveCredential } from "./neon-configuration-repository.js";

/**
 * `NeonDesignThumbnailStore`'s statements (ADR 0181 d5), written once so the privilege test plans what the store sends.
 * The image travels as hex text through `decode` and `encode`, whatever the driver maps `bytea` to.
 */

export interface StoreThumbnailInput {
  readonly designId: string;
  readonly credential: SaveCredential;
  /** A digit string `isDesignRevision` accepted: compared in SQL as a `bigint`, never parsed. */
  readonly revision: string;
  readonly imageHex: string;
  readonly imageType: string;
}

/**
 * Writes only when the credential matched and the design is at `revision`, judged in one snapshot. The design row is
 * read `for share`, so a picture is never written for a kitchen deleted a moment ago. An existing row is replaced only
 * by a greater revision, and only by its own organization: `design_id` is a global key (see ADR 0197 decision 2).
 */
export function storeThumbnailStatement<Statement>(
  scope: StatementScope<Statement>,
  input: StoreThumbnailInput,
): Statement {
  const { designId, credential, revision, imageHex, imageType } = input;
  const { organizationId } = scope;
  return statementFrom(
    scope.sql,
    sqlFragment`
      with matched as (
        select d.id, d.revision from designs d
        where d.organization_id = ${organizationId}::bigint
          and d.id = ${designId}
          and d.account_id is not null
          and d.hidden_by_client_at is null and d.deleted_by_client_at is null
          and ${credentialPredicate(credential)}
        for share of d
      ), written as (
        insert into design_thumbnails as t (organization_id, design_id, revision, image, image_type)
        select ${organizationId}::bigint, m.id, ${revision}::bigint, decode(${imageHex}::text, 'hex'), ${imageType}::text
        from matched m
        where m.revision = ${revision}::bigint
        on conflict (design_id) do update
        set revision = excluded.revision, image = excluded.image, image_type = excluded.image_type,
          captured_at = now()
        where t.revision < excluded.revision and t.organization_id = excluded.organization_id
        returning t.design_id
      )
      select
        exists (select 1 from matched) as is_matched,
        exists (select 1 from matched m where m.revision = ${revision}::bigint) as is_current
    `,
  );
}

/** One predicate per credential kind, so no caller can widen one credential with the other. */
function credentialPredicate(credential: SaveCredential): SqlFragment {
  switch (credential.kind) {
    case "write-token":
      return sqlFragment`d.write_token_hash = ${credential.hash}`;
    case "account":
      return sqlFragment`d.account_id = ${credential.accountId}`;
    default:
      return sqlFragment`false`;
  }
}

/** The picture of one kitchen, for its owning account and only while the kitchen is neither hidden nor deleted. */
export function loadOwnThumbnailStatement<Statement>(
  scope: StatementScope<Statement>,
  { accountId, designId }: { accountId: string; designId: string },
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select encode(t.image, 'hex') as image_hex, t.image_type, t.revision::text as revision
    from design_thumbnails t
    join designs d on d.id = t.design_id
    where t.organization_id = ${organizationId}::bigint and d.organization_id = ${organizationId}::bigint
      and d.id = ${designId} and d.account_id = ${accountId}
      and d.hidden_by_client_at is null and d.deleted_by_client_at is null
  `;
}
