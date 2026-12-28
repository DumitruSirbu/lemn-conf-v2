import {
  INITIAL_REQUEST_STATUS,
  MAX_IDENTIFIER_LENGTH,
  MAX_PLACEMENTS,
  STAFF_KITCHEN_PAGE_SIZE,
  includesUnsentKitchens,
  staffKitchenOffsetOf,
} from "@lemnaria/configurator-domain";
import type {
  StaffKitchenQuery,
  StaffKitchenVisibility,
} from "@lemnaria/configurator-domain";

import type { StatementScope } from "./scoped-executor.js";
import {
  NOTES_READ_LIMIT,
  ROMANIAN_CEDILLA_LETTERS,
  ROMANIAN_COMMA_BELOW_LETTERS,
  foldRomanianSearchText,
  likePatternContaining,
} from "./staff-kitchen-reader.js";

/**
 * The staff kitchen reader's three statements, written once: the Neon reader sends them and the privilege test hands
 * them to the server's `explain` as the application role, so the statement the reader sends is the one the role is
 * shown able to plan. Every one is a read. Every instant is read as epoch milliseconds clamped to what a `Date` holds
 * (`infinity` and years past 275760 read as the nearest one). `least` and `greatest` skip a null, so `sent_at`, which
 * is null on a draft, is tested for null first; `changed_ms` is read only where a status row exists.
 *
 * **Changed after seen (ADR 0178 A-12) is judged in SQL, and the revision stays opaque above it.** A kitchen is changed
 * when it was sent, its client has not deleted it, and `designs.revision` differs from its effective seen revision: the
 * greater of the seen mark, unless it is above the kitchen's current revision, and the design revision on its
 * latest submission. A stale first mark below the sent revision therefore cannot make a kitchen read as changed, and a
 * mark above the kitchen's revision hides nothing. The list states the comparison
 * once (the `changed` CTE) and reads it for the row flag, the `onlyChanged` filter, the changed-first order and the
 * count; the kitchen's statement states it beside the revision it displays. `0026`'s grant lets the kitchen's statement
 * read `contact_submissions.priced`, of which it takes the total, the currency and the cabinet lines (`placementId` and
 * `amountMinor` of each, at most `MAX_PLACEMENTS`), never the snapshot whole. Only the kitchen's statement reads
 * `accounts.address`; the list's selects and searches the e-mail and the name alone.
 *
 * **Every statement is for the one organization of its scope** (ADR 0197 decision 7). The organization is a conjunct of
 * the `where` of each table the statement reads (the kitchens, the requests and their copies, the notes) and of the
 * `on` of every join to another table, never of a `where` on a left-joined table: a kitchen with no account, status or
 * seen mark stays in the list, the count and the reading. It is a conjunct beside the constants below, never inside
 * them, so each constant is still the one text every copy of it is compared with.
 *
 * **Which kitchens (M20 Q5) is one more conjunct, `(d.sent_at is not null or ${includesUnsent}::boolean)`**, in the list's
 * `matching` and in the kitchen's `where`, beside `STAFF_VISIBLE_PREDICATE` and never inside it. The consumer
 * organization's visibility is `sent-only`, so an unsent kitchen is in no total, page or reading.
 */

/**
 * Which kitchens staff can see, over `designs d`: the client has not deleted it, and it is sent or owned by an account
 * (a visitor's unsent draft is neither). A tagged template cannot interpolate SQL, so this is the one reference the
 * statements repeat as text: the reader's `readOne` ends its `where` with it, the list's `all` segment is its other
 * form, and the four write statements of `staff-kitchen-actions-statements.ts` contain it (aliased `d`, or bare in the
 * unhide update), as does the seen mark of `kitchen-change-statements.ts` (aliased `d`). Tests assert every copy
 * against this constant, both ways, so a one-sided change fails.
 */
export const STAFF_VISIBLE_PREDICATE =
  "d.deleted_by_client_at is null and (d.sent_at is not null or d.account_id is not null)";

