// W8a's C4, K2 and K4 as ADR 0197 decision 11 and plan section 3.9 give them: the composite target, no `do update` guard on
// C4, no `foreign_entries` on K4, no re-send. The rehearsal runs these texts against a live database; the offline
// `m18-rehearsal-statement-texts.test.ts` renders the real builders and pins them to these, so the rehearsal cannot run
// a statement the store no longer sends.

export const CONTACT_UPSERT_TEXT = `
    insert into contact_submissions as submission (
      organization_id, client_request_id, reference, design_id, design_revision, payload_digest,
      name, phone, phone_normal_form, locality, channel, email, consent_text_version, locale,
      intent, design_document, priced
    ) values (
      $1::bigint, $2, $3, $4, $5::bigint, $6,
      $7, $8, $9, $10, $11,
      $12, $13, $14,
      $15, $16::jsonb, $17::jsonb
    )
    on conflict (organization_id, client_request_id)
    do update set notified_at = submission.notified_at
    returning submission.reference,
      (submission.reference = $3) as is_new,
      (submission.payload_digest = $6) as is_same_payload,
      (submission.notified_at is not null) as is_notified
  `;

export const CLAIM_DAY_TEXT = `
    insert into staff_change_digest_rounds (organization_id, day_key)
    values ($1::bigint, $2)
    on conflict (organization_id, day_key) do nothing
    returning day_key
  `;

export const RECORD_DIGESTED_TEXT = `
    with round as (
      select r.day_key
      from staff_change_digest_rounds r
      where r.organization_id = $1::bigint and r.day_key = $2
    ),
    listed as (
      insert into staff_change_digest_entries (organization_id, day_key, design_id, revision)
      select $1::bigint, r.day_key, e.design_id, e.revision::bigint
      from round r
      cross join unnest($3::text[], $4::text[]) as e(design_id, revision)
      on conflict (organization_id, day_key, design_id) do nothing
      returning design_id
    ),
    counted as (
      update staff_change_digest_rounds r
      set sent_count = (
          select count(*)
          from staff_change_digest_entries held
          where held.organization_id = r.organization_id and held.day_key = r.day_key
        )
        + (select count(*) from listed)
      where r.organization_id = $1::bigint and r.day_key = $2
      returning r.sent_count
    )
    select exists (select 1 from round) as is_claimed,
      (select count(*) from listed)::int as listed_rows,
      (select count(*) from counted)::int as counted_rows
  `;
