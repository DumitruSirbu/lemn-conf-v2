import { fc } from "@fast-check/vitest";
import {
  isDesignId,
  KITCHEN_L_DESIGN,
  PRESET_THUMBNAIL_HEIGHT_PX,
  PRESET_THUMBNAIL_WIDTH_PX,
  SAMPLE_PRICE_BOOK,
  tierRef,
  type Design,
} from "@lemnaria/configurator-domain";
import {
  FakeCatalogueAvailabilityStore,
  PresetLibraryFullError,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PRESET_CREATION_POLICY } from "@/lib/server/rate-limit/limit-policy";
import { STAFF_PRESET_FROM_KITCHEN_BY_ACCOUNT_POLICY } from "@/lib/server/rate-limit/limit-policy";

import {
  aDesignId,
  accountRequest,
  captureConsole,
  cookieOfValue,
  currentAccountWorld,
  jsonOf,
  limiterLedger,
  DRIVER_FAILURE_MARKER,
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
  SENT_AT,
  freshStaffWorld,
  plantClient,
  plantKitchen,
  signedInAs,
  type StaffWorld,
} from "../../../support/staff-world";
import { LEMNARIA_ORGANIZATION } from "../../../support/test-organizations";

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

// QA of M13 W8a's route (ADR 0186 decision 13; ADR 0173 P-L3-3; ADR 0187 decision 5), written to find what the
// implementer's own file does not: a sentinel in every place a customer's or a client's text can sit, every refusal that
// must spend no creation cap, every path that must fail closed, and the order of the gates.

const SENTINEL = "SENTINEL-";
const CLIENT_NAME = `${SENTINEL}Ion Popescu`;
const CLIENT_EMAIL = "sentinel-ion.popescu@example.test";
const CLIENT_PHONE = "+37369123456";
const KITCHEN_NAME = `${SENTINEL}Bucataria lui Ion`;
const NOTE_TEXT = `${SENTINEL}note about the client`;
const REQUEST_REFERENCE = "LM-SENTINEL-0042";
const TOKEN_HASH = "ffee".repeat(16);
const TEXTS_OF_THE_CLIENT = [
  SENTINEL,
  CLIENT_EMAIL,
  CLIENT_PHONE,
  REQUEST_REFERENCE,
  TOKEN_HASH,
  "Strada Secreta",
];

const HELD_MATERIAL_TIER_ID = SAMPLE_PRICE_BOOK.material.defaultTierId;
const OTHER_HELD_MATERIAL_TIER_ID = "material.veneer";
const HELD_HARDWARE_TIER_ID = SAMPLE_PRICE_BOOK.hardware.defaultTierId;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let staffWorld: StaffWorld;
let consoleLines: ReturnType<typeof captureConsole>;

beforeEach(async () => {
  startPresetWorld();
  staffWorld = freshStaffWorld();
  await freshPriceDashboardWorld({ book: SAMPLE_PRICE_BOOK });
  consoleLines = captureConsole();
});

afterEach(endPresetWorld);

function aDesignWithText(): Design {
  return {
    ...KITCHEN_L_DESIGN,
    presetId: `${SENTINEL}preset-id`,
    placements: KITCHEN_L_DESIGN.placements.map((placement, index) => ({
      ...placement,
      id: `${SENTINEL}placement-${String(index)}`,
    })),
    settings: {
      cabinetDepthMm: 600,
      materialTierId: HELD_MATERIAL_TIER_ID,
      hardwareTierId: `${SENTINEL}hardware-tier`,
    },
    // Members the schema does not know, as a row that gained a column would carry them.
    ...({
      name: `${SENTINEL}design-name`,
      accountId: `${SENTINEL}account`,
    } as object),
  };
}

interface Send {
  /** `undefined` is a visitor with no session. */
  readonly cookie?: string;
  readonly secFetchSite?: string | null;
  readonly headers?: Record<string, string>;
  /** Members laid over the valid body's; one that is `undefined` leaves that member out. */
  readonly fields?: Record<string, unknown>;
  /** The whole body, as text. */
  readonly rawBody?: string;
}

function validBody(): Record<string, unknown> {
  return {
    imageType: "image/png",
    image: base64Of(
      pngOf(PRESET_THUMBNAIL_WIDTH_PX, PRESET_THUMBNAIL_HEIGHT_PX),
    ),
  };
}

