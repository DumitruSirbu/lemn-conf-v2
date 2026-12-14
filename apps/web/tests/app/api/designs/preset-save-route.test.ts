import { createHash } from "node:crypto";

import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import {
  FakePresetRepository,
  MAX_PRESET_THUMBNAIL_BYTES,
  PresetLibraryFullError,
  type LoadOwnedOutcome,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { designNotFoundResponse } from "@/lib/server/design-errors";
import { PRESET_CREATIONS_PER_DAY_FIGURE } from "@/lib/server/rate-limit/limit-policy";

import {
  ACME,
  ACME_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import { serveRequestsFrom } from "../../../support/request-world";
import { requestWorldApi } from "../../../support/request-world-state";
import { base64Of, pngOf } from "../../../support/png-fixture";
import {
  AUTHOR_CREDENTIALS_COOKIE,
  AUTHOR_DESIGN_ID as DESIGN_ID,
  AUTHOR_VISITOR_COOKIE_NAME as VISITOR_COOKIE_NAME,
  AUTHOR_VISITOR_VALUE as VISITOR_VALUE,
  AUTHOR_WRITE_COOKIE_NAME as WRITE_COOKIE_NAME,
  AUTHOR_WRITE_TOKEN as WRITE_TOKEN,
  freshPresetAuthorWorld,
  type PresetAuthorWorld,
  type SeededPresetSession,
} from "../../../support/preset-author-world";

/**
 * M8C wave P3 (plan section 4, exception 2): every refusal of `POST /api/designs/{id}/preset` through the real route,
 * the real limiters (counted in the shared setup's in-memory store) and the persistence package's fake preset
 * repository. Each case leaves one thing away from the one valid request, and the first test is that valid request: it
 * is the control, without which every refusal below could pass for the wrong reason (ADR 0152).
 */

function hashOf(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

const STORED_REVISION = "7";

const WIDTH_PX = 1280;
const HEIGHT_PX = 960;

const presets = vi.hoisted(() => ({ current: undefined as unknown }));
const organizationsAsked = vi.hoisted(() => [] as unknown[]);
const storedDesign = vi.hoisted(() => ({ current: undefined as unknown }));

/** Authorised only when the id and both hashes are the stored design's own, as the repository's SQL decides. */
const authorizedDesigns = {
  loadAuthorized: ({
    id,
    writeTokenHash,
    visitorHash,
  }: {
    id: string;
    writeTokenHash: string;
    visitorHash: string;
  }): Promise<LoadOwnedOutcome> =>
    Promise.resolve(
      id === DESIGN_ID &&
        writeTokenHash === hashOf(WRITE_TOKEN) &&
        visitorHash === hashOf(VISITOR_VALUE)
        ? {
            kind: "found",
            design: storedDesign.current as Design,
            revision: STORED_REVISION,
          }
        : { kind: "none" },
    ),
};

vi.mock("@/lib/server/repository", () => ({
  getAuthorizedDesignRepository: (organization: unknown) => {
    organizationsAsked.push(organization);
    return authorizedDesigns;
  },
}));

vi.mock("@/lib/server/preset/preset-repository-instance", () => ({
  getPresetRepository: () => presets.current,
}));

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/preset-author-world").then((world) =>
    world.presetAuthorSessionStoreModule(),
  ),
);

const { POST: savePreset } = await import(
  "../../../../src/app/api/designs/[id]/preset/route"
);

let fakePresets: FakePresetRepository;
let world: PresetAuthorWorld;
let administrator: SeededPresetSession;

beforeEach(async () => {
  organizationsAsked.length = 0;
  fakePresets = new FakePresetRepository(ACME.id);
  presets.current = fakePresets;
  storedDesign.current = KITCHEN_L_DESIGN;
  world = freshPresetAuthorWorld();
  administrator = await world.signIn({ role: "administrator" });
});

// ---- Images ----

const VALID_PNG = pngOf(WIDTH_PX, HEIGHT_PX);

// ---- The request: one valid one, and the fields a case may change ----

interface SaveRequest {
  readonly id?: string;
  readonly headers?: Record<string, string>;
  readonly body?: string;
  readonly fields?: Record<string, unknown>;
}

const SAME_ORIGIN = "same-origin";

/** Headers of a same-origin request carrying these credential cookies, then the session's. */
function headersCarrying(
  credentials: string,
  session: SeededPresetSession,
): Record<string, string> {
  return {
    "sec-fetch-site": SAME_ORIGIN,
    cookie: `${credentials}; ${session.cookie}`,
  };
}

/** The one valid request's headers: the design's own credentials and the session's. */
function validHeaders(session: SeededPresetSession): Record<string, string> {
  return headersCarrying(AUTHOR_CREDENTIALS_COOKIE, session);
}

function validFields(): Record<string, unknown> {
  return {
    revision: STORED_REVISION,
    name: "Kitchen in L",
    imageType: "image/png",
    image: base64Of(VALID_PNG),
  };
}

function save(request: SaveRequest = {}): Promise<Response> {
  const id = request.id ?? DESIGN_ID;
  return savePreset(
    new NextRequest(`https://example.test/api/designs/${id}/preset`, {
      method: "POST",
      headers: request.headers ?? validHeaders(administrator),
      body:
        request.body ?? JSON.stringify({ ...validFields(), ...request.fields }),
    }),
    { params: Promise.resolve({ id }) },
  );
}

async function codeOf(response: Response): Promise<unknown> {
  return ((await response.json()) as { code?: unknown }).code;
}

describe("POST /api/designs/{id}/preset: the valid request, the control for every refusal below", () => {
  it("stores the stored design with the typed name and the image, and answers 201 with the new id", async () => {
    const response = await save();

    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };
    const [held] = fakePresets.heldPresets();
    expect(fakePresets.heldPresets()).toHaveLength(1);
    expect(held?.id).toBe(id);
    expect(held?.typedName).toBe("Kitchen in L");
    expect(held?.thumbnailType).toBe("image/png");
    expect(held?.walls).toEqual({ aMm: 3560, bMm: 2920 });
    expect(JSON.parse(held?.document ?? "null")).toEqual(KITCHEN_L_DESIGN);
  });

  it("reads the design from the repository of the organization the request was served on, resolving once", async () => {
    serveRequestsFrom(ACME_HOST);
    const resolutions = vi.spyOn(requestWorldApi(), "currentRequestHeaders");

    const response = await save();

    expect(response.status).toBe(201);
    expect(organizationsAsked).toEqual([ACME.id]);
    expect(resolutions).toHaveBeenCalledTimes(1);
  });

  it("ignores a document the body carries: what is kept is the stored design", async () => {
    const forged = { ...KITCHEN_L_DESIGN, placements: [] };

    const response = await save({ fields: { design: forged } });

    expect(response.status).toBe(201);
    const [held] = fakePresets.heldPresets();
    expect(JSON.parse(held?.document ?? "null")).toEqual(KITCHEN_L_DESIGN);
  });

  it("stores the name in NFC and trimmed, and no name at all when it is blank", async () => {
    await save({ fields: { name: "  Café  " } });
    await save({ fields: { name: "   " } });
    await save({ fields: { name: undefined } });

    const names = fakePresets.heldPresets().map((held) => held.typedName);
    expect(names).toEqual(["Café", undefined, undefined]);
  });
});

