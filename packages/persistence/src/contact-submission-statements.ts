import type {
  ContactSubmissionToRecord,
  SentReferenceRequest,
  SnapshotJson,
  SubmissionLookupRequest,
} from "./contact-submission-store.js";
import type { StatementScope } from "./scoped-executor.js";

/**
 * The contact submission store's four statements, written once: the Neon store sends them and the privilege test hands
 * them to the server's `explain` as the application role, so the statement the store sends is the one the role is shown
 * able to plan. The role writes every personal column and reads none of them (ADR 0153): the insert's column list is
 * the only place a personal column is named, and `organization_id` is the one column the role may select beside the
 * seven the store has always read.
 *
 * **Every statement is for the one organization of its scope** (ADR 0197 decision 7). A request id and a reference
 * are unique per organization (`0052`), so a row is found, marked and conflicted with only through the organization:
 * the `where` of each read and of the mark names it, and the insert writes it. The insert's conflict target is
 * `(organization_id, client_request_id)`, the primary key `0052` promoted from `0045`'s unique index (see
 * `upsertContactSubmissionStatement`).
 */

/** One draw of a reference for a request that passed the shared check, with the JSON its statement carries. */
export interface ProposedRecord {
  readonly submission: ContactSubmissionToRecord;
  readonly snapshotJson: SnapshotJson | undefined;
  readonly reference: string;
}

interface DesignColumns {
  readonly id: string | null;
  readonly revision: string | null;
  readonly intent: string | null;
}

export function contactSubmissionByClientRequestIdStatement<Statement>(
  scope: StatementScope<Statement>,
  { clientRequestId, payloadDigest }: SubmissionLookupRequest,
): Statement {
  return scope.sql`
    select reference,
      (payload_digest = ${payloadDigest}) as is_same_payload,
      (notified_at is not null) as is_notified
    from contact_submissions
    where organization_id = ${scope.organizationId}::bigint and client_request_id = ${clientRequestId}
  `;
}

export function latestSentReferenceStatement<Statement>(
  scope: StatementScope<Statement>,
  { designId, revision }: SentReferenceRequest,
): Statement {
  return scope.sql`
    select reference
    from contact_submissions
    where organization_id = ${scope.organizationId}::bigint
      and design_id = ${designId}
      and design_revision = ${revision}::bigint
      and notified_at is not null
    order by notified_at desc, reference
    limit 1
  `;
}

export function markNotifiedStatement<Statement>(
  scope: StatementScope<Statement>,
  clientRequestId: string,
): Statement {
  return scope.sql`
    update contact_submissions
    set notified_at = coalesce(notified_at, now())
    where organization_id = ${scope.organizationId}::bigint and client_request_id = ${clientRequestId}
    returning reference
  `;
}

/**
 * One statement answers a new request, a replay and a conflict. The conflict target is the primary key
 * `(organization_id, client_request_id)`, so a conflict can only be with this organization's own row and needs no
 * guard: the `do update` changes nothing but exists so that the replay returns the stored row.
 */
export function upsertContactSubmissionStatement<Statement>(
  scope: StatementScope<Statement>,
  { submission, snapshotJson, reference }: ProposedRecord,
): Statement {
  const { contact } = submission;
  const design = designColumnsOf(submission);
  return scope.sql`
    insert into contact_submissions as submission (
      organization_id, client_request_id, reference, design_id, design_revision, payload_digest,
      name, phone, phone_normal_form, locality, channel, email, consent_text_version, locale,
      intent, design_document, priced
    ) values (
      ${scope.organizationId}::bigint, ${submission.clientRequestId}, ${reference}, ${design.id},
      ${design.revision}::bigint, ${submission.payloadDigest},
      ${contact.name}, ${contact.phone}, ${contact.phoneNormalForm}, ${contact.locality}, ${contact.channel},
      ${contact.email ?? null}, ${contact.consentTextVersion}, ${submission.locale},
      ${design.intent}, ${snapshotJson?.document ?? null}::jsonb, ${snapshotJson?.priced ?? null}::jsonb
    )
    on conflict (organization_id, client_request_id)
    do update set notified_at = submission.notified_at
    returning submission.reference,
      (submission.reference = ${reference}) as is_new,
      (submission.payload_digest = ${submission.payloadDigest}) as is_same_payload,
      (submission.notified_at is not null) as is_notified
  `;
}

function designColumnsOf({ target }: ContactSubmissionToRecord): DesignColumns {
  return target.kind === "design"
    ? { id: target.design.id, revision: target.design.revision, intent: null }
    : { id: null, revision: null, intent: target.intent };
}