function makeFromKitchen(id: string, send: Send = {}): Promise<Response> {
  const { cookie, secFetchSite = "same-origin", headers = {} } = send;
  const request = accountRequest(
    `/api/staff/kitchens/${encodeURIComponent(id)}/preset`,
    {
      method: "POST",
      ...(cookie === undefined ? {} : { cookie }),
      secFetchSite,
      headers: { "x-forwarded-for": "192.0.2.10", ...headers },
      json: send.rawBody ?? JSON.stringify({ ...validBody(), ...send.fields }),
    },
  );
  return POST(request, { params: Promise.resolve({ id }) });
}

async function administratorCookie(): Promise<string> {
  const { session } = await signedInAs({ role: "administrator" });
  return session.cookie;
}

function plantCustomerKitchen(design: Design = aDesignWithText()) {
  const client = plantClient({
    name: CLIENT_NAME,
    email: CLIENT_EMAIL,
    phone: CLIENT_PHONE,
  });
  const kitchen = plantKitchen({
    name: KITCHEN_NAME,
    accountId: client.id,
    design,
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

function onlyPreset() {
  const [held, ...others] = presetWorld.presets.heldPresets();
  if (held === undefined || others.length > 0) {
    throw new Error(
      `expected exactly one preset, found ${String(others.length + (held === undefined ? 0 : 1))}`,
    );
  }
  return { held, document: JSON.parse(held.document) as Design };
}

function expectNothingWasMade(): void {
  expect(storedPresetCount()).toBe(0);
  expect(auditRows()).toEqual([]);
}

function expectNoClientTextIn(text: string): void {
  for (const planted of TEXTS_OF_THE_CLIENT) {
    expect(text).not.toContain(planted);
  }
}

describe("A8a-2: nothing of the kitchen, its client, its sent copy or its document reaches the row, the answer, the audit row or the log", () => {
  it("holds no text of the customer's in the stored row, whichever copy it was made from", async () => {
    const cookie = await administratorCookie();
    const { kitchen, client } = plantCustomerKitchen();
    const clientRequestId = aDesignId();
    staffWorld.reader.plantRequest({
      clientRequestId,
      designId: kitchen.id,
      reference: REQUEST_REFERENCE,
      createdAt: SENT_AT,
    });
    staffWorld.reader.plantSentCopy({
      clientRequestId,
      createdAt: SENT_AT,
      tokenHash: TOKEN_HASH,
      isRevoked: false,
      design: aDesignWithText(),
    });

    await makeFromKitchen(kitchen.id, { cookie });
    await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { version: "current" },
    });

    const rows = presetWorld.presets.heldPresets();
    expect(rows).toHaveLength(2);
    for (const { thumbnail, ...row } of rows) {
      void thumbnail;
      const text = JSON.stringify(row);
      expectNoClientTextIn(text);
      expect(text).not.toContain(KITCHEN_NAME);
      expect(text).not.toContain(CLIENT_NAME);
      expect(text).not.toContain(NOTE_TEXT);
      expect(text).not.toContain(kitchen.id);
      expect(text).not.toContain(client.id);
      expect(row.typedName).toBeUndefined();
    }
  });

  it("re-keys every placement with a random id of the id source's own shape, and keeps no member the schema does not name", async () => {
    const cookie = await administratorCookie();
    const { kitchen } = plantCustomerKitchen();

    await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { version: "current" },
    });

    const { document } = onlyPreset();
    expect(document.placements.length).toBeGreaterThan(0);
    for (const { id } of document.placements) expect(id).toMatch(UUID_V4);
    expect(new Set(document.placements.map(({ id }) => id)).size).toBe(
      document.placements.length,
    );
    expect(document).not.toHaveProperty("name");
    expect(document).not.toHaveProperty("accountId");
    expect(document.settings).toStrictEqual({
      cabinetDepthMm: 600,
      materialTierId: HELD_MATERIAL_TIER_ID,
    });
  });

  it.each([
    [
      "a body finish value",
      (design: Design) => {
        const [first] = design.placements;
        if (first === undefined) throw new Error("no body");
        first.body.finish = {
          kind: "free-colour",
          value: `${SENTINEL}Ion 0722`,
        };
      },
    ],
    [
      "a kitchen finish value",
      (design: Design) => {
        design.settings = {
          cabinetDepthMm: 600,
          finish: { kind: "free-colour", value: `${SENTINEL}Str. Florilor 4` },
        };
      },
    ],
    [
      "a body handle",
      (design: Design) => {
        const [first] = design.placements;
        if (first === undefined) throw new Error("no body");
        (first.body as { handle?: string }).handle = `${SENTINEL}handle`;
      },
    ],
  ])(
    "stores no text planted in %s that the schema's closed vocabulary does not allow (the reader's parse is not the only guard)",
    async (_what, plant) => {
      const cookie = await administratorCookie();
      const design = structuredClone(KITCHEN_L_DESIGN);
      plant(design);
      const kitchen = plantKitchen({ design });

      await makeFromKitchen(kitchen.id, {
        cookie,
        fields: { version: "current" },
      });

      const [held] = presetWorld.presets.heldPresets();
      expect(held?.document ?? "").not.toContain(SENTINEL);
    },
  );

  it("answers with the id alone, and writes an audit row whose only free members are the preset id, the kitchen and its client", async () => {
    const cookie = await administratorCookie();
    const { kitchen, client } = plantCustomerKitchen();

    const answer = await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { version: "current" },
    });

    const body = (await jsonOf(answer)) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(["id"]);
    expectNoClientTextIn(JSON.stringify(body));
    const [row, ...others] = auditRows();
    expect(others).toEqual([]);
    const { designId, subjectAccountId, ...rest } = row ?? {};
    expect(designId).toBe(kitchen.id);
    expect(subjectAccountId).toBe(client.id);
    const restText = JSON.stringify(rest);
    expectNoClientTextIn(restText);
    expect(restText).not.toContain(KITCHEN_NAME);
    expect(restText).not.toContain(CLIENT_NAME);
    expect(restText).not.toContain(NOTE_TEXT);
    expect(rest).toMatchObject({
      action: "preset-made-from-kitchen",
      detail: { presetId: body.id },
    });
  });

  it("logs no text of the customer's, no id of the kitchen or of the client, and no session", async () => {
    const { session } = await signedInAs({ role: "administrator" });
    const { kitchen, client } = plantCustomerKitchen();

    await makeFromKitchen(kitchen.id, {
      cookie: session.cookie,
      fields: { version: "current" },
    });

    const everything = consoleLines.everything();
    expectNoClientTextIn(everything);
    expect(everything).not.toContain(kitchen.id);
    expect(everything).not.toContain(client.id);
    expect(everything).not.toContain(session.value);
    expect(consoleLines.accountLines()).toEqual([
      {
        organizationId: LEMNARIA_ORGANIZATION,
        event: "staff-preset-from-kitchen",
        outcome: "succeeded",
      },
    ]);
  });

  it("makes the preset of a visitor's sent kitchen with no client, and the audit row names none", async () => {
    const cookie = await administratorCookie();
    const kitchen = plantKitchen({
      design: aDesignWithText(),
      accountId: null,
    });

    const answer = await makeFromKitchen(kitchen.id, { cookie });

    expect(answer.status).toBe(201);
    expect(auditRows()[0]).toMatchObject({
      designId: kitchen.id,
      subjectAccountId: null,
    });
  });
});

