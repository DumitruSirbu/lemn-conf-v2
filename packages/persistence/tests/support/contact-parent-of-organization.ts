import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";

import type { OrganizationId } from "../../src/organization-directory.js";
import {
  DIGEST_A,
  FAKE_LOCALITY,
  FAKE_NAME,
  FAKE_PHONE,
  FAKE_PHONE_NORMAL_FORM,
} from "./contact-submission-fixtures.js";

const REFERENCE_RANDOM_BYTES = 8;

/**
 * Plants the `contact_submissions` row a view of `organizationId` references, stamped with that organization and
 * written as the owner credential (a callback request: no design, no snapshot). W4a's own, so no contact fixture of W5's
 * is edited. The caller picks `clientRequestId`, a global key until migration `0051`, so organization B's parent takes an
 * id distinct from A's; its `reference`, a global key too, is drawn here.
 */
export async function plantContactParentOfOrganization(
  connectionUrl: string,
  organizationId: OrganizationId,
  clientRequestId: string,
): Promise<void> {
  const reference = `W4A-${randomBytes(REFERENCE_RANDOM_BYTES).toString("hex").toUpperCase()}`;
  await neon(connectionUrl)`
    insert into contact_submissions (organization_id, client_request_id, reference, payload_digest, name, phone,
      phone_normal_form, locality, channel, consent_text_version, locale, intent)
    values (${organizationId}::bigint, ${clientRequestId}, ${reference}, ${DIGEST_A}, ${FAKE_NAME}, ${FAKE_PHONE},
      ${FAKE_PHONE_NORMAL_FORM}, ${FAKE_LOCALITY}, 'phone', 'placeholder', 'ro', 'callback')
  `;
}

/**
 * The whole row under `clientRequestId`, as the owner reads it, and `undefined` for none: what "byte-identical" compares.
 * Every column goes through `to_jsonb`, so a column added later is compared without this file naming it.
 */
export async function readContactParentRow(
  connectionUrl: string,
  clientRequestId: string,
): Promise<unknown> {
  const [row] = (await neon(connectionUrl)`
    select to_jsonb(c) as held from contact_submissions c where c.client_request_id = ${clientRequestId}
  `) as { held: unknown }[];
  return row?.held;
}
