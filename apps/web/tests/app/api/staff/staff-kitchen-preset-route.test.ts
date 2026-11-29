import {
  KITCHEN_L_DESIGN,
  PRESET_THUMBNAIL_HEIGHT_PX,
  PRESET_THUMBNAIL_WIDTH_PX,
  SAMPLE_PRICE_BOOK,
  type Design,
} from "@lemnaria/configurator-domain";
import { PresetLibraryFullError } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PRESET_CREATION_POLICY,
  STAFF_PRESET_FROM_KITCHEN_BY_ACCOUNT_POLICY,
} from "@/lib/server/rate-limit/limit-policy";

import {
  aDesignId,
  accountRequest,
  captureConsole,
  jsonOf,
  limiterLedger,
} from "../../../support/account-world";
import {
  expectTheCallerIsExempt,
  expectTheFigureThIsServedAndTheNextRefused,
  expectTheFirstRefusedWhenTheFigureIsSpent,
} from "../../../support/kept-cap-proof";
import { freshPriceDashboardWorld } from "../../../support/price-dashboard-world";
import { base64Of, pngOf } from "../../../support/png-fixture";
import {
  endPresetWorld,
  presetWorld,
  startPresetWorld,
  storedPresetCount,
} from "../../../support/preset-exemption-world";
import {
  SENT_AT,
  freshStaffWorld,
  plantClient,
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

const { POST, HEAD } = await import(
  "@/app/api/staff/kitchens/[id]/preset/route"
);

// `POST /api/staff/kitchens/{id}/preset` (M13 W8a, ADR 0186 decision 13) through the real route, limiter and projection,
// with the fake staff reader, audit store, price book and preset repository behind them.

const PLANTED = "PLANTED-";
const CLIENT_NAME = `${PLANTED}Ion Popescu`;
const CLIENT_EMAIL = "planted-ion.popescu@example.test";
const CLIENT_PHONE = "+37369123456";
const KITCHEN_NAME = `${PLANTED}Bucataria lui Ion`;
const NOTE_TEXT = `${PLANTED}note about the client`;
const REQUEST_REFERENCE = "LM-PLANTED-0042";
const PLANTED_TEXTS = [
  PLANTED,
  CLIENT_EMAIL,
  CLIENT_PHONE,
  REQUEST_REFERENCE,
  "Strada Secreta",
];

const HELD_MATERIAL_TIER_ID = SAMPLE_PRICE_BOOK.material.defaultTierId;

let staffWorld: StaffWorld;

beforeEach(async () => {
  startPresetWorld();
  staffWorld = freshStaffWorld();
  await freshPriceDashboardWorld({ book: SAMPLE_PRICE_BOOK });
  captureConsole();
});

afterEach(endPresetWorld);

/** The seeded kitchen with free text of the customer's in every identifier the projection must re-key or close. */
function customerDesign(): Design {
  return {
    ...KITCHEN_L_DESIGN,
    presetId: `${PLANTED}preset-id`,
    placements: KITCHEN_L_DESIGN.placements.map((placement, index) => ({
      ...placement,
      id: `${PLANTED}placement-${String(index)}`,
    })),
    settings: {
      cabinetDepthMm: 600,
      materialTierId: HELD_MATERIAL_TIER_ID,
      hardwareTierId: `${PLANTED}hardware-tier`,
    },
  };
}

interface Ask {
  /** `undefined` is a visitor with no session. */
  readonly cookie?: string;
  readonly secFetchSite?: string;
  /** Members laid over the valid body's; one that is `undefined` leaves that member out. */
  readonly fields?: Record<string, unknown>;
}

function makeFromKitchen(id: string, ask: Ask = {}): Promise<Response> {
  const { cookie, secFetchSite = "same-origin", fields = {} } = ask;
  const request = accountRequest(`/api/staff/kitchens/${id}/preset`, {
    method: "POST",
    ...(cookie === undefined ? {} : { cookie }),
    secFetchSite,
    headers: { "x-forwarded-for": "192.0.2.10" },
    json: JSON.stringify({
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

function plantCustomerKitchen() {
  const client = plantClient({
    name: CLIENT_NAME,
    email: CLIENT_EMAIL,
    phone: CLIENT_PHONE,
  });
  const kitchen = plantKitchen({
    name: KITCHEN_NAME,
    accountId: client.id,
    design: customerDesign(),
    isSent: false,
  });
  staffWorld.reader.plantNote({
    id: aDesignId(),
    designId: kitchen.id,
    authorAccountId: client.id,
    text: NOTE_TEXT,
    createdAt: SENT_AT,
  });
  staffWorld.reader.plantRequest({
    clientRequestId: aDesignId(),
    designId: kitchen.id,
    reference: REQUEST_REFERENCE,
    createdAt: SENT_AT,
  });
  return { client, kitchen };
}

function auditRows() {
  return staffWorld.audit.heldEvents();
}

function expectNothingWasMade(): void {
  expect(storedPresetCount()).toBe(0);
  expect(auditRows()).toEqual([]);
}

describe("a preset made from a kitchen (A8a-2)", () => {
  it("stores the kitchen's document with every identifier re-keyed and every closed string held, and answers 201 with the id", async () => {
    const cookie = await administratorCookie();
    const { kitchen } = plantCustomerKitchen();

    const answer = await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { version: "current" },
    });

    expect(answer.status).toBe(201);
    const { id } = (await jsonOf(answer)) as { id: string };
    const [held] = presetWorld.presets.heldPresets();
    expect(held?.id).toBe(id);
    const stored = JSON.parse(held?.document ?? "{}") as Design;
    expect(stored.presetId).toBeNull();
    expect(
      stored.placements.map(({ id: placementId }) => placementId),
    ).not.toEqual(expect.arrayContaining([expect.stringContaining(PLANTED)]));
    expect(stored.settings?.materialTierId).toBe(HELD_MATERIAL_TIER_ID);
    expect(stored.settings).not.toHaveProperty("hardwareTierId");
    expect(stored.placements.map(({ body }) => body.buildId)).toEqual(
      KITCHEN_L_DESIGN.placements.map(({ body }) => body.buildId),
    );
  });

  it("puts none of the kitchen's name, client, request, notes or contact in the preset row", async () => {
    const cookie = await administratorCookie();
    const { kitchen } = plantCustomerKitchen();

    await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { version: "current" },
    });

    const [held] = presetWorld.presets.heldPresets();
    if (held === undefined) throw new Error("the route stored no preset");
    const { thumbnail, ...row } = held;
    void thumbnail;
    expect(row.typedName).toBeUndefined();
    for (const text of PLANTED_TEXTS) {
      expect(JSON.stringify(row)).not.toContain(text);
    }
    expect(JSON.stringify(row)).not.toContain(kitchen.id);
  });

  it("writes one preset-made-from-kitchen row naming the kitchen and the preset, and nothing else of either", async () => {
    const cookie = await administratorCookie();
    const { kitchen, client } = plantCustomerKitchen();

    const answer = await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { version: "current" },
    });

    const { id } = (await jsonOf(answer)) as { id: string };
    const [row, ...others] = auditRows();
    expect(others).toEqual([]);
    expect(row).toMatchObject({
      action: "preset-made-from-kitchen",
      designId: kitchen.id,
      subjectAccountId: client.id,
      detail: { presetId: id },
    });
    expect(Object.keys(row?.detail ?? {})).toEqual(["presetId"]);
    for (const text of PLANTED_TEXTS) {
      expect(JSON.stringify(row?.detail)).not.toContain(text);
    }
  });

  it("makes the preset from the copy the shop was sent when the request names no version, and from the current one when it says so", async () => {
    const cookie = await administratorCookie();
    const kitchen = plantKitchen({ design: customerDesign() });
    const clientRequestId = aDesignId();
    staffWorld.reader.plantRequest({
      clientRequestId,
      designId: kitchen.id,
      reference: REQUEST_REFERENCE,
      createdAt: SENT_AT,
    });
    const sentHeightMm = KITCHEN_L_DESIGN.room.heightMm + 100;
    staffWorld.reader.plantSentCopy({
      clientRequestId,
      createdAt: SENT_AT,
      isRevoked: false,
      design: {
        ...customerDesign(),
        room: { ...KITCHEN_L_DESIGN.room, heightMm: sentHeightMm },
      },
    });

    await makeFromKitchen(kitchen.id, { cookie });
    await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { version: "current" },
    });

    expect(
      presetWorld.presets.heldPresets().map((held) => held.heightMm),
    ).toEqual([sentHeightMm, KITCHEN_L_DESIGN.room.heightMm]);
  });
});

