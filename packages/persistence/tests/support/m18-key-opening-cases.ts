import { idOf } from "./m18-rehearsal-plants.js";
import type { PlantedOrganization } from "./m18-rehearsal-plants.js";

/**
 * One case per global key the contract opens to every organization: the same key value, planted for two organizations.
 * Before the contract the second plant is refused 23505 by the key named in `closedBy`; after it both land.
 */
export interface KeyOpeningCase {
  readonly name: string;
  /** The names the old key may be reported under: a plant that breaks two keys is reported under the first checked. */
  readonly closedBy: readonly string[];
  readonly statementsFor: (organization: PlantedOrganization) => string[];
}

const SHARED_SEQUENCE_NUMBER = 9;
const SHARED_TRANSLATION_ID = "translationVersion999";
const SHARED_REQUEST_ID = "rehearsal-shared-request";
const SHARED_DAY_KEY = "2026-12-09";

export const KEY_OPENING_CASES: readonly KeyOpeningCase[] = [
  {
    name: "one e-mail address in two organizations",
    closedBy: ["accounts_email_normal_form_is_unique"],
    statementsFor: (o) => [
      `insert into accounts (id, email, email_normal_form, password_hash, locale, privacy_notice_version, organization_id)
         values ('${idOf(o, "openaccount")}', 'shared@example.test', 'shared@example.test',
           '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', 'ro', '2026.1', ${String(o.id)})`,
    ],
  },
  {
    name: "a price-book draft for each organization",
    closedBy: ["price_book_draft_pkey"],
    statementsFor: (o) => [
      `insert into price_book_draft (organization_id, revision, changes) values (${String(o.id)}, 0, '[]')`,
    ],
  },
  {
    name: "an availability head for each organization",
    closedBy: ["catalogue_availability_head_pkey"],
    statementsFor: (o) => [
      `insert into catalogue_availability_head (organization_id, revision) values (${String(o.id)}, 0)`,
    ],
  },
  {
    name: "kitchen defaults for each organization",
    closedBy: ["kitchen_defaults_pkey"],
    statementsFor: (o) => [
      `insert into kitchen_defaults (organization_id, revision, defaults) values (${String(o.id)}, 0, '{}')`,
    ],
  },
  {
    name: "one price-version sequence number in two organizations",
    closedBy: ["price_book_versions_sequence_number_is_unique"],
    statementsFor: (o) => [
      `insert into price_book_versions (id, sequence_number, label, note, book, change_summary, change_count,
           published_by_account_id, organization_id)
         values ('${idOf(o, "openversion")}', ${String(SHARED_SEQUENCE_NUMBER)}, 'open', '', '{}', '[]', 0,
           '${idOf(o, "staff")}', ${String(o.id)})`,
    ],
  },
  {
    name: "one availability revision in two organizations",
    closedBy: ["catalogue_availability_changes_pkey"],
    statementsFor: (o) => [
      `insert into catalogue_availability_changes (revision, item_kind, item_id, active, changed_by_account_id, organization_id)
         values (${String(SHARED_SEQUENCE_NUMBER)}, 'surface', 'item1', true, '${idOf(o, "staff")}', ${String(o.id)})`,
    ],
  },
  {
    name: "one preset sort position in two organizations",
    closedBy: ["presets_sort_position_unique"],
    statementsFor: (o) => [
      `insert into presets (id, shape, wall_a_mm, height_mm, schema_version, design_document, thumbnail,
           thumbnail_type, sort_position, organization_id)
         values ('${idOf(o, "openpreset")}', 'linear', 3000, 2400, 1, '{}', decode('89504e47', 'hex'), 'image/png',
           ${String(SHARED_SEQUENCE_NUMBER)}, ${String(o.id)})`,
    ],
  },
  {
    name: "one translation version id and sequence number in two organizations",
    closedBy: [
      "translation_versions_pkey",
      "translation_versions_sequence_number_is_unique",
    ],
    statementsFor: (o) => [
      `insert into translation_versions (id, sequence_number, texts, reviews, change_count, published_by_account_id, organization_id)
         values ('${SHARED_TRANSLATION_ID}', ${String(SHARED_SEQUENCE_NUMBER)}, '{}', '{}', 0,
           '${idOf(o, "staff")}', ${String(o.id)})`,
    ],
  },
  {
    name: "a translation draft for each organization",
    closedBy: ["translation_draft_pkey"],
    statementsFor: (o) => [
      `insert into translation_draft (organization_id, revision, changes) values (${String(o.id)}, 0, '{}')`,
    ],
  },
  {
    name: "one contact request id and reference in two organizations",
    closedBy: [
      "contact_submissions_pkey",
      "contact_submissions_reference_is_unique",
    ],
    statementsFor: (o) => [
      `insert into contact_submissions (client_request_id, reference, payload_digest, name, phone, phone_normal_form,
           locality, channel, consent_text_version, locale, intent, organization_id)
         values ('${SHARED_REQUEST_ID}', 'REH-SHARED', '${"0".repeat(64)}', 'Name', '+37369000000', '37369000000',
           'Chisinau', 'phone', '2026.1', 'ro', 'callback', ${String(o.id)})`,
    ],
  },
  {
    name: "one digest day, with an entry for one kitchen, in two organizations",
    closedBy: ["staff_change_digest_rounds_pkey"],
    statementsFor: (o) => [
      `insert into staff_change_digest_rounds (day_key, organization_id) values ('${SHARED_DAY_KEY}', ${String(o.id)})`,
      `insert into staff_change_digest_entries (day_key, design_id, revision, organization_id)
         values ('${SHARED_DAY_KEY}', 'sharedDesign_________', 1, ${String(o.id)})`,
    ],
  },
  {
    name: "one report slot in two organizations",
    closedBy: ["csp_reports_pkey"],
    statementsFor: (o) => [
      `insert into csp_reports (slot, report_number, received_at, writer_mark, directive, blocked, page, locale, origin,
           disposition, organization_id)
         values (${String(SHARED_SEQUENCE_NUMBER)}, ${String(SHARED_SEQUENCE_NUMBER)}, now(), '${"1".repeat(64)}',
           'img-src', 'self', 'other', 'none', 'none', 'enforce', ${String(o.id)})`,
    ],
  },
  {
    name: "a report cursor for each organization",
    closedBy: ["csp_report_cursor_pkey"],
    statementsFor: (o) => [
      `insert into csp_report_cursor (organization_id, last_number) values (${String(o.id)}, 0)`,
    ],
  },
];
