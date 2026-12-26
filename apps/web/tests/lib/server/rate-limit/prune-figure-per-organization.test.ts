import {
  FakeOrganizationDirectory,
  FakeRateLimitStore,
  FakeRateLimitTables,
} from "@lemnaria/persistence";
import type { OrganizationId, RateLimitStore } from "@lemnaria/persistence";
import { describe, expect, it, vi } from "vitest";

import { MINT_DAILY_FIGURE } from "@/lib/server/rate-limit/limit-policy";
import { pruneEveryOrganization } from "@/lib/server/rate-limit/prune-rate-limits";
import { QUIET_PLATFORM_PRUNE_TARGET } from "../../../support/quiet-platform-prune-target";
import { QUIET_SIGNUP_PRUNE_TARGET } from "../../../support/quiet-signup-prune-target";

import { ACME, BETA } from "../organization/directory-for-tests";

const ACME_OVERRIDE_FIGURE = 7;

// The seam answers an override for one organization, as it will once the override table exists (ADR 0197 decision 13).
vi.mock("@/lib/server/rate-limit/limit-policy", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("@/lib/server/rate-limit/limit-policy")
    >();
  return {
    ...original,
    effectiveFigureOf: (
      policy: Parameters<typeof original.effectiveFigureOf>[0],
      organization: OrganizationId,
    ) =>
      organization === ACME.id
        ? ACME_OVERRIDE_FIGURE
        : original.effectiveFigureOf(policy, organization),
  };
});

const NOW = new Date("2026-10-09T03:30:00.000Z");

function storeOf(
  stores: ReadonlyMap<OrganizationId, RateLimitStore>,
  organization: OrganizationId,
): RateLimitStore {
  const store = stores.get(organization);
  if (store === undefined) throw new Error("no store in the world");
  return store;
}

describe("the prune's day totals are read against the organization's own figure (M18 W1b)", () => {
  it("asks each organization's store for its effective mint figure, not the default's constant", async () => {
    const tables = new FakeRateLimitTables();
    const stores = new Map<OrganizationId, RateLimitStore>(
      [ACME, BETA].map(({ id }) => [id, new FakeRateLimitStore(id, tables)]),
    );
    const figuresAskedOf = new Map(
      [...stores].map(([id, store]) => [id, vi.spyOn(store, "totalsOfWindow")]),
    );
    const directory = new FakeOrganizationDirectory({
      organizations: [ACME, BETA],
      domains: [],
    });

    await pruneEveryOrganization({
      directory,
      storeOf: (organization) => storeOf(stores, organization),
      instant: NOW,
      report: () => undefined,
      platform: QUIET_PLATFORM_PRUNE_TARGET,
      signUps: QUIET_SIGNUP_PRUNE_TARGET,
    });

    const figuresOf = (organization: OrganizationId) =>
      figuresAskedOf.get(organization)?.mock.calls.map(([, figure]) => figure);
    expect(figuresOf(ACME.id)).toEqual([
      ACME_OVERRIDE_FIGURE,
      ACME_OVERRIDE_FIGURE,
    ]);
    expect(figuresOf(BETA.id)).toEqual([MINT_DAILY_FIGURE, MINT_DAILY_FIGURE]);
  });
});
