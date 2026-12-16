// A frozen copy of the plant statements as they were before D10 (M18 W9) widened the ordinals: single-digit day keys
// (`2026-12-0<n>`) and references (`REH-0000<n>`), so ordinals 1 to 9 only. It exists to be the independent expected side
// of `m18-rehearsal-plants.ordinals.test.ts`, which shows every statement the widened plants build for ordinals 1 to 9 is
// byte-identical to these. Never edit it to follow the plants: a change of the plants that moves a value for ordinals 1
// to 9 must turn that test red.
import { createHash } from "node:crypto";

import type {
  PlantedOrganization,
  PlantedOrganizations,
} from "./m18-rehearsal-plants.js";
import { PNG_BYTES } from "./png-probe-bytes.js";

const ID_LENGTH = 21;

/** A 21-character id of the shape most tenant tables check, unique per organization and label. */
function idOf(organization: PlantedOrganization, label: string): string {
  return `rh${String(organization.ordinal)}${label}`
    .padEnd(ID_LENGTH, "_")
    .slice(0, ID_LENGTH);
}

function sha256Of(organization: PlantedOrganization, label: string): string {
  return createHash("sha256")
    .update(`rehearsal:${String(organization.ordinal)}:${label}`)
    .digest("hex");
}

const PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";

export function legacyPlantStatementsFor(
  organization: PlantedOrganization,
  all: PlantedOrganizations,
): string[] {
  return [
    ...designStatements(organization),
    ...accountStatements(organization),
    ...contactAndStaffStatements(organization),
    ...priceAndAvailabilityStatements(organization),
    ...presetAndTranslationStatements(organization, all),
    ...telemetryStatements(organization),
  ];
}

function designStatements(o: PlantedOrganization): string[] {
  const org = String(o.id);
  const first = idOf(o, "design1");
  const second = idOf(o, "design2");
  return [
    `insert into designs (id, schema_version, document, organization_id)
       values ('${first}', 1, '{}', ${org}), ('${second}', 1, '{}', ${org})`,
    `insert into design_share_links (token_hash, design_id, organization_id)
       values ('${sha256Of(o, "share")}', '${first}', ${org})`,
    `insert into design_thumbnails (design_id, revision, image, image_type, organization_id)
       values ('${first}', 1, ${PNG_BYTES}, 'image/png', ${org})`,
    `insert into design_notes (id, design_id, author_account_id, body, organization_id)
       values ('${idOf(o, "note")}', '${first}', '${idOf(o, "staff")}', 'a note', ${org})`,
    `insert into design_request_states (design_id, status, changed_by_account_id, organization_id)
       values ('${first}', 'new', '${idOf(o, "staff")}', ${org})`,
    `insert into design_staff_seen (design_id, seen_revision, seen_by_account_id, organization_id)
       values ('${first}', 1, '${idOf(o, "staff")}', ${org})`,
    `insert into design_price_notices (design_id, acknowledged_version_id, acknowledged_availability_revision, organization_id)
       values ('${first}', '${idOf(o, "version")}', 0, ${org})`,
  ];
}

function accountStatements(o: PlantedOrganization): string[] {
  const org = String(o.id);
  const account = idOf(o, "account");
  return [
    `insert into accounts (id, email, email_normal_form, password_hash, locale, privacy_notice_version, organization_id)
       values ('${account}', 'rh${String(o.ordinal)}@example.test', 'rh${String(o.ordinal)}@example.test',
         '${PASSWORD_HASH}', 'ro', '2026.1', ${org})`,
    `insert into account_sessions (token_hash, account_id, absolute_expires_at, organization_id)
       values ('${sha256Of(o, "session")}', '${account}', now() + interval '1 day', ${org})`,
    `insert into account_email_tokens (token_hash, account_id, purpose, expires_at, organization_id)
       values ('${sha256Of(o, "token")}', '${account}', 'verify', now() + interval '1 day', ${org})`,
  ];
}