describe("POST /api/designs/{id}/preset: a holder of the design's credentials who may not author presets answers the design-not-found response and stores nothing", () => {
  function withSession(sessionCookie: string | undefined) {
    return {
      "sec-fetch-site": SAME_ORIGIN,
      cookie:
        sessionCookie === undefined
          ? AUTHOR_CREDENTIALS_COOKIE
          : `${AUTHOR_CREDENTIALS_COOKIE}; ${sessionCookie}`,
    };
  }

  async function expectRefusedAsNotFound(headers: Record<string, string>) {
    const response = await save({ headers });

    const expected = designNotFoundResponse(DESIGN_ID);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe(await expected.text());
    expect([...response.headers]).toEqual([...expected.headers]);
    expect(fakePresets.heldPresets()).toHaveLength(0);
  }

  it.each(["client", "operator"] as const)("a signed-in %s", async (role) => {
    const session = await world.signIn({ role });

    await expectRefusedAsNotFound(withSession(session.cookie));
  });

  it("no session at all", async () => {
    await expectRefusedAsNotFound(withSession(undefined));
  });

  it("an administrator whose session the store cannot be asked about", async () => {
    world.breakSessionLookups();

    await expectRefusedAsNotFound(withSession(administrator.cookie));
  });
});

describe("POST /api/designs/{id}/preset: a request that is not its author's answers the design-not-found response and stores nothing", () => {
  const otherVisitor = `${VISITOR_COOKIE_NAME}=${"b".repeat(43)}`;
  const writeCookie = `${WRITE_COOKIE_NAME}=${WRITE_TOKEN}`;
  const visitorCookie = `${VISITOR_COOKIE_NAME}=${VISITOR_VALUE}`;
  const wrongWriteCookie = `${WRITE_COOKIE_NAME}=not-the-token`;

  type HeadersOf = (session: SeededPresetSession) => Record<string, string>;
  const carrying =
    (credentials: string): HeadersOf =>
    (session) =>
      headersCarrying(credentials, session);

  // Each row holds the administrator's session, so the policy admits it and only the design's own check can refuse.
  it.each<[string, HeadersOf]>([
    [
      "a cross-site request",
      (session) => ({
        ...validHeaders(session),
        "sec-fetch-site": "cross-site",
      }),
    ],
    [
      "a foreign Origin without Sec-Fetch-Site",
      (session) => ({
        cookie: validHeaders(session).cookie ?? "",
        origin: "https://evil.test",
      }),
    ],
    ["no write token", carrying(visitorCookie)],
    ["a wrong write token", carrying(`${wrongWriteCookie}; ${visitorCookie}`)],
    ["no visitor cookie", carrying(writeCookie)],
    [
      "a malformed visitor cookie",
      carrying(`${writeCookie}; ${VISITOR_COOKIE_NAME}=short`),
    ],
    ["another browser's visitor", carrying(`${writeCookie}; ${otherVisitor}`)],
  ])("%s", async (_name, headersOf) => {
    const response = await save({ headers: headersOf(administrator) });

    const expected = designNotFoundResponse(DESIGN_ID);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe(await expected.text());
    expect([...response.headers]).toEqual([...expected.headers]);
    expect(fakePresets.heldPresets()).toHaveLength(0);
  });

  it("a wrong write token beside an image and a name that fail their rules: the same 404, the body's rules never asked", async () => {
    const headers = headersCarrying(
      `${wrongWriteCookie}; ${visitorCookie}`,
      administrator,
    );

    const response = await save({
      headers,
      fields: { image: "!!!!", name: "a".repeat(81) },
    });

    expect(response.status).toBe(404);
    expect(await response.text()).toBe(
      await designNotFoundResponse(DESIGN_ID).text(),
    );
    expect(fakePresets.heldPresets()).toHaveLength(0);
  });

  it("an id that names no design", async () => {
    const id = "no-such-design-00000x";
    const headers = headersCarrying(
      `lemnaria_write_token_${id}=${WRITE_TOKEN}; ${visitorCookie}`,
      administrator,
    );

    const response = await save({ id, headers });

    expect(response.status).toBe(404);
    expect(fakePresets.heldPresets()).toHaveLength(0);
  });
});

