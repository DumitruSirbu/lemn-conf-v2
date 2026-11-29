import type { NextRequest } from "next/server";
import { vi } from "vitest";

import { GET as AUDIT_PAGE } from "@/app/api/staff/audit/route";
import { GET as KITCHEN_OPEN_IN_3D } from "@/app/api/staff/kitchens/[id]/3d/route";
import { GET as KITCHEN_OPEN } from "@/app/api/staff/kitchens/[id]/route";
import { GET as CHANGED_COUNT } from "@/app/api/staff/kitchens/changed-count/route";
import { GET as KITCHENS_LIST } from "@/app/api/staff/kitchens/route";
import { GET as DEFAULTS_READ } from "@/app/api/staff/prices/defaults/route";
import { GET as PRICES_READ } from "@/app/api/staff/prices/route";
import { GET as VERSION_READ } from "@/app/api/staff/prices/versions/[id]/route";
import { GET as VERSIONS_READ } from "@/app/api/staff/prices/versions/route";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import {
  READ_POLICY,
  STAFF_AUDIT_PAGE_BY_ACCOUNT_POLICY,
  STAFF_CHANGED_COUNT_POLICY,
  STAFF_KITCHEN_OPEN_BY_ACCOUNT_POLICY,
  STAFF_KITCHENS_LIST_BY_ACCOUNT_POLICY,
  STAFF_PRICE_USAGE_BY_ACCOUNT_POLICY,
  type LimitPolicy,
} from "@/lib/server/rate-limit/limit-policy";

import {
  accountRequest,
  captureConsole,
  currentAccountWorld,
  freshAccountWorld,
  limiterLedger,
} from "./account-world";
import { expectTheCallerIsExempt } from "./kept-cap-proof";
import { SOME_NETWORK, readUsage } from "./price-dashboard-requests";
import {
  currentPriceDashboardWorld,
  freshPriceDashboardWorld,
} from "./price-dashboard-world";
import { freshStaffWorld, plantKitchen, signedInAs } from "./staff-world";

// The staff reads that judge the network's block before they admit anyone, as a browser asks them, and the per-account
// caps an exempt session is still held to. A test file that uses them mocks the session store, the staff reader and
// audit store, `@/lib/server/price-stores` and the bulk planner.

export interface ReadInit {
  readonly cookie?: string;
  /** `null` leaves the header out. */
  readonly secFetchSite?: string | null;
  readonly headers?: Record<string, string>;
}

export interface StaffReadRoute {
  readonly name: string;
  /** The network-block policy the route judges before it admits anyone. */
  readonly networkPolicy: LimitPolicy;
  readonly ask: (init?: ReadInit) => Promise<Response>;
}

export function staffGet(path: string, init: ReadInit = {}): NextRequest {
  const { cookie, secFetchSite, headers = {} } = init;
  return accountRequest(path, {
    headers: { ...SOME_NETWORK, ...headers },
    ...(cookie === undefined ? {} : { cookie }),
    ...(secFetchSite === undefined ? {} : { secFetchSite }),
  });
}

function seededVersionId(): string {
  const { versionId } = currentPriceDashboardWorld();
  if (versionId === undefined) throw new Error("the world has no version");
  return versionId;
}

function idParams(id: string): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id }) };
}

/** The nine staff reads: eight under the pages' block, and the menu counter's poll under its own. */
export function staffReadRoutes(kitchenId: string): StaffReadRoute[] {
  return [
    {
      name: "GET /api/staff/prices",
      networkPolicy: READ_POLICY,
      ask: (init) => PRICES_READ(staffGet("/api/staff/prices", init)),
    },
    {
      name: "GET /api/staff/prices/versions",
      networkPolicy: READ_POLICY,
      ask: (init) =>
        VERSIONS_READ(staffGet("/api/staff/prices/versions", init)),
    },
    {
      name: "GET /api/staff/prices/versions/{id}",
      networkPolicy: READ_POLICY,
      ask: (init) =>
        VERSION_READ(
          staffGet(`/api/staff/prices/versions/${seededVersionId()}`, init),
          idParams(seededVersionId()),
        ),
    },
    {
      name: "GET /api/staff/prices/defaults",
      networkPolicy: READ_POLICY,
      ask: (init) =>
        DEFAULTS_READ(staffGet("/api/staff/prices/defaults", init)),
    },
    {
      name: "GET /api/staff/kitchens",
      networkPolicy: READ_POLICY,
      ask: (init) => KITCHENS_LIST(staffGet("/api/staff/kitchens", init)),
    },
    {
      name: "GET /api/staff/kitchens/{id}",
      networkPolicy: READ_POLICY,
      ask: (init) =>
        KITCHEN_OPEN(
          staffGet(`/api/staff/kitchens/${kitchenId}`, init),
          idParams(kitchenId),
        ),
    },
    {
      name: "GET /api/staff/kitchens/{id}/3d",
      networkPolicy: READ_POLICY,
      ask: (init) =>
        KITCHEN_OPEN_IN_3D(
          staffGet(`/api/staff/kitchens/${kitchenId}/3d`, init),
          idParams(kitchenId),
        ),
    },
    {
      name: "GET /api/staff/audit",
      networkPolicy: READ_POLICY,
      ask: (init) => AUDIT_PAGE(staffGet("/api/staff/audit", init)),
    },
    {
      name: "GET /api/staff/kitchens/changed-count",
      networkPolicy: STAFF_CHANGED_COUNT_POLICY,
      ask: (init) =>
        CHANGED_COUNT(staffGet("/api/staff/kitchens/changed-count", init)),
    },
  ];
}