/**
 * A kitchen's effective seen revision, over `designs d`, `design_staff_seen seen` and the latest submission `latest`:
 * the greater of the seen mark and the revision of its latest request. A mark above the kitchen's own revision is
 * ignored: the store refuses an ahead mark and revisions only rise, so no legitimate row holds one. `greatest` skips a
 * null, so a kitchen with no mark, or no request, is measured from the other, and one with neither reads as unchanged.
 * Spelled once here and repeated as text in the list, the kitchen's statement, the seen mark and the digest's list; a
 * test asserts every copy against this constant.
 */
// A template literal, like the statements it is repeated in, so SQL's comparison is not read as code's.
export const EFFECTIVE_SEEN_REVISION = `greatest(case when seen.seen_revision <= d.revision then seen.seen_revision end, latest.design_revision)`;

/**
 * The page and the count in one statement, so `total` and the kitchens come from one snapshot. The accounts, the status
 * row and the document are left joins; the document is joined back for the page's kitchens only, so the count's rows
 * carry none. The lateral join promises no order, so the outer query repeats it.
 */
export function staffKitchenListStatement<Statement>(
  scope: StatementScope<Statement>,
  { segment, status, search, page, onlyChanged }: StaffKitchenQuery,
  visibility: StaffKitchenVisibility,
): Statement {
  const { organizationId } = scope;
  const includesUnsent = includesUnsentKitchens(visibility);
  const pattern = search === null ? null : likePatternContaining(search);
  const foldedPattern =
    search === null
      ? null
      : likePatternContaining(foldRomanianSearchText(search));
  const isOnlyChanged = onlyChanged === true;
  return scope.sql`
    with latest_submission as (
      select distinct on (cs.design_id) cs.design_id, cs.design_revision
      from contact_submissions cs
      where cs.organization_id = ${organizationId}::bigint and cs.design_id is not null
      order by cs.design_id, cs.created_at desc, cs.client_request_id desc
    ),
    changed as (
      select d.id
      from designs d
      left join design_staff_seen seen
        on seen.organization_id = ${organizationId}::bigint and seen.design_id = d.id
      left join latest_submission latest on latest.design_id = d.id
      where d.organization_id = ${organizationId}::bigint
        and d.deleted_by_client_at is null and d.sent_at is not null
        and d.revision <> greatest(case when seen.seen_revision <= d.revision then seen.seen_revision end, latest.design_revision)
    ),
    matching as (
      select d.id, d.name, d.sent_at, d.updated_at, d.hidden_by_client_at,
        case when ${segment}::text = 'sent' then d.sent_at else d.updated_at end as sorted_at,
        a.id as client_id, a.email as client_email, a.name as client_name, a.phone as client_phone,
        s.status as stored_status, (c.id is not null) as is_changed,
        case when seen.seen_revision <= d.revision then seen.seen_at end as seen_at
      from designs d
      left join accounts a on a.organization_id = ${organizationId}::bigint and a.id = d.account_id
      left join design_request_states s on s.organization_id = ${organizationId}::bigint and s.design_id = d.id
      left join design_staff_seen seen on seen.organization_id = ${organizationId}::bigint and seen.design_id = d.id
      left join changed c on c.id = d.id
      where d.organization_id = ${organizationId}::bigint
        and d.deleted_by_client_at is null
        and (case ${segment}::text
          when 'sent' then d.sent_at is not null
          when 'drafts' then d.sent_at is null and d.account_id is not null
          when 'all' then d.sent_at is not null or d.account_id is not null
        end)
        and (d.sent_at is not null or ${includesUnsent}::boolean)
        and (${status}::text is null or coalesce(s.status, ${INITIAL_REQUEST_STATUS}::text) = ${status}::text)
        and (${pattern}::text is null
          or a.email_normal_form ilike ${pattern}::text escape '\\'
          or translate(a.name, ${ROMANIAN_CEDILLA_LETTERS}::text, ${ROMANIAN_COMMA_BELOW_LETTERS}::text)
            ilike ${foldedPattern}::text escape '\\')
        and (not ${isOnlyChanged}::boolean or c.id is not null)
    )
    select t.total, (select count(*)::int from changed) as changed_count, p.id, p.name, p.is_sent, p.is_hidden,
      p.is_changed, p.seen_ms, p.sent_ms, p.updated_ms, p.sorted_at,
      p.client_id, p.client_email, p.client_name, p.client_phone, p.stored_status,
      p.schema_version, p.document
    from (select count(*)::int as total from matching) t
    left join lateral (
      select m.id, m.name, (m.sent_at is not null) as is_sent, (m.hidden_by_client_at is not null) as is_hidden,
        m.is_changed,
        case when m.seen_at is null then null
          else floor(least(
            greatest(extract(epoch from m.seen_at) * 1000, -8640000000000000),
            8640000000000000
          ))::bigint::text end as seen_ms,
        case when m.sent_at is null then null
          else floor(least(
            greatest(extract(epoch from m.sent_at) * 1000, -8640000000000000),
            8640000000000000
          ))::bigint::text end as sent_ms,
        floor(least(
          greatest(extract(epoch from m.updated_at) * 1000, -8640000000000000),
          8640000000000000
        ))::bigint::text as updated_ms,
        m.sorted_at, m.client_id, m.client_email, m.client_name, m.client_phone, m.stored_status,
        kitchen.schema_version, kitchen.document
      from matching m
      left join designs kitchen on kitchen.organization_id = ${organizationId}::bigint and kitchen.id = m.id
      order by m.is_changed desc, m.sorted_at desc, m.id desc
      limit ${STAFF_KITCHEN_PAGE_SIZE}::int offset ${staffKitchenOffsetOf(page)}::bigint
    ) p on true
    order by p.is_changed desc nulls last, p.sorted_at desc nulls last, p.id desc
  `;
}

