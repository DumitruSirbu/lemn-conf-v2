import { StaffPresetStoreError } from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  DRIVER_FAILURE_MARKER,
  aDesignId,
  accountRequest,
  captureConsole,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
} from "../../../support/account-world";
import {
  currentStaffPresetWorld,
  freshStaffPresetWorld,
  imageBytesOf,
  plantStaffPreset,
} from "../../../support/staff-preset-world";
import { signedInAs } from "../../../support/staff-world";

// What `listLive` answers: the shared fake's by default, or whatever a test puts here to give the route a row with
// members it must not pass on.
const store = vi.hoisted(() => ({
  listLive: undefined as undefined | (() => Promise<unknown>),
}));

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-preset-store-instance", () => ({
  getStaffPresetStore: () => ({
    listLive: () =>
      store.listLive === undefined
        ? import("../../../support/staff-preset-world").then((world) =>
            world.currentStaffPresetWorld().port.listLive(),
          )
        : store.listLive(),
  }),
}));

const { GET } = await import("@/app/api/staff/presets/route");

// The wire names its members one by one (a stray column, document, image or address reaches no response), keeps the
// store's order with a contiguous `#n`, shows a typed name only as Step 1 would, and writes no audit row (M13 P-6).

const WIRE_MEMBERS = [
  "id",
  "imageUrl",
  "nameFacts",
  "position",
  "shape",
  "status",
  "walls",
] as const;

let cookie = "";