describe("the copy it is made from: sent or current", () => {
  const sentHeightMm = KITCHEN_L_DESIGN.room.heightMm + 100;

  function plantSentCopyOf(
    kitchenId: string,
    options: { isRevoked: boolean },
  ): void {
    const clientRequestId = aDesignId();
    staffWorld.reader.plantRequest({
      clientRequestId,
      designId: kitchenId,
      reference: REQUEST_REFERENCE,
      createdAt: SENT_AT,
    });
    staffWorld.reader.plantSentCopy({
      clientRequestId,
      createdAt: SENT_AT,
      isRevoked: options.isRevoked,
      design: {
        ...KITCHEN_L_DESIGN,
        room: { ...KITCHEN_L_DESIGN.room, heightMm: sentHeightMm },
      },
    });
  }

  it.each([
    ["no version", undefined],
    ['version "sent"', { version: "sent" }],
  ])(
    "a kitchen that was never sent, with %s, is made from its current document",
    async (_what, fields) => {
      const cookie = await administratorCookie();
      const kitchen = plantKitchen({ isSent: false, accountId: aDesignId() });

      const answer = await makeFromKitchen(kitchen.id, {
        cookie,
        ...(fields === undefined ? {} : { fields }),
      });

      expect(answer.status).toBe(201);
      expect(onlyPreset().held.heightMm).toBe(kitchen.design?.room.heightMm);
    },
  );

  it("ignores a revoked sent copy and makes the preset from the current document", async () => {
    const cookie = await administratorCookie();
    const kitchen = plantKitchen({ design: KITCHEN_L_DESIGN });
    plantSentCopyOf(kitchen.id, { isRevoked: true });

    await makeFromKitchen(kitchen.id, { cookie });

    expect(onlyPreset().held.heightMm).toBe(KITCHEN_L_DESIGN.room.heightMm);
  });

  it("makes the preset from the sent copy by default, and from the current one only when it is asked for", async () => {
    const cookie = await administratorCookie();
    const kitchen = plantKitchen({ design: KITCHEN_L_DESIGN });
    plantSentCopyOf(kitchen.id, { isRevoked: false });

    await makeFromKitchen(kitchen.id, { cookie });
    await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { version: "current" },
    });

    expect(
      presetWorld.presets.heldPresets().map(({ heightMm }) => heightMm),
    ).toEqual([sentHeightMm, KITCHEN_L_DESIGN.room.heightMm]);
  });

  it("refuses a kitchen neither copy of which this build can read, spending no creation cap", async () => {
    const cookie = await administratorCookie();
    const kitchen = plantKitchen({ design: null });

    const answer = await makeFromKitchen(kitchen.id, { cookie });

    expect(answer.status).toBe(422);
    expect(await jsonOf(answer)).toEqual({ code: "STAFF_KITCHEN_UNREADABLE" });
    expectNothingWasMade();
    expect(limiterLedger.counted).not.toContain(PRESET_CREATION_POLICY.name);
  });

  it("makes a preset from a kitchen the client hid, because staff see a hidden kitchen, and refuses one the client deleted", async () => {
    const cookie = await administratorCookie();
    const hidden = plantKitchen({ isHidden: true });
    const deleted = plantKitchen({ isDeletedByClient: true });

    const fromHidden = await makeFromKitchen(hidden.id, { cookie });
    const fromDeleted = await makeFromKitchen(deleted.id, { cookie });

    expect(fromHidden.status).toBe(201);
    expect(fromDeleted.status).toBe(404);
    expect(storedPresetCount()).toBe(1);
    expect(auditRows()).toHaveLength(1);
  });
});