describe("POST /api/designs/{id}/preset: a request that is not understood stores nothing", () => {
  it.each([
    ["a body that is not JSON", { body: "{not json" }],
    ["a body that is not an object", { body: "[]" }],
    ["no revision", { fields: { revision: undefined } }],
    ["a revision that is not one", { fields: { revision: "latest" } }],
    ["no image", { fields: { image: undefined } }],
    ["a name that is not text", { fields: { name: 5 } }],
  ])("%s: 400 PRESET_REQUEST_INVALID", async (_name, request) => {
    const response = await save(request);

    expect(response.status).toBe(400);
    expect(await codeOf(response)).toBe("PRESET_REQUEST_INVALID");
    expect(fakePresets.heldPresets()).toHaveLength(0);
  });

  it("a body past the largest image's base64 and its allowance: 413", async () => {
    const response = await save({ body: "x".repeat(800_000) });

    expect(response.status).toBe(413);
    expect(fakePresets.heldPresets()).toHaveLength(0);
  });

  it("a revision other than the stored one: 409 PRESET_STALE", async () => {
    const response = await save({ fields: { revision: "6" } });

    expect(response.status).toBe(409);
    expect(await codeOf(response)).toBe("PRESET_STALE");
    expect(fakePresets.heldPresets()).toHaveLength(0);
  });
});