export function routeNamed(
  routes: readonly StaffReadRoute[],
  name: string,
): StaffReadRoute {
  const route = routes.find((candidate) => candidate.name === name);
  if (route === undefined) throw new Error(`no staff read named ${name}`);
  return route;
}

type StaffRole = "operator" | "administrator";

/** A per-account cap that binds an exempt caller, with the roles that hold the capability to ask it. */
export interface KeptReadCap {
  readonly label: string;
  readonly policy: LimitPolicy;
  readonly roles: readonly StaffRole[];
  readonly ask: (cookie: string) => Promise<Response>;
}

export function keptReadCaps(kitchenId: string): readonly KeptReadCap[] {
  const routes = staffReadRoutes(kitchenId);
  const asking = (name: string) => (cookie: string) =>
    routeNamed(routes, name).ask({ cookie });
  return [
    {
      label: "the kitchens list",
      policy: STAFF_KITCHENS_LIST_BY_ACCOUNT_POLICY,
      roles: ["operator", "administrator"],
      ask: asking("GET /api/staff/kitchens"),
    },
    {
      label: "a kitchen opened",
      policy: STAFF_KITCHEN_OPEN_BY_ACCOUNT_POLICY,
      roles: ["operator", "administrator"],
      ask: asking("GET /api/staff/kitchens/{id}"),
    },
    {
      label: "a kitchen opened in 3D",
      policy: STAFF_KITCHEN_OPEN_BY_ACCOUNT_POLICY,
      roles: ["operator", "administrator"],
      ask: asking("GET /api/staff/kitchens/{id}/3d"),
    },
    {
      label: "an audit page",
      policy: STAFF_AUDIT_PAGE_BY_ACCOUNT_POLICY,
      roles: ["administrator"],
      ask: asking("GET /api/staff/audit"),
    },
    {
      label: "an item-usage question",
      policy: STAFF_PRICE_USAGE_BY_ACCOUNT_POLICY,
      roles: ["administrator"],
      ask: (cookie) =>
        readUsage({
          cookie,
          json: { items: [{ kind: "material", tierId: "material.veneer" }] },
        }),
    },
  ];
}

/** Fresh worlds under a named network source, and one planted kitchen: what every test of the staff reads starts from. */
export async function startStaffReadWorld(): Promise<{
  readonly kitchenId: string;
}> {
  freshAccountWorld();
  freshStaffWorld();
  await freshPriceDashboardWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  return { kitchenId: plantKitchen().id };
}

/** The network's block is spent, so whoever it judges is refused. */
export function spendTheNetworkBlock(policy: LimitPolicy): void {
  limiterLedger.refusing.set(policy.name, 1);
}

export function spendBothNetworkBlocks(): void {
  spendTheNetworkBlock(READ_POLICY);
  spendTheNetworkBlock(STAFF_CHANGED_COUNT_POLICY);
}

export function forgetWhatWasDone(): void {
  limiterLedger.counted.length = 0;
  currentAccountWorld().calls.length = 0;
}

export function countedBy(policy: LimitPolicy): number {
  return limiterLedger.counted.filter((name) => name === policy.name).length;
}

export function sessionCallsMade(): string[] {
  return currentAccountWorld().calls.filter((call) =>
    call.startsWith("sessions."),
  );
}

/** The cookie of a signed-in administrator who holds `rate-limit.exempt` for real, with the world's record cleared. */
export async function exemptAdministratorCookie(): Promise<string> {
  const { session } = await signedInAs({ role: "administrator" });
  await expectTheCallerIsExempt(session.cookie);
  forgetWhatWasDone();
  return session.cookie;
}
