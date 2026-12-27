import { reducedCauseOf } from "./migration-errors.js";
import type { Row } from "./neon-row-guards.js";
import {
  OrganizationSettingsStoreError,
  readableSettingsOf,
} from "./organization-settings.js";
import type {
  OrganizationSettings,
  OrganizationSettingsStore,
} from "./organization-settings.js";
import { readOrganizationSettingsStatement } from "./organization-settings-statements.js";
import { ScopedExecutorError } from "./scoped-executor.js";
import type { NeonStatement, ScopedExecutor } from "./scoped-executor.js";

/**
 * `OrganizationSettingsStore` on Neon Postgres, reading `organization_settings` (migration `0057`) for the one
 * organization its executor is bound to. A read, so any transient failure is repeated. It never answers `null`: no row,
 * more than one row, a row that breaks the table's rules and every failure of the database leave as the typed error.
 */
export class NeonOrganizationSettingsStore
  implements OrganizationSettingsStore
{
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  async read(): Promise<OrganizationSettings> {
    const rows = await this.rowsOfTheOrganization();
    return settingsFrom(rows);
  }

  /** Every failure, a synchronous throw included, leaves as a store error holding a built cause (ADR 0146 B3). */
  private async rowsOfTheOrganization(): Promise<readonly Row[]> {
    try {
      return await this.executor.queryOne(readOrganizationSettingsStatement);
    } catch (failure) {
      throw storeFailureFrom(failure);
    }
  }
}

function settingsFrom(rows: readonly Row[]): OrganizationSettings {
  const [row, ...others] = rows;
  if (row === undefined) throw new OrganizationSettingsStoreError("no-row");
  if (others.length > 0) {
    throw new OrganizationSettingsStoreError("unreadable");
  }
  const settings = readableSettingsOf({
    locales: row["locales"],
    defaultLocale: row["default_locale"],
    displayName: row["display_name"],
    notificationAddress: row["notification_address"],
    usesDeploymentNotificationAddress:
      row["uses_deployment_notification_address"],
    usesDeploymentShopPhone: row["uses_deployment_shop_phone"],
    usesDeploymentOrigin: row["uses_deployment_origin"],
  });
  if (settings === "unreadable") {
    throw new OrganizationSettingsStoreError("unreadable");
  }
  return settings;
}

function storeFailureFrom(failure: unknown): OrganizationSettingsStoreError {
  if (failure instanceof ScopedExecutorError) {
    const options = failure.cause === undefined ? {} : { cause: failure.cause };
    return new OrganizationSettingsStoreError("unreadable", options);
  }
  return new OrganizationSettingsStoreError(
    "unreadable",
    reducedCauseOf(failure),
  );
}
