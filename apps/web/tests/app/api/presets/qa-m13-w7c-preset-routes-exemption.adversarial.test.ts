import { fc } from "@fast-check/vitest";
import {
  PRESET_THUMBNAIL_HEIGHT_PX,
  PRESET_THUMBNAIL_WIDTH_PX,
  isDesignId,
} from "@lemnaria/configurator-domain";
import { MAX_PRESET_THUMBNAIL_BYTES } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as savePreset } from "@/app/api/designs/[id]/preset/route";
import { GET as readImage } from "@/app/api/presets/[id]/image/route";
import { GET as readListing } from "@/app/api/presets/route";
import {
  PRESET_CREATION_POLICY,
  PRESET_READ_POLICY,
  SAVE_BY_BLOCK_POLICY,
  SAVE_BY_CREDENTIAL_POLICY,
} from "@/lib/server/rate-limit/limit-policy";

import { limiterLedger, wireOf } from "../../../support/account-world";
import {
  A_MINTED_ID,
  exemptionLookups,
} from "../../../support/design-routes-world";
import { base64Of, pngOf } from "../../../support/png-fixture";
import {
  endPresetWorld,
  failTheExemptionLookup,
  forgetWhatWasDone,
  imageParams,
  imageRequest,
  listRequest,
  presetWorld,
  saveParams,
  saveRequest,
  seedPublishedPreset,
  sendFrozen,
  sessionCookieOfRole,
  startPresetWorld,
  storedPresetCount,
  type ReadSent,
  type SaveSent,
} from "../../../support/preset-exemption-world";

/**
 * The preset routes under the customer limits (ADR 0187): staff are judged on the public reads exactly as a client is,
 * and an exempt administrator keeps every refusal of the save but the save buckets. The world tests beside this file
 * hold the baselines; this file holds the attacks they do not make.
 */
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/preset-exemption-world").then((world) =>
    world.presetRepositoriesModule(),
  ),
);
vi.mock("@/lib/server/preset/preset-repository-instance", () =>
  import("../../../support/preset-exemption-world").then((world) =>
    world.presetRepositoryInstanceModule(),
  ),
);

const PRESET_READ = PRESET_READ_POLICY.name;
const SAVE_BY_BLOCK = SAVE_BY_BLOCK_POLICY.name;
const SAVE_BY_CREDENTIAL = SAVE_BY_CREDENTIAL_POLICY.name;
const PRESET_CREATION = PRESET_CREATION_POLICY.name;

const NO_ONE = undefined;

beforeEach(startPresetWorld);

afterEach(endPresetWorld);

// ---------------------------------------------------------------------------------------------------------------------
// Requests

function getListing(sent: ReadSent, query?: string): Promise<Response> {
  return readListing(listRequest(sent, query));
}

function getImage(sent: ReadSent, id: string): Promise<Response> {
  return readImage(imageRequest(sent, id), imageParams(id));
}

function save(sent: SaveSent): Promise<Response> {
  return savePreset(saveRequest(sent), saveParams());
}

type Role = "operator" | "administrator" | "client";

async function cookiesOfEveryRole(): Promise<Record<Role, string>> {
  return {
    operator: await sessionCookieOfRole("operator"),
    administrator: await sessionCookieOfRole("administrator"),
    client: await sessionCookieOfRole("client"),
  };
}

const STAFF_ROLES = ["operator", "administrator"] as const;

function refuseEveryRead(): void {
  limiterLedger.refusing.set(PRESET_READ, 1);
}

// ---------------------------------------------------------------------------------------------------------------------
// A hidden preset is served to no one

