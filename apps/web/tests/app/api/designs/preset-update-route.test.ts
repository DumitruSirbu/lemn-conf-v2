import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import {
  StaffPresetStoreError,
  type ReplacePresetContentResult,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { designNotFoundResponse } from "@/lib/server/design-errors";
import {
  STAFF_PRESET_UPDATE_BY_ACCOUNT_POLICY,
  STAFF_PRESET_UPDATE_PER_ACCOUNT_HOUR_FIGURE,
} from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME,
  ACME_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import {
  DRIVER_FAILURE_MARKER,
  captureConsole,
  expectAWaitWithinTheWindowOf,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
  wireOf,
} from "../../../support/account-world";
import {
  EDITED_DESIGN,
  PRESET_DESIGN,
  cookieOf,
  designCalls,
  freshDesignTable,
  organizationsAsked,
  plantDesign,
  plantPresetOf,
  plantWorkingCopyOf,
  storeDesign,
  storedDesignOf,
  updateRequestFor,
  validUpdateBody,
} from "../../../support/preset-update-world";
import { serveRequestsFrom } from "../../../support/request-world";
import { requestWorldApi } from "../../../support/request-world-state";
import {
  freshStaffPresetWorld,
  type StaffPresetWorld,
} from "../../../support/staff-preset-world";
import { signedInAs } from "../../../support/staff-world";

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
vi.mock("@/lib/server/repository", () =>
  import("../../../support/preset-update-world").then((world) =>
    world.presetUpdateRepositoryModule(),
  ),
);

const exemptionAsked = vi.hoisted(() => ({ count: 0 }));

vi.mock("@/lib/server/rate-limit/limit-exemption", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("@/lib/server/rate-limit/limit-exemption")
    >();
  return {
    ...original,
    limitExemptionOf: (
      ...args: Parameters<typeof original.limitExemptionOf>
    ) => {
      exemptionAsked.count += 1;
      return original.limitExemptionOf(...args);
    },
  };
});

const { PUT } = await import("@/app/api/designs/[id]/preset/route");

// `PUT /api/designs/{id}/preset` through the real route and limiter and the fake staff preset store. Each gate refusal
// has its own file (`preset-update-gates.test.ts`); this one holds what a request that passes them does.

const POLICY_NAME = STAFF_PRESET_UPDATE_BY_ACCOUNT_POLICY.name;

let presetWorld: StaffPresetWorld;

