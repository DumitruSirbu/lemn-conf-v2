import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";

import type { OrganizationId } from "../../src/organization-directory.js";

/**
 * Rows of the contact and staff stores' neighbours, planted under an explicit organization through the owner URL, for
 * a live arm that needs the same tables filled for two test organizations (M18 W5 plan §8 Q5). Each planter names
 * `organization_id`, so no row lands in organization 2. `ORGANIZATION_ROW_TABLES` lists what these write, children
 * before parents, for `removeMarkedOrganizations`.
 */

/** The shape of an argon2id hash with a placeholder salt and digest: the column only checks the shape. */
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
    /** Defaults to a kitchen never sent. */
    readonly isSent?: boolean;
  },
): Promise<string> {
  const designId = nanoid();
  const isSent = spec.isSent === true;
  await neon(connectionUrl)`
    insert into designs (id, schema_version, document, account_id, name, deleted_by_client_at, sent_at,
      organization_id)
    values (${designId}, 1, '{}'::jsonb, ${spec.accountId}, ${spec.name},
      case when ${spec.isDeletedByClient}::boolean then now() end,
      case when ${isSent}::boolean then now() end, ${organizationId}::bigint)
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

/** The tables the staff actions' live arms write, children before parents, for `removeMarkedOrganizations`. */
export const ACTIONS_ROW_TABLES: readonly string[] = [
  "design_notes",
  "design_request_states",
  "design_share_links",
  ...ORGANIZATION_ROW_TABLES,
];

const KITCHEN_SENT_AT = "2026-10-02T09:00:00.000Z";
const KITCHEN_UPDATED_AT = "2026-10-01T09:00:00.000Z";

/** A kitchen with the sent, hidden and client-deleted marks a staff action tests, written at insert. */
export async function plantKitchenIn(
  connectionUrl: string,
  organizationId: OrganizationId,
  spec: {
    readonly accountId: string | null;
    readonly isSent: boolean;
    readonly isHidden: boolean;
    readonly isDeletedByClient: boolean;
  },
): Promise<string> {
  const designId = nanoid();
  await neon(connectionUrl)`
    insert into designs (id, schema_version, document, account_id, sent_at, updated_at, hidden_by_client_at,
      deleted_by_client_at, organization_id)
    values (${designId}, 1, '{}'::jsonb, ${spec.accountId},
      case when ${spec.isSent}::boolean then ${KITCHEN_SENT_AT}::timestamptz end, ${KITCHEN_UPDATED_AT}::timestamptz,
      case when ${spec.isHidden}::boolean then now() end,
      case when ${spec.isDeletedByClient}::boolean then now() end, ${organizationId}::bigint)
  `;
  return designId;
}

/** A status row written the way a script around the store would: any stored text, in the organization named. */
export async function plantRequestStateIn(
  connectionUrl: string,
  organizationId: OrganizationId,
  spec: {
    readonly designId: string;
    readonly status: string;
    readonly changedByAccountId: string;
  },
): Promise<void> {
  await neon(connectionUrl)`
    insert into design_request_states (design_id, status, changed_by_account_id, organization_id)
    values (${spec.designId}, ${spec.status}, ${spec.changedByAccountId}, ${organizationId}::bigint)
  `;
}

/** A live share link on the design, in the organization. Answers its token hash. */
export async function plantShareLinkIn(
  connectionUrl: string,
  organizationId: OrganizationId,
  designId: string,
): Promise<string> {
  const tokenHash = randomBytes(SESSION_TOKEN_BYTES).toString("hex");
  await neon(connectionUrl)`
    insert into design_share_links (token_hash, design_id, created_at, organization_id)
    values (${tokenHash}, ${designId}, now() - interval '1 hour', ${organizationId}::bigint)
  `;
  return tokenHash;
}

/** What the organization holds in the four tables a staff action writes or reads, as the owner reads it, stably. */
export async function readActionRowsIn(
  connectionUrl: string,
  organizationId: OrganizationId,
): Promise<readonly Record<string, unknown>[]> {
  const rows = await neon(connectionUrl)`
    select * from (
    select 'designs' as source, to_jsonb(t) as row from designs t where t.organization_id = ${organizationId}::bigint
    union all
    select 'design_notes', to_jsonb(t) from design_notes t where t.organization_id = ${organizationId}::bigint
    union all
    select 'design_request_states', to_jsonb(t) from design_request_states t
      where t.organization_id = ${organizationId}::bigint
    union all
    select 'staff_audit_events', to_jsonb(t) from staff_audit_events t
      where t.organization_id = ${organizationId}::bigint
    ) rows order by source, row::text
  `;
  return rows as readonly Record<string, unknown>[];
}
