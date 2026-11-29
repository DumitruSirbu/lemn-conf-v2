import {
  PRESET_THUMBNAIL_HEIGHT_PX,
  PRESET_THUMBNAIL_WIDTH_PX,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  accountRequest,
  captureConsole,
  limiterLedger,
} from "../../../support/account-world";
import { freshPriceDashboardWorld } from "../../../support/price-dashboard-world";
import { base64Of, pngOf } from "../../../support/png-fixture";
import {
  endPresetWorld,
  startPresetWorld,
  storedPresetCount,
} from "../../../support/preset-exemption-world";
import {
  freshStaffWorld,
  plantKitchen,
  signedInAs,
  type StaffWorld,
} from "../../../support/staff-world";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-kitchen-reader-instance", () =>
  import("../../../support/staff-world").then((world) =>
    world.staffKitchenReaderModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-audit-store-instance", () =>
  import("../../../support/staff-world").then((world) =>
    world.staffAuditStoreModule(),
  ),
);
vi.mock("@/lib/server/price-stores", () =>
  import("../../../support/price-dashboard-world").then((world) =>
    world.priceStoresModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/preset-exemption-world").then((world) =>
    world.presetRepositoriesModule(),
  ),
);

/** `design.read.any` is the one capability this file takes away, from an account that holds `preset.create` and the rest:
 *  no role holds the one without the other today, so the route's own second check can only be shown this way. */
const withheld = vi.hoisted(() => ({
  capability: undefined as string | undefined,
}));

vi.mock("@/lib/server/account/require-capability", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("@/lib/server/account/require-capability")
    >();
  return {
    ...original,
    isCapabilityHeld: (
      holder: Parameters<typeof original.isCapabilityHeld>[0],
      capability: Parameters<typeof original.isCapabilityHeld>[1],
    ) =>
      capability !== withheld.capability &&
      original.isCapabilityHeld(holder, capability),
  };
});

const { POST } = await import("@/app/api/staff/kitchens/[id]/preset/route");

let staffWorld: StaffWorld;

beforeEach(async () => {
  withheld.capability = undefined;
  startPresetWorld();
  staffWorld = freshStaffWorld();
  await freshPriceDashboardWorld();
  captureConsole();
});

afterEach(endPresetWorld);

function makeFromKitchen(id: string, cookie: string): Promise<Response> {
  return POST(
    accountRequest(`/api/staff/kitchens/${id}/preset`, {
      method: "POST",
      cookie,
      headers: { "x-forwarded-for": "192.0.2.10" },
      json: JSON.stringify({
        version: "current",
        imageType: "image/png",
        image: base64Of(
          pngOf(PRESET_THUMBNAIL_WIDTH_PX, PRESET_THUMBNAIL_HEIGHT_PX),
        ),
      }),
    }),
    { params: Promise.resolve({ id }) },
  );
}

describe("a preset from a kitchen reads a customer's kitchen, so it asks design.read.any as well as preset.create", () => {
  it("refuses 403, reading no kitchen, counting no bucket and writing nothing, for an account without design.read.any", async () => {
    withheld.capability = "design.read.any";
    const { session } = await signedInAs({ role: "administrator" });
    const kitchen = plantKitchen();

    const answer = await makeFromKitchen(kitchen.id, session.cookie);

    expect(answer.status).toBe(403);
    expect(staffWorld.calls).toEqual([]);
    expect(limiterLedger.counted).toEqual([]);
    expect(storedPresetCount()).toBe(0);
    expect(staffWorld.audit.heldEvents()).toEqual([]);
  });

  it("serves the same administrator when it holds both", async () => {
    const { session } = await signedInAs({ role: "administrator" });
    const kitchen = plantKitchen();

    const answer = await makeFromKitchen(kitchen.id, session.cookie);

    expect(answer.status).toBe(201);
  });
});
