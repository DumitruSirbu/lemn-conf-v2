import type { Design, DesignId } from "@lemnaria/configurator-domain";
import { generateDesignId, type OrganizationId } from "@lemnaria/persistence";
import { NextRequest } from "next/server";

import {
  AuthorizedDesignStore,
  writeTokenCookieOf,
} from "./authorized-design-store";
import {
  startConsumerMintWorld,
  type ConsumerMintWorld,
} from "./consumer-mint-world";
import { CONSUMER } from "../lib/server/organization/directory-for-tests";
import { PREMIUM_TYPE_ID } from "./premium-candidates";

/**
 * What the save route's consumer tests share, on top of the mint's world: a `designs` table the route reads and writes
 * through, `wall-lift` injected as the premium type, and the callers a save is made by. A test file mocks
 * `session-store-instance`, `repository` and `cabinet-tiering` through the factories below, then calls
 * `startConsumerSaveWorld()` in `beforeEach`.
 */

export const WRITE_TOKEN = "write-token-of-the-design";
export const SAME_ORIGIN = { "sec-fetch-site": "same-origin" } as const;

/** The table the mocked repository answers from: one per test, replaced by `startConsumerSaveWorld`. */
const table = { current: new AuthorizedDesignStore() };

export const tieringTrace = {
  /** How many times the route asked for the tiers a design is judged by. */
  asks: 0,
};

export function repositoryModule() {
  return {
    getRepository: (organization: OrganizationId) =>
      table.current.repositoryModule().getRepository(organization),
    getEditableDesignRepository: (organization: OrganizationId) =>
      table.current
        .repositoryModule()
        .getEditableDesignRepository(organization),
  };
}

/** The production tiering, except that `wall-lift` is premium. */
export async function premiumWallLiftTieringModule(
  importOriginal: () => Promise<
    typeof import("@/lib/server/entitlement/cabinet-tiering")
  >,
) {
  const original = await importOriginal();
  return {
    ...original,
    cabinetTieringOf: (design: Design) => {
      tieringTrace.asks += 1;
      const real = original.cabinetTieringOf(design);
      return {
        catalog: real.catalog,
        tierOf: (buildId: string) =>
          buildId === PREMIUM_TYPE_ID
            ? ("premium" as const)
            : real.tierOf(buildId),
      };
    },
  };
}

export interface ConsumerSaveWorld extends ConsumerMintWorld {
  readonly designs: AuthorizedDesignStore;
}

export function startConsumerSaveWorld(): ConsumerSaveWorld {
  table.current = new AuthorizedDesignStore();
  tieringTrace.asks = 0;
  const world = startConsumerMintWorld();
  return { ...world, designs: table.current };
}

/** A design held by a write token, as a mint leaves it. */
export function seedTokenDesign(
  designs: AuthorizedDesignStore,
  design: Design,
  extra: {
    accountId?: string;
    sentAt?: Date;
    hiddenAt?: Date;
    deletedAt?: Date;
    organizationId?: OrganizationId;
  } = {},
): DesignId {
  const id = generateDesignId();
  designs.seed({
    id,
    organizationId: CONSUMER.id,
    design,
    writeToken: WRITE_TOKEN,
    ...extra,
  });
  return id;
}

/** A design an account owns, with no write token: only the account's session can save it. */
export function seedAccountDesign(
  designs: AuthorizedDesignStore,
  design: Design,
  accountId: string,
  extra: { hiddenAt?: Date; deletedAt?: Date } = {},
): DesignId {
  const id = generateDesignId();
  designs.seed({
    id,
    organizationId: CONSUMER.id,
    design,
    accountId,
    ...extra,
  });
  return id;
}

export interface SaveRequestInit {
  readonly method?: "PUT" | "PATCH";
  /** `x-expected-revision`; the revision a mint produces unless given. */
  readonly revision?: string;
  /** Cookie pairs, joined as a browser joins them. */
  readonly cookies?: readonly (string | undefined)[];
  readonly headers?: Record<string, string>;
  readonly query?: string;
  /** The body as text; the design as JSON unless given. */
  readonly body?: string;
}

export function saveRequest(
  id: string,
  design: Design,
  init: SaveRequestInit = {},
): NextRequest {
  const cookie = (init.cookies ?? [])
    .filter((pair): pair is string => pair !== undefined && pair !== "")
    .join("; ");
  return new NextRequest(
    `https://consumer.example/api/designs/${id}${init.query ?? ""}`,
    {
      method: init.method ?? "PUT",
      headers: {
        ...SAME_ORIGIN,
        "content-type": "application/json",
        "x-expected-revision": init.revision ?? "1",
        ...(cookie === "" ? {} : { cookie }),
        ...init.headers,
      },
      body: init.body ?? JSON.stringify(design),
    },
  );
}

export function tokenCookieOf(id: DesignId): string {
  return writeTokenCookieOf(id, WRITE_TOKEN);
}
