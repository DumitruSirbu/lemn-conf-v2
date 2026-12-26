import { openDatabase } from "../../src/open-database.js";
import { requireTwoRoleConnections } from "./two-role-connections.js";
import type { TwoRoleConnections } from "./two-role-connections.js";

/** The three credentials of a file that plants as the owner, reads as the application role and provisions as its role. */
export interface ProvisioningConnections extends TwoRoleConnections {
  readonly provisioningUrl: string;
}

const PROVISIONING_VARIABLE = "PROVISIONING_DATABASE_URL";
const PROVISIONING_ROLE = "app_provisioning";

interface RoleFacts {
  readonly role: string;
  readonly database: string;
  readonly isSuperuser: boolean;
  readonly bypassesRowSecurity: boolean;
  readonly canCreateRoles: boolean;
}

let established: Promise<ProvisioningConnections> | undefined;

/**
 * Shows, before anything is written, that the third connection is exactly `app_provisioning` (ADR 0201 decision 1: the
 * role's trigger and its privilege test name it by literal) on the database the owner and the application role reach,
 * and holds none of the three powers that would make a refusal of a grant mean nothing. A file that cannot show it fails
 * every test with what was found; it never skips. The two other connections are shown by `requireTwoRoleConnections`.
 */
export function requireProvisioningConnections(
  label: string,
): Promise<ProvisioningConnections> {
  established ??= establish(label);
  return established;
}

async function establish(label: string): Promise<ProvisioningConnections> {
  const connections = await requireTwoRoleConnections(label);
  const provisioningUrl = process.env[PROVISIONING_VARIABLE]?.trim();
  if (provisioningUrl === undefined || provisioningUrl === "") {
    throw new Error(
      `Refusing to run ${label}: ${PROVISIONING_VARIABLE} is not set. Nothing was written.`,
    );
  }
  const owner = await factsOf(connections.ownerUrl, "MIGRATION_DATABASE_URL");
  const role = await factsOf(provisioningUrl, PROVISIONING_VARIABLE);
  const reasons = reasonsTheRoleIsWrong(role, owner);
  if (reasons.length > 0) {
    throw new Error(
      `Refusing to run ${label}: ${reasons.join("; ")}. Nothing was written.`,
    );
  }
  return { ...connections, provisioningUrl };
}

function reasonsTheRoleIsWrong(role: RoleFacts, owner: RoleFacts): string[] {
  return [
    ...(role.role === PROVISIONING_ROLE
      ? []
      : [
          `${PROVISIONING_VARIABLE} connects as a role that is not ${PROVISIONING_ROLE}`,
        ]),
    ...(role.database === owner.database
      ? []
      : [
          `${PROVISIONING_VARIABLE} reaches a different database from the owner's`,
        ]),
    ...(role.isSuperuser ? [`${PROVISIONING_ROLE} is a superuser`] : []),
    ...(role.bypassesRowSecurity
      ? [`${PROVISIONING_ROLE} holds BYPASSRLS`]
      : []),
    ...(role.canCreateRoles ? [`${PROVISIONING_ROLE} may create roles`] : []),
  ];
}

async function factsOf(
  connectionUrl: string,
  variable: "MIGRATION_DATABASE_URL" | "PROVISIONING_DATABASE_URL",
): Promise<RoleFacts> {
  const sql = openDatabase(connectionUrl, variable);
  const [row] = (await sql`
    select current_user::text as role, current_database()::text as database,
      rolsuper as is_superuser, rolbypassrls as bypasses_row_security, rolcreaterole as can_create_roles
    from pg_roles where rolname = current_user
  `) as {
    role: string;
    database: string;
    is_superuser: boolean;
    bypasses_row_security: boolean;
    can_create_roles: boolean;
  }[];
  if (row === undefined) {
    throw new Error(
      "The server did not describe the role this connection runs as.",
    );
  }
  return {
    role: row.role,
    database: row.database,
    isSuperuser: row.is_superuser,
    bypassesRowSecurity: row.bypasses_row_security,
    canCreateRoles: row.can_create_roles,
  };
}