describe("POST /api/designs/{id}/preset: a kitchen the product would not propose is refused with its reason", () => {
  function storeWithout(isRemoved: (buildId: string) => boolean): void {
    storedDesign.current = {
      ...KITCHEN_L_DESIGN,
      placements: KITCHEN_L_DESIGN.placements.filter(
        (placement) => !isRemoved(placement.body.buildId),
      ),
    };
  }

  it("a finding of either severity: 422 PRESET_HAS_FINDINGS, naming the first", async () => {
    const [first] = KITCHEN_L_DESIGN.placements;
    storedDesign.current = {
      ...KITCHEN_L_DESIGN,
      placements: KITCHEN_L_DESIGN.placements.map((placement) =>
        placement === first ? { ...placement, alongMm: 99_999 } : placement,
      ),
    };

    const response = await save();

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      code: "PRESET_HAS_FINDINGS",
      finding: "PLACEMENT_PAST_WALL_END",
    });
    expect(fakePresets.heldPresets()).toHaveLength(0);
  });

  it("a kitchen with no hob beside an image that fails its check: the kitchen's reason first", async () => {
    storeWithout((buildId) => buildId.includes("hob"));

    const response = await save({ fields: { image: "!!!!" } });

    expect(await codeOf(response)).toBe("PRESET_MINIMUM_NOT_MET");
  });

  it("no hob: 422 PRESET_MINIMUM_NOT_MET, naming what is missing", async () => {
    storeWithout((buildId) => buildId.includes("hob"));

    const response = await save();

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      code: "PRESET_MINIMUM_NOT_MET",
      missing: ["hob"],
    });
    expect(fakePresets.heldPresets()).toHaveLength(0);
  });

  it("no sink and no hob: 422 PRESET_MINIMUM_NOT_MET naming both", async () => {
    storeWithout(
      (buildId) => buildId.includes("hob") || buildId.includes("sink"),
    );

    const response = await save();

    expect(await response.json()).toMatchObject({
      code: "PRESET_MINIMUM_NOT_MET",
      missing: ["sink", "hob"],
    });
    expect(fakePresets.heldPresets()).toHaveLength(0);
  });
});

describe("POST /api/designs/{id}/preset: an image that is not the capture is refused", () => {
  const gif = new Uint8Array(64);
  gif.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0);

  it.each([
    [
      "512 KiB and one byte",
      {
        image: base64Of(
          pngOf(WIDTH_PX, HEIGHT_PX, MAX_PRESET_THUMBNAIL_BYTES + 1),
        ),
      },
    ],
    ["a PNG declared as WebP", { imageType: "image/webp" }],
    ["GIF bytes declared as PNG", { image: base64Of(gif) }],
    ["a type outside the three", { imageType: "image/gif" }],
    ["a header of 0 x 0", { image: base64Of(pngOf(0, 0)) }],
    ["a header of 65535 x 65535", { image: base64Of(pngOf(65_535, 65_535)) }],
    ["another size than the capture's", { image: base64Of(pngOf(640, 480)) }],
    ["no bytes at all", { image: "" }],
    ["text that is not base64", { image: "!!!!" }],
    [
      "base64 that Buffer would read after skipping what it cannot",
      { image: `${base64Of(VALID_PNG)}\n` },
    ],
  ])("%s: 422 PRESET_IMAGE_REFUSED", async (_name, fields) => {
    const response = await save({ fields });

    expect(response.status).toBe(422);
    expect(await codeOf(response)).toBe("PRESET_IMAGE_REFUSED");
    expect(fakePresets.heldPresets()).toHaveLength(0);
  });
});

describe("POST /api/designs/{id}/preset: a name that fails the rule is refused", () => {
  it.each([
    ["81 characters", "a".repeat(81)],
    ["a right-to-left override", "Nume\u202egol"],
    ["a NUL", "Nume\u0000"],
    ["a newline inside", "Nume\nnou"],
    ["a name far past any bound", "a".repeat(5000)],
  ])("%s: 422 PRESET_NAME_REFUSED", async (_label, name) => {
    const response = await save({ fields: { name } });

    expect(response.status).toBe(422);
    expect(await codeOf(response)).toBe("PRESET_NAME_REFUSED");
    expect(fakePresets.heldPresets()).toHaveLength(0);
  });

  it("80 characters is kept", async () => {
    const response = await save({ fields: { name: "a".repeat(80) } });

    expect(response.status).toBe(201);
  });
});