describe("who may make one (A8a-3)", () => {
  it.each([
    ["an operator", { role: "operator" }, 403],
    ["a client", { role: "client" }, 403],
    [
      "an unconfirmed administrator",
      { role: "administrator", isVerified: false },
      403,
    ],
  ] as const)(
    "refuses %s, reads no kitchen, counts no bucket and writes nothing",
    async (_who, caller, status) => {
      const { session } = await signedInAs(caller, "caller@example.test");
      const { kitchen } = plantCustomerKitchen();

      const answer = await makeFromKitchen(kitchen.id, {
        cookie: session.cookie,
      });

      expect(answer.status).toBe(status);
      expectNothingWasMade();
      expect(staffWorld.calls).not.toContain("reader.readOne");
      expect(limiterLedger.counted).toEqual([]);
    },
  );

  it("refuses a visitor with no session as unauthenticated", async () => {
    const { kitchen } = plantCustomerKitchen();

    const answer = await makeFromKitchen(kitchen.id);

    expect(answer.status).toBe(401);
    expectNothingWasMade();
    expect(staffWorld.calls).not.toContain("reader.readOne");
  });

  it("refuses a cross-site request before any session is read", async () => {
    const cookie = await administratorCookie();
    const { kitchen } = plantCustomerKitchen();

    const answer = await makeFromKitchen(kitchen.id, {
      cookie,
      secFetchSite: "cross-site",
    });

    expect(answer.status).toBe(403);
    expectNothingWasMade();
    expect(staffWorld.calls).toEqual([]);
  });

  it("answers a HEAD with 405 and the method it supports", () => {
    const answer = HEAD();

    expect(answer.status).toBe(405);
    expect(answer.headers.get("allow")).toBe("POST");
  });
});

