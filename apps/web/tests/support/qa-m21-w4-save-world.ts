import type { Design } from "@lemnaria/configurator-domain";
import type { OrganizationId } from "@lemnaria/persistence";

import { NOON_UTC_MS } from "./consumer-mint-world";
import { AuthorizedDesignStore } from "./authorized-design-store";
import { CONSUMER } from "../lib/server/organization/directory-for-tests";
import type { ConsumerStores } from "./request-world";
import { clientOf } from "./qa-m21-w4-organization-aware-world";
import {
  startOrganizationAwareConsumerWorld,
  type OrganizationAwareConsumerWorld,
} from "./qa-m21-w4-organization-aware-world";
import { PREMIUM_TYPE_ID } from "./premium-candidates";

/**
 * The save route's world for the M21 W4 adversarial files, on the organization-aware consumer world. The shared
 * `consumer-save-world` injects `wall-lift` as the one premium type and cannot say which organization the repository was
 * asked for or let a writer in after the row is read; this one can. The `designs` table and the requests are the shared
 * ones (`authorized-design-store.ts`, `consumer-save-world.ts`).
 */

/** What the mocked repository and tiering answer from, replaced by `startSaveWorld`. */
export const held = {
  designs: new AuthorizedDesignStore(),
  /** The build ids the route's tiering calls premium, whatever the domain's own map says. */
  premium: new Set<string>(),
  repositoryAsks: [] as { getter: string; organization: number }[],
  /** Runs after `loadEditable` has answered: a test lets another writer win the row here. */
  afterLoad: undefined as (() => void) | undefined,
};

/** `vi.mock("@/lib/server/repository", …)`: both getters record the organization they were asked for. */
export function saveRepositoryModule() {
  return {
    getRepository: (organization: OrganizationId) => {
      held.repositoryAsks.push({ getter: "getRepository", organization });
      return held.designs.repositoryModule().getRepository(organization);
    },
    getEditableDesignRepository: (organization: OrganizationId) => {
      held.repositoryAsks.push({
        getter: "getEditableDesignRepository",
        organization,
      });
      const inner = held.designs
        .repositoryModule()
        .getEditableDesignRepository(organization);
      return {
        loadEditable: async (
          lookup: Parameters<typeof inner.loadEditable>[0],
        ) => {
          const answer = await inner.loadEditable(lookup);
          held.afterLoad?.();
          return answer;
        },
      };
    },
  };
}

/** `vi.mock("@/lib/server/entitlement/cabinet-tiering", …)`: the production tiering, with `held.premium` premium. */
export async function mutablePremiumTieringModule(
  importOriginal: () => Promise<
    typeof import("@/lib/server/entitlement/cabinet-tiering")
  >,
) {
  const original = await importOriginal();
  return {
    ...original,
    cabinetTieringOf: (design: Design) => {
      const real = original.cabinetTieringOf(design);
      return {
        catalog: real.catalog,
        tierOf: (buildId: string) =>
          held.premium.has(buildId)
            ? ("premium" as const)
            : real.tierOf(buildId),
      };
    },
  };
}

/** The organization-aware consumer world, an empty `designs` table and `wall-lift` the one premium type. */
export function startSaveWorld(): OrganizationAwareConsumerWorld {
  held.designs = new AuthorizedDesignStore();
  held.premium = new Set([PREMIUM_TYPE_ID]);
  held.repositoryAsks.length = 0;
  held.afterLoad = undefined;
  return startOrganizationAwareConsumerWorld();
}

const ONE_MS = 1;

/** Plants a pass that ends one millisecond after the frozen noon, so it holds now and not a millisecond later. */
export function plantPass(stores: ConsumerStores, accountId: string): void {
  stores.premiumPassTables.plant(
    CONSUMER.id,
    accountId,
    new Date(NOON_UTC_MS + ONE_MS),
  );
}

/** A confirmed client with a live session and a pass that is still running. */
export async function clientWithPass(stores: ConsumerStores, email: string) {
  const client = await clientOf(email);
  plantPass(stores, client.accountId);
  return client;
}

export function countsOf(design: Design, buildId: string): number {
  return design.placements.filter(({ body }) => body.buildId === buildId)
    .length;
}

/** How many bodies of the build id the stored design holds now. */
export function countsOfStored(id: string, buildId: string): number {
  return countsOf(held.designs.storedDesign(id), buildId);
}
