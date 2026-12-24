import { afterEach, describe, it, vi } from "vitest";

import { POST as savePreset } from "@/app/api/designs/[id]/preset/route";
import {
  PRESET_CREATION_POLICY,
  STAFF_AUDIT_PAGE_BY_ACCOUNT_POLICY,
  STAFF_KITCHEN_OPEN_BY_ACCOUNT_POLICY,
  STAFF_KITCHENS_LIST_BY_ACCOUNT_POLICY,
  STAFF_PRICE_USAGE_BY_ACCOUNT_POLICY,
} from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  accountRequest,
  captureConsole,
  freshAccountWorld,
  jsonOf,
} from "../../support/account-world";
import { administrator } from "../../support/availability-route-world";
import {
  expectTheCallerIsExempt,
  expectTheFigureThIsServedAndTheNextRefused,
  expectTheFirstRefusedWhenTheFigureIsSpent,
  type KeptCap,
} from "../../support/kept-cap-proof";
import {
  endPresetWorld,
  saveParams,
  saveRequest,
  sessionCookieOfRole,
  startPresetWorld,
  storedPresetCount,
} from "../../support/preset-exemption-world";
import { readUsage } from "../../support/price-dashboard-requests";
import { freshPriceDashboardWorld } from "../../support/price-dashboard-world";
import {
  freshStaffWorld,
  plantKitchen,
  signedInAs,
} from "../../support/staff-world";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-kitchen-reader-instance", () =>
  import("../../support/staff-world").then((world) =>
    world.staffKitchenReaderModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-audit-store-instance", () =>
  import("../../support/staff-world").then((world) =>
    world.staffAuditStoreModule(),
  ),
);
vi.mock("@/lib/server/price-stores", () =>
  import("../../support/price-dashboard-world").then((world) =>
    world.priceStoresModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../support/preset-exemption-world").then((world) =>
    world.presetRepositoriesModule(),
  ),
);
vi.mock("@/lib/server/preset/preset-repository-instance", () =>
  import("../../support/preset-exemption-world").then((world) =>
    world.presetRepositoryInstanceModule(),
  ),
);

const { GET: AUDIT_PAGE } = await import("@/app/api/staff/audit/route");
const { GET: KITCHENS_LIST } = await import("@/app/api/staff/kitchens/route");
const { GET: KITCHEN_OPEN } = await import(
  "@/app/api/staff/kitchens/[id]/route"
);

/**
 * An administrator holds `rate-limit.exempt`, and is still counted in the caps that hold for everyone: with the ledger
 * seeded, the figure-th request is served and the next is refused. The figures themselves are pinned by
 * `qa-m13-w7a-kept-caps`; this file proves the exemption does not reach these buckets.
 */

afterEach(endPresetWorld);

const IS_RATE_LIMITED_ANSWER = async (answer: Response) =>
  JSON.stringify(await jsonOf(answer)) === '{"status":"rate-limited"}';

/** Without a named network source the network's own read bucket is not counted, so only the account's can refuse. */
function startStaffWorld(networkSource: string | undefined): void {
  freshAccountWorld();
  freshStaffWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, networkSource);
}

async function exemptAdministratorCookie(): Promise<string> {
  const { session } = await signedInAs({ role: "administrator" });
  await expectTheCallerIsExempt(session.cookie);
  return session.cookie;
}

async function theAuditPageCap(): Promise<KeptCap> {
  startStaffWorld(undefined);
  const cookie = await exemptAdministratorCookie();
  return {
    policy: STAFF_AUDIT_PAGE_BY_ACCOUNT_POLICY,
    servedStatuses: [200],
    isRefusal: IS_RATE_LIMITED_ANSWER,
    send: () =>
      AUDIT_PAGE(
        accountRequest("/api/staff/audit", {
          cookie,
          headers: { "x-forwarded-for": "192.0.2.10" },
        }),
      ),
  };
}

async function theItemUsageCap(): Promise<KeptCap> {
  startStaffWorld("vercel");
  await freshPriceDashboardWorld();
  const { cookie } = await administrator();
  await expectTheCallerIsExempt(cookie);
  return {
    policy: STAFF_PRICE_USAGE_BY_ACCOUNT_POLICY,
    servedStatuses: [200],
    isRefusal: IS_RATE_LIMITED_ANSWER,
    send: () =>
      readUsage({
        cookie,
        json: { items: [{ kind: "material", tierId: "material.veneer" }] },
      }),
  };
}

async function theKitchensListCap(): Promise<KeptCap> {
  startStaffWorld(undefined);
  const cookie = await exemptAdministratorCookie();
  plantKitchen();
  return {
    policy: STAFF_KITCHENS_LIST_BY_ACCOUNT_POLICY,
    servedStatuses: [200],
    isRefusal: IS_RATE_LIMITED_ANSWER,
    send: () =>
      KITCHENS_LIST(
        accountRequest("/api/staff/kitchens", {
          cookie,
          headers: { "x-forwarded-for": "192.0.2.10" },
        }),
      ),
  };
}

async function theKitchenOpenCap(): Promise<KeptCap> {
  startStaffWorld(undefined);
  const cookie = await exemptAdministratorCookie();
  const { id } = plantKitchen();
  return {
    policy: STAFF_KITCHEN_OPEN_BY_ACCOUNT_POLICY,
    servedStatuses: [200],
    isRefusal: IS_RATE_LIMITED_ANSWER,
    send: () =>
      KITCHEN_OPEN(
        accountRequest(`/api/staff/kitchens/${id}`, {
          cookie,
          headers: { "x-forwarded-for": "192.0.2.10" },
        }),
        { params: Promise.resolve({ id }) },
      ),
  };
}

/** The only caller who may author a preset is an administrator. */
async function thePresetCreationCap(): Promise<KeptCap> {
  startPresetWorld();
  const cookie = await sessionCookieOfRole("administrator");
  await expectTheCallerIsExempt(cookie);
  return {
    policy: PRESET_CREATION_POLICY,
    servedStatuses: [201],
    isRefusal: async (answer) =>
      ((await answer.json()) as { code?: string }).code ===
      "PRESET_LIMIT_REACHED",
    storedCount: storedPresetCount,
    send: () => savePreset(saveRequest({ cookie }), saveParams()),
  };
}

describe.each([
  ["the audit page", theAuditPageCap],
  ["the item usage question", theItemUsageCap],
  ["the kitchens list", theKitchensListCap],
  ["the kitchen open", theKitchenOpenCap],
  ["the preset creation", thePresetCreationCap],
] as const)("%s binds an exempt administrator", (_name, capOfTheRoute) => {
  it("serves the figure-th request of the window and refuses the next", async () => {
    await expectTheFigureThIsServedAndTheNextRefused(await capOfTheRoute());
  });

  it("refuses the first request when the figure is already spent", async () => {
    await expectTheFirstRefusedWhenTheFigureIsSpent(await capOfTheRoute());
  });
});