describe("what it refuses before it writes", () => {
  it("answers a malformed id as not found, counting no bucket", async () => {
    const cookie = await administratorCookie();

    const answer = await makeFromKitchen("not-a-design-id", { cookie });

    expect(answer.status).toBe(404);
    expectNothingWasMade();
    expect(limiterLedger.counted).toEqual([]);
  });

  it("answers an unknown kitchen as not found, byte for byte as a malformed id would", async () => {
    const cookie = await administratorCookie();
    const unknown = aDesignId();

    const answer = await makeFromKitchen(unknown, { cookie });

    expect(answer.status).toBe(404);
    expectNothingWasMade();
  });

  it.each([
    ["a name", { name: "Typed name" }],
    ["a revision", { revision: "1" }],
    ["a design", { design: KITCHEN_L_DESIGN }],
    ["a version that is neither copy", { version: "latest" }],
    ["an image that is not text", { image: 7 }],
  ])(
    "refuses a body carrying %s, and writes nothing",
    async (_what, fields) => {
      const cookie = await administratorCookie();
      const { kitchen } = plantCustomerKitchen();

      const answer = await makeFromKitchen(kitchen.id, { cookie, fields });

      expect(answer.status).toBe(400);
      expectNothingWasMade();
    },
  );

  it("refuses an image that is not the capture size, and writes nothing", async () => {
    const cookie = await administratorCookie();
    const { kitchen } = plantCustomerKitchen();

    const answer = await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { image: base64Of(pngOf(10, 10)) },
    });

    expect(answer.status).toBe(422);
    expectNothingWasMade();
  });

  it("refuses a kitchen that cannot be a preset (no hob), and writes nothing", async () => {
    const cookie = await administratorCookie();
    const { kitchen } = plantCustomerKitchen();
    staffWorld.reader.plantKitchen({
      ...kitchen,
      design: {
        ...customerDesign(),
        placements: customerDesign().placements.filter(
          ({ body }) => !body.buildId.includes("hob"),
        ),
      },
    });

    const answer = await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { version: "current" },
    });

    expect(answer.status).toBe(422);
    expectNothingWasMade();
  });

  it("answers a kitchen whose wall is outside its vocabulary as unreadable, spending no creation cap and writing nothing", async () => {
    const cookie = await administratorCookie();
    const design = customerDesign();
    (design.placements[0] as { wall: string }).wall = `${PLANTED}wall`;
    const kitchen = plantKitchen({ design });

    const answer = await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { version: "current" },
    });

    expect(answer.status).toBe(422);
    expect(await jsonOf(answer)).toEqual({ code: "STAFF_KITCHEN_UNREADABLE" });
    expectNothingWasMade();
    expect(limiterLedger.counted).not.toContain(PRESET_CREATION_POLICY.name);
  });

  it("answers 503 and writes nothing when no price book can be read", async () => {
    await freshPriceDashboardWorld({ isPublished: false });
    const cookie = await administratorCookie();
    const { kitchen } = plantCustomerKitchen();

    const answer = await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { version: "current" },
    });

    expect(answer.status).toBe(503);
    expectNothingWasMade();
  });

  it("answers 409 PRESET_LIBRARY_FULL when the library is full, writing no audit row", async () => {
    const cookie = await administratorCookie();
    const { kitchen } = plantCustomerKitchen();
    vi.spyOn(presetWorld.presets, "record").mockRejectedValue(
      new PresetLibraryFullError(),
    );

    const answer = await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { version: "current" },
    });

    expect(answer.status).toBe(409);
    expect(await jsonOf(answer)).toMatchObject({ code: "PRESET_LIBRARY_FULL" });
    expect(auditRows()).toEqual([]);
  });

  it("answers 503, never 201, when the audit row cannot be committed", async () => {
    const cookie = await administratorCookie();
    const { kitchen } = plantCustomerKitchen();
    staffWorld.auditBehaviour = "reject";

    const answer = await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { version: "current" },
    });

    expect(answer.status).toBe(503);
    expect(auditRows()).toEqual([]);
  });
});

