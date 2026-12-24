import type { NeonQueryFunction } from "@neondatabase/serverless";

import { openDatabase } from "./open-database.js";

const PROVISIONING_VARIABLE = "PROVISIONING_DATABASE_URL";

/**
 * The deployment has no `PROVISIONING_DATABASE_URL`, so it cannot create an organization. Named apart, as the directory's
 * missing variable is, so that a log line that keeps only a name (`reducedCauseOf` keeps nothing more) still tells an
 * owner's omission from a refused read.
 */
export class ProvisioningDatabaseUrlMissingError extends Error {
  constructor() {
    super(
      `${PROVISIONING_VARIABLE} environment variable is not set. It is the provisioning role's Postgres connection, ` +
        `the only one that may create an organization. Set it in the deployment environment.`,
    );
    this.name = "ProvisioningDatabaseUrlMissingError";
  }
}

/**
 * The provisioning role's connection (ADR 0201 decision 1): `connectionUrl` when the caller hands one in (only the live
 * tests do), else `PROVISIONING_DATABASE_URL`. This module is the one place that variable is read: a census test fails
 * on a second reader, so that no code but the provisioning store can create an organization. Resolved per call, so a
 * deployment without the variable refuses where the caller can catch it, and cannot create organizations.
 */
export function openProvisioningDatabase(
  connectionUrl?: string,
): NeonQueryFunction<false, false> {
  return connectionUrl === undefined
    ? openDatabase(readProvisioningDatabaseUrl(), PROVISIONING_VARIABLE)
    : openDatabase(connectionUrl);
}

/** No fallback to `DATABASE_URL`: the application's own role cannot create an organization, and must not seem to. */
function readProvisioningDatabaseUrl(): string {
  const value = process.env[PROVISIONING_VARIABLE];
  if (!value) throw new ProvisioningDatabaseUrlMissingError();
  return value;
}
