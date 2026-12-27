import {
  FakeOrganizationSettingsStore,
  FakeOrganizationSettingsTables,
} from "@lemnaria/persistence";
import type {
  OrganizationId,
  OrganizationSettings,
  OrganizationSettingsStore,
} from "@lemnaria/persistence";

import { LEMNARIA_ORGANIZATION_ID } from "./lemnaria-organization";

/** Lemnaria's row as `0057` seeds it (M23 5.2): both platform languages, Romanian first, and the phone Lemnaria's own. */
export const LEMNARIA_SETTINGS: OrganizationSettings = {
  locales: ["ro", "ru"],
  defaultLocale: "ro",
  displayName: "Lemnaria",
  notificationAddress: null,
  usesDeploymentNotificationAddress: true,
  usesDeploymentShopPhone: true,
  usesDeploymentOrigin: true,
};

/** The key the reader holds its readings under, spelled here so that clearing the slot imports none of the reader. A test
 *  holds it equal to the reader's own (`organization-settings-slot-key.test.ts`). */
export const SETTINGS_SLOT = Symbol.for(
  "lemnaria.organizationSettingsSnapshot",
);

let tables = freshTables();
const storesOfTest = new Map<OrganizationId, OrganizationSettingsStore>();

function freshTables(): FakeOrganizationSettingsTables {
  const created = new FakeOrganizationSettingsTables();
  created.seed(LEMNARIA_ORGANIZATION_ID, LEMNARIA_SETTINGS);
  return created;
}

/**
 * The settings store an organization has in the running test: its row in the fake database, or the store a test put in
 * its place. `organization-settings.setup.ts` answers `getOrganizationSettingsStore` with it, so no test reads a
 * database. Organization 2 has Lemnaria's row and no other organization has one, which reads as `no-row`.
 */
export function settingsStoreOfTest(
  organization: OrganizationId,
): OrganizationSettingsStore {
  return (
    storesOfTest.get(organization) ??
    new FakeOrganizationSettingsStore(organization, tables)
  );
}

/** The row an organization has, for a test that needs one beyond Lemnaria's. */
export function seedSettings(
  organization: OrganizationId,
  settings: OrganizationSettings,
): void {
  tables.seed(organization, settings);
}

/** Replaces an organization's store for the running test, to make it slow, failing or counting. */
export function replaceSettingsStore(
  organization: OrganizationId,
  store: OrganizationSettingsStore,
): void {
  storesOfTest.set(organization, store);
}

/** A store that counts its reads and answers each with `answer`, so a test can see when a reader asked and make it fail,
 *  hang or answer late. */
export interface ProbedSettingsStore extends OrganizationSettingsStore {
  readonly reads: () => number;
}

export function probeSettingsStore(
  organization: OrganizationId,
  answer: () => Promise<OrganizationSettings>,
): ProbedSettingsStore {
  let reads = 0;
  const probed: ProbedSettingsStore = {
    reads: () => reads,
    read: () => {
      reads += 1;
      return answer();
    },
  };
  replaceSettingsStore(organization, probed);
  return probed;
}

/** A fresh database and no replaced store, and an empty slot of readings: what each test starts from. */
export function resetSettingsWorld(): void {
  tables = freshTables();
  storesOfTest.clear();
  Reflect.deleteProperty(globalThis, SETTINGS_SLOT);
}