describe("a hidden preset is never served, whoever asks", () => {
  const DOES_NOT_EXIST = A_MINTED_ID;

  async function hiddenPresetId(): Promise<string> {
    const id = await seedPublishedPreset();
    presetWorld.presets.hide(id);
    return id;
  }

  it.each(["operator", "administrator", "client", "visitor"] as const)(
    "a %s is told what an id that never existed is told, byte for byte",
    async (who) => {
      const id = await hiddenPresetId();
      const cookie =
        who === "visitor" ? NO_ONE : await sessionCookieOfRole(who);
      const neverExisted = await wireOf(await getImage({}, DOES_NOT_EXIST));

      const answer = await getImage({ cookie }, id);

      expect(answer.status).toBe(404);
      expect(answer.headers.get("cache-control")).toBe("no-store");
      expect(await wireOf(answer)).toBe(neverExisted);
    },
  );

  it("the image of a preset hidden after it was published is served to nobody the moment it is hidden", async () => {
    const id = await seedPublishedPreset();
    const cookie = await sessionCookieOfRole("administrator");
    expect((await getImage({ cookie }, id)).status).toBe(200);

    presetWorld.presets.hide(id);

    expect((await getImage({ cookie }, id)).status).toBe(404);
    expect((await getImage({}, id)).status).toBe(404);
  });

  it("the listing staff read omits the hidden preset and is the listing a client reads", async () => {
    const shown = await seedPublishedPreset();
    const hidden = await hiddenPresetId();
    const cookies = await cookiesOfEveryRole();
    const staff = await getListing({ cookie: cookies.administrator });
    const client = await getListing({ cookie: cookies.client });

    const staffBody = await staff.clone().text();
    expect(staffBody).toContain(shown);
    expect(staffBody).not.toContain(hidden);
    expect(await wireOf(staff)).toBe(await wireOf(client));
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Staff are judged on the public reads as a client is, on every outcome and not only the 200

describe("staff are answered, byte for byte, as a client is on every outcome the public routes have, and are counted as one is", () => {
  interface Outcome {
    readonly label: string;
    readonly status: number;
    readonly prepare?: () => Promise<void> | void;
    readonly send: (sent: ReadSent) => Promise<Response>;
  }

  let storedPresetId = "";

  const OUTCOMES: readonly Outcome[] = [
    {
      label: "the image of a stored preset",
      status: 200,
      prepare: async () => {
        storedPresetId = await seedPublishedPreset();
      },
      send: (sent) => getImage(sent, storedPresetId),
    },
    {
      label: "the image of an id nothing is stored under",
      status: 404,
      send: (sent) => getImage(sent, A_MINTED_ID),
    },
    {
      label: "the image when the store throws",
      status: 404,
      prepare: async () => {
        await seedPublishedPreset();
        vi.spyOn(presetWorld.presets, "loadPublishedImage").mockRejectedValue(
          new Error("the store is down"),
        );
      },
      send: (sent) => getImage(sent, A_MINTED_ID),
    },
    {
      label: "the listing of a room with no preset",
      status: 200,
      send: (sent) => getListing(sent),
    },
    {
      label: "the listing of a room with a preset",
      status: 200,
      prepare: async () => {
        await seedPublishedPreset();
      },
      send: (sent) => getListing(sent),
    },
    {
      label: "the listing when the store throws",
      status: 503,
      prepare: () => {
        vi.spyOn(presetWorld.presets, "listPublishedNear").mockRejectedValue(
          new Error("the store is down"),
        );
      },
      send: (sent) => getListing(sent),
    },
    {
      label: "the listing of a query that names no room",
      status: 400,
      send: (sent) => getListing(sent, ""),
    },
    {
      label: "the listing of a query with an unknown shape",
      status: 400,
      send: (sent) => getListing(sent, "shape=zigzag&a=3000"),
    },
  ];

  describe.each(OUTCOMES)("$label", (outcome) => {
    it.each(STAFF_ROLES)(
      "the %s is answered as a client and as a visitor are, sets no cookie, and is counted in the reads bucket",
      async (role) => {
        await outcome.prepare?.();
        const cookies = await cookiesOfEveryRole();
        const client = await sendFrozen(() =>
          outcome.send({ cookie: cookies.client }),
        );
        const visitor = await sendFrozen(() =>
          outcome.send({ cookie: NO_ONE }),
        );
        forgetWhatWasDone();

        const staff = await sendFrozen(() =>
          outcome.send({ cookie: cookies[role] }),
        );

        expect(client.status).toBe(outcome.status);
        expect(staff.status).toBe(outcome.status);
        expect(await wireOf(staff)).toBe(await wireOf(client));
        expect(await wireOf(staff)).toBe(await wireOf(visitor));
        expect(staff.headers.getSetCookie()).toEqual([]);
        expect(limiterLedger.counted).toEqual([PRESET_READ]);
      },
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The limit refuses staff as it refuses anyone

describe("when the reads limit refuses, it refuses staff with the visitor's answer, on both routes", () => {
  it.each(STAFF_ROLES)(
    "the %s is refused 429, byte for byte as a visitor is, and counted",
    async (role) => {
      const cookie = await sessionCookieOfRole(role);
      refuseEveryRead();
      const visitorListing = await sendFrozen(() => getListing({}));
      const visitorImage = await sendFrozen(() => getImage({}, A_MINTED_ID));
      forgetWhatWasDone();

      const listing = await sendFrozen(() => getListing({ cookie }));
      const image = await sendFrozen(() => getImage({ cookie }, A_MINTED_ID));

      expect(listing.status).toBe(429);
      expect(image.status).toBe(429);
      expect(await wireOf(listing)).toBe(await wireOf(visitorListing));
      expect(await wireOf(image)).toBe(await wireOf(visitorImage));
      expect(limiterLedger.counted).toEqual([PRESET_READ, PRESET_READ]);
    },
  );

  it("a staff request that carries forged exemption headers is refused no differently", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    refuseEveryRead();
    const visitor = await sendFrozen(() => getListing({}));

    const answer = await sendFrozen(() =>
      getListing({
        cookie,
        headers: { "x-rate-limit-exempt": "true", "x-role": "administrator" },
      }),
    );

    expect(answer.status).toBe(429);
    expect(await wireOf(answer)).toBe(await wireOf(visitor));
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The id's shape comes before the limiter

describe("GET a preset's image: an id that is not a design id's shape is the 404 before any limiter", () => {
  const ANY_ID = fc.oneof(
    fc.string({ maxLength: 48 }),
    fc.constantFrom(
      "",
      " ",
      "not-a-design-id",
      "../etc/passwd",
      "a".repeat(20),
      "a".repeat(22),
      "a".repeat(20) + "/",
      "%00",
      "ünï".repeat(7),
      A_MINTED_ID + "\n",
    ),
  );

  it("for every such id and every caller, with the limit refusing everyone: 404 and nothing counted", async () => {
    const cookies = await cookiesOfEveryRole();
    const callers = [
      cookies.operator,
      cookies.administrator,
      cookies.client,
      NO_ONE,
    ];
    refuseEveryRead();
    const reference = await wireOf(await getImage({}, ""));

    await fc.assert(
      fc.asyncProperty(
        ANY_ID.filter((id) => !isDesignId(id)),
        fc.constantFrom(...callers),
        async (id, cookie) => {
          forgetWhatWasDone();

          const answer = await getImage({ cookie }, id);

          expect(answer.status).toBe(404);
          expect(await wireOf(answer)).toBe(reference);
          expect(limiterLedger.counted).toEqual([]);
        },
      ),
      { numRuns: 60 },
    );
  });

  it("for every well-formed id nothing is stored under: the 404 is counted for staff and for a visitor alike", async () => {
    const cookie = await sessionCookieOfRole("operator");
    const wellFormed = fc.stringMatching(/^[A-Za-z0-9_-]{21}$/);

    await fc.assert(
      fc.asyncProperty(wellFormed, async (id) => {
        expect(isDesignId(id)).toBe(true);
        forgetWhatWasDone();
        const staff = await getImage({ cookie }, id);
        const staffCounted = [...limiterLedger.counted];
        forgetWhatWasDone();
        const visitor = await getImage({}, id);

        expect(staff.status).toBe(404);
        expect(staffCounted).toEqual([PRESET_READ]);
        expect(visitor.status).toBe(404);
        expect(limiterLedger.counted).toEqual([PRESET_READ]);
        expect(await wireOf(staff)).toBe(await wireOf(visitor));
      }),
      { numRuns: 40 },
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The real counter, over a long run

describe("staff spend the real reads budget as anyone does", () => {
  it("an administrator is served the figure's worth of requests across both routes, and the next is refused", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    const figure = PRESET_READ_POLICY.figure;
    forgetWhatWasDone();

    for (let request = 0; request < figure; request += 1) {
      const answer =
        request % 2 === 0
          ? await getListing({ cookie })
          : await getImage({ cookie }, A_MINTED_ID);
      expect(answer.status).not.toBe(429);
    }

    expect(limiterLedger.counted).toHaveLength(figure);
    expect((await getListing({ cookie })).status).toBe(429);
    expect((await getListing({})).status).toBe(429);
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// POST /api/designs/{id}/preset: an exempt administrator keeps every other gate, bound and cap

describe("POST a preset: an exempt administrator still meets every refusal the body, the image and the cap make", () => {
  const OVER_THE_BODY_BOUND_CHARACTERS = 707_245;
  const WIDTH_PX = PRESET_THUMBNAIL_WIDTH_PX;
  const HEIGHT_PX = PRESET_THUMBNAIL_HEIGHT_PX;

  function imageOf(
    widthPx: number,
    heightPx: number,
    totalBytes?: number,
  ): { image: string } {
    return { image: base64Of(pngOf(widthPx, heightPx, totalBytes)) };
  }

  interface Refusal {
    readonly label: string;
    readonly sent: Pick<SaveSent, "body" | "fields">;
    readonly status: number;
    readonly code: string;
  }

  const INVALID = "PRESET_REQUEST_INVALID";
  const IMAGE_REFUSED = "PRESET_IMAGE_REFUSED";
  const NAME_REFUSED = "PRESET_NAME_REFUSED";

  const REFUSALS: readonly Refusal[] = [
    {
      label: "a body past the size bound",
      sent: { body: "x".repeat(OVER_THE_BODY_BOUND_CHARACTERS) },
      status: 413,
      code: "",
    },
    {
      label: "a body that is not JSON",
      sent: { body: "{not json" },
      status: 400,
      code: INVALID,
    },
    { label: "an empty body", sent: { body: "" }, status: 400, code: INVALID },
    { label: "a JSON array", sent: { body: "[]" }, status: 400, code: INVALID },
    {
      label: "a JSON null",
      sent: { body: "null" },
      status: 400,
      code: INVALID,
    },
    {
      label: "no revision",
      sent: { fields: { revision: undefined } },
      status: 400,
      code: INVALID,
    },
    {
      label: "a revision that is a number",
      sent: { fields: { revision: 1 } },
      status: 400,
      code: INVALID,
    },
    {
      label: "a revision of no shape",
      sent: { fields: { revision: "abc" } },
      status: 400,
      code: INVALID,
    },
    {
      label: "a revision of 0",
      sent: { fields: { revision: "0" } },
      status: 400,
      code: INVALID,
    },
    {
      label: "an image that is not text",
      sent: { fields: { image: 7 } },
      status: 400,
      code: INVALID,
    },
    {
      label: "a name that is not text",
      sent: { fields: { name: 123 } },
      status: 400,
      code: INVALID,
    },
    {
      label: "a stale revision",
      sent: { fields: { revision: "2" } },
      status: 409,
      code: "PRESET_STALE",
    },
    {
      label: "a name past the rule",
      sent: { fields: { name: "a".repeat(81) } },
      status: 422,
      code: NAME_REFUSED,
    },
    {
      label: "a name past the pre-normalisation bound",
      sent: { fields: { name: "a".repeat(1025) } },
      status: 422,
      code: NAME_REFUSED,
    },
    {
      label: "an image that is not canonical base64",
      sent: { fields: { image: "!!!!" } },
      status: 422,
      code: IMAGE_REFUSED,
    },
    {
      label: "base64 with its padding cut",
      sent: {
        fields: { image: imageOf(WIDTH_PX, HEIGHT_PX, 65).image.slice(0, -1) },
      },
      status: 422,
      code: IMAGE_REFUSED,
    },
    {
      label: "no image bytes",
      sent: { fields: { image: "" } },
      status: 422,
      code: IMAGE_REFUSED,
    },
    {
      label: "an image type outside the list",
      sent: { fields: { imageType: "image/gif" } },
      status: 422,
      code: IMAGE_REFUSED,
    },
    {
      label: "PNG bytes declared as WebP",
      sent: { fields: { imageType: "image/webp" } },
      status: 422,
      code: IMAGE_REFUSED,
    },
    {
      label: "a PNG of another size",
      sent: { fields: imageOf(640, 480) },
      status: 422,
      code: IMAGE_REFUSED,
    },
    {
      label: "a PNG one byte past the image cap",
      sent: {
        fields: imageOf(WIDTH_PX, HEIGHT_PX, MAX_PRESET_THUMBNAIL_BYTES + 1),
      },
      status: 422,
      code: IMAGE_REFUSED,
    },
  ];

  it.each(REFUSALS)(
    "$label is refused by the route as it is for the same administrator when the exemption fails, and costs neither the save buckets nor the day's cap",
    async ({ sent, status, code }) => {
      const cookie = await sessionCookieOfRole("administrator");
      limiterLedger.refusing.set(SAVE_BY_BLOCK, 1);
      limiterLedger.refusing.set(SAVE_BY_CREDENTIAL, 1);
      forgetWhatWasDone();
      const exempt = await sendFrozen(() => save({ ...sent, cookie }));
      const exemptCounted = [...limiterLedger.counted];
      limiterLedger.refusing.clear();
      failTheExemptionLookup();
      forgetWhatWasDone();

      const judged = await sendFrozen(() => save({ ...sent, cookie }));

      expect(exempt.status).toBe(status);
      if (code !== "") {
        expect(((await exempt.clone().json()) as { code: string }).code).toBe(
          code,
        );
      }
      expect(await wireOf(exempt)).toBe(await wireOf(judged));
      expect(exemptCounted).toEqual([]);
      expect(limiterLedger.counted).not.toContain(PRESET_CREATION);
      expect(storedPresetCount()).toBe(0);
    },
  );

  it("a refused body leaves the day's cap whole even when the cap is exhausted: the body's refusal comes first, for the exempt as for anyone", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    limiterLedger.refusing.set(PRESET_CREATION, 1);
    forgetWhatWasDone();

    const answer = await save({ cookie, fields: { name: "a".repeat(81) } });

    expect(answer.status).toBe(422);
    expect(limiterLedger.counted).toEqual([]);
  });

  it("a valid save by an exempt administrator spends the cap once and nothing else", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    forgetWhatWasDone();

    const answer = await save({ cookie });

    expect(answer.status).toBe(201);
    expect(limiterLedger.counted).toEqual([PRESET_CREATION]);
    expect(storedPresetCount()).toBe(1);
  });

  it("the day's cap is one bucket for exempt and judged saves alike: the figure's worth of saves, then the refusal", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    const figure = PRESET_CREATION_POLICY.figure;
    const exemptShare = Math.floor(figure * 0.6);

    await sendFrozen(async () => {
      forgetWhatWasDone();
      for (let saved = 0; saved < exemptShare; saved += 1) {
        expect((await save({ cookie })).status).toBe(201);
      }
      expect(limiterLedger.counted).toEqual(
        Array.from({ length: exemptShare }, () => PRESET_CREATION),
      );
      failTheExemptionLookup();
      for (let saved = exemptShare; saved < figure; saved += 1) {
        expect((await save({ cookie })).status).toBe(201);
      }

      const past = await save({ cookie });

      expect(past.status).toBe(429);
      expect(((await past.json()) as { code: string }).code).toBe(
        "PRESET_LIMIT_REACHED",
      );
      expect(storedPresetCount()).toBe(figure);
    });
  }, 120_000);

  it("a run of exempt saves alone reaches the figure, and the exempt save past it is refused and stores nothing", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    const figure = PRESET_CREATION_POLICY.figure;

    await sendFrozen(async () => {
      for (let saved = 0; saved < figure; saved += 1) {
        expect((await save({ cookie })).status).toBe(201);
      }

      const past = await save({ cookie });

      expect(past.status).toBe(429);
      expect(storedPresetCount()).toBe(figure);
    });
  }, 120_000);

  it("forged headers, query and body members on an administrator whose exemption fails leave the save judged and counted", async () => {
    const cookie = await sessionCookieOfRole("administrator");
    failTheExemptionLookup();
    limiterLedger.refusing.set(SAVE_BY_BLOCK, 1);
    const refused = await wireOf(await sendFrozen(() => save({ cookie })));

    await fc.assert(
      fc.asyncProperty(
        fc.dictionary(
          fc.constantFrom(
            "x-rate-limit-exempt",
            "x-exempt",
            "x-role",
            "x-staff",
          ),
          fc.constantFrom("true", "1", "administrator"),
          { minKeys: 1 },
        ),
        fc.record({
          exempt: fc.constant(true),
          role: fc.constant("administrator"),
          "rate-limit.exempt": fc.constant(true),
        }),
        async (headers, fields) => {
          forgetWhatWasDone();

          const answer = await sendFrozen(() =>
            save({ cookie, headers, fields }),
          );

          expect(answer.status).toBe(429);
          expect(await wireOf(answer)).toBe(refused);
          expect(limiterLedger.counted).toEqual([SAVE_BY_BLOCK]);
          expect(exemptionLookups()).toHaveLength(1);
          expect(storedPresetCount()).toBe(0);
        },
      ),
      { numRuns: 20 },
    );
  });
});