describe("the active price book decides which tiers survive", () => {
  // Coordinator ruling after the W8a reviews: a material tier that is not held is REFUSED (422
  // PRESET_MATERIAL_NOT_OFFERED), not reset; a hardware tier that is not held still resets, since it moves a price only.
  it("refuses a material tier the book holds but availability has switched off, and stores nothing", async () => {
    const world = currentPriceDashboardWorld();
    (
      world.stores.availability as FakeCatalogueAvailabilityStore
    ).appendInactive(tierRef("material", OTHER_HELD_MATERIAL_TIER_ID));
    const cookie = await administratorCookie();
    const switchedOff: Design = {
      ...KITCHEN_L_DESIGN,
      settings: {
        cabinetDepthMm: 600,
        materialTierId: OTHER_HELD_MATERIAL_TIER_ID,
        hardwareTierId: HELD_HARDWARE_TIER_ID,
      },
    };
    const kitchen = plantKitchen({ design: switchedOff });

    const answer = await makeFromKitchen(kitchen.id, { cookie });

    expect(answer.status).toBe(422);
    expect(await jsonOf(answer)).toMatchObject({
      code: "PRESET_MATERIAL_NOT_OFFERED",
    });
    expectNothingWasMade();
    expect(limiterLedger.counted).not.toContain(PRESET_CREATION_POLICY.name);
  });

  it("drops a hardware tier switched off, and refuses a tier id of the other group placed in the material field", async () => {
    const world = currentPriceDashboardWorld();
    (
      world.stores.availability as FakeCatalogueAvailabilityStore
    ).appendInactive(tierRef("hardware", HELD_HARDWARE_TIER_ID));
    const cookie = await administratorCookie();
    const otherGroup = plantKitchen({
      design: {
        ...KITCHEN_L_DESIGN,
        settings: {
          cabinetDepthMm: 600,
          materialTierId: HELD_HARDWARE_TIER_ID,
          hardwareTierId: HELD_HARDWARE_TIER_ID,
        },
      },
    });
    const hardwareOnly = plantKitchen({
      design: {
        ...KITCHEN_L_DESIGN,
        settings: {
          cabinetDepthMm: 600,
          materialTierId: HELD_MATERIAL_TIER_ID,
          hardwareTierId: HELD_HARDWARE_TIER_ID,
        },
      },
    });

    const refused = await makeFromKitchen(otherGroup.id, { cookie });
    const stored = await makeFromKitchen(hardwareOnly.id, { cookie });

    expect(refused.status).toBe(422);
    expect(stored.status).toBe(201);
    expect(onlyPreset().document.settings).toStrictEqual({
      cabinetDepthMm: 600,
      materialTierId: HELD_MATERIAL_TIER_ID,
    });
  });
});

