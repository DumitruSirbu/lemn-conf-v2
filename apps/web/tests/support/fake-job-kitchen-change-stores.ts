import type { KitchenChangeStore, OrganizationId } from "@lemnaria/persistence";

/**
 * The persistence package with the job executor and the kitchen change store replaced by the test world's fakes, so a
 * route that builds its store over `openJobScopedExecutor` reaches the store the test planted, as the route did through
 * `getKitchenChangeStore` before the digest ran over the job executor. It imports no persistence code at runtime: the
 * mock of that package loads this module, so doing so would wait on itself. The executor is only a carrier of its
 * organization; the echo is the persistence package's own test, and the wire tests of the jobs run the real one.
 */
export function withFakeJobKitchenChangeStores<Package extends object>(
  original: Package,
  storeOf: (organization: OrganizationId) => KitchenChangeStore,
): Package {
  // A constructor that answers the world's fake store, so `new NeonKitchenChangeStore(executor)` yields the planted one.
  function FakeJobKitchenChangeStore(executor: {
    readonly organizationId: OrganizationId;
  }) {
    return storeOf(executor.organizationId);
  }
  return {
    ...original,
    openJobScopedExecutor: (organizationId: OrganizationId) => ({
      organizationId,
    }),
    NeonKitchenChangeStore: FakeJobKitchenChangeStore,
  };
}
