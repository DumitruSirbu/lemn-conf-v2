import {
  FakeAccountKitchenStore,
  FakeAccountKitchenTables,
  FakeSentMarkStore,
  type OrganizationId,
} from "@lemnaria/persistence";

import { LEMNARIA_ORGANIZATION_ID } from "./lemnaria-organization";

/**
 * The module `@/lib/server/contact/sent-mark-store-instance` for a test that drives the contact route through its
 * production ports: the persistence package's own fake over rows of its own, so no test opens a connection from a
 * `DATABASE_URL` in the shell to run `update designs set sent_at`. Used as
 * `vi.mock(".../sent-mark-store-instance", () => import("<here>").then((fake) => fake.fakeSentMarkStoreModule()))`.
 */
export function fakeSentMarkStoreModule() {
  return {
    getSentMarkStore: () =>
      new FakeSentMarkStore(
        LEMNARIA_ORGANIZATION_ID,
        new FakeAccountKitchenStore(LEMNARIA_ORGANIZATION_ID),
      ),
  };
}

/** The stores of an organization-aware sent-mark module, and the organization each `getSentMarkStore` call was asked for. */
export interface OrganizationAwareSentMarks {
  /** The kitchens and the mark of an organization the module holds; any other organization is an error. */
  readonly storesOf: (organization: OrganizationId) => {
    readonly kitchens: FakeAccountKitchenStore;
    readonly sentMarks: FakeSentMarkStore;
  };
  readonly asked: OrganizationId[];
  /** The module a test's `vi.mock(".../sent-mark-store-instance", ...)` answers with. */
  readonly module: () => {
    getSentMarkStore: (organization: OrganizationId) => FakeSentMarkStore;
  };
}

/**
 * `fakeSentMarkStoreModule` for a getter that is honest about its organization (W4b-10): one fake per organization over
 * the same kitchen tables, answering only for an organization it was built for, and recording each one it was asked for.
 */
export function organizationAwareSentMarks(
  organizations: readonly OrganizationId[],
): OrganizationAwareSentMarks {
  const tables = new FakeAccountKitchenTables();
  const held = new Map<
    OrganizationId,
    { kitchens: FakeAccountKitchenStore; sentMarks: FakeSentMarkStore }
  >();
  for (const organization of organizations) {
    const kitchens = new FakeAccountKitchenStore(organization, { tables });
    held.set(organization, {
      kitchens,
      sentMarks: new FakeSentMarkStore(organization, kitchens),
    });
  }
  const asked: OrganizationId[] = [];
  const storesOf: OrganizationAwareSentMarks["storesOf"] = (organization) => {
    const stores = held.get(organization);
    if (stores === undefined) {
      throw new Error(
        `A getter was asked for organization ${String(organization)}, which this module does not hold`,
      );
    }
    return stores;
  };
  return {
    storesOf,
    asked,
    module: () => ({
      getSentMarkStore: (organization) => {
        asked.push(organization);
        return storesOf(organization).sentMarks;
      },
    }),
  };
}
