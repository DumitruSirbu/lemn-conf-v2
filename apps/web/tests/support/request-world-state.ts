import type {
  CspReportStore,
  DailyAllowanceStore,
  FakeCspReportTables,
  FakeRateLimitTables,
  OrganizationDirectory,
  OrganizationId,
  PremiumPassStore,
  RateLimitStore,
} from "@lemnaria/persistence";

/**
 * What a unit test serves a request from, one per test. This module imports nothing of the persistence package at
 * runtime, so the setup can reset it before every test even in a file that mocks that package whole; the fakes are made
 * by `request-world.ts`, on first use.
 */
export interface RequestWorldState {
  headers: Headers;
  directory: OrganizationDirectory | undefined;
  rateLimitTables: FakeRateLimitTables | undefined;
  cspReportTables: FakeCspReportTables | undefined;
  readonly rateLimitStores: Map<OrganizationId, RateLimitStore>;
  readonly cspReportStores: Map<OrganizationId, CspReportStore>;
  /** Only the consumer organizations a test registered: no other organization has either store. */
  readonly dailyAllowanceStores: Map<OrganizationId, DailyAllowanceStore>;
  readonly premiumPassStores: Map<OrganizationId, PremiumPassStore>;
  hostSourceBefore: { readonly value: string | undefined } | undefined;
}

/**
 * What the setup's instance mocks answer through. `request-world.ts` registers it when it is imported, which the setup
 * does before every test: the mock factories themselves are synchronous, because two requests that import a mocked
 * module at once while its async factory is still running would otherwise be handed the real module.
 */
export interface RequestWorldApi {
  currentRequestHeaders(): Headers;
  currentOrganizationDirectory(): OrganizationDirectory;
  rateLimitStoreOf(organization: OrganizationId): RateLimitStore;
  cspReportStoreOf(organization: OrganizationId): CspReportStore;
  dailyAllowanceStoreOf(organization: OrganizationId): DailyAllowanceStore;
  premiumPassStoreOf(organization: OrganizationId): PremiumPassStore;
}

declare global {
  var lemnariaRequestWorldApi: RequestWorldApi | undefined;
}

export function requestWorldApi(): RequestWorldApi {
  const api = globalThis.lemnariaRequestWorldApi;
  if (api === undefined) {
    throw new Error("The request world was not registered before the test.");
  }
  return api;
}

export const HOST_SOURCE_VARIABLE = "TRUSTED_HOST_SOURCE";

/** Held on `globalThis`, so a test that resets the module registry and imports the route again still reads and writes
 *  the same world as the test does. */
declare global {
  var lemnariaRequestWorld: RequestWorldState | undefined;
}

export function worldState(): RequestWorldState {
  globalThis.lemnariaRequestWorld ??= {
    headers: new Headers(),
    directory: undefined,
    rateLimitTables: undefined,
    cspReportTables: undefined,
    rateLimitStores: new Map(),
    cspReportStores: new Map(),
    dailyAllowanceStores: new Map(),
    premiumPassStores: new Map(),
    hostSourceBefore: undefined,
  };
  return globalThis.lemnariaRequestWorld;
}

/** Called by the setup around every test: a fresh world, and `TRUSTED_HOST_SOURCE` as it was before a test set it. */
export function resetRequestWorld(): void {
  restoreHostSource();
  globalThis.lemnariaRequestWorld = undefined;
}

export function stubHostSourceAsHost(): void {
  const current = worldState();
  current.hostSourceBefore ??= { value: process.env[HOST_SOURCE_VARIABLE] };
  process.env[HOST_SOURCE_VARIABLE] = "host";
}

function restoreHostSource(): void {
  const { hostSourceBefore } = worldState();
  if (hostSourceBefore === undefined) return;
  if (hostSourceBefore.value === undefined) {
    Reflect.deleteProperty(process.env, HOST_SOURCE_VARIABLE);
  } else {
    process.env[HOST_SOURCE_VARIABLE] = hostSourceBefore.value;
  }
}