describe("A8a-3: who may make one, and in what order the gates run", () => {
  it("answers an operator 403 for any id, malformed or unknown, so the id's shape is no oracle for a non-administrator", async () => {
    const { session } = await signedInAs({ role: "operator" });

    const answers = await Promise.all(
      ["not-a-design-id", aDesignId()].map((id) =>
        makeFromKitchen(id, { cookie: session.cookie }),
      ),
    );

    expect(answers.map(({ status }) => status)).toEqual([403, 403]);
    expect(staffWorld.calls).toEqual([]);
    expect(limiterLedger.counted).toEqual([]);
    expectNothingWasMade();
  });

  it.each([
    [
      "a cookie that names no session",
      () => Promise.resolve(cookieOfValue("A".repeat(43))),
    ],
    ["an empty session cookie", () => Promise.resolve(cookieOfValue(""))],
    [
      "a session that was revoked",
      async () => {
        const { account, session } = await signedInAs({
          role: "administrator",
        });
        await currentAccountWorld().sessions.revokeAllForAccount(account.id);
        return session.cookie;
      },
    ],
    [
      "a session of an administrator who is now an operator",
      async () => {
        const { account, session } = await signedInAs({
          role: "administrator",
        });
        currentAccountWorld().accounts.setRoleOf(account.id, "operator");
        return session.cookie;
      },
    ],
  ])(
    "refuses %s, reading, counting and writing nothing",
    async (_what, cookieOf) => {
      const cookie = await cookieOf();
      const { kitchen } = plantCustomerKitchen();

      const answer = await makeFromKitchen(kitchen.id, { cookie });

      expect([401, 403]).toContain(answer.status);
      expect(staffWorld.calls).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
      expectNothingWasMade();
    },
  );

  it("counts a visitor with no session in no bucket", async () => {
    const { kitchen } = plantCustomerKitchen();

    const answer = await makeFromKitchen(kitchen.id);

    expect(answer.status).toBe(401);
    expect(limiterLedger.counted).toEqual([]);
    expect(staffWorld.calls).toEqual([]);
  });

  it.each([
    ["same-site", "same-site", {}],
    ["none", "none", {}],
    ["an empty Sec-Fetch-Site", "", {}],
    [
      "no Sec-Fetch-Site and a foreign Origin",
      null,
      { origin: "https://evil.example" },
    ],
  ])(
    "refuses a cross-site request (%s) before a session is read",
    async (_what, secFetchSite, headers) => {
      const cookie = await administratorCookie();
      const { kitchen } = plantCustomerKitchen();

      const answer = await makeFromKitchen(kitchen.id, {
        cookie,
        secFetchSite,
        headers,
      });

      expect(answer.status).toBe(403);
      expect(staffWorld.calls).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
      expectNothingWasMade();
    },
  );

  it("answers any id that is not a design id as not found, reading nothing and counting no bucket", async () => {
    const cookie = await administratorCookie();
    const wellFormed = aDesignId();
    const nearMisses = [
      wellFormed.toUpperCase(),
      `${wellFormed}0`,
      ` ${wellFormed}`,
      `${wellFormed}\n`,
      wellFormed.slice(1),
      wellFormed.replace(/-/gu, ""),
      "",
      "0",
      "../../etc/passwd",
      "'; drop table presets; --",
    ].filter((id) => !isDesignId(id));
    const generated = fc.sample(
      fc.string({ maxLength: 80 }).filter((id) => !isDesignId(id)),
      { numRuns: 60, seed: 20_261_116 },
    );

    for (const id of [...nearMisses, ...generated]) {
      const answer = await makeFromKitchen(id, { cookie });
      expect(answer.status).toBe(404);
    }

    expect(nearMisses.length).toBeGreaterThan(5);
    expect(staffWorld.calls).toEqual([]);
    expect(limiterLedger.counted).toEqual([]);
    expectNothingWasMade();
  });
});

