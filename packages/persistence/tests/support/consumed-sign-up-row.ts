import { createHash } from "node:crypto";

/**
 * One consumed `organization_signups` row naming an organization, as the owner plants it: `consumed_at` and
 * `organization_id` set together and no address, which is what the table's two-way check allows of a consumed row. The
 * token hash is derived from the label, so two organizations never share one. A string and nothing more: it reaches no
 * database by itself.
 */
const SIGN_UP_ID_LENGTH = 21;

export function consumedSignUpStatement(
  label: string,
  organizationId: number,
): string {
  const id = label.padEnd(SIGN_UP_ID_LENGTH, "_").slice(0, SIGN_UP_ID_LENGTH);
  const tokenHash = createHash("sha256")
    .update(`consumed-sign-up:${label}`)
    .digest("hex");
  return `insert into organization_signups
       (id, token_hash, slug, display_name, locales, default_locale, expires_at, consumed_at, organization_id)
       values ('${id}', '${tokenHash}', 'su-${label}', 'A consumed sign-up', array['ro'], 'ro',
         now() + interval '1 day', now(), ${String(organizationId)})`;
}