function contactAndStaffStatements(o: PlantedOrganization): string[] {
  const org = String(o.id);
  const requestId = `rehearsal-request-${String(o.ordinal)}`;
  const day = `2026-12-0${String(o.ordinal)}`;
  return [
    `insert into contact_submissions (client_request_id, reference, payload_digest, name, phone, phone_normal_form,
         locality, channel, consent_text_version, locale, intent, organization_id)
       values ('${requestId}', 'REH-0000${String(o.ordinal)}', '${sha256Of(o, "payload")}', 'Name', '+37369000000',
         '37369000000', 'Chisinau', 'phone', '2026.1', 'ro', 'callback', ${org})`,
    `insert into contact_submission_views (token_hash, client_request_id, schema_version, design_document, organization_id)
       values ('${sha256Of(o, "view")}', '${requestId}', 1, '{}', ${org})`,
    `insert into staff_audit_events (id, actor_account_id, action, organization_id)
       values ('${idOf(o, "audit")}', '${idOf(o, "staff")}', 'rehearsal', ${org})`,
    `insert into staff_change_digest_rounds (day_key, organization_id) values ('${day}', ${org})`,
    `insert into staff_change_digest_entries (day_key, design_id, revision, organization_id)
       values ('${day}', '${idOf(o, "design1")}', 1, ${org})`,
  ];
}

function priceAndAvailabilityStatements(o: PlantedOrganization): string[] {
  const org = String(o.id);
  return [
    `insert into price_book_versions (id, sequence_number, label, note, book, change_summary, change_count,
         published_by_account_id, organization_id)
       values ('${idOf(o, "version")}', ${String(o.ordinal)}, 'rehearsal', '', '{}', '[]', 0, '${idOf(o, "staff")}', ${org})`,
    `insert into catalogue_availability_changes (revision, item_kind, item_id, active, changed_by_account_id, organization_id)
       values (${String(o.ordinal)}, 'surface', 'item1', true, '${idOf(o, "staff")}', ${org})`,
  ];
}

function presetAndTranslationStatements(
  o: PlantedOrganization,
  all: PlantedOrganizations,
): string[] {
  const org = String(o.id);
  const presetStatements = [
    `insert into presets (id, shape, wall_a_mm, height_mm, schema_version, design_document, thumbnail,
         thumbnail_type, sort_position, organization_id)
       values ('${idOf(o, "preset")}', 'linear', 3000, 2400, 1, '{}', ${PNG_BYTES}, 'image/png', ${String(o.ordinal)}, ${org})`,
    `insert into preset_working_copies (design_id, preset_id, created_by_account_id, organization_id)
       values ('${idOf(o, "design2")}', '${idOf(o, "preset")}', '${idOf(o, "staff")}', ${org})`,
  ];
  // Organization 2's translation version 1 is the seed of 0034: a second row for it would collide with its own seed.
  const translationStatements =
    o === all.lemnaria
      ? []
      : [
          `insert into translation_versions (id, sequence_number, texts, reviews, change_count,
               published_by_account_id, organization_id)
             values ('${idOf(o, "translation")}', ${String(o.ordinal)}, '{}', '{}', 0, '${idOf(o, "staff")}', ${org})`,
        ];
  return [...presetStatements, ...translationStatements];
}

function telemetryStatements(o: PlantedOrganization): string[] {
  const org = String(o.id);
  const number = String(o.ordinal);
  return [
    `insert into rate_limit_counters (bucket_key, window_start, window_end, hits, organization_id)
       values ('${sha256Of(o, "bucket")}', now(), now() + interval '1 hour', 1, ${org})`,
    `insert into csp_reports (slot, report_number, received_at, writer_mark, directive, blocked, page, locale, origin,
         disposition, organization_id)
       values (${number}, ${number}, now(), '${sha256Of(o, "writer")}', 'img-src', 'self', 'other', 'none', 'none',
         'enforce', ${org})`,
  ];
}
