import {
  KITCHEN_L_DESIGN,
  MAX_PRESET_THUMBNAIL_BYTES,
  presetRoomOf,
  type Design,
  type DesignRoom,
} from "@lemnaria/configurator-domain";
import {
  FakePresetRepository,
  StaffPresetStoreError,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { designNotFoundResponse } from "@/lib/server/design-errors";
import { judgeUpdateTarget } from "@/lib/server/preset/preset-update-target";
import { STAFF_PRESET_UPDATE_BY_ACCOUNT_POLICY } from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  DRIVER_FAILURE_MARKER,
  accountRequest,
  captureConsole,
  currentAccountWorld,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
  wireOf,
} from "../../../support/account-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  EDITED_DESIGN,
  PRESET_DESIGN,
  STORED_REVISION,
  VISITOR_COOKIE,
  VISITOR_VALUE,
  WRITE_TOKEN,
  cookieOf,
  freshDesignTable,
  plantDesign,
  plantPresetOf,
  plantWorkingCopyOf,
  storedDesignOf,
  updateRequestFor,
  validUpdateBody,
} from "../../../support/preset-update-world";
import {
  freshStaffPresetWorld,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
import { signedInAs } from "../../../support/staff-world";
import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-preset-store-instance", () =>
  import("../../../support/staff-preset-world").then((world) =>
    world.staffPresetStoreModule(),
  ),
);

const createdPresets = vi.hoisted(() => ({ current: undefined as unknown }));

vi.mock("@/lib/server/repository", () =>
  import("../../../support/preset-update-world").then((world) =>
    world.presetUpdateRepositoryModule(),
  ),
);
vi.mock("@/lib/server/preset/preset-repository-instance", () => ({
  getPresetRepository: () => createdPresets.current,
}));

const { PUT, POST } = await import("@/app/api/designs/[id]/preset/route");
const { GET } = await import("@/app/api/designs/[id]/route");

// The adversarial half of `PUT /api/designs/{id}/preset`: what a caller who has not passed the gate learns, what the body
// cannot steer, and the edges of the revision, the room and the bucket. The happy paths and the one-refusal-per-gate
// cases are in `preset-update-route.test.ts` and `preset-update-gates.test.ts`.

const POLICY_NAME = STAFF_PRESET_UPDATE_BY_ACCOUNT_POLICY.name;
const PRESET_CONTENT_REVISION = 5;
const MILLISECONDS_PER_SECOND = 1000;
/** The figure the plan fixes (M13 P-16), written out so a change to the constant cannot move this test with it. */
const UPDATES_PER_HOUR_FIGURE = 120;
const BODY_LIMIT_BYTES =
  Math.ceil(MAX_PRESET_THUMBNAIL_BYTES / 3) * 4 + 8 * 1024;

/** Padded with spaces: the support's address scan is quadratic over a long unbroken run of characters. */
function anOversizedBody(): string {
  return JSON.stringify({ pad: "x ".repeat(BODY_LIMIT_BYTES) });
}

let presetWorld: StaffPresetWorld;
let console_: ReturnType<typeof captureConsole>;
let signedInCount = 0;

