import {
  FakeCspReportStore,
  FakeCspReportTables,
  FakeDailyAllowanceStore,
  FakeDailyAllowanceTables,
  FakePremiumPassStore,
  FakePremiumPassTables,
  FakeRateLimitStore,
  FakeRateLimitTables,
} from "@lemnaria/persistence";
import type {
  CspReportStore,
  DailyAllowanceStore,
  OrganizationDirectory,
  OrganizationId,
  PremiumPassStore,
  RateLimitStore,
} from "@lemnaria/persistence";

import {
  CONSUMER,
  CONSUMER_HOST,
  directoryWithConsumer,
  directoryWithFallback,
} from "../lib/server/organization/directory-for-tests";
import { LEMNARIA_ORGANIZATION_ID } from "./lemnaria-organization";
import { stubHostSourceAsHost, worldState } from "./request-world-state";

/**
 * What the setup's mocks answer a unit test's request from (`vitest.setup.ts` mocks the four store instances, the
 * organization directory instance and `resolveRequestOrganization` to read this). A route or a service that calls
 * `resolveRequestOrganization()` therefore works in a unit test with no mock of its own, resolving through
 * {@link currentOrganizationDirectory}: Lemnaria (organization 2) is the fallback.
 *
 * Organization 2 owns the one CSP cursor; a test of another organization's ring seeds its cursor first
 * (`cspReportTablesOfTest().seedCursor(organization)`).
 */

/** The headers the request is resolved from. */
export function currentRequestHeaders(): Headers {
  return worldState().headers;
}

/** The directory `getOrganizationDirectory()` answers with: the test's own, else Lemnaria as the fallback with a few
 *  mapped hosts (`directoryWithFallback`). */
export function currentOrganizationDirectory(): OrganizationDirectory {
  const state = worldState();
  state.directory ??= directoryWithFallback();
  return state.directory;
}

export function rateLimitStoreOf(organization: OrganizationId): RateLimitStore {
  const state = worldState();
  const existing = state.rateLimitStores.get(organization);
  if (existing !== undefined) return existing;
  state.rateLimitTables ??= new FakeRateLimitTables();
  const created = new FakeRateLimitStore(organization, state.rateLimitTables);
  state.rateLimitStores.set(organization, created);
  return created;
}

export function cspReportStoreOf(organization: OrganizationId): CspReportStore {
  const state = worldState();
  const existing = state.cspReportStores.get(organization);
  if (existing !== undefined) return existing;
  const created = new FakeCspReportStore(organization, cspReportTablesOfTest());
  state.cspReportStores.set(organization, created);
  return created;
}

/** What a consumer organization's world holds: the stores the routes are handed, and the tables a test reads or plants
 *  in. */
export interface ConsumerStores {
  readonly dailyAllowanceStore: FakeDailyAllowanceStore;
  readonly dailyAllowanceTables: FakeDailyAllowanceTables;
  readonly premiumPassStore: FakePremiumPassStore;
  readonly premiumPassTables: FakePremiumPassTables;
}

/**
 * Makes `organization` a consumer of this test's world: its two stores are fakes over fresh tables. Every other
 * organization is not, and its getters throw, so a test of a manufacturer proves that neither store was asked.
 */
export function registerConsumerStores(
  organization: OrganizationId,
): ConsumerStores {
  const state = worldState();
  const premiumPassTables = new FakePremiumPassTables();
  const dailyAllowanceTables = new FakeDailyAllowanceTables();
  const dailyAllowanceStore = new FakeDailyAllowanceStore(
    organization,
    dailyAllowanceTables,
  );
  const premiumPassStore = new FakePremiumPassStore(
    organization,
    premiumPassTables,
  );
  state.dailyAllowanceStores.set(organization, dailyAllowanceStore);
  state.premiumPassStores.set(organization, premiumPassStore);
  return {
    dailyAllowanceStore,
    dailyAllowanceTables,
    premiumPassStore,
    premiumPassTables,
  };
}

/** The test's requests arrive on the consumer organization's host, and that organization holds its two stores. */
export function serveRequestsAsConsumerOrganization(): ConsumerStores {
  useOrganizationDirectory(directoryWithConsumer());
  serveRequestsFrom(CONSUMER_HOST);
  return registerConsumerStores(CONSUMER.id);
}

export function dailyAllowanceStoreOf(
  organization: OrganizationId,
): DailyAllowanceStore {
  return registeredOrThrow(worldState().dailyAllowanceStores, organization);
}

export function premiumPassStoreOf(
  organization: OrganizationId,
): PremiumPassStore {
  return registeredOrThrow(worldState().premiumPassStores, organization);
}

function registeredOrThrow<Store>(
  storesByOrganization: ReadonlyMap<OrganizationId, Store>,
  organization: OrganizationId,
): Store {
  const registered = storesByOrganization.get(organization);
  if (registered === undefined) {
    throw new Error(
      `Organization ${String(organization)} is not a consumer: no allowance or pass store may be asked.`,
    );
  }
  return registered;
}

/** The fake `csp_reports` and `csp_report_cursor` of this test: seed another organization's cursor with `seedCursor`. */
export function cspReportTablesOfTest(): FakeCspReportTables {
  const state = worldState();
  state.cspReportTables ??= new FakeCspReportTables({
    cursorsOf: [LEMNARIA_ORGANIZATION_ID],
  });
  return state.cspReportTables;
}

/** The directory the rest of this test's requests resolve through. */
export function useOrganizationDirectory(
  directory: OrganizationDirectory,
): void {
  worldState().directory = directory;
}

/** Replaces the request's headers as `resolveRequestOrganization()` sees them. */
export function setRequestHeaders(init: Record<string, string>): void {
  worldState().headers = new Headers(init);
}

/**
 * The request is received on `host`, under `TRUSTED_HOST_SOURCE=host`: a route that calls `resolveRequestOrganization()`
 * sees `Host: host` and resolves through the directory. Hand the code under test the same host in its own request
 * (`new Request(url, { headers: { host } })`) where it reads the request's headers itself, as the proxy and the CSP
 * route's limiter do. The variable is put back before the next test.
 */
export function serveRequestsFrom(host: string): void {
  setRequestHeaders({ host });
  stubHostSourceAsHost();
}

globalThis.lemnariaRequestWorldApi = {
  currentRequestHeaders,
  currentOrganizationDirectory,
  rateLimitStoreOf,
  cspReportStoreOf,
  dailyAllowanceStoreOf,
  premiumPassStoreOf,
};