beforeEach(async () => {
  freshAccountWorld();
  freshStaffPresetWorld();
  store.listLive = undefined;
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  cookie = (await signedInAs({ role: "administrator" })).session.cookie;
  limiterLedger.counted.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function list() {
  return GET(accountRequest("/api/staff/presets", { cookie }));
}

async function presetsOf(answer: Response): Promise<Record<string, unknown>[]> {
  return ((await jsonOf(answer)) as { presets: Record<string, unknown>[] })
    .presets;
}

describe("a row that carries more than the wire names", () => {
  it("passes on no member the wire does not name: not a document, an image, a column's type, an address or a date", async () => {
    const id = aDesignId();
    store.listLive = () =>
      Promise.resolve({
        kind: "listed",
        presets: [
          {
            id,
            position: 1,
            status: "hidden",
            shape: "U",
            walls: { aMm: 3000, bMm: 2000, cMm: 2500, dMm: 111 },
            heightMm: 2600,
            typedName: "Named",
            thumbnailType: "image/png",
            thumbnail: imageBytesOf("SECRET-THUMB"),
            designDocument: { secret: "SECRET-DOCUMENT" },
            design_document: "SECRET-DOCUMENT",
            accountEmail: "customer@example.test",
            customerAddress: "Strada Secreta 7",
            createdAt: new Date(0),
            sortPosition: 1,
            deletedAt: null,
            contentRevision: 4,
            finish: {
              kind: "free-colour",
              value: "#102030",
              leak: "SECRET-FINISH-EXTRA",
            },
          },
        ],
      });

    const answer = await list();
    const text = await answer.clone().text();
    const [preset] = await presetsOf(answer);

    expect(answer.status).toBe(200);
    expect(Object.keys(preset ?? {}).sort()).toEqual(
      [...WIRE_MEMBERS, "typedName"].sort(),
    );
    expect(preset?.walls).toEqual({ aMm: 3000, bMm: 2000, cMm: 2500 });
    expect(preset?.nameFacts).toEqual({
      shape: "U",
      wallsMm: [3000, 2000, 2500],
      finish: { kind: "free-colour", value: "#102030" },
    });
    expect(text).not.toMatch(/SECRET|customer@|Strada|dMm|image\/png/);
  });

  it("carries the facts of the generated name, the stored finish included, and no finish for a preset that has none or a malformed one", async () => {
    freshStaffPresetWorld();
    const stored = { kind: "free-colour", value: "#b8c4a1" } as const;
    plantStaffPreset({
      shape: "L",
      walls: { aMm: 2800, bMm: 1900 },
      finish: stored,
    });
    plantStaffPreset({ shape: "linear", walls: { aMm: 2800 } });
    plantStaffPreset({
      shape: "linear",
      walls: { aMm: 2700 },
      finish: { kind: "free-colour", value: "not-a-colour" } as never,
    });

    const answer = await list();
    const presets = await presetsOf(answer);

    expect(presets.map((preset) => preset.nameFacts)).toEqual([
      { shape: "linear", wallsMm: [2700] },
      { shape: "linear", wallsMm: [2800] },
      { shape: "L", wallsMm: [2800, 1900], finish: stored },
    ]);
  });

  it("names the walls the shape has and no wall it has not, never as null", async () => {
    plantStaffPreset({ shape: "linear", walls: { aMm: 2800 } });
    plantStaffPreset({ shape: "L", walls: { aMm: 2800, bMm: 1900 } });
    plantStaffPreset({
      shape: "U",
      walls: { aMm: 2800, bMm: 1900, cMm: 2100 },
    });

    const presets = await presetsOf(await list());

    expect(presets.map(({ shape, walls }) => [shape, walls])).toEqual([
      ["U", { aMm: 2800, bMm: 1900, cMm: 2100 }],
      ["L", { aMm: 2800, bMm: 1900 }],
      ["linear", { aMm: 2800 }],
    ]);
    expect(JSON.stringify(presets)).not.toContain("null");
  });

  it("leaves an unnamed preset with no name member at all", async () => {
    const world = freshStaffPresetWorld();
    const unnamedId = plantStaffPreset().id;

    const [unnamed] = await presetsOf(await list());

    expect(unnamed?.id).toBe(unnamedId);
    expect(Object.hasOwn(unnamed ?? {}, "typedName")).toBe(false);
    expect(world.calls).toEqual(["store.listLive"]);
  });
});

describe("a stored typed name is shown as Step 1 shows it", () => {
  const KEPT = [
    ["a name with accented letters", "Küche è ñ \u201Equoted\u201D"],
    ["markup, which the screen renders as text", "<script>alert(1)</script>"],
    ["a name of the longest length", "x".repeat(80)],
    ["an emoji", "Kitchen \u{1F373}"],
  ] as const;
  const OMITTED = [
    ["a trailing space", "Kitchen "],
    ["a leading space", " Kitchen"],
    ["a right-to-left override", "Kitchen\u202Etxt"],
    ["a zero-width space", "Kit\u200Bchen"],
    ["a line break", "line\nbreak"],
    ["a control character", "Kit\u0007chen"],
    ["a name past the longest length", "x".repeat(81)],
    ["a name not in NFC form", "Cafe\u0301"],
    ["an empty name", ""],
  ] as const;

  it.each(KEPT)("keeps %s to the character", async (_label, typedName) => {
    plantStaffPreset({ typedName });

    const [preset] = await presetsOf(await list());

    expect(preset?.typedName).toBe(typedName);
  });

  it.each(OMITTED)("omits %s, as Step 1 does", async (_label, typedName) => {
    plantStaffPreset({ typedName });

    const [preset] = await presetsOf(await list());

    expect(Object.hasOwn(preset ?? {}, "typedName")).toBe(false);
  });
});

describe("the order and the #n, over generated libraries", () => {
  const library = fc.uniqueArray(
    fc.record({
      id: fc.stringMatching(/^[A-Za-z0-9_-]{21}$/),
      status: fc.constantFrom("published", "hidden"),
      sortPosition: fc.option(fc.integer({ min: 1, max: 400 }), { nil: null }),
      minute: fc.integer({ min: 0, max: 5 }),
    }),
    { minLength: 0, maxLength: 30, selector: ({ id }) => id },
  );

  it("keeps the store's order, numbers it from 1 with no gap, and names each preset's own image address", async () => {
    await fc.assert(
      fc.asyncProperty(library, fc.nat(), async (rows, seed) => {
        const world = freshStaffPresetWorld();
        const positionsSeen = new Set<number>();
        const planted = rows
          .map((row) => {
            const isTaken =
              row.sortPosition !== null && positionsSeen.has(row.sortPosition);
            if (row.sortPosition !== null) positionsSeen.add(row.sortPosition);
            return { ...row, sortPosition: isTaken ? null : row.sortPosition };
          })
          .map((row, index) => ({ row, key: (index * 7919 + seed) % 10007 }))
          .sort((left, right) => left.key - right.key);
        for (const { row } of planted) {
          plantStaffPreset({
            id: row.id,
            status: row.status === "hidden" ? "hidden" : "published",
            sortPosition: row.sortPosition,
            createdAt: new Date(Date.UTC(2026, 0, 1, 0, row.minute)),
          });
        }
        const storeAnswer = await world.fake.listLive();

        const presets = await presetsOf(await list());

        const expectedIds =
          storeAnswer.kind === "listed"
            ? storeAnswer.presets.map(({ id }) => id)
            : [];
        expect(presets.map(({ id }) => id)).toEqual(expectedIds);
        expect(presets.map(({ position }) => position)).toEqual(
          expectedIds.map((_id, index) => index + 1),
        );
        expect(new Set(presets.map(({ id }) => id)).size).toBe(presets.length);
        for (const preset of presets) {
          expect(Object.keys(preset).sort()).toEqual([...WIRE_MEMBERS]);
          expect(preset.imageUrl).toBe(
            `/api/staff/presets/${String(preset.id)}/image`,
          );
        }
        expect(presets.length).toBe(rows.length);
      }),
      { numRuns: 80 },
    );
  });

  it("lists every live preset: published and hidden alike, none dropped for its status", async () => {
    plantStaffPreset({ status: "hidden", sortPosition: 2 });
    plantStaffPreset({ status: "published", sortPosition: 1 });
    plantStaffPreset({ status: "hidden" });

    const presets = await presetsOf(await list());

    expect(presets.map(({ status }) => status)).toEqual([
      "published",
      "hidden",
      "hidden",
    ]);
  });

  it("answers the same list twice for the same library, and a changed library at once (never a kept copy)", async () => {
    plantStaffPreset({ sortPosition: 1 });
    const first = await (await list()).clone().text();
    const second = await (await list()).clone().text();
    plantStaffPreset({ sortPosition: 2 });
    const third = await presetsOf(await list());

    expect(second).toBe(first);
    expect(third).toHaveLength(2);
  });
});

describe("a read writes no audit row (P-6)", () => {
  it("leaves the store's audit rows empty after a list", async () => {
    plantStaffPreset();

    await list();
    await list();

    expect(currentStaffPresetWorld().fake.heldAuditEvents()).toEqual([]);
  });
});

describe("a store that fails, on the list", () => {
  const FAILURES = [
    ["unavailable", 503, "unavailable"],
    ["unexpected-answer", 503, "unavailable"],
    ["database", 503, "unavailable"],
    ["not-recorded", 401, "unauthenticated"],
    ["invalid-request", 400, "invalid-request"],
  ] as const;

  it.each(FAILURES)(
    "answers a %s failure carrying a driver's text as its cause with %i, leaking nothing into body, headers or log",
    async (failure, status, word) => {
      const console_ = captureConsole();
      store.listLive = () =>
        Promise.reject(
          new StaffPresetStoreError("list live presets", failure, {
            cause: new Error(`${DRIVER_FAILURE_MARKER} relation "presets"`),
            ...(failure === "invalid-request"
              ? { refusal: "SESSION_NOT_WELL_FORMED" as const }
              : {}),
          }),
        );

      const answer = await list();

      expect(answer.status).toBe(status);
      expect(await jsonOf(answer)).toEqual({ status: word });
      expect(answer.headers.get("cache-control")).toBe("private, no-store");
      const everythingSeen = `${JSON.stringify([...answer.headers])}${console_.everything()}`;
      expect(everythingSeen).not.toContain(DRIVER_FAILURE_MARKER);
      expect(everythingSeen).not.toContain("relation");
    },
  );

  it.each([
    ["a listing of an unknown kind", { kind: "something-else" }],
    ["a listing with no presets member", { kind: "listed" }],
  ])("answers 503 and no list for %s", async (_label, listing) => {
    store.listLive = () => Promise.resolve(listing);

    const answer = await list();

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual({ status: "unavailable" });
  });
});