describe("POST /api/designs/{id}/preset: the limits fail closed", () => {
  it(`the ${String(PRESET_CREATIONS_PER_DAY_FIGURE + 1)}st save of a day, over every caller: 429 PRESET_LIMIT_REACHED, and no row beyond the figure`, async () => {
    for (let saved = 0; saved < PRESET_CREATIONS_PER_DAY_FIGURE; saved += 1) {
      expect((await save()).status).toBe(201);
    }

    const response = await save();

    expect(response.status).toBe(429);
    expect(await codeOf(response)).toBe("PRESET_LIMIT_REACHED");
    expect(response.headers.get("retry-after")).toMatch(/^[1-9]\d*$/);
    expect(fakePresets.heldPresets()).toHaveLength(
      PRESET_CREATIONS_PER_DAY_FIGURE,
    );
  });

  it("a refused save spends none of the day's figure", async () => {
    for (
      let refused = 0;
      refused < PRESET_CREATIONS_PER_DAY_FIGURE;
      refused += 1
    ) {
      await save({ fields: { revision: "6" } });
    }

    expect((await save()).status).toBe(201);
  });

  it("a limit that cannot be judged: 503, and no row", async () => {
    vi.stubEnv("DIGEST_SECRET", "");

    try {
      const response = await save();

      expect(response.status).toBe(503);
      expect(fakePresets.heldPresets()).toHaveLength(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("POST /api/designs/{id}/preset: a full library is refused after every gate", () => {
  function makeLibraryFull(): void {
    vi.spyOn(fakePresets, "record").mockRejectedValue(
      new PresetLibraryFullError(),
    );
  }

  it("a valid save into a full library: 409 PRESET_LIBRARY_FULL, and no row", async () => {
    makeLibraryFull();

    const response = await save();

    expect(response.status).toBe(409);
    expect(await codeOf(response)).toBe("PRESET_LIBRARY_FULL");
    expect(fakePresets.heldPresets()).toHaveLength(0);
  });

  it("answers no detail beyond the code and a fixed sentence", async () => {
    makeLibraryFull();

    const body = (await (await save()).json()) as Record<string, unknown>;

    expect(Object.keys(body).sort()).toEqual(["code", "error"]);
  });

  it("a gate that refuses first still answers as before: a stale revision is PRESET_STALE, not a full library", async () => {
    makeLibraryFull();

    const response = await save({ fields: { revision: "6" } });

    expect(response.status).toBe(409);
    expect(await codeOf(response)).toBe("PRESET_STALE");
  });

  it("a caller who may not author presets still reads the design-not-found response", async () => {
    makeLibraryFull();
    const client = await world.signIn({ role: "client" });

    const response = await save({
      headers: headersCarrying(AUTHOR_CREDENTIALS_COOKIE, client),
    });

    expect(response.status).toBe(404);
  });
});

// ---- M13 W6c QA: a library that is really full, not a mocked `record` ----

describe("POST /api/designs/{id}/preset: a really full library (M13 W6c QA)", () => {
  const NAME_NOBODY_MAY_SEE_BACK = "A name nobody may see back";

  /** One real save, then the same row recorded straight into the fake until it refuses: the bound is read off the
   *  fake, and the direct calls spend none of the daily cap. */
  async function fillLibrary(): Promise<{
    readonly firstId: string;
    readonly bound: number;
  }> {
    const record = vi.spyOn(fakePresets, "record");
    const first = await save();
    expect(first.status).toBe(201);
    const recorded = record.mock.calls[0]?.[0];
    record.mockRestore();
    if (recorded === undefined)
      throw new Error("the first save never recorded");
    const firstId = fakePresets.heldPresets()[0]?.id ?? "";
    for (;;) {
      try {
        await fakePresets.record(recorded);
      } catch (error) {
        expect(error).toBeInstanceOf(PresetLibraryFullError);
        return { firstId, bound: fakePresets.heldPresets().length };
      }
    }
  }

  function storeWithoutHob(): void {
    storedDesign.current = {
      ...KITCHEN_L_DESIGN,
      placements: KITCHEN_L_DESIGN.placements.filter(
        (placement) => !placement.body.buildId.includes("hob"),
      ),
    };
  }

  it("answers 409 PRESET_LIBRARY_FULL and writes nothing: the held rows are exactly the bound", async () => {
    const { bound } = await fillLibrary();

    const response = await save({
      fields: { name: NAME_NOBODY_MAY_SEE_BACK },
    });

    expect(response.status).toBe(409);
    expect(await codeOf(response)).toBe("PRESET_LIBRARY_FULL");
    expect(fakePresets.heldPresets()).toHaveLength(bound);
    expect(
      fakePresets
        .heldPresets()
        .some((held) => held.typedName === NAME_NOBODY_MAY_SEE_BACK),
    ).toBe(false);
  });

  it("carries the family's body (code and a fixed sentence), no figure, no echo, no retry-after", async () => {
    await fillLibrary();
    const stale = await save({ fields: { revision: "6" } });
    const staleKeys = Object.keys((await stale.json()) as object).sort();

    const response = await save({ fields: { name: "Echoed?" } });
    const text = await response.text();

    expect(Object.keys(JSON.parse(text) as object).sort()).toEqual(staleKeys);
    expect(text).not.toMatch(/\d/);
    expect(text).not.toContain("Echoed?");
    expect(response.headers.get("retry-after")).toBeNull();
  });

  it("is a refusal, not a defect: nothing is logged as a failure", async () => {
    await fillLibrary();
    const failures = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      await save();

      expect(failures).not.toHaveBeenCalled();
    } finally {
      failures.mockRestore();
    }
  });

  it("a hidden preset still holds its slot: hiding does not make room", async () => {
    const { firstId } = await fillLibrary();
    fakePresets.hide(firstId);

    expect((await save()).status).toBe(409);
  });

  it("a second save after the refusal succeeds once a preset is deleted, and the library is full again after it", async () => {
    const { firstId, bound } = await fillLibrary();
    expect((await save()).status).toBe(409);

    fakePresets.remove(firstId);
    const retried = await save();

    expect(retried.status).toBe(201);
    expect(fakePresets.heldPresets()).toHaveLength(bound);
    expect((await save()).status).toBe(409);
  });

  it("every gate before the insert answers as it does with room, and a full library never shows through", async () => {
    await fillLibrary();
    const notFound = await designNotFoundResponse(DESIGN_ID).text();
    storeWithoutHob();
    const unkeepable = await save();
    storedDesign.current = KITCHEN_L_DESIGN;
    const crossSite = await save({
      headers: {
        ...validHeaders(administrator),
        "sec-fetch-site": "cross-site",
      },
    });
    const wrongToken = await save({
      headers: headersCarrying(
        `${WRITE_COOKIE_NAME}=not-the-token; ${VISITOR_COOKIE_NAME}=${VISITOR_VALUE}`,
        administrator,
      ),
    });

    expect(unkeepable.status).toBe(422);
    expect(await codeOf(unkeepable)).toBe("PRESET_MINIMUM_NOT_MET");
    expect(crossSite.status).toBe(404);
    expect(await crossSite.text()).toBe(notFound);
    expect(wrongToken.status).toBe(404);
    expect(await wrongToken.text()).toBe(notFound);
    expect((await save({ body: "{not json" })).status).toBe(400);
    expect(await codeOf(await save({ fields: { image: "!!!!" } }))).toBe(
      "PRESET_IMAGE_REFUSED",
    );
    expect(await codeOf(await save({ fields: { name: "a".repeat(81) } }))).toBe(
      "PRESET_NAME_REFUSED",
    );
    expect(await codeOf(await save({ fields: { revision: "6" } }))).toBe(
      "PRESET_STALE",
    );
  });

  it("the creation cap's 429 comes before a full library's 409, and each refused save spends one token", async () => {
    await fillLibrary();
    // The fill's one real save spent a token; the rest of the figure is spent by saves the library refuses.
    for (let spent = 1; spent < PRESET_CREATIONS_PER_DAY_FIGURE; spent += 1) {
      expect((await save()).status).toBe(409);
    }

    const capped = await save();

    expect(capped.status).toBe(429);
    expect(await codeOf(capped)).toBe("PRESET_LIMIT_REACHED");
  });
});
