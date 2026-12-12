import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import type { OrganizationId } from "../../src/organization-directory.js";

/**
 * Rows of the contact and staff stores' neighbours, planted under an explicit organization through the owner URL, for
 * a live arm that needs the same tables filled for two test organizations (M18 W5 plan §8 Q5). Each planter names
 * `organization_id`, so no row lands in organization 2. `ORGANIZATION_ROW_TABLES` lists what these write, children before
 * parents, for `removeMarkedOrganizations`.
 */
const PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`;
const SESSION_LIFETIME = "30 days";
const SESSION_TOKEN_BYTES = 32;

/** The tables these planters write, children before parents. */
export const ORGANIZATION_ROW_TABLES: readonly string[] = [
  "staff_audit_events",
  "account_sessions",
  "designs",
  "presets",
  "accounts",
];

export interface PlantedAccount {
  readonly accountId: string;
  readonly email: string;
}

export async function plantAccountIn(
  connectionUrl: string,
  organizationId: OrganizationId,
  spec: { readonly role: "client" | "operator"; readonly name: string | null },
): Promise<PlantedAccount> {
  const accountId = nanoid();
  const email = `w5-${accountId.toLowerCase()}@example.invalid`;
  await neon(connectionUrl)`
    insert into accounts (id, email, email_normal_form, password_hash, role, locale, privacy_notice_version, name,
      organization_id)
    values (${accountId}, ${email}, ${email}, ${PASSWORD_HASH}, ${spec.role}, 'ro', '1', ${spec.name},
      ${organizationId}::bigint)
  `;
  return { accountId, email };
}

/** A live session of the account, in the organization. Answers its token hash. */
export async function plantSessionIn(
  connectionUrl: string,
  organizationId: OrganizationId,
  accountId: string,
): Promise<string> {
  const tokenHash = randomBytes(SESSION_TOKEN_BYTES).toString("hex");
  await neon(connectionUrl)`
    insert into account_sessions (token_hash, account_id, absolute_expires_at, organization_id)
    values (${tokenHash}, ${accountId}, now() + ${SESSION_LIFETIME}::interval, ${organizationId}::bigint)
  `;
  return tokenHash;
}

export async function plantDesignIn(
  connectionUrl: string,
  organizationId: OrganizationId,
  spec: {
    readonly accountId: string | null;
    readonly name: string | null;
    readonly isDeletedByClient: boolean;
  },
): Promise<string> {
  const designId = nanoid();
  await neon(connectionUrl)`
    insert into designs (id, schema_version, document, account_id, name, deleted_by_client_at, organization_id)
    values (${designId}, 1, '{}'::jsonb, ${spec.accountId}, ${spec.name},
      case when ${spec.isDeletedByClient}::boolean then now() end, ${organizationId}::bigint)
  `;
  return designId;
}

/** A published linear preset with the typed name, and no sort position (the old key over it is global). */
export async function plantPresetIn(
  connectionUrl: string,
  organizationId: OrganizationId,
  typedName: string,
): Promise<string> {
  const presetId = nanoid();
  await neon(connectionUrl)`
    insert into presets (id, shape, wall_a_mm, height_mm, schema_version, design_document, typed_name, thumbnail,
      thumbnail_type, organization_id)
    values (${presetId}, 'linear', 3000, 2500, 1, '{}'::jsonb, ${typedName}, '\\x00'::bytea, 'image/png',
      ${organizationId}::bigint)
  `;
  return presetId;
}

export async function plantAuditEventIn(
  connectionUrl: string,
  organizationId: OrganizationId,
  spec: {
    readonly actorAccountId: string;
    readonly action: string;
    readonly designId: string | null;
    readonly subjectAccountId: string | null;
    readonly detail: object | null;
    readonly occurredAt: Date;
    /** Defaults to a fresh id. */
    readonly id?: string;
  },
): Promise<string> {
  const eventId = spec.id ?? nanoid();
  await neon(connectionUrl)`
    insert into staff_audit_events (id, occurred_at, actor_account_id, action, design_id, subject_account_id, detail,
      organization_id)
    values (${eventId}, ${spec.occurredAt.toISOString()}::timestamptz, ${spec.actorAccountId}, ${spec.action},
      ${spec.designId}, ${spec.subjectAccountId},
      ${spec.detail === null ? null : JSON.stringify(spec.detail)}::jsonb, ${organizationId}::bigint)
  `;
  return eventId;
}

/** Everything `staff_audit_events` holds for the organization, as the owner reads it, in a stable order. */
export async function readAuditEventsIn(
  connectionUrl: string,
  organizationId: OrganizationId,
): Promise<readonly Record<string, unknown>[]> {
  const rows = await neon(connectionUrl)`
    select id, occurred_at::text as occurred_at, actor_account_id, action, design_id, subject_account_id, detail,
      organization_id::text as organization_id
    from staff_audit_events where organization_id = ${organizationId}::bigint order by id
  `;
  return rows as readonly Record<string, unknown>[];
}