describe("the body", () => {
  const REFUSED_BODIES: readonly (readonly [string, Send, number])[] = [
    ["not JSON", { rawBody: "{not json" }, 400],
    ["an empty text", { rawBody: "" }, 400],
    ["an array", { rawBody: "[]" }, 400],
    ["null", { rawBody: "null" }, 400],
    ["a string", { rawBody: '"image"' }, 400],
    ["an extra member `designId`", { fields: { designId: aDesignId() } }, 400],
    ["an extra member `presetId`", { fields: { presetId: aDesignId() } }, 400],
    ["an extra member `typedName`", { fields: { typedName: "Name" } }, 400],
    [
      "a `__proto__` member",
      {
        rawBody: `{"__proto__":{"x":1},"image":"AAAA","imageType":"image/png"}`,
      },
      400,
    ],
    ["a `version` that is empty", { fields: { version: "" } }, 400],
    ["a `version` that is a number", { fields: { version: 1 } }, 400],
    ["a `version` in another case", { fields: { version: "Current" } }, 400],
    ["no image", { fields: { image: undefined } }, 400],
    [
      "an image that is not base64",
      { fields: { image: "!!!not base64!!!" } },
      422,
    ],
    [
      "an image type that is not a type",
      { fields: { imageType: "text/html" } },
      422,
    ],
    ["no image type", { fields: { imageType: undefined } }, 422],
    [
      "a body far past its limit",
      { fields: { image: "A".repeat(4_000_000) } },
      413,
    ],
  ];

  it.each(REFUSED_BODIES)(
    "refuses %s with %i... and stores and audits nothing",
    async (_what, send, status) => {
      const cookie = await administratorCookie();
      const { kitchen } = plantCustomerKitchen();

      const answer = await makeFromKitchen(kitchen.id, { ...send, cookie });

      expect(answer.status).toBe(status);
      expectNothingWasMade();
      expect(limiterLedger.counted).not.toContain(PRESET_CREATION_POLICY.name);
    },
  );

  it("reads no kitchen for a body past its limit", async () => {
    const cookie = await administratorCookie();
    const { kitchen } = plantCustomerKitchen();

    await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { image: "A".repeat(4_000_000) },
    });

    expect(staffWorld.calls).not.toContain("reader.readOne");
  });
});