beforeEach(() => {
  freshAccountWorld();
  presetWorld = freshStaffPresetWorld();
  freshDesignTable();
  createdPresets.current = new FakePresetRepository(LEMNARIA_ORGANIZATION_ID);
  console_ = captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Session = Awaited<ReturnType<typeof signedInAs>>["session"];
type Role = "client" | "operator" | "administrator";

async function signedIn(role: Role, isVerified = true): Promise<Session> {
  signedInCount += 1;
  const email = `${role}-${String(signedInCount)}@example.test`;
  return (
    await signedInAs(isVerified ? { role } : { role, isVerified: false }, email)
  ).session;
}

function put(id: string, init: Parameters<typeof updateRequestFor>[1]) {
  return PUT(updateRequestFor(id, init), { params: Promise.resolve({ id }) });
}

function presetRow(presetId: string) {
  const row = presetWorld.fake.heldPresets().find(({ id }) => id === presetId);
  if (row === undefined) throw new Error("the preset is not held");
  return row;
}

function everyPresetIsUntouched(): boolean {
  return (
    presetWorld.fake.heldAuditEvents().length === 0 &&
    presetWorld.fake.heldPresets().every(({ contentRevision }) => {
      return contentRevision === 1;
    })
  );
}

/** A preset at content revision 5 and a working copy of it, edited by a fresh administrator. */
async function boundPairAtRevisionFive() {
  const administrator = await signedIn("administrator");
  const preset = plantPresetOf(PRESET_DESIGN, {
    contentRevision: PRESET_CONTENT_REVISION,
  });
  const copy = await plantWorkingCopyOf(preset.id, administrator);
  return { administrator, preset, copy, cookie: cookieOf(copy, administrator) };
}

/** The valid update body, as text, with `expectedContentRevision` written as this raw JSON token. */
function bodyWithRawRevision(rawToken: string): string {
  const withoutIt = JSON.stringify(
    validUpdateBody({ expectedContentRevision: undefined }),
  );
  return withoutIt.replace(/^\{/, `{"expectedContentRevision":${rawToken},`);
}

function aNotFoundWire(id: string): Promise<string> {
  return wireOf(designNotFoundResponse(id));
}

describe("a caller who has not passed the gate is told nothing, and its body is never read", () => {
  const HOSTILE_BODIES: readonly (readonly [string, () => string])[] = [
    ["malformed JSON", () => "{not json"],
    ["a JSON array", () => "[]"],
    ["a body past the size limit", () => anOversizedBody()],
  ];

  async function aWorldOfRefusableCallers() {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(preset.id, administrator);
    const unbound = plantDesign(EDITED_DESIGN);
    const doomed = plantPresetOf();
    const orphan = await plantWorkingCopyOf(doomed.id, administrator);
    presetWorld.fake.unplant(doomed.id);
    const other = plantDesign(EDITED_DESIGN);
    const credentials = copy.credentialsCookie;
    const session = administrator.cookie;
    return {
      administrator,
      preset,
      copy,
      cases: [
        [
          "a cross-site request",
          copy.id,
          `${credentials}; ${session}`,
          "cross-site",
        ],
        ["no write token", copy.id, `${VISITOR_COOKIE}; ${session}`],
        ["no visitor cookie", copy.id, `${copy.writeTokenCookie}; ${session}`],
        [
          "a visitor cookie holding another value",
          copy.id,
          `${copy.writeTokenCookie}; __Host-lemnaria_visitor=${"w".repeat(43)}; ${session}`,
        ],
        [
          "a forged write token",
          copy.id,
          `${copy.writeTokenCookie}-forged; ${VISITOR_COOKIE}; ${session}`,
        ],
        [
          "another design's write token under this design's cookie name",
          copy.id,
          `lemnaria_write_token_${copy.id}=${WRITE_TOKEN}-${other.id}; ${VISITOR_COOKIE}; ${session}`,
        ],
        ["no session", copy.id, credentials],
        [
          "a client session",
          copy.id,
          `${credentials}; ${(await signedIn("client")).cookie}`,
        ],
        [
          "an operator session",
          copy.id,
          `${credentials}; ${(await signedIn("operator")).cookie}`,
        ],
        [
          "an administrator whose address is not confirmed",
          copy.id,
          `${credentials}; ${(await signedIn("administrator", false)).cookie}`,
        ],
        [
          "an administrator's design that no binding names",
          unbound.id,
          `${unbound.credentialsCookie}; ${session}`,
        ],
        [
          "an administrator's design bound to a deleted preset",
          orphan.id,
          `${orphan.credentialsCookie}; ${session}`,
        ],
      ] as const satisfies readonly (readonly [
        string,
        string,
        string,
        string?,
      ])[],
    };
  }

  it.each(HOSTILE_BODIES)(
    "answers every pre-gate refusal as a design that does not exist, byte for byte, whatever the body is: %s",
    async (_bodyName, bodyOf) => {
      const world = await aWorldOfRefusableCallers();
      const text = bodyOf();

      for (const [, id, cookie, secFetchSite] of world.cases) {
        const answer = await put(id, {
          cookie,
          json: text,
          ...(secFetchSite === undefined ? {} : { secFetchSite }),
        });

        expect(await wireOf(answer)).toBe(await aNotFoundWire(id));
      }
      expect(presetWorld.calls).not.toContain("store.replaceContent");
      expect(everyPresetIsUntouched()).toBe(true);
    },
  );

  it("keeps the credentials, the session and the targets out of every log line a refusal writes", async () => {
    const world = await aWorldOfRefusableCallers();

    for (const [, id, cookie, secFetchSite] of world.cases) {
      await put(id, {
        cookie,
        ...(secFetchSite === undefined ? {} : { secFetchSite }),
      });
    }

    const logged = console_.everything();
    expect(logged).not.toContain(WRITE_TOKEN);
    expect(logged).not.toContain(VISITOR_VALUE);
    expect(logged).not.toContain(world.administrator.value);
    expect(logged).not.toContain(world.preset.id);
    expect(logged).not.toContain(world.copy.id);
  });

  it("is, for the caller who passed the gate, the same body told apart: 400 for the unreadable ones and 413 past the limit", async () => {
    const { copy, cookie } = await boundPairAtRevisionFive();

    const answers = await Promise.all(
      HOSTILE_BODIES.map(([, bodyOf]) =>
        put(copy.id, { cookie, json: bodyOf() }),
      ),
    );

    expect(answers.map(({ status }) => status)).toEqual([400, 400, 413]);
    expect(presetWorld.calls).not.toContain("store.replaceContent");
  });
});

describe("the write proof and the binding belong to the design in the path", () => {
  async function twoWorkingCopiesOfOneAdministrator() {
    const administrator = await signedIn("administrator");
    const presetOfFirst = plantPresetOf(PRESET_DESIGN, { typedName: "P" });
    const presetOfSecond = plantPresetOf(PRESET_DESIGN, { typedName: "Q" });
    const firstDesign: Design = {
      ...EDITED_DESIGN,
      updatedAt: "2026-11-03T00:00:00.000Z",
    };
    const secondDesign: Design = {
      ...EDITED_DESIGN,
      updatedAt: "2026-11-04T00:00:00.000Z",
    };
    const first = await plantWorkingCopyOf(
      presetOfFirst.id,
      administrator,
      firstDesign,
    );
    const second = await plantWorkingCopyOf(
      presetOfSecond.id,
      administrator,
      secondDesign,
    );
    return {
      administrator,
      presetOfFirst,
      presetOfSecond,
      first,
      second,
      firstDesign,
      secondDesign,
    };
  }

  it("writes only the preset bound to the design in the path, whatever the body names", async () => {
    const world = await twoWorkingCopiesOfOneAdministrator();

    const answer = await put(world.second.id, {
      cookie: cookieOf(world.second, world.administrator),
      json: validUpdateBody({ presetId: world.presetOfFirst.id }),
    });

    expect(answer.status).toBe(200);
    expect(presetRow(world.presetOfSecond.id).design).toEqual(
      world.secondDesign,
    );
    expect(presetRow(world.presetOfFirst.id).contentRevision).toBe(1);
    expect(presetRow(world.presetOfFirst.id).design).toEqual(PRESET_DESIGN);
  });

  it("refuses a request whose cookie for one design carries the token of another, though the administrator holds both", async () => {
    const world = await twoWorkingCopiesOfOneAdministrator();
    const swapped = `lemnaria_write_token_${world.second.id}=${WRITE_TOKEN}-${world.first.id}; ${VISITOR_COOKIE}`;

    const answer = await put(world.second.id, {
      cookie: `${swapped}; ${world.administrator.cookie}`,
    });

    expect(await wireOf(answer)).toBe(await aNotFoundWire(world.second.id));
    expect(everyPresetIsUntouched()).toBe(true);
  });

  it("refuses an unbound design even when the body names a preset another of the administrator's designs is bound to", async () => {
    const world = await twoWorkingCopiesOfOneAdministrator();
    const unbound = plantDesign(EDITED_DESIGN);

    const answer = await put(unbound.id, {
      cookie: cookieOf(unbound, world.administrator),
      json: validUpdateBody({
        presetId: world.presetOfFirst.id,
        id: world.first.id,
      }),
    });

    expect(await wireOf(answer)).toBe(await aNotFoundWire(unbound.id));
    expect(everyPresetIsUntouched()).toBe(true);
  });
});

describe("the body names neither the target nor the document", () => {
  it("hands the store the binding's preset, the body's revision, the stored design and the session, and nothing else", async () => {
    const { administrator, preset, copy, cookie } =
      await boundPairAtRevisionFive();
    const before = presetRow(preset.id);
    const replace = vi.spyOn(presetWorld.fake, "replaceContent");

    const answer = await put(copy.id, {
      cookie,
      json: validUpdateBody({
        expectedContentRevision: PRESET_CONTENT_REVISION,
        presetId: "someone-elses-preset",
        design: { ...KITCHEN_L_DESIGN, placements: [] },
        document: { smuggled: true },
        room: { ...KITCHEN_L_DESIGN.room, heightMm: 1 },
        shape: "U",
        walls: { aMm: 1 },
        heightMm: 1,
        typedName: "smuggled name",
        status: "hidden",
        sortPosition: 1,
        position: 1,
        contentRevision: 99,
        thumbnail: "AAAA",
        session: { sessionTokenHash: "0".repeat(64) },
      }),
    });

    expect(answer.status).toBe(200);
    const sent = replace.mock.calls[0]?.[0];
    expect(sent).toBeDefined();
    expect(Object.keys(sent ?? {}).sort()).toEqual(
      [
        "design",
        "expectedRevision",
        "presetId",
        "session",
        "thumbnail",
        "thumbnailType",
        "typedName",
      ].sort(),
    );
    expect(sent?.presetId).toBe(preset.id);
    expect(sent?.expectedRevision).toBe(PRESET_CONTENT_REVISION);
    expect(sent?.design).toEqual(storedDesignOf(copy.id));
    expect(sent?.typedName).toBe("Updated kitchen");
    expect(sent?.session.sessionTokenHash).toBe(administrator.tokenHash);
    const row = presetRow(preset.id);
    expect(row.status).toBe("published");
    expect(row.sortPosition).toBe(before.sortPosition);
  });

  it("is not moved by a __proto__ or constructor key: a revision offered only through the prototype chain is a missing one", async () => {
    const { preset, copy, cookie } = await boundPairAtRevisionFive();
    const withoutIt = JSON.stringify(
      validUpdateBody({ expectedContentRevision: undefined }),
    ).slice(1);
    const bodies = [
      `{"__proto__":{"expectedContentRevision":${String(PRESET_CONTENT_REVISION)}},${withoutIt}`,
      `{"constructor":{"prototype":{"expectedContentRevision":${String(PRESET_CONTENT_REVISION)}}},${withoutIt}`,
    ];

    for (const json of bodies) {
      const answer = await put(copy.id, { cookie, json });

      expect(answer.status).toBe(400);
      expect(await jsonOf(answer)).toMatchObject({
        code: "PRESET_REQUEST_INVALID",
      });
    }
    expect(presetRow(preset.id).contentRevision).toBe(PRESET_CONTENT_REVISION);
    expect({}).not.toHaveProperty("expectedContentRevision");
    expect(Object.prototype).not.toHaveProperty("expectedContentRevision");
  });

  it("ignores a __proto__ member carrying a preset id, and pollutes nothing", async () => {
    const { preset, copy, cookie } = await boundPairAtRevisionFive();
    const decoy = plantPresetOf();
    const body = JSON.stringify(
      validUpdateBody({ expectedContentRevision: PRESET_CONTENT_REVISION }),
    ).replace(/^\{/, `{"__proto__":{"presetId":"${decoy.id}"},`);

    const answer = await put(copy.id, { cookie, json: body });

    expect(answer.status).toBe(200);
    expect(presetRow(preset.id).contentRevision).toBe(
      PRESET_CONTENT_REVISION + 1,
    );
    expect(presetRow(decoy.id).contentRevision).toBe(1);
    expect({}).not.toHaveProperty("presetId");
  });

  it("reads the last of two repeated revision keys as the one compared, so a stale last value is a 409 and the store is not asked", async () => {
    const { copy, cookie } = await boundPairAtRevisionFive();
    const replace = vi.spyOn(presetWorld.fake, "replaceContent");
    const body = bodyWithRawRevision("1").replace(
      /^\{/,
      `{"expectedContentRevision":${String(PRESET_CONTENT_REVISION)},`,
    );

    const answer = await put(copy.id, { cookie, json: body });

    expect(answer.status).toBe(409);
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("the content revision the editor says it was built from", () => {
  const PRESET_AT_FIVE_ANSWERS: readonly (readonly [string, string, number])[] =
    [
      ["zero", "0", 400],
      ["negative zero", "-0", 400],
      ["negative", "-1", 400],
      ["a fraction below one", "0.5", 400],
      ["a fraction", "5.5", 400],
      ["text of the right number", '"5"', 400],
      ["null", "null", 400],
      ["true", "true", 400],
      ["an array of the right number", "[5]", 400],
      ["an object", "{}", 400],
      ["past the double range", "1e400", 400],
      ["negative past the double range", "-1e400", 400],
      ["the first unsafe integer", "9007199254740992", 400],
      ["one past it", "9007199254740993", 400],
      ["1e21", "1e21", 400],
      ["one", "1", 409],
      ["one below the stored one", "4", 409],
      ["one above the stored one", "6", 409],
      ["the largest safe integer", "9007199254740991", 409],
      ["the stored one", "5", 200],
      ["the stored one written 5.0", "5.0", 200],
      ["the stored one written 5e0", "5e0", 200],
      ["the stored one written 50e-1", "50e-1", 200],
    ];

  it.each(PRESET_AT_FIVE_ANSWERS)(
    "answers %s (%s) with %i",
    async (_name, rawToken, status) => {
      const { preset, copy, cookie } = await boundPairAtRevisionFive();

      const answer = await put(copy.id, {
        cookie,
        json: bodyWithRawRevision(rawToken),
      });

      expect(answer.status).toBe(status);
      const expectedRevision =
        status === 200 ? PRESET_CONTENT_REVISION + 1 : PRESET_CONTENT_REVISION;
      expect(presetRow(preset.id).contentRevision).toBe(expectedRevision);
    },
  );

  it("(property) writes nothing and answers 400 or 409 for every value but the stored one, and 400 only when it is not a positive safe integer", async () => {
    const { preset, copy, cookie } = await boundPairAtRevisionFive();
    const before = presetRow(preset.id);
    const notTheStoredOne = fc
      .oneof(
        fc.integer({ min: -3, max: 12 }),
        fc.double({ noNaN: true }),
        fc.string({ maxLength: 4 }),
        fc.boolean(),
        fc.constant(null),
        fc.array(fc.integer({ min: 4, max: 6 }), { maxLength: 2 }),
        fc.dictionary(
          fc.string({ maxLength: 3 }),
          fc.integer({ min: 4, max: 6 }),
          { maxKeys: 2 },
        ),
      )
      .filter((value) => value !== PRESET_CONTENT_REVISION);

    await fc.assert(
      fc.asyncProperty(notTheStoredOne, async (value) => {
        const answer = await put(copy.id, {
          cookie,
          json: validUpdateBody({ expectedContentRevision: value }),
        });

        const isPositiveSafeInteger =
          typeof value === "number" &&
          Number.isSafeInteger(value) &&
          value >= 1;
        expect(answer.status).toBe(isPositiveSafeInteger ? 409 : 400);
        expect(presetRow(preset.id)).toEqual(before);
      }),
      { numRuns: 60 },
    );
  });

  it("is a stale edit only after every gate: the design's own revision and the room are refused first as a design that does not exist", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf(PRESET_DESIGN, {
      contentRevision: PRESET_CONTENT_REVISION,
    });
    const staleDesign = await plantWorkingCopyOf(preset.id, administrator);
    const otherRoom = await plantWorkingCopyOf(preset.id, administrator, {
      ...EDITED_DESIGN,
      room: {
        ...EDITED_DESIGN.room,
        heightMm: EDITED_DESIGN.room.heightMm + 1,
      },
    });

    const staleDesignAnswer = await put(staleDesign.id, {
      cookie: cookieOf(staleDesign, administrator),
      json: validUpdateBody({ revision: "6", expectedContentRevision: 1 }),
    });
    const otherRoomAnswer = await put(otherRoom.id, {
      cookie: cookieOf(otherRoom, administrator),
      json: validUpdateBody({ expectedContentRevision: 1 }),
    });

    expect(await wireOf(staleDesignAnswer)).toBe(
      await aNotFoundWire(staleDesign.id),
    );
    expect(await wireOf(otherRoomAnswer)).toBe(
      await aNotFoundWire(otherRoom.id),
    );
  });

  it("is a 400 before the design's own revision is looked at: the body is read before it is judged stale", async () => {
    const { copy, cookie } = await boundPairAtRevisionFive();

    const answer = await put(copy.id, {
      cookie,
      json: validUpdateBody({
        revision: "6",
        expectedContentRevision: undefined,
      }),
    });

    expect(answer.status).toBe(400);
  });

  it("makes a replay of an accepted update a 409, and the next one built from the answer an update", async () => {
    const { preset, copy, cookie } = await boundPairAtRevisionFive();
    const body = validUpdateBody({
      expectedContentRevision: PRESET_CONTENT_REVISION,
    });

    const first = await put(copy.id, { cookie, json: body });
    const replay = await put(copy.id, { cookie, json: body });
    const next = await put(copy.id, {
      cookie,
      json: validUpdateBody({
        expectedContentRevision: PRESET_CONTENT_REVISION + 1,
      }),
    });

    expect([first.status, replay.status, next.status]).toEqual([200, 409, 200]);
    expect(await jsonOf(replay)).toMatchObject({ code: "PRESET_CHANGED" });
    expect(presetRow(preset.id).contentRevision).toBe(
      PRESET_CONTENT_REVISION + 2,
    );
    expect(presetWorld.fake.heldAuditEvents()).toHaveLength(2);
  });

  it("answers 409 when another write lands between the read and the write, and keeps that write", async () => {
    const { preset, copy, cookie } = await boundPairAtRevisionFive();
    const rivalAdministrator = await signedIn("administrator");
    const rivalDesign: Design = {
      ...EDITED_DESIGN,
      updatedAt: "2026-11-05T00:00:00.000Z",
    };
    const rivalCopy = await plantWorkingCopyOf(
      preset.id,
      rivalAdministrator,
      rivalDesign,
    );
    const replace = vi.spyOn(presetWorld.fake, "replaceContent");
    const body = validUpdateBody({
      expectedContentRevision: PRESET_CONTENT_REVISION,
    });
    presetWorld.afterContentRead = async () => {
      presetWorld.afterContentRead = undefined;
      const rival = await put(rivalCopy.id, {
        cookie: cookieOf(rivalCopy, rivalAdministrator),
        json: body,
      });
      expect(rival.status).toBe(200);
    };

    const answer = await put(copy.id, { cookie, json: body });

    expect(answer.status).toBe(409);
    expect(await jsonOf(answer)).toMatchObject({ code: "PRESET_CHANGED" });
    expect(replace).toHaveBeenCalledTimes(2);
    expect(replace.mock.calls.at(-1)?.[0].expectedRevision).toBe(
      PRESET_CONTENT_REVISION,
    );
    expect(presetRow(preset.id).contentRevision).toBe(
      PRESET_CONTENT_REVISION + 1,
    );
    expect(presetRow(preset.id).design).toEqual(rivalDesign);
  });
});

describe("what the store is given of a name", () => {
  it.each([
    ["null", { name: null }],
    ["an empty string", { name: "" }],
    ["spaces", { name: "   \t " }],
    ["no key at all", { name: undefined }],
  ])(
    "is no typedName key when the name is %s, and the preset's old name is gone",
    async (_name, fields) => {
      const administrator = await signedIn("administrator");
      const preset = plantPresetOf(PRESET_DESIGN, { typedName: "Old name" });
      const copy = await plantWorkingCopyOf(preset.id, administrator);
      const replace = vi.spyOn(presetWorld.fake, "replaceContent");

      const answer = await put(copy.id, {
        cookie: cookieOf(copy, administrator),
        json: validUpdateBody(fields),
      });

      expect(answer.status).toBe(200);
      expect(replace.mock.calls[0]?.[0]).not.toHaveProperty("typedName");
      expect(presetRow(preset.id).typedName).toBeUndefined();
    },
  );

  it("is the name after NFC and trim", async () => {
    const { copy, cookie } = await boundPairAtRevisionFive();
    const replace = vi.spyOn(presetWorld.fake, "replaceContent");

    await put(copy.id, {
      cookie,
      json: validUpdateBody({
        expectedContentRevision: PRESET_CONTENT_REVISION,
        name: "  Café  ",
      }),
    });

    expect(replace.mock.calls[0]?.[0].typedName).toBe("Café");
  });

  it("is refused as a 422 with nothing written when the name is longer than any name may be", async () => {
    const { preset, copy, cookie } = await boundPairAtRevisionFive();

    const answer = await put(copy.id, {
      cookie,
      json: validUpdateBody({
        expectedContentRevision: PRESET_CONTENT_REVISION,
        name: "x".repeat(5000),
      }),
    });

    expect(answer.status).toBe(422);
    expect(presetRow(preset.id).contentRevision).toBe(PRESET_CONTENT_REVISION);
  });
});

describe("the updated preset is still one the product can offer", () => {
  it.each([
    ["no corner direction", EDITED_DESIGN.room],
    [
      "an explicit left-hand corner",
      { ...EDITED_DESIGN.room, cornerDirection: "left" as const },
    ],
  ])(
    "keeps the room columns equal to the stored document's room after an update with %s",
    async (_name, room) => {
      const administrator = await signedIn("administrator");
      const preset = plantPresetOf();
      const copy = await plantWorkingCopyOf(preset.id, administrator, {
        ...EDITED_DESIGN,
        room,
      });

      const answer = await put(copy.id, {
        cookie: cookieOf(copy, administrator),
      });

      expect(answer.status).toBe(200);
      const row = presetRow(preset.id);
      if (row.design === undefined)
        throw new Error("the preset holds no document");
      const { shape, walls, heightMm } = presetRoomOf(row.design);
      expect({
        shape: row.shape,
        walls: row.walls,
        heightMm: row.heightMm,
      }).toEqual({
        shape,
        walls,
        heightMm,
      });
    },
  );
});

describe("the account's update bucket", () => {
  const COUNTED_ONCE = [POLICY_NAME];

  async function expectCountedOnceFor(
    request: (copy: { id: string }, cookie: string) => Promise<Response>,
    status: number,
  ) {
    const { copy, cookie } = await boundPairAtRevisionFive();
    limiterLedger.counted.length = 0;

    const answer = await request(copy, cookie);

    expect(answer.status).toBe(status);
    expect(limiterLedger.counted).toEqual(COUNTED_ONCE);
  }

  const ONE_CHARGE_PER_OUTCOME: readonly (readonly [
    string,
    Record<string, unknown>,
    number,
  ])[] = [
    [
      "a valid update",
      { expectedContentRevision: PRESET_CONTENT_REVISION },
      200,
    ],
    ["a missing content revision", { expectedContentRevision: undefined }, 400],
    ["a stale content revision", { expectedContentRevision: 1 }, 409],
    [
      "a stale design revision",
      { expectedContentRevision: PRESET_CONTENT_REVISION, revision: "1" },
      404,
    ],
    [
      "a refused name",
      {
        expectedContentRevision: PRESET_CONTENT_REVISION,
        name: "x".repeat(5000),
      },
      422,
    ],
  ];

  it.each(ONE_CHARGE_PER_OUTCOME)(
    "is counted exactly once for %s",
    (_name, fields, status) =>
      expectCountedOnceFor(
        (copy, cookie) =>
          put(copy.id, { cookie, json: validUpdateBody(fields) }),
        status,
      ),
  );

  it("is counted exactly once for a body past the size limit", () =>
    expectCountedOnceFor(
      (copy, cookie) =>
        put(copy.id, {
          cookie,
          json: anOversizedBody(),
        }),
      413,
    ));

  it.each([
    ["the store fails reading the binding", "bindingOf"],
    ["the store fails reading the content", "loadLiveContent"],
  ] as const)(
    "is counted once, and nothing is written, when %s",
    async (_name, method) => {
      const { preset, copy, cookie } = await boundPairAtRevisionFive();
      vi.spyOn(presetWorld.fake, method).mockRejectedValue(
        new StaffPresetStoreError("load a live preset's content", "database", {
          cause: new Error(DRIVER_FAILURE_MARKER),
        }),
      );
      limiterLedger.counted.length = 0;

      const answer = await put(copy.id, {
        cookie,
        json: validUpdateBody({
          expectedContentRevision: PRESET_CONTENT_REVISION,
        }),
      });

      expect(answer.status).toBe(503);
      expect(await answer.text()).not.toContain(DRIVER_FAILURE_MARKER);
      expect(limiterLedger.counted).toEqual(COUNTED_ONCE);
      expect(presetRow(preset.id).contentRevision).toBe(
        PRESET_CONTENT_REVISION,
      );
    },
  );

  it("is spent once by a forged-token request of a signed-in administrator, and the request is still refused as an unknown design", async () => {
    const world = await boundPairAtRevisionFive();
    const forged = `${world.copy.writeTokenCookie}-forged; ${VISITOR_COOKIE}; ${world.administrator.cookie}`;
    limiterLedger.counted.length = 0;

    const answer = await put(world.copy.id, { cookie: forged });

    expect(await wireOf(answer)).toBe(await aNotFoundWire(world.copy.id));
    expect(limiterLedger.counted).toEqual(COUNTED_ONCE);
  });

  it.each([
    ["answers the 120th update of an hour", UPDATES_PER_HOUR_FIGURE - 1, 200],
    ["refuses the 121st", UPDATES_PER_HOUR_FIGURE, 429],
  ])("%s", async (_name, alreadyCounted, status) => {
    const { copy, cookie } = await boundPairAtRevisionFive();
    limiterLedger.preload(POLICY_NAME, alreadyCounted);

    const answer = await put(copy.id, {
      cookie,
      json: validUpdateBody({
        expectedContentRevision: PRESET_CONTENT_REVISION,
      }),
    });

    expect(answer.status).toBe(status);
  });

  it("is never asked of a request the first three gates refuse, so a client with no credentials cannot spend it", async () => {
    const { copy, cookie, administrator } = await boundPairAtRevisionFive();
    limiterLedger.preload(POLICY_NAME, UPDATES_PER_HOUR_FIGURE);
    const refusedBeforeTheBucket = [
      { cookie: copy.credentialsCookie },
      { cookie: `${VISITOR_COOKIE}; ${administrator.cookie}` },
      { cookie: `${copy.writeTokenCookie}; ${administrator.cookie}` },
      {
        cookie: `${copy.credentialsCookie}; ${(await signedIn("client")).cookie}`,
      },
      { cookie, secFetchSite: "cross-site" },
    ];
    limiterLedger.counted.length = 0;

    for (const init of refusedBeforeTheBucket) {
      const answer = await put(copy.id, init);

      expect(await wireOf(answer)).toBe(await aNotFoundWire(copy.id));
    }
    expect(limiterLedger.counted).toEqual([]);
  });

  it("is each account's own, at the real figure: the 121st request of one administrator is refused and another's first is not", async () => {
    const spender = await signedIn("administrator");
    const bystander = await signedIn("administrator");
    const spenderCopy = plantDesign(EDITED_DESIGN);
    const bystanderCopy = plantDesign(EDITED_DESIGN);
    const spend = () =>
      put(spenderCopy.id, { cookie: cookieOf(spenderCopy, spender) });

    const answers: number[] = [];
    for (let attempt = 0; attempt <= UPDATES_PER_HOUR_FIGURE; attempt += 1) {
      answers.push((await spend()).status);
    }
    const bystanderAnswer = await put(bystanderCopy.id, {
      cookie: cookieOf(bystanderCopy, bystander),
    });

    expect(
      answers
        .slice(0, UPDATES_PER_HOUR_FIGURE)
        .every((status) => status === 404),
    ).toBe(true);
    expect(answers.at(-1)).toBe(429);
    expect(bystanderAnswer.status).toBe(404);
  });
});

describe("the save a design makes as a new preset is unchanged by the update's body", () => {
  async function savedPresetOf(extraFields: Record<string, unknown>) {
    createdPresets.current = new FakePresetRepository(LEMNARIA_ORGANIZATION_ID);
    const record = vi.spyOn(
      createdPresets.current as FakePresetRepository,
      "record",
    );
    const administrator = await signedIn("administrator");
    const copy = plantDesign(PRESET_DESIGN);
    const answer = await POST(
      accountRequest(`/api/designs/${copy.id}/preset`, {
        method: "POST",
        headers: { "x-forwarded-for": "192.0.2.10" },
        cookie: cookieOf(copy, administrator),
        json: validUpdateBody({ revision: STORED_REVISION, ...extraFields }),
      }),
      { params: Promise.resolve({ id: copy.id }) },
    );
    const body = (await jsonOf(answer)) as { id?: unknown };
    return {
      status: answer.status,
      body: { ...body, id: typeof body.id },
      recorded: record.mock.calls,
    };
  }

  it.each([
    ["a garbage content revision", { expectedContentRevision: "garbage" }],
    ["a missing content revision", { expectedContentRevision: undefined }],
    ["a negative content revision", { expectedContentRevision: -1 }],
  ])("saves the same preset with %s as without one", async (_name, fields) => {
    const plain = await savedPresetOf({});
    const withField = await savedPresetOf(fields);

    expect(plain.status).toBe(201);
    expect(withField.status).toBe(plain.status);
    expect(withField.body).toEqual(plain.body);
    expect(withField.recorded).toEqual(plain.recorded);
  });

  it("makes a new preset from a working copy and leaves the one it is bound to as it was", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(
      preset.id,
      administrator,
      PRESET_DESIGN,
    );
    const before = presetRow(preset.id);

    const answer = await POST(
      accountRequest(`/api/designs/${copy.id}/preset`, {
        method: "POST",
        headers: { "x-forwarded-for": "192.0.2.10" },
        cookie: cookieOf(copy, administrator),
        json: validUpdateBody(),
      }),
      { params: Promise.resolve({ id: copy.id }) },
    );

    expect(answer.status).toBe(201);
    expect(presetRow(preset.id)).toEqual(before);
    expect(presetWorld.calls).not.toContain("store.replaceContent");
  });
});

describe("GET /api/designs/{id}: presetToUpdate", () => {
  async function readOf(id: string, cookie: string) {
    const answer = await GET(
      accountRequest(`/api/designs/${id}`, {
        cookie,
        headers: { "x-forwarded-for": "192.0.2.10" },
      }),
      { params: Promise.resolve({ id }) },
    );
    expect(answer.status).toBe(200);
    return answer;
  }

  it.each([
    [
      "the content read fails with the store's own error",
      () =>
        new StaffPresetStoreError("load a live preset's content", "database"),
    ],
    [
      "the content read fails with something that is not the store's error",
      () => new TypeError("boom"),
    ],
  ])(
    "is null and the read still answers 200 when %s",
    async (_name, errorOf) => {
      const administrator = await signedIn("administrator");
      const preset = plantPresetOf();
      const copy = await plantWorkingCopyOf(preset.id, administrator);
      vi.spyOn(presetWorld.fake, "loadLiveContent").mockRejectedValue(
        errorOf(),
      );

      const answer = await readOf(copy.id, cookieOf(copy, administrator));

      expect(await jsonOf(answer)).toMatchObject({ presetToUpdate: null });
    },
  );

  it("is null when the binding read fails, and still answers the design", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(preset.id, administrator);
    vi.spyOn(presetWorld.fake, "bindingOf").mockRejectedValue(
      new Error("down"),
    );

    const answer = await readOf(copy.id, cookieOf(copy, administrator));

    expect(await jsonOf(answer)).toMatchObject({
      presetToUpdate: null,
      revision: STORED_REVISION,
    });
  });

  it("names a hidden preset too: the update is of any live preset, published or not", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf(PRESET_DESIGN, { status: "hidden" });
    const copy = await plantWorkingCopyOf(preset.id, administrator);

    const answer = await readOf(copy.id, cookieOf(copy, administrator));

    expect(await jsonOf(answer)).toMatchObject({
      presetToUpdate: { id: preset.id },
    });
  });

  it("does not say which designs are bound: the answer to a caller who may not know is the same for a bound and an unbound design", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const bound = await plantWorkingCopyOf(
      preset.id,
      administrator,
      EDITED_DESIGN,
    );
    const unbound = plantDesign(EDITED_DESIGN);
    const client = await signedIn("client");
    const withoutId = async (
      copy: { id: string; credentialsCookie: string },
      session: string | undefined,
    ) => {
      const cookie = [copy.credentialsCookie, session]
        .filter((part) => part !== undefined)
        .join("; ");
      const body = (await jsonOf(await readOf(copy.id, cookie))) as Record<
        string,
        unknown
      >;
      return JSON.stringify({ ...body, id: "x" });
    };

    for (const session of [undefined, client.cookie]) {
      expect(await withoutId(bound, session)).toBe(
        await withoutId(unbound, session),
      );
    }
  });

  it("offers the update on a forged write-token cookie, which presence alone cannot tell from the real one; the PUT then refuses it", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(preset.id, administrator);
    const forged = `${copy.writeTokenCookie}-forged; ${VISITOR_COOKIE}; ${administrator.cookie}`;

    const read = await jsonOf(await readOf(copy.id, forged));
    const update = await put(copy.id, { cookie: forged });

    expect(read).toMatchObject({ presetToUpdate: { id: preset.id } });
    expect(await wireOf(update)).toBe(await aNotFoundWire(copy.id));
  });
});

describe("the whole room is compared as the preset's own, whatever shape it has", () => {
  const SHAPES = ["L", "linear", "U"] as const;
  type Shape = (typeof SHAPES)[number];

  interface RoomSpelling {
    readonly shape: Shape;
    readonly widthMm: number;
    readonly depthMm: number;
    readonly heightMm: number;
    readonly wallCMm: number;
    readonly direction: "left" | "right" | undefined;
  }

  function spellingOf(changes: Partial<RoomSpelling>): RoomSpelling {
    return {
      shape: "L",
      widthMm: 2000,
      depthMm: 2000,
      heightMm: 2400,
      wallCMm: 2000,
      direction: undefined,
      ...changes,
    };
  }

  const spellingArbitrary: fc.Arbitrary<RoomSpelling> = fc.record({
    shape: fc.constantFrom(...SHAPES),
    widthMm: fc.integer({ min: 2000, max: 2001 }),
    depthMm: fc.integer({ min: 2000, max: 2001 }),
    heightMm: fc.integer({ min: 2400, max: 2401 }),
    wallCMm: fc.integer({ min: 2000, max: 2001 }),
    direction: fc.constantFrom<"left" | "right" | undefined>(
      undefined,
      "left",
      "right",
    ),
  });

  function roomOf(spelling: RoomSpelling): DesignRoom {
    const { shape, widthMm, depthMm, heightMm, wallCMm, direction } = spelling;
    const hasDirection =
      direction !== undefined && !(shape === "U" && direction === "right");
    return {
      shape,
      widthMm,
      depthMm,
      heightMm,
      ...(shape === "U" ? { wallCMm } : {}),
      ...(hasDirection ? { cornerDirection: direction } : {}),
    };
  }

  /** What a customer sees: only an L can turn right, and every other room turns left however it is spelled. */
  function turnsRight(spelling: RoomSpelling): boolean {
    return spelling.shape === "L" && spelling.direction === "right";
  }

  function isTheSameRoom(
    stored: RoomSpelling,
    proposed: RoomSpelling,
  ): boolean {
    const sameWalls =
      stored.widthMm === proposed.widthMm &&
      stored.depthMm === proposed.depthMm &&
      (stored.shape !== "U" || stored.wallCMm === proposed.wallCMm);
    return (
      stored.shape === proposed.shape &&
      sameWalls &&
      stored.heightMm === proposed.heightMm &&
      turnsRight(stored) === turnsRight(proposed)
    );
  }

  it("(property) accepts a design exactly when shape, walls, height and the way the corner turns are the preset's, however the left is spelled", async () => {
    await fc.assert(
      fc.asyncProperty(
        spellingArbitrary,
        fc.option(spellingArbitrary, { nil: undefined }),
        async (stored, maybeProposed) => {
          const proposed = maybeProposed ?? stored;
          // No placements: the reference kitchen's would stand above or beyond the smaller generated rooms, and the
          // database reads no document the domain refuses (`migrateDesign`), so only a valid plant can be judged.
          const preset = plantPresetOf(
            { ...PRESET_DESIGN, room: roomOf(stored), placements: [] },
            { contentRevision: 3 },
          );
          const design: Design = { ...EDITED_DESIGN, room: roomOf(proposed) };

          const judgement = await judgeUpdateTarget(
            LEMNARIA_ORGANIZATION_ID,
            preset.id,
            design,
          );

          expect(judgement.kind === "target").toBe(
            isTheSameRoom(stored, proposed),
          );
          if (judgement.kind === "target") {
            expect(judgement.target).toMatchObject({
              presetId: preset.id,
              contentRevision: 3,
            });
          }
        },
      ),
      {
        numRuns: 300,
        examples: [
          [spellingOf({}), spellingOf({ direction: "left" })],
          [
            spellingOf({ direction: "left" }),
            spellingOf({ direction: "right" }),
          ],
          [
            spellingOf({ shape: "U", direction: "left" }),
            spellingOf({ shape: "U", wallCMm: 2001 }),
          ],
          [
            spellingOf({ shape: "linear", direction: "right" }),
            spellingOf({ shape: "linear" }),
          ],
        ],
      },
    );
  });
});

describe("a stored design is read as the stored design, whatever the body says of its own", () => {
  it("compares the stored design's room, not a room the body claims", async () => {
    const administrator = await signedIn("administrator");
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(preset.id, administrator, {
      ...EDITED_DESIGN,
      room: { ...EDITED_DESIGN.room, widthMm: EDITED_DESIGN.room.widthMm + 1 },
    });

    const answer = await put(copy.id, {
      cookie: cookieOf(copy, administrator),
      json: validUpdateBody({
        room: PRESET_DESIGN.room,
        design: PRESET_DESIGN,
      }),
    });

    expect(await wireOf(answer)).toBe(await aNotFoundWire(copy.id));
    expect(everyPresetIsUntouched()).toBe(true);
  });
});

describe("a session that stops being an administrator's", () => {
  async function administratorWithAccount() {
    signedInCount += 1;
    return signedInAs(
      { role: "administrator" },
      `administrator-${String(signedInCount)}@example.test`,
    );
  }

  async function boundCopyOf(administrator: Session) {
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(preset.id, administrator);
    return { preset, copy, cookie: cookieOf(copy, administrator) };
  }

  it("is refused, uncounted, once its idle lifetime has run out", async () => {
    const { session } = await administratorWithAccount();
    const { copy, cookie } = await boundCopyOf(session);
    currentAccountWorld().advance(
      (IDLE_LIFETIME_SECONDS_BY_ROLE.administrator + 1) *
        MILLISECONDS_PER_SECOND,
    );
    limiterLedger.counted.length = 0;

    const answer = await put(copy.id, { cookie });

    expect(await wireOf(answer)).toBe(await aNotFoundWire(copy.id));
    expect(limiterLedger.counted).toEqual([]);
    expect(everyPresetIsUntouched()).toBe(true);
  });

  it("is refused, uncounted, once the account is no longer an administrator's", async () => {
    const { account, session } = await administratorWithAccount();
    const { copy, cookie } = await boundCopyOf(session);
    currentAccountWorld().accounts.setRoleOf(account.id, "client");
    limiterLedger.counted.length = 0;

    const answer = await put(copy.id, { cookie });

    expect(await wireOf(answer)).toBe(await aNotFoundWire(copy.id));
    expect(limiterLedger.counted).toEqual([]);
    expect(everyPresetIsUntouched()).toBe(true);
  });

  it("is refused and writes nothing when the session ends after the gate and before the write", async () => {
    const { session } = await administratorWithAccount();
    const { preset, copy, cookie } = await boundCopyOf(session);
    presetWorld.afterContentRead = async () => {
      await currentAccountWorld().sessions.revoke(session.tokenHash);
    };

    const answer = await put(copy.id, {
      cookie,
      json: validUpdateBody({ expectedContentRevision: 1 }),
    });

    expect(await wireOf(answer)).toBe(await aNotFoundWire(copy.id));
    expect(presetRow(preset.id).contentRevision).toBe(1);
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  });
});

describe("a request that is not the shape the route expects", () => {
  it("answers 400 to an authorised caller who sends no body at all", async () => {
    const { administrator, copy } = await boundPairAtRevisionFive();

    const answer = await PUT(
      accountRequest(`/api/designs/${copy.id}/preset`, {
        method: "PUT",
        headers: { "x-forwarded-for": "192.0.2.10" },
        cookie: cookieOf(copy, administrator),
      }),
      { params: Promise.resolve({ id: copy.id }) },
    );

    expect(answer.status).toBe(400);
  });

  it.each([
    ["very long", "a".repeat(5000)],
    ["a path climb", "..%2F..%2Fetc"],
    ["quoted SQL", "x'; drop table presets; --"],
    ["a null byte", "x%00y"],
  ])(
    "answers an id that is %s as a design that does not exist, and writes nothing",
    async (_name, id) => {
      const administrator = await signedIn("administrator");
      const cookie = `lemnaria_write_token_${id}=t; ${VISITOR_COOKIE}; ${administrator.cookie}`;

      const answer = await put(id, { cookie });

      expect(answer.status).toBe(404);
      expect(await wireOf(answer)).toBe(await aNotFoundWire(id));
      expect(presetWorld.calls).not.toContain("store.replaceContent");
    },
  );
});
