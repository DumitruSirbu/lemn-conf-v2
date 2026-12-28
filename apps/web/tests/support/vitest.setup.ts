import { randomBytes } from "node:crypto";

import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, vi } from "vitest";

import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin-variable";

import { requestWorldApi, resetRequestWorld } from "./request-world-state";

// **One declaration of React's act environment, for every test in this project.**
//
// `.dom.test.ts` files (M6-AUD-009) render real components with `react-dom/client` and drive them
// through `act`, which warns unless this flag is set. Two files declared it themselves; a third
// would have made it a habit, so it moves here before it becomes one.
//
// Unconditional, and harmless for the ~1,900 tests that run in the `node` environment: nothing
// reads it but React's own `act`, and a test that never calls `act` never asks.
declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// M7 wave 7E3b S6 (ADR 0114 Amendment H6, D2): recent Node ships a real `navigator.locks`, which
// no test before this wave was written expecting. Left alone, `withCreateDesignLock`
// (`create-design-lock.ts`) would wrap every unit test's own `mint()` in a genuine, if
// uncontended, Web Lock acquisition — an extra task hop that breaks tests asserting a request was
// dispatched synchronously after a store action, for a concern those tests never meant to cover.
//
// Only the one property is shadowed, never the whole `navigator` (a `vi.stubGlobal("navigator",
// {})` once did exactly that here, and took `userAgent` down with it — `react-dom`'s own
// environment detection reads it, so every `.dom.test.ts` file broke). `"locks" in navigator` is
// false under happy-dom, which does not implement the Web Locks API at all, so this is a no-op
// there; it only has work to do in the plain `node` environment, where the property is an
// inherited getter on `Navigator.prototype`, not an own property `delete` could remove — an own
// `undefined` here shadows it instead. `create-design-lock.test.ts` and
// `fetch-configuration-repository.test.ts`'s own wiring test replace `navigator` outright, per
// test, to exercise the lock itself.
if (typeof navigator !== "undefined" && "locks" in navigator) {
  Object.defineProperty(navigator, "locks", {
    value: undefined,
    configurable: true,
  });
}

export {};

// The mint limiter runs for real in every test file: the decision is never faked, only what it counts in.
//
// The key every digest is made under is random, made here in this process, in no file and printed nowhere. A test
// that is about the secret sets or unsets `DIGEST_SECRET` for itself.
process.env.DIGEST_SECRET = randomBytes(32).toString("hex");

// The site's public origin is never inherited: a value from the shell would send a unit test through the production
// repository getter. Cleared here, once per file and before it runs; a test about the origin stubs it for itself.
Reflect.deleteProperty(process.env, PUBLIC_ORIGIN_VARIABLE);

// The application's database is never inherited either: production's price stores are the database's, so a connection
// string from the shell would send any test that selects production to a live database. A test that is about the
// connection stubs it for itself.
Reflect.deleteProperty(process.env, "DATABASE_URL");

// Every tenant-scoped instance is the persistence package's own fake over tables that are fresh for each test, so no test
// counts or writes in a database and none sees another's rows (`request-world.ts`). The organization directory is a fake
// with Lemnaria (organization 2) as the fallback, and the request's organization is resolved from the test's own headers,
// so a route or a service that calls `resolveRequestOrganization()` resolves with no mock of its own. A file that mocks one of these
// modules itself replaces it; a test of the instance itself unmocks it.
vi.mock("@/lib/server/rate-limit/rate-limit-store-instance", () => ({
  getRateLimitStore: (organization: OrganizationId) =>
    requestWorldApi().rateLimitStoreOf(organization),
}));

// A consumer organization's two stores answer only for an organization the test registered (`registerConsumerStores`);
// for any other they throw, so a manufacturer's request that reaches either one fails its test.
vi.mock("@/lib/server/entitlement/daily-allowance-store-instance", () => ({
  getDailyAllowanceStore: (organization: OrganizationId) =>
    requestWorldApi().dailyAllowanceStoreOf(organization),
}));

vi.mock("@/lib/server/entitlement/premium-pass-store-instance", () => ({
  getPremiumPassStore: (organization: OrganizationId) =>
    requestWorldApi().premiumPassStoreOf(organization),
}));

vi.mock("@/lib/server/csp/csp-report-store-instance", () => ({
  getCspReportStore: (organization: OrganizationId) =>
    requestWorldApi().cspReportStoreOf(organization),
}));

vi.mock("@/lib/server/organization/organization-directory-instance", () => ({
  getOrganizationDirectory: () =>
    requestWorldApi().currentOrganizationDirectory(),
  getOrganizationEntries: () => ({
    entryOfOrganization: (organization: OrganizationId) =>
      entryOfOrganizationIn(
        requestWorldApi().currentOrganizationDirectory(),
        organization,
      ),
  }),
}));

interface ReadsHostDirectory {
  readHostDirectory(): Promise<
    readonly {
      readonly organization: { readonly id: OrganizationId } | "unreadable";
    }[]
  >;
}

function readsHostDirectory(
  directory: object,
): directory is ReadsHostDirectory {
  return "readHostDirectory" in directory;
}

/** What the snapshot answers by id, answered from the test's own directory through its whole-directory read: the same
 *  rule (an unreadable row is not in the directory), no snapshot and no clock. A directory with no whole-directory read
 *  is one a test of the mail paths must not hand over. */
async function entryOfOrganizationIn(
  directory: object,
  organization: OrganizationId,
) {
  if (!readsHostDirectory(directory)) {
    throw new Error(
      "The test's organization directory has no host directory to read an entry from.",
    );
  }
  const whole = await directory.readHostDirectory();
  const found = whole.find(
    (entry) =>
      entry.organization !== "unreadable" &&
      entry.organization.id === organization,
  ) ?? { kind: "not-in-directory" as const };
  return deeplyFrozen(structuredClone(found));
}

/** The snapshot answers frozen data, so a mail path that edits an entry must fail in a test as it would in production. */
function deeplyFrozen<T extends object>(value: T): T {
  for (const member of Object.values(value) as unknown[]) {
    if (typeof member === "object" && member !== null) deeplyFrozen(member);
  }
  return Object.freeze(value);
}

// The request's organization is resolved from the test's own headers, not from `headers()` of `next/headers`, which a file
// that mocks that module for its cookies leaves without one. A test of the resolver itself unmocks this.
vi.mock(
  "@/lib/server/organization/request-organization",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("@/lib/server/organization/request-organization")
      >();
    return {
      ...original,
      resolveRequestOrganization: () =>
        original.organizationOfHeaders(
          requestWorldApi().currentRequestHeaders(),
        ),
    };
  },
);

// The staff preset store's instance answers with the store a test's world registers (`staff-preset-store-registry.ts`;
// the preset routes' world does), so a route test that reaches it through the preset routes' mocks needs no mock of its
// own. A file that mocks the module itself replaces this. With nothing registered the module's own store is used, as
// before, so a test of the real instance (`qa-m13-w2a-production`) is unchanged.
vi.mock(
  "@/lib/server/staff/staff-preset-store-instance",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("@/lib/server/staff/staff-preset-store-instance")
      >();
    const { registeredStaffPresetStore } = await import(
      "./staff-preset-store-registry"
    );
    return {
      ...original,
      getStaffPresetStore: (organization: OrganizationId) =>
        registeredStaffPresetStore() ??
        original.getStaffPresetStore(organization),
    };
  },
);

beforeEach(async () => {
  // A file that mocks a package this one reaches in part cannot load it: the mocks above then fail where they are used.
  await import("./request-world").catch(() => undefined);
  resetRequestWorld();
});
afterEach(resetRequestWorld);