beforeEach(() => {
  freshAccountWorld();
  presetWorld = freshStaffPresetWorld();
  freshDesignTable();
  exemptionAsked.count = 0;
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function administrator(email = "administrator@example.test") {
  return (await signedInAs({ role: "administrator" }, email)).session;
}

function put(id: string, init: Parameters<typeof updateRequestFor>[1]) {
  return PUT(updateRequestFor(id, init), { params: Promise.resolve({ id }) });
}

/** A preset and a working copy of it edited by `session`'s account, ready for a valid update. */
async function boundPair(session: Awaited<ReturnType<typeof administrator>>) {
  const preset = plantPresetOf();
  const copy = await plantWorkingCopyOf(preset.id, session);
  return { preset, copy, cookie: cookieOf(copy, session) };
}

function presetRow(presetId: string) {
  const row = presetWorld.fake.heldPresets().find(({ id }) => id === presetId);
  if (row === undefined) throw new Error("the preset is not held");
  return row;
}

describe("a valid update", () => {
  it("reads the working copy from the repository of the organization the request was served on, resolving once", async () => {
    serveRequestsFrom(ACME_HOST);
    const session = await administrator();
    const { copy, cookie } = await boundPair(session);
    const resolutions = vi.spyOn(requestWorldApi(), "currentRequestHeaders");

    const answer = await put(copy.id, { cookie });

    expect(answer.status).toBe(200);
    expect(organizationsAsked).toEqual([ACME.id]);
    expect(resolutions).toHaveBeenCalledTimes(1);
  });

  it("replaces the preset's document, name and image with the stored design's, one revision up, and audits it", async () => {
    const session = await administrator();
    const { preset, copy, cookie } = await boundPair(session);

    const answer = await put(copy.id, { cookie });

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({
      id: preset.id,
      contentRevision: 2,
    });
    const row = presetRow(preset.id);
    expect(row.design).toEqual(EDITED_DESIGN);
    expect(row.typedName).toBe("Updated kitchen");
    expect(row.contentRevision).toBe(2);
    expect(presetWorld.fake.heldAuditEvents()).toMatchObject([
      { entry: { action: "preset-edited", detail: { presetId: preset.id } } },
    ]);
  });

  it("leaves the preset's id, status and position as they were (the update writes content, never order or visibility)", async () => {
    const session = await administrator();
    plantPresetOf(PRESET_DESIGN, { sortPosition: 1 });
    const preset = plantPresetOf(PRESET_DESIGN, {
      status: "hidden",
      sortPosition: 2,
    });
    const copy = await plantWorkingCopyOf(preset.id, session);
    const before = presetRow(preset.id);

    const answer = await put(copy.id, { cookie: cookieOf(copy, session) });

    expect(answer.status).toBe(200);
    const after = presetRow(preset.id);
    expect(after.id).toBe(before.id);
    expect(after.status).toBe("hidden");
    expect(after.sortPosition).toBe(2);
    expect(after.createdAt).toEqual(before.createdAt);
    expect(after.walls).toEqual(before.walls);
  });

  it("asks only the staff update bucket: neither the customer save limiter (not even its exemption lookup) nor the preset-creation cap", async () => {
    const session = await administrator();
    const { copy, cookie } = await boundPair(session);

    await put(copy.id, { cookie });

    expect(limiterLedger.counted).toEqual([POLICY_NAME]);
    expect(exemptionAsked.count).toBe(0);
  });

  it("holds the write to the content revision it read: a preset at revision 5 is replaced and reaches 6", async () => {
    const session = await administrator();
    const preset = plantPresetOf(PRESET_DESIGN, { contentRevision: 5 });
    const copy = await plantWorkingCopyOf(preset.id, session);

    const answer = await put(copy.id, {
      cookie: cookieOf(copy, session),
      json: validUpdateBody({ expectedContentRevision: 5 }),
    });

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({ id: preset.id, contentRevision: 6 });
    expect(presetRow(preset.id).contentRevision).toBe(6);
  });

  it("sends a cleared name to the store as an absent key, never null, and the preset's old name is gone", async () => {
    const session = await administrator();
    const preset = plantPresetOf(PRESET_DESIGN, { typedName: "Old name" });
    const copy = await plantWorkingCopyOf(preset.id, session);
    const replace = vi.spyOn(presetWorld.fake, "replaceContent");

    const answer = await put(copy.id, {
      cookie: cookieOf(copy, session),
      json: validUpdateBody({ name: "   " }),
    });

    expect(answer.status).toBe(200);
    const sent = replace.mock.calls[0]?.[0];
    expect(sent).toBeDefined();
    expect(sent).not.toHaveProperty("typedName");
    expect(presetRow(preset.id).typedName).toBeUndefined();
  });
});

describe("the target and the document are the server's, never the body's", () => {
  it("updates the bound preset with the stored design when the body names another preset and carries another design", async () => {
    const session = await administrator();
    const decoy = plantPresetOf(PRESET_DESIGN, { typedName: "Decoy" });
    const { preset, copy, cookie } = await boundPair(session);
    const forged: Design = { ...KITCHEN_L_DESIGN, placements: [] };
    const decoyBefore = presetRow(decoy.id);

    const answer = await put(copy.id, {
      cookie,
      json: validUpdateBody({
        presetId: decoy.id,
        id: decoy.id,
        target: decoy.id,
        design: forged,
        room: { ...forged.room, heightMm: 1 },
      }),
    });

    expect(answer.status).toBe(200);
    expect(presetRow(preset.id).design).toEqual(EDITED_DESIGN);
    expect(presetRow(preset.id).design).not.toEqual(forged);
    expect(presetRow(decoy.id)).toEqual(decoyBefore);
  });
});

describe("a kitchen started from the preset before the update", () => {
  it("is byte-identical after it, and the update's only contact with designs is one authorised read of its own working copy", async () => {
    const session = await administrator();
    const { preset, copy, cookie } = await boundPair(session);
    const content = await presetWorld.fake.loadLiveContent(preset.id);
    if (content.kind !== "found") throw new Error("the preset has no content");
    const kitchen = plantDesign(content.content.design);
    const kitchenBefore = JSON.stringify(storedDesignOf(kitchen.id));
    designCalls.length = 0;

    const answer = await put(copy.id, { cookie });

    expect(answer.status).toBe(200);
    expect(designCalls).toEqual([`loadAuthorized:${copy.id}`]);
    expect(JSON.stringify(storedDesignOf(kitchen.id))).toBe(kitchenBefore);
    expect(presetRow(preset.id).design).not.toEqual(content.content.design);
  });
});

describe("the content revision the editor was built from", () => {
  it("answers 409 PRESET_CHANGED to a second administrator who opened the same revision, saving after the first, and keeps the first's content", async () => {
    const firstAdministrator = await administrator("first@example.test");
    const secondAdministrator = await administrator("second@example.test");
    const preset = plantPresetOf(PRESET_DESIGN, { contentRevision: 3 });
    const first = await plantWorkingCopyOf(
      preset.id,
      firstAdministrator,
      EDITED_DESIGN,
    );
    const secondDesign: Design = {
      ...EDITED_DESIGN,
      updatedAt: "2026-11-02T00:00:00.000Z",
    };
    const second = await plantWorkingCopyOf(
      preset.id,
      secondAdministrator,
      secondDesign,
    );
    const opened = validUpdateBody({ expectedContentRevision: 3 });

    const firstAnswer = await put(first.id, {
      cookie: cookieOf(first, firstAdministrator),
      json: opened,
    });
    const secondAnswer = await put(second.id, {
      cookie: cookieOf(second, secondAdministrator),
      json: opened,
    });

    expect(firstAnswer.status).toBe(200);
    expect(await jsonOf(firstAnswer)).toEqual({
      id: preset.id,
      contentRevision: 4,
    });
    expect(secondAnswer.status).toBe(409);
    expect(await jsonOf(secondAnswer)).toMatchObject({
      code: "PRESET_CHANGED",
    });
    expect(presetRow(preset.id).design).toEqual(EDITED_DESIGN);
    expect(presetRow(preset.id).contentRevision).toBe(4);
    expect(presetWorld.fake.heldAuditEvents()).toHaveLength(1);
  });

  it.each([1, 3, 99])(
    "answers 409 PRESET_CHANGED to a stale edit of revision %s on a preset at revision 2, and writes nothing",
    async (stale) => {
      const session = await administrator();
      const preset = plantPresetOf(PRESET_DESIGN, { contentRevision: 2 });
      const copy = await plantWorkingCopyOf(preset.id, session);
      const before = presetRow(preset.id);

      const answer = await put(copy.id, {
        cookie: cookieOf(copy, session),
        json: validUpdateBody({ expectedContentRevision: stale }),
      });

      expect(answer.status).toBe(409);
      expect(await jsonOf(answer)).toMatchObject({ code: "PRESET_CHANGED" });
      expect(presetRow(preset.id)).toEqual(before);
      expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
      expect(presetWorld.calls).not.toContain("store.replaceContent");
    },
  );

  it.each([
    ["missing", undefined],
    ["zero", 0],
    ["negative", -1],
    ["a fraction", 1.5],
    ["a string", "1"],
    ["null", null],
    ["past the safe integers", Number.MAX_SAFE_INTEGER + 1],
  ])(
    "answers 400 with no detail when it is %s, and writes nothing",
    async (_name, value) => {
      const session = await administrator();
      const { preset, copy, cookie } = await boundPair(session);
      const before = presetRow(preset.id);

      const answer = await put(copy.id, {
        cookie,
        json: validUpdateBody({ expectedContentRevision: value }),
      });

      expect(answer.status).toBe(400);
      expect(await jsonOf(answer)).toMatchObject({
        code: "PRESET_REQUEST_INVALID",
      });
      expect(presetRow(preset.id)).toEqual(before);
      expect(presetWorld.calls).not.toContain("store.replaceContent");
    },
  );
});

describe("two updates of the same preset", () => {
  it("answers 409 PRESET_CHANGED to the one whose read of the preset is overtaken, and writes only the first", async () => {
    const firstAdministrator = await administrator("first@example.test");
    const secondAdministrator = await administrator("second@example.test");
    const preset = plantPresetOf();
    const first = await plantWorkingCopyOf(preset.id, firstAdministrator);
    const second = await plantWorkingCopyOf(preset.id, secondAdministrator);
    holdEveryReadUntilTwoHaveRead(2);

    const [firstAnswer, secondAnswer] = await Promise.all([
      put(first.id, { cookie: cookieOf(first, firstAdministrator) }),
      put(second.id, { cookie: cookieOf(second, secondAdministrator) }),
    ]);

    const statuses = [firstAnswer.status, secondAnswer.status].sort();
    expect(statuses).toEqual([200, 409]);
    const loser = firstAnswer.status === 409 ? firstAnswer : secondAnswer;
    expect(await jsonOf(loser)).toMatchObject({ code: "PRESET_CHANGED" });
    expect(presetRow(preset.id).contentRevision).toBe(2);
    expect(presetWorld.fake.heldAuditEvents()).toHaveLength(1);
  });

  function holdEveryReadUntilTwoHaveRead(readers: number): void {
    let arrived = 0;
    let release: () => void = () => undefined;
    const bothHaveRead = new Promise<void>((resolve) => {
      release = resolve;
    });
    presetWorld.afterContentRead = async () => {
      arrived += 1;
      if (arrived === readers) release();
      await bothHaveRead;
    };
  }
});

describe("the store's other race refusals", () => {
  it("answers 409 PRESET_ROOM_DIFFERS when the room changed between the read and the write", async () => {
    const session = await administrator();
    const { copy, cookie } = await boundPair(session);
    vi.spyOn(presetWorld.fake, "replaceContent").mockResolvedValue({
      kind: "room-differs",
    });

    const answer = await put(copy.id, { cookie });

    expect(answer.status).toBe(409);
    expect(await jsonOf(answer)).toMatchObject({ code: "PRESET_ROOM_DIFFERS" });
  });

  it("answers the design-not-found response, byte for byte, when the preset was removed between the read and the write", async () => {
    const session = await administrator();
    const { copy, cookie } = await boundPair(session);
    vi.spyOn(presetWorld.fake, "replaceContent").mockResolvedValue({
      kind: "preset-not-found",
    });

    const answer = await put(copy.id, { cookie });

    expect(await wireOf(answer)).toBe(
      await wireOf(designNotFoundResponse(copy.id)),
    );
  });

  it("answers 503, never a saved update, to a result the route does not know", async () => {
    const session = await administrator();
    const { copy, cookie } = await boundPair(session);
    vi.spyOn(presetWorld.fake, "replaceContent").mockResolvedValue({
      kind: "something-new",
    } as unknown as ReplacePresetContentResult);

    const answer = await put(copy.id, { cookie });

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).not.toHaveProperty("contentRevision");
  });

  it("answers the design-not-found response when no live session stands behind the write", async () => {
    const session = await administrator();
    const { copy, cookie } = await boundPair(session);
    vi.spyOn(presetWorld.fake, "replaceContent").mockRejectedValue(
      new StaffPresetStoreError("replace a preset's content", "not-recorded"),
    );

    const answer = await put(copy.id, { cookie });

    expect(await wireOf(answer)).toBe(
      await wireOf(designNotFoundResponse(copy.id)),
    );
  });

  it("answers 503 with no detail when the store gave no trustworthy answer, and writes nothing", async () => {
    const session = await administrator();
    const { preset, copy, cookie } = await boundPair(session);
    const before = presetRow(preset.id);
    vi.spyOn(presetWorld.fake, "replaceContent").mockRejectedValue(
      new StaffPresetStoreError("replace a preset's content", "database", {
        cause: new Error(DRIVER_FAILURE_MARKER),
      }),
    );

    const answer = await put(copy.id, { cookie });

    expect(answer.status).toBe(503);
    expect(await answer.text()).not.toContain(DRIVER_FAILURE_MARKER);
    expect(presetRow(preset.id)).toEqual(before);
  });
});

describe("the whole room, walls, height and corner, is held equal", () => {
  type Facet = "width" | "depth" | "height" | "corner";
  const FACETS: readonly Facet[] = ["width", "depth", "height", "corner"];
  const OFFSETS_MM = [-100, -1, 1, 100] as const;

  /** The facets perturbed, each wall by the same non-zero offset: an empty set is the one room that is equal. */
  function perturbedRoom(
    facets: readonly Facet[],
    offsetMm: number,
  ): Design["room"] {
    const { room } = EDITED_DESIGN;
    const moved = (facet: Facet, value: number) =>
      facets.includes(facet) ? value + offsetMm : value;
    return {
      ...room,
      widthMm: moved("width", room.widthMm),
      depthMm: moved("depth", room.depthMm),
      heightMm: moved("height", room.heightMm),
      ...(facets.includes("corner")
        ? { cornerDirection: "right" as const }
        : {}),
    };
  }

  it("(property) succeeds only when no wall, no height and no corner direction differs, and otherwise answers as an unknown design and writes nothing", async () => {
    const session = await administrator();
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(preset.id, session);
    const notFound = await wireOf(designNotFoundResponse(copy.id));

    await fc.assert(
      fc.asyncProperty(
        fc.subarray([...FACETS]),
        fc.constantFrom(...OFFSETS_MM),
        async (facets, offsetMm) => {
          storeDesign(copy.id, {
            ...EDITED_DESIGN,
            room: perturbedRoom(facets, offsetMm),
          });
          const before = presetRow(preset.id);

          const answer = await put(copy.id, {
            cookie: cookieOf(copy, session),
            json: validUpdateBody({
              expectedContentRevision: before.contentRevision,
            }),
          });

          if (facets.length === 0) {
            expect(answer.status).toBe(200);
          } else {
            expect(await wireOf(answer)).toBe(notFound);
            expect(presetRow(preset.id)).toEqual(before);
          }
        },
      ),
      {
        numRuns: 60,
        examples: [
          [[], 1],
          [["width"], 1],
          [["depth"], -1],
          [["height"], 100],
          [["corner"], 1],
        ],
      },
    );
  });

  it("reads an explicit left-hand corner as the preset's absent one: that is the same room", async () => {
    const session = await administrator();
    const preset = plantPresetOf();
    const copy = await plantWorkingCopyOf(preset.id, session, {
      ...EDITED_DESIGN,
      room: { ...EDITED_DESIGN.room, cornerDirection: "left" },
    });

    const answer = await put(copy.id, { cookie: cookieOf(copy, session) });

    expect(answer.status).toBe(200);
  });
});

describe("the update bucket", () => {
  it("is 120 an hour, provisional, and the 121st update is a 429 that asks no store", async () => {
    expect(STAFF_PRESET_UPDATE_PER_ACCOUNT_HOUR_FIGURE).toBe(120);
    const session = await administrator();
    const { copy, cookie } = await boundPair(session);
    limiterLedger.preload(
      POLICY_NAME,
      STAFF_PRESET_UPDATE_PER_ACCOUNT_HOUR_FIGURE,
    );

    const refused = await put(copy.id, { cookie });

    expect(refused.status).toBe(429);
    expectAWaitWithinTheWindowOf(refused, POLICY_NAME);
    expect(presetWorld.calls).toEqual([]);
    expect(presetWorld.fake.heldAuditEvents()).toEqual([]);
  });

  it("fails closed: a bucket that cannot be counted updates nothing and leaks no driver text", async () => {
    const session = await administrator();
    const { preset, copy, cookie } = await boundPair(session);
    const before = presetRow(preset.id);
    limiterLedger.unavailable.add(POLICY_NAME);

    const answer = await put(copy.id, { cookie });

    expect(answer.status).toBe(503);
    expect(await answer.text()).not.toContain(DRIVER_FAILURE_MARKER);
    expect(presetRow(preset.id)).toEqual(before);
  });
});
