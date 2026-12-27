/**
 * The role the provisioning connection must be. Migration 0060's guard names it by this literal, so a connection that is
 * any other role (the owner's, the application's) would switch the guard off without a word: the store checks the role
 * on the connection before it draws the id every batch is opened under.
 */
export const PROVISIONING_ROLE_NAME = "app_provisioning";

/** The connection is not the provisioning role. Names the role expected and never the one found, nor the connection. */
export class ProvisioningRoleError extends Error {
  constructor() {
    super(
      `The provisioning connection is not the role ${PROVISIONING_ROLE_NAME}, so no organization is created under it.`,
    );
    this.name = "ProvisioningRoleError";
  }
}

/** Refuses anything but the role's own name: a missing, null or non-text answer is not it either. */
export function requireProvisioningRole(connectedRole: unknown): void {
  if (connectedRole !== PROVISIONING_ROLE_NAME)
    throw new ProvisioningRoleError();
}
