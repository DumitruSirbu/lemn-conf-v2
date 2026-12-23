import type { OrganizationId } from "./organization-directory.js";
import {
  OrganizationSettingsStoreError,
  requireValidOrganizationSettings,
} from "./organization-settings.js";
import type {
  OrganizationSettings,
  OrganizationSettingsStore,
} from "./organization-settings.js";

/**
 * `organization_settings` for in-memory tests: one row per organization, primary key the organization, and the rows
 * `0057` would refuse are refused when seeded. Stores over one instance are organizations of one database.
 */
export class FakeOrganizationSettingsTables {
  private readonly rowsByOrganization = new Map<
    OrganizationId,
    OrganizationSettings
  >();

  /**
   * Test setup, as the owner's insert: refused for a row the table would refuse and for an organization that already
   * has one. Holds a copy, so a later change to `settings` changes nothing here.
   */
  seed(organizationId: OrganizationId, settings: OrganizationSettings): void {
    requireValidOrganizationSettings(settings);
    if (this.rowsByOrganization.has(organizationId)) {
      throw new Error(
        "Refusing to hold organization settings: the organization already has a row. The table's primary key would refuse it.",
      );
    }
    this.rowsByOrganization.set(organizationId, copyOf(settings));
  }

  /** The organization's row as a copy, or `undefined` for an organization with none. */
  rowOf(organizationId: OrganizationId): OrganizationSettings | undefined {
    const held = this.rowsByOrganization.get(organizationId);
    return held === undefined ? undefined : copyOf(held);
  }
}

/**
 * In-memory `OrganizationSettingsStore` for one organization: reads that organization's row and no other, and rejects
 * with `no-row` for an organization with none, as the Neon store does.
 */
export class FakeOrganizationSettingsStore
  implements OrganizationSettingsStore
{
  readonly organizationId: OrganizationId;
  readonly tables: FakeOrganizationSettingsTables;

  /** Pass another store's `tables` to be a second organization of the same database. */
  constructor(
    organizationId: OrganizationId,
    tables: FakeOrganizationSettingsTables = new FakeOrganizationSettingsTables(),
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- a rejected promise for a refusal, as the Neon store gives.
  async read(): Promise<OrganizationSettings> {
    const held = this.tables.rowOf(this.organizationId);
    if (held === undefined) throw new OrganizationSettingsStoreError("no-row");
    return held;
  }
}

function copyOf(settings: OrganizationSettings): OrganizationSettings {
  return { ...settings, locales: [...settings.locales] };
}