describe("A8a-4: what each save spends, and what fails closed", () => {
  const REFUSALS_BEFORE_THE_INSERT: readonly (readonly [
    string,
    (cookie: string) => Promise<Response>,
    number,
  ])[] = [
    [
      "a kitchen that does not exist",
      (cookie) => makeFromKitchen(aDesignId(), { cookie }),
      404,
    ],
    [
      "a kitchen the client deleted",
      (cookie) =>
        makeFromKitchen(plantKitchen({ isDeletedByClient: true }).id, {
          cookie,
        }),
      404,
    ],
    [
      "a kitchen with no readable copy",
      (cookie) =>
        makeFromKitchen(plantKitchen({ design: null }).id, { cookie }),
      422,
    ],
    [
      "a kitchen with no hob",
      (cookie) =>
        makeFromKitchen(
          plantKitchen({
            design: {
              ...KITCHEN_L_DESIGN,
              placements: KITCHEN_L_DESIGN.placements.filter(
                ({ body }) => !body.buildId.includes("hob"),
              ),
            },
          }).id,
          { cookie },
        ),
      422,
    ],
    [
      "a kitchen with a body the catalogue does not hold",
      (cookie) => {
        const [first, ...rest] = KITCHEN_L_DESIGN.placements;
        if (first === undefined) throw new Error("no body");
        return makeFromKitchen(
          plantKitchen({
            design: {
              ...KITCHEN_L_DESIGN,
              placements: [
                { ...first, body: { ...first.body, buildId: `${SENTINEL}x` } },
                ...rest,
              ],
            },
          }).id,
          { cookie },
        );
      },
      422,
    ],
    [
      "a kitchen at a cabinet depth the product cannot build",
      (cookie) =>
        makeFromKitchen(
          plantKitchen({
            design: { ...KITCHEN_L_DESIGN, settings: { cabinetDepthMm: 123 } },
          }).id,
          { cookie },
        ),
      422,
    ],
    [
      "a thumbnail of the wrong size",
      (cookie) =>
        makeFromKitchen(plantKitchen().id, {
          cookie,
          fields: { image: base64Of(pngOf(10, 10)) },
        }),
      422,
    ],
    [
      "a body that is refused",
      (cookie) =>
        makeFromKitchen(plantKitchen().id, {
          cookie,
          fields: { version: "x" },
        }),
      400,
    ],
  ];

  it.each(REFUSALS_BEFORE_THE_INSERT)(
    "%s spends no creation cap and stores nothing",
    async (_what, send, status) => {
      const cookie = await administratorCookie();

      const answer = await send(cookie);

      expect(answer.status).toBe(status);
      expect(limiterLedger.counted).not.toContain(PRESET_CREATION_POLICY.name);
      expectNothingWasMade();
    },
  );

  it("spends no creation cap when no price book can be read", async () => {
    await freshPriceDashboardWorld({ isPublished: false });
    const cookie = await administratorCookie();
    const kitchen = plantKitchen();

    const answer = await makeFromKitchen(kitchen.id, { cookie });

    expect(answer.status).toBe(503);
    expect(limiterLedger.counted).not.toContain(PRESET_CREATION_POLICY.name);
    expectNothingWasMade();
  });

  it("spends exactly one creation cap and one account hit per stored save, in that order, however often it is asked", async () => {
    const cookie = await administratorCookie();
    const kitchen = plantKitchen();

    await makeFromKitchen(kitchen.id, { cookie });
    await makeFromKitchen(kitchen.id, { cookie });
    await makeFromKitchen(kitchen.id, { cookie });

    expect(storedPresetCount()).toBe(3);
    expect(limiterLedger.counted).toEqual(
      Array.from({ length: 3 }).flatMap(() => [
        STAFF_PRESET_FROM_KITCHEN_BY_ACCOUNT_POLICY.name,
        PRESET_CREATION_POLICY.name,
      ]),
    );
  });

  it("fails closed when the account's own bucket cannot be counted: 503, no kitchen read, nothing stored or audited", async () => {
    const cookie = await administratorCookie();
    const kitchen = plantKitchen();
    limiterLedger.unavailable.add(
      STAFF_PRESET_FROM_KITCHEN_BY_ACCOUNT_POLICY.name,
    );

    const answer = await makeFromKitchen(kitchen.id, { cookie });

    expect(answer.status).toBe(503);
    expect(staffWorld.calls).not.toContain("reader.readOne");
    expect(limiterLedger.counted).not.toContain(PRESET_CREATION_POLICY.name);
    expectNothingWasMade();
    expect(await answer.clone().text()).not.toContain(DRIVER_FAILURE_MARKER);
  });

  it("fails closed when the creation cap cannot be counted: 503, nothing stored or audited", async () => {
    const cookie = await administratorCookie();
    const kitchen = plantKitchen();
    limiterLedger.unavailable.add(PRESET_CREATION_POLICY.name);

    const answer = await makeFromKitchen(kitchen.id, { cookie });

    expect(answer.status).toBe(503);
    expectNothingWasMade();
    expect(await answer.clone().text()).not.toContain(DRIVER_FAILURE_MARKER);
  });

  it("refuses with 429 when the creation cap is spent, after the account's bucket, and stores and audits nothing", async () => {
    const cookie = await administratorCookie();
    const kitchen = plantKitchen();
    limiterLedger.refusing.set(PRESET_CREATION_POLICY.name, 1);

    const answer = await makeFromKitchen(kitchen.id, { cookie });

    expect(answer.status).toBe(429);
    expectNothingWasMade();
  });

  it("answers 503 and claims nothing when the audit row cannot be committed: no preset id in the answer, no `succeeded` line", async () => {
    const cookie = await administratorCookie();
    const { kitchen } = plantCustomerKitchen();
    staffWorld.auditBehaviour = "reject";

    const answer = await makeFromKitchen(kitchen.id, {
      cookie,
      fields: { version: "current" },
    });

    expect(answer.status).toBe(503);
    const text = await answer.clone().text();
    for (const { id } of presetWorld.presets.heldPresets()) {
      expect(text).not.toContain(id);
    }
    expect(text).not.toContain(DRIVER_FAILURE_MARKER);
    expect(auditRows()).toEqual([]);
    expect(consoleLines.accountLines()).not.toContainEqual({
      organizationId: LEMNARIA_ORGANIZATION,
      event: "staff-preset-from-kitchen",
      outcome: "succeeded",
    });
  });

  // ADR 0173 P-L3-3: "every staff write commits its audit row in the same transaction". The preset is inserted first
  // and the row second, so an audit that cannot be written leaves a published preset made from a customer's kitchen
  // with no audit row, on every Step 1. These stay red until the two are one write or the insert is undone.
  it.each([
    ["is rejected", "reject"],
    ["loses its session", "lose-session"],
  ] as const)(
    "P-L3-3: a save whose audit row %s leaves no preset behind",
    async (_what, behaviour) => {
      const { account, session } = await signedInAs({ role: "administrator" });
      const kitchen = plantKitchen();
      staffWorld.auditBehaviour = behaviour;
      staffWorld.signedOutAccountId = account.id;

      const answer = await makeFromKitchen(kitchen.id, {
        cookie: session.cookie,
      });

      expect(answer.status).toBe(503);
      expect(auditRows()).toEqual([]);
      expect(storedPresetCount()).toBe(0);
    },
  );

  it("P-L3-3: a retry after an audit failure makes one preset with one audit row, not two presets", async () => {
    const cookie = await administratorCookie();
    const kitchen = plantKitchen();
    staffWorld.auditBehaviour = "reject";
    const failed = await makeFromKitchen(kitchen.id, { cookie });
    staffWorld.auditBehaviour = "commit";

    const retried = await makeFromKitchen(kitchen.id, { cookie });

    expect(failed.status).toBe(503);
    expect(retried.status).toBe(201);
    expect(auditRows()).toHaveLength(1);
    expect(storedPresetCount()).toBe(1);
  });

  it("answers 503 when the audit's session was lost between the read and the row", async () => {
    const { account, session } = await signedInAs({ role: "administrator" });
    const kitchen = plantKitchen();
    staffWorld.auditBehaviour = "lose-session";
    staffWorld.signedOutAccountId = account.id;

    const answer = await makeFromKitchen(kitchen.id, {
      cookie: session.cookie,
    });

    expect(answer.status).toBe(503);
    expect(auditRows()).toEqual([]);
    expect(consoleLines.accountLines()).not.toContainEqual({
      organizationId: LEMNARIA_ORGANIZATION,
      event: "staff-preset-from-kitchen",
      outcome: "succeeded",
    });
  });

  it("answers 409 when the library is full, writes no audit row, and logs it as a refusal", async () => {
    const cookie = await administratorCookie();
    const kitchen = plantKitchen();
    vi.spyOn(presetWorld.presets, "record").mockRejectedValue(
      new PresetLibraryFullError(),
    );

    const answer = await makeFromKitchen(kitchen.id, { cookie });

    expect(answer.status).toBe(409);
    expect(auditRows()).toEqual([]);
    expect(consoleLines.accountLines()).toContainEqual({
      organizationId: LEMNARIA_ORGANIZATION,
      event: "staff-preset-from-kitchen",
      outcome: "refused",
    });
  });

  it("answers 503, with no driver text, when the preset store fails for any other reason", async () => {
    const cookie = await administratorCookie();
    const kitchen = plantKitchen();
    vi.spyOn(presetWorld.presets, "record").mockRejectedValue(
      new Error(DRIVER_FAILURE_MARKER),
    );

    const answer = await makeFromKitchen(kitchen.id, { cookie });

    expect(answer.status).toBe(503);
    expect(await answer.clone().text()).not.toContain(DRIVER_FAILURE_MARKER);
    expect(consoleLines.everything()).not.toContain(KITCHEN_NAME);
    expect(auditRows()).toEqual([]);
  });
});