/**
 * The number of sent kitchens changed after staff last saw them, for the menu counter's poll. The CTE ranks every
 * submission once per call, so the caller bounds how often it asks.
 */
export function staffChangedCountStatement<Statement>(
  scope: StatementScope<Statement>,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    with latest_submission as (
      select distinct on (cs.design_id) cs.design_id, cs.design_revision
      from contact_submissions cs
      where cs.organization_id = ${organizationId}::bigint and cs.design_id is not null
      order by cs.design_id, cs.created_at desc, cs.client_request_id desc
    ),
    changed as (
      select d.id
      from designs d
      left join design_staff_seen seen
        on seen.organization_id = ${organizationId}::bigint and seen.design_id = d.id
      left join latest_submission latest on latest.design_id = d.id
      where d.organization_id = ${organizationId}::bigint
        and d.deleted_by_client_at is null and d.sent_at is not null
        and d.revision <> greatest(case when seen.seen_revision <= d.revision then seen.seen_revision end, latest.design_revision)
    )
    select count(*)::int as changed_count from changed
  `;
}

/**
 * A kitchen is readable unless its client deleted it, and unless it is a visitor's unsent draft, which no list shows
 * (the same two tests as the list's `all` segment). `contact_submissions` is read through `cs` for the columns the
 * application role may select, and its newest row for the design is the latest request. The as-sent copy is the newest
 * unrevoked view of that request; the view's token hash only breaks a tie and is never returned.
 */
export function staffKitchenStatement<Statement>(
  scope: StatementScope<Statement>,
  designId: string,
  visibility: StaffKitchenVisibility,
): Statement {
  const { organizationId } = scope;
  const includesUnsent = includesUnsentKitchens(visibility);
  return scope.sql`
    select d.id, d.name, d.schema_version, d.document,
      d.revision::text as revision,
      (d.sent_at is not null
        and coalesce(d.revision <> greatest(case when seen.seen_revision <= d.revision then seen.seen_revision end, latest.design_revision), false)) as is_changed_since_seen,
      (d.sent_at is not null) as is_sent, (d.hidden_by_client_at is not null) as is_hidden,
      case when d.sent_at is null then null
          else floor(least(
            greatest(extract(epoch from d.sent_at) * 1000, -8640000000000000),
            8640000000000000
          ))::bigint::text end as sent_ms,
      floor(least(
        greatest(extract(epoch from d.updated_at) * 1000, -8640000000000000),
        8640000000000000
      ))::bigint::text as updated_ms,
      a.id as client_id, a.email as client_email, a.name as client_name, a.phone as client_phone,
      a.address as client_address,
      latest.created_ms as request_ms,
      latest.priced_total_minor, latest.priced_currency, latest.priced_cabinet_lines,
      sent_copy.schema_version as sent_schema_version, sent_copy.design_document as sent_document,
      s.status as stored_status, s.changed_by_account_id as changed_by_id,
      floor(least(
        greatest(extract(epoch from s.changed_at) * 1000, -8640000000000000),
        8640000000000000
      ))::bigint::text as changed_ms,
      changer.email as changed_by_email, changer.name as changed_by_name
    from designs d
    left join accounts a on a.organization_id = ${organizationId}::bigint and a.id = d.account_id
    left join lateral (
      select cs.client_request_id, cs.design_revision,
        floor(least(
          greatest(extract(epoch from cs.created_at) * 1000, -8640000000000000),
          8640000000000000
        ))::bigint::text as created_ms,
        case when jsonb_typeof(cs.priced -> 'totalMinor') = 'number' then cs.priced ->> 'totalMinor' end
          as priced_total_minor,
        case when jsonb_typeof(cs.priced -> 'currency') = 'string' then cs.priced ->> 'currency' end
          as priced_currency,
        (select coalesce(jsonb_agg(jsonb_build_object(
            'placementId', stored.line -> 'placementId', 'amountMinor', stored.line -> 'amountMinor'
          ) order by stored.item_number), '[]'::jsonb)
          from (
            select entry.line, entry.item_number
            from jsonb_array_elements(
              case when jsonb_typeof(cs.priced -> 'lines') = 'array' then cs.priced -> 'lines' else '[]'::jsonb end
            ) with ordinality as entry(line, item_number)
            where entry.line ->> 'kind' = 'cabinet'
              and jsonb_typeof(entry.line -> 'placementId') = 'string'
              and length(entry.line ->> 'placementId') <= ${MAX_IDENTIFIER_LENGTH}::int
            order by entry.item_number
            limit ${MAX_PLACEMENTS}::int
          ) stored) as priced_cabinet_lines
      from contact_submissions cs
      where cs.organization_id = ${organizationId}::bigint and cs.design_id = d.id
      order by cs.created_at desc, cs.client_request_id desc
      limit 1
    ) latest on true
    left join lateral (
      select csv.schema_version, csv.design_document
      from contact_submission_views csv
      where csv.organization_id = ${organizationId}::bigint
        and csv.client_request_id = latest.client_request_id and csv.revoked_at is null
      order by csv.created_at desc, csv.token_hash desc
      limit 1
    ) sent_copy on true
    left join design_request_states s on s.organization_id = ${organizationId}::bigint and s.design_id = d.id
    left join design_staff_seen seen on seen.organization_id = ${organizationId}::bigint and seen.design_id = d.id
    left join accounts changer
      on changer.organization_id = ${organizationId}::bigint and changer.id = s.changed_by_account_id
    where d.id = ${designId}
      and d.organization_id = ${organizationId}::bigint
      and d.deleted_by_client_at is null
      and (d.sent_at is not null or d.account_id is not null)
      and (d.sent_at is not null or ${includesUnsent}::boolean)
  `;
}

/** The newest notes of a kitchen, one more than `NOTES_READ_LIMIT` so the reader can tell that some were left out. */
export function staffKitchenNotesStatement<Statement>(
  scope: StatementScope<Statement>,
  designId: string,
): Statement {
  const { organizationId } = scope;
  return scope.sql`
    select n.id, n.body,
      floor(least(
        greatest(extract(epoch from n.created_at) * 1000, -8640000000000000),
        8640000000000000
      ))::bigint::text as created_ms,
      n.author_account_id as author_id, author.email as author_email, author.name as author_name
    from design_notes n
    left join accounts author
      on author.organization_id = ${organizationId}::bigint and author.id = n.author_account_id
    where n.organization_id = ${organizationId}::bigint and n.design_id = ${designId}
    order by n.created_at desc, n.id desc
    limit ${NOTES_READ_LIMIT + 1}::int
  `;
}