describe("what each save spends (A8a-4)", () => {
  async function theKitchenPresetCaps() {
    const cookie = await administratorCookie();
    await expectTheCallerIsExempt(cookie);
    const { kitchen } = plantCustomerKitchen();
    return {
      send: () =>
        makeFromKitchen(kitchen.id, { cookie, fields: { version: "current" } }),
    };
  }

  it("counts the creation cap once for a save that stores a preset, and the account's own bucket", async () => {
    const { send } = await theKitchenPresetCaps();

    const answer = await send();

    expect(answer.status).toBe(201);
    expect(limiterLedger.counted).toEqual([
      STAFF_PRESET_FROM_KITCHEN_BY_ACCOUNT_POLICY.name,
      PRESET_CREATION_POLICY.name,
    ]);
  });

  it("holds the shared creation cap against an exempt administrator: the figure-th save is served and the next refused", async () => {
    const { send } = await theKitchenPresetCaps();

    await expectTheFigureThIsServedAndTheNextRefused({
      policy: PRESET_CREATION_POLICY,
      send,
      servedStatuses: [201],
      isRefusal: async (answer) =>
        ((await answer.json()) as { code?: string }).code ===
        "PRESET_LIMIT_REACHED",
      storedCount: storedPresetCount,
    });
  });

  it("counts an exempt administrator in the account's own bucket and refuses the first save when its figure is spent", async () => {
    const { send } = await theKitchenPresetCaps();

    await expectTheFirstRefusedWhenTheFigureIsSpent({
      policy: STAFF_PRESET_FROM_KITCHEN_BY_ACCOUNT_POLICY,
      send,
      servedStatuses: [201],
      isRefusal: async (answer) =>
        JSON.stringify(await jsonOf(answer)) === '{"status":"rate-limited"}',
      storedCount: storedPresetCount,
    });
    expect(staffWorld.calls).not.toContain("reader.readOne");
  });

  it("spends no creation cap on a save refused before the insert", async () => {
    const cookie = await administratorCookie();
    const { kitchen } = plantCustomerKitchen();

    await makeFromKitchen(kitchen.id, { cookie, fields: { image: "AAAA" } });

    expect(limiterLedger.counted).not.toContain(PRESET_CREATION_POLICY.name);
  });
});
