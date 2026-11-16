import {
  KITCHEN_L_DESIGN,
  PRESET_THUMBNAIL_HEIGHT_PX,
  PRESET_THUMBNAIL_WIDTH_PX,
  SAMPLE_PRICE_BOOK,
  tierRef,
  type Design,
  type Finish,
} from "@lemnaria/configurator-domain";
import {
  FakeCatalogueAvailabilityStore,
  PresetLibraryFullError,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PRESET_CREATION_POLICY } from "@/lib/server/rate-limit/limit-policy";

import {
  aDesignId,
  accountRequest,
  captureConsole,
  jsonOf,
  limiterLedger,
} from "../../../support/account-world";
import {
  currentPriceDashboardWorld,
  freshPriceDashboardWorld,
} from "../../../support/price-dashboard-world";
import { base64Of, pngOf } from "../../../support/png-fixture";
import {
  endPresetWorld,
  presetWorld,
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

const { POST } = await import("@/app/api/staff/kitchens/[id]/preset/route");

// The rulings of the W8a reviews: a material the book does not offer is refused and not reset, the image is judged
// before the kitchen is read, the projected document must parse as a current design, and this route's refusals are not
// written down as the customer's `preset-save`.

const PAINTED_MDF = "material.painted-mdf";
const VENEER = "material.veneer";
const HARDWARE = SAMPLE_PRICE_BOOK.hardware.defaultTierId;

let staffWorld: StaffWorld;
let consoleLines: ReturnType<typeof captureConsole>;

beforeEach(async () => {
  startPresetWorld();
  staffWorld = freshStaffWorld();
  await freshPriceDashboardWorld({ book: SAMPLE_PRICE_BOOK });
  consoleLines = captureConsole();
});

afterEach(endPresetWorld);

function makeFromKitchen(
  id: string,
  cookie: string,
  fields: Record<string, unknown> = {},
): Promise<Response> {
  const request = accountRequest(`/api/staff/kitchens/${id}/preset`, {
    method: "POST",
    cookie,
    headers: { "x-forwarded-for": "192.0.2.10" },
    json: JSON.stringify({
      version: "current",
      imageType: "image/png",
      image: base64Of(
        pngOf(PRESET_THUMBNAIL_WIDTH_PX, PRESET_THUMBNAIL_HEIGHT_PX),
      ),
      ...fields,
    }),
  });
  return POST(request, { params: Promise.resolve({ id }) });
}

async function administratorCookie(): Promise<string> {
  const { session } = await signedInAs({ role: "administrator" });
  return session.cookie;
}

function switchOff(tierId: string): void {
  (
    currentPriceDashboardWorld().stores
      .availability as FakeCatalogueAvailabilityStore
  ).appendInactive(tierRef("material", tierId));
}

function expectNothingWasMade(): void {
  expect(storedPresetCount()).toBe(0);
  expect(staffWorld.audit.heldEvents()).toEqual([]);
}

const MDF_FINISH = { kind: "free-colour", value: "#336699" } as const;
const VENEER_FINISH = { kind: "palette-entry", entryId: "veneer.nuc" } as const;

function kitchenIn(materialTierId: string, finish: Finish): Design {
  return {
    ...KITCHEN_L_DESIGN,
    settings: {
      cabinetDepthMm: 600,
      materialTierId,
      finish,
      hardwareTierId: HARDWARE,
    },
  };
}

describe("a material the book does not offer is refused, not reset", () => {
  it.each([
    [
      "an MDF kitchen with a free colour, switched off",
      PAINTED_MDF,
      MDF_FINISH,
    ],
    [
      "a veneer kitchen with a palette entry, switched off",
      VENEER,
      VENEER_FINISH,
    ],
  ])(
    "%s: 422 PRESET_MATERIAL_NOT_OFFERED, nothing stored, audited or spent from the creation cap",
    async (_what, materialTierId, finish) => {
      switchOff(materialTierId);
      const cookie = await administratorCookie();
      const kitchen = plantKitchen({
        design: kitchenIn(materialTierId, finish),
      });

      const answer = await makeFromKitchen(kitchen.id, cookie);

      expect(answer.status).toBe(422);
      expect(await jsonOf(answer)).toMatchObject({
        code: "PRESET_MATERIAL_NOT_OFFERED",
      });
      expectNothingWasMade();
      expect(limiterLedger.counted).not.toContain(PRESET_CREATION_POLICY.name);
    },
  );

  it("refuses a material the book does not list at all", async () => {
    const cookie = await administratorCookie();
    const kitchen = plantKitchen({
      design: kitchenIn("material.not-in-the-book", MDF_FINISH),
    });

    const answer = await makeFromKitchen(kitchen.id, cookie);

    expect(answer.status).toBe(422);
    expectNothingWasMade();
  });

  it("keeps an offered material and its finish as they are", async () => {
    const cookie = await administratorCookie();
    const kitchen = plantKitchen({
      design: kitchenIn(PAINTED_MDF, MDF_FINISH),
    });

    const answer = await makeFromKitchen(kitchen.id, cookie);

    expect(answer.status).toBe(201);
    const [held] = presetWorld.presets.heldPresets();
    const stored = JSON.parse(held?.document ?? "{}") as Design;
    expect(stored.settings).toMatchObject({
      materialTierId: PAINTED_MDF,
      finish: MDF_FINISH,
    });
  });

  it("still resets a hardware tier that is not held, which moves a price and nothing else", async () => {
    const cookie = await administratorCookie();
    const kitchen = plantKitchen({
      design: {
        ...KITCHEN_L_DESIGN,
        settings: { cabinetDepthMm: 600, hardwareTierId: "hardware.not-held" },
      },
    });

    const answer = await makeFromKitchen(kitchen.id, cookie);

    expect(answer.status).toBe(201);
    const [held] = presetWorld.presets.heldPresets();
    expect(JSON.parse(held?.document ?? "{}")).toMatchObject({
      settings: { cabinetDepthMm: 600 },
    });
    expect(held?.document).not.toContain("hardware.not-held");
  });
});

describe("the image is judged before the kitchen is read", () => {
  it("answers a refused image 422 without reading any kitchen, whether or not the kitchen exists", async () => {
    const cookie = await administratorCookie();

    const answer = await makeFromKitchen(aDesignId(), cookie, {
      image: base64Of(pngOf(10, 10)),
    });

    expect(answer.status).toBe(422);
    expect(await jsonOf(answer)).toMatchObject({
      code: "PRESET_IMAGE_REFUSED",
    });
    expect(staffWorld.calls).not.toContain("reader.readOne");
    expect(limiterLedger.counted).not.toContain(PRESET_CREATION_POLICY.name);
  });
});

describe("the projected document must parse as a current design", () => {
  it("refuses a kitchen with no settings, which a current design requires, spending no creation cap", async () => {
    const cookie = await administratorCookie();
    const { settings, ...withoutSettings } = KITCHEN_L_DESIGN;
    void settings;
    const kitchen = plantKitchen({ design: withoutSettings });

    const answer = await makeFromKitchen(kitchen.id, cookie);

    expect(answer.status).toBe(422);
    expect(await jsonOf(answer)).toEqual({ code: "STAFF_KITCHEN_UNREADABLE" });
    expectNothingWasMade();
    expect(limiterLedger.counted).not.toContain(PRESET_CREATION_POLICY.name);
  });
});

describe("the route's refusals are its own event's, not the customer's preset-save", () => {
  it("writes no preset-save line for a refused image, a kitchen that cannot be a preset, a refused material or a full library", async () => {
    switchOff(PAINTED_MDF);
    const cookie = await administratorCookie();
    const noHob = plantKitchen({
      design: {
        ...KITCHEN_L_DESIGN,
        placements: KITCHEN_L_DESIGN.placements.filter(
          ({ body }) => !body.buildId.includes("hob"),
        ),
      },
    });
    const mdf = plantKitchen({ design: kitchenIn(PAINTED_MDF, MDF_FINISH) });
    const fine = plantKitchen();
    vi.spyOn(presetWorld.presets, "record").mockRejectedValue(
      new PresetLibraryFullError(),
    );

    const answers = [
      await makeFromKitchen(noHob.id, cookie),
      await makeFromKitchen(mdf.id, cookie),
      await makeFromKitchen(fine.id, cookie),
      await makeFromKitchen(fine.id, cookie, { image: "AAAA" }),
      await makeFromKitchen(fine.id, cookie, { version: "x" }),
    ];

    expect(answers.map(({ status }) => status)).toEqual([
      422, 422, 409, 422, 400,
    ]);
    expect(consoleLines.everything()).not.toContain("preset-save");
    expect(
      consoleLines
        .accountLines()
        .filter(({ event }) => event === "staff-preset-from-kitchen")
        .map(({ outcome }) => outcome),
    ).toEqual(["refused", "refused", "refused", "refused", "refused"]);
  });
});
