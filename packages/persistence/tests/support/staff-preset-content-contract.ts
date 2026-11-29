import { fc } from "@fast-check/vitest";
import {
  paletteFinish,
  presetNameFactsOf,
  readPresetAuditEntry,
} from "@lemnaria/configurator-domain";
import type { Design, Finish } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import type { PresetShape } from "../../src/preset-repository.js";
import type {
  ReplacePresetContentRequest,
  ReplacePresetContentResult,
  StaffPresetFailure,
  StaffPresetRefusal,
} from "../../src/staff-preset-store.js";
import { designInRoomOf } from "./staff-preset-fixtures.js";
import {
  failureOf,
  liveOrder,
  withWorld,
} from "./staff-preset-store-contract.js";
import type {
  PresetsWorld,
  StaffMember,
} from "./staff-preset-store-contract.js";

/** What `replaceContent` does to a preset, written once so the fake and the test database answer the same. */
export interface ContentContractOptions {
  readonly propertyRuns: number;
  readonly longestCommandSequence: number;
  readonly testTimeoutMs: number;
}

const NEW_IMAGE = Uint8Array.of(9, 8, 7, 6);
const NEW_IMAGE_HEX = "09080706";
const NEW_IMAGE_TYPE = "image/webp";
const NEW_NAME = "Noua mea bucatarie";
const OLD_NAME = "Veche";
const A_FREE_COLOUR: Finish = { kind: "free-colour", value: "#b8c4a1" };
/**
 * A finish the reference kitchen's own material offers and that is not its default (`pal.alb`). A read goes through
 * `migrateDesign`, which rewrites a finish the material does not offer to the material's default, so a read-back asserted
 * on `A_FREE_COLOUR` (a PAL kitchen offers palette entries only) reads back the default, not what was written.
 */
const AN_OFFERED_FINISH: Finish = paletteFinish("pal.antracit");
const UNKNOWN_PRESET_ID = "Y".repeat(21);
const SHAPES: readonly PresetShape[] = ["L", "linear", "U"];
/** Far from the positions another file plants, so a placed preset here collides with none. */
const PLACED_AT = 900_071;

type Replacement = ReplacePresetContentRequest;

function replacementOf(
  staff: StaffMember,
  presetId: string,
  expectedRevision: number,
  content: Partial<
    Pick<Replacement, "design" | "typedName" | "thumbnail" | "thumbnailType">
  > = {},
): Replacement {
  return {
    session: staff.session,
    presetId,
    expectedRevision,
    design: content.design ?? designInRoomOf("L"),
    ...(content.typedName === undefined
      ? {}
      : { typedName: content.typedName }),
    thumbnail: content.thumbnail ?? NEW_IMAGE,
    thumbnailType: content.thumbnailType ?? NEW_IMAGE_TYPE,
  };
}

function presetAt<Item>(items: readonly Item[], index: number): Item {
  const found = items[index];
  if (found === undefined) throw new Error(`nothing at ${String(index)}`);
  return found;
}

export function describeReplaceContentContract(
  suiteName: string,
  newWorld: () => Promise<PresetsWorld>,
  options: ContentContractOptions,
): void {
  describeWhatIsWritten(suiteName, newWorld);
  describeWhatIsRefused(suiteName, newWorld);
  describeWhatIsLeftAlone(suiteName, newWorld);
  describeTheRevisionProperty(suiteName, newWorld, options);
}

function describeWhatIsWritten(
  suiteName: string,
  newWorld: () => Promise<PresetsWorld>,
): void {
  describe(`${suiteName}: replaceContent writes`, () => {
    it("replaces the document, name, image and finish, moves the revision to 2, and writes one preset-edited row naming the preset", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset({ typedName: OLD_NAME });
        const design = designInRoomOf("L", { finish: A_FREE_COLOUR });
        expect(presetNameFactsOf(design).finish).toEqual(A_FREE_COLOUR);

        const result = await world.store.replaceContent(
          replacementOf(staff, presetId, 1, { design, typedName: NEW_NAME }),
        );

        expect(result).toEqual({ kind: "replaced", revision: 2 });
        expect(await world.contentOf(presetId)).toEqual({
          revision: 2,
          typedName: NEW_NAME,
          thumbnailHex: NEW_IMAGE_HEX,
          thumbnailType: NEW_IMAGE_TYPE,
          finish: A_FREE_COLOUR,
          documentShape: "L",
        });
        const events = await world.auditEventsOf(staff.accountId);
        expect(events).toHaveLength(1);
        const [event] = events;
        expect(event).toMatchObject({
          action: "preset-edited",
          designId: null,
          detail: { presetId },
        });
        expect(
          readPresetAuditEntry(event?.action, event?.detail),
        ).toMatchObject({ ok: true });
      });
    });

    it("reads back, from one call, the document and the revision a replacement wrote, for a hidden preset too", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset({
          typedName: OLD_NAME,
          status: "hidden",
        });
        const design = designInRoomOf("L", { finish: AN_OFFERED_FINISH });
        await world.store.replaceContent(
          replacementOf(staff, presetId, 1, { design, typedName: NEW_NAME }),
        );

        const lookup = await world.store.loadLiveContent(presetId);

        expect(lookup.kind).toBe("found");
        if (lookup.kind !== "found") return;
        expect(lookup.content.contentRevision).toBe(2);
        expect(lookup.content.typedName).toBe(NEW_NAME);
        expect(lookup.content.design.room).toEqual(design.room);
        expect(lookup.content.design.settings?.finish).toEqual(
          AN_OFFERED_FINISH,
        );
      });
    });

    it("reads back an unoffered stored finish as the material's default", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset();
        const design = designInRoomOf("L", { finish: A_FREE_COLOUR });
        await world.store.replaceContent(
          replacementOf(staff, presetId, 1, { design }),
        );

        const lookup = await world.store.loadLiveContent(presetId);

        expect(lookup.kind).toBe("found");
        if (lookup.kind !== "found") return;
        expect(lookup.content.design.settings?.finish).toEqual(
          paletteFinish("pal.alb"),
        );
      });
    });

    it("reads back no content for a preset that is not there", async () => {
      await withWorld(newWorld, async (world) => {
        expect(await world.store.loadLiveContent(UNKNOWN_PRESET_ID)).toEqual({
          kind: "none",
        });
      });
    });

    it("stores a cleared name as null and does not keep the old one", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset({ typedName: OLD_NAME });

        const result = await world.store.replaceContent(
          replacementOf(staff, presetId, 1),
        );

        expect(result.kind).toBe("replaced");
        expect((await world.contentOf(presetId))?.typedName).toBeNull();
      });
    });

    it("stores the finish the design's name would carry, whichever it resolves to", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset();
        const design = designInRoomOf("L");

        await world.store.replaceContent(
          replacementOf(staff, presetId, 1, { design }),
        );

        expect((await world.contentOf(presetId))?.finish).toEqual(
          presetNameFactsOf(design).finish ?? null,
        );
      });
    });

    it("edits a hidden preset, which stays hidden", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset({ status: "hidden" });

        const result = await world.store.replaceContent(
          replacementOf(staff, presetId, 1),
        );

        expect(result).toEqual({ kind: "replaced", revision: 2 });
        expect(await world.statusOf(presetId)).toBe("hidden");
      });
    });

    it("answers one replaced to each of two editors racing from the same revision, and revision-changed to the other", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset();
        const rival = world.anotherStore();

        const results = await Promise.all([
          world.store.replaceContent(
            replacementOf(staff, presetId, 1, { typedName: "Prima" }),
          ),
          rival.replaceContent(
            replacementOf(staff, presetId, 1, { typedName: "A doua" }),
          ),
        ]);

        expect(results.map(({ kind }) => kind).sort()).toEqual([
          "replaced",
          "revision-changed",
        ]);
        expect((await world.contentOf(presetId))?.revision).toBe(2);
        expect(await world.auditEventsOf(staff.accountId)).toHaveLength(1);
      });
    });
  });
}

function describeWhatIsRefused(
  suiteName: string,
  newWorld: () => Promise<PresetsWorld>,
): void {
  describe(`${suiteName}: replaceContent changes nothing`, () => {
    const DIFFERENT_ROOMS: readonly [string, Design][] = [
      ["a shape the preset is not", designInRoomOf("U")],
      ["a wall A one millimetre off", designInRoomOf("L", { aMm: 3201 })],
      ["a height one millimetre off", designInRoomOf("L", { heightMm: 2601 })],
    ];

    it.each(DIFFERENT_ROOMS)(
      "answers room-differs for %s, and the preset and the audit log are as they were",
      async (_name, design) => {
        await withWorld(newWorld, async (world) => {
          const staff = await world.aStaffMember();
          const presetId = await world.aPreset({ typedName: OLD_NAME });
          const before = await world.contentOf(presetId);

          const result = await world.store.replaceContent(
            replacementOf(staff, presetId, 1, { design, typedName: NEW_NAME }),
          );

          expect(result).toEqual({ kind: "room-differs" });
          expect(await world.contentOf(presetId)).toEqual(before);
          expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
        });
      },
    );

    it("answers revision-changed when the revision is not the one the editor held, and nothing is written", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset({ typedName: OLD_NAME });
        const before = await world.contentOf(presetId);

        const result = await world.store.replaceContent(
          replacementOf(staff, presetId, 2, { typedName: NEW_NAME }),
        );

        expect(result).toEqual({ kind: "revision-changed" });
        expect(await world.contentOf(presetId)).toEqual(before);
        expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
      });
    });

    it("refuses a second edit from the revision the first one left, and takes it from the new one", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset();
        await world.store.replaceContent(
          replacementOf(staff, presetId, 1, { typedName: "Prima" }),
        );

        const stale = await world.store.replaceContent(
          replacementOf(staff, presetId, 1, { typedName: "A doua" }),
        );
        const current = await world.store.replaceContent(
          replacementOf(staff, presetId, 2, { typedName: "A treia" }),
        );

        expect(stale).toEqual({ kind: "revision-changed" });
        expect(current).toEqual({ kind: "replaced", revision: 3 });
        expect((await world.contentOf(presetId))?.typedName).toBe("A treia");
      });
    });

    it("tells a stale revision before a different room, in the gate's order, when both are wrong", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset();

        const result = await world.store.replaceContent(
          replacementOf(staff, presetId, 5, { design: designInRoomOf("U") }),
        );

        expect(result).toEqual({ kind: "revision-changed" });
      });
    });

    it("answers preset-not-found for an id no live preset has", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();

        const result = await world.store.replaceContent(
          replacementOf(staff, UNKNOWN_PRESET_ID, 1),
        );

        expect(result).toEqual({ kind: "preset-not-found" });
        expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
      });
    });

    it("changes nothing and writes no row when the session was revoked, whatever the call would have done", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMemberWhoseSessionIsRevoked();
        const presetId = await world.aPreset({ typedName: OLD_NAME });
        const before = await world.contentOf(presetId);

        for (const id of [presetId, UNKNOWN_PRESET_ID]) {
          const failure = await failureOf(
            world.store.replaceContent(replacementOf(staff, id, 1)),
          );
          expect(failure.failure).toBe<StaffPresetFailure>("not-recorded");
        }

        expect(await world.contentOf(presetId)).toEqual(before);
        expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
      });
    });

    const UNSENDABLE: readonly [
      string,
      (staff: StaffMember) => Replacement,
      StaffPresetRefusal,
    ][] = [
      [
        "a revision of 0",
        (staff) => replacementOf(staff, "X".repeat(21), 0),
        "REVISION_NOT_WELL_FORMED",
      ],
      [
        "a fractional revision",
        (staff) => replacementOf(staff, "X".repeat(21), 1.5),
        "REVISION_NOT_WELL_FORMED",
      ],
      [
        "a revision past the integer column",
        (staff) => replacementOf(staff, "X".repeat(21), 2_147_483_647),
        "REVISION_NOT_WELL_FORMED",
      ],
      [
        "a malformed id",
        (staff) => replacementOf(staff, "../x", 1),
        "PRESET_ID_NOT_WELL_FORMED",
      ],
      [
        "an empty typed name",
        (staff) => replacementOf(staff, "X".repeat(21), 1, { typedName: "" }),
        "CONTENT_NOT_STORABLE",
      ],
      [
        "an image of no bytes",
        (staff) =>
          replacementOf(staff, "X".repeat(21), 1, {
            thumbnail: new Uint8Array(),
          }),
        "CONTENT_NOT_STORABLE",
      ],
    ];

    it.each(UNSENDABLE)(
      "refuses %s before any statement, as an invalid request that names no value",
      async (_name, build, refusal) => {
        await withWorld(newWorld, async (world) => {
          const staff = await world.aStaffMember();

          const failure = await failureOf(
            world.store.replaceContent(build(staff)),
          );

          expect(failure.failure).toBe<StaffPresetFailure>("invalid-request");
          expect(failure.refusal).toBe(refusal);
          expect(await world.auditEventsOf(staff.accountId)).toEqual([]);
        });
      },
    );
  });
}

function describeWhatIsLeftAlone(
  suiteName: string,
  newWorld: () => Promise<PresetsWorld>,
): void {
  describe(`${suiteName}: replaceContent leaves alone`, () => {
    it("the id, the room columns, the creation time, the status and the position", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset({
          shape: "U",
          status: "hidden",
          sortPosition: PLACED_AT,
        });
        const columnsBefore = await world.roomAndIdentityOf(presetId);

        const result = await world.store.replaceContent(
          replacementOf(staff, presetId, 1, { design: designInRoomOf("U") }),
        );

        expect(result.kind).toBe("replaced");
        expect(await world.roomAndIdentityOf(presetId)).toBe(columnsBefore);
        expect(await world.statusOf(presetId)).toBe("hidden");
        expect((await world.storedPositions()).get(presetId)).toBe(PLACED_AT);
      });
    });

    it("the order of the other presets", async () => {
      await withWorld(newWorld, async (world) => {
        const staff = await world.aStaffMember();
        const first = await world.aPreset({ ageRank: 1 });
        await world.aPreset({ ageRank: 2 });
        const orderBefore = await liveOrder(world.store);

        await world.store.replaceContent(replacementOf(staff, first, 1));

        expect(await liveOrder(world.store)).toEqual(orderBefore);
      });
    });
  });
}

type Attempt = "current" | "stale" | "other-room";

type Command =
  | {
      readonly kind: "replace";
      readonly index: number;
      readonly attempt: Attempt;
    }
  | { readonly kind: "visibility"; readonly index: number }
  | {
      readonly kind: "move";
      readonly index: number;
      readonly toPosition: number;
    };

const LIBRARY_SIZE = SHAPES.length;

function anyCommand(): fc.Arbitrary<Command> {
  const index = fc.integer({ min: 0, max: LIBRARY_SIZE - 1 });
  return fc.oneof(
    fc.record({
      kind: fc.constant("replace" as const),
      index,
      attempt: fc.constantFrom<Attempt>("current", "stale", "other-room"),
    }),
    fc.record({ kind: fc.constant("visibility" as const), index }),
    fc.record({
      kind: fc.constant("move" as const),
      index,
      toPosition: fc.integer({ min: 1, max: 1_000 }),
    }),
  );
}

/** What each attempt must be answered with, from the revision the model holds: the model is written apart from the store. */
function expectedAnswer(
  attempt: Attempt,
  revision: number,
): ReplacePresetContentResult {
  if (attempt === "current")
    return { kind: "replaced", revision: revision + 1 };
  if (attempt === "stale") return { kind: "revision-changed" };
  return { kind: "room-differs" };
}

function describeTheRevisionProperty(
  suiteName: string,
  newWorld: () => Promise<PresetsWorld>,
  options: ContentContractOptions,
): void {
  describe(`${suiteName}: the revision`, () => {
    it(
      "moves only through a replaceContent that replaced, by one each time, with hides, shows and moves interleaved",
      async () => {
        await fc.assert(
          fc.asyncProperty(
            fc.array(anyCommand(), {
              minLength: 1,
              maxLength: options.longestCommandSequence,
            }),
            async (commands) => {
              await withWorld(newWorld, async (world) => {
                await runCommandsAgainstTheModel(world, commands);
              });
            },
          ),
          { numRuns: options.propertyRuns },
        );
      },
      options.testTimeoutMs,
    );
  });
}

async function runCommandsAgainstTheModel(
  world: PresetsWorld,
  commands: readonly Command[],
): Promise<void> {
  const staff = await world.aStaffMember();
  const ids: string[] = [];
  for (const shape of SHAPES) ids.push(await world.aPreset({ shape }));
  const revisions = SHAPES.map(() => 1);
  let replacedSoFar = 0;

  for (const command of commands) {
    const id = presetAt(ids, command.index);
    if (command.kind === "replace") {
      const shape = presetAt(SHAPES, command.index);
      const revision = presetAt(revisions, command.index);
      const sent = command.attempt === "stale" ? revision + 1 : revision;
      const room =
        command.attempt === "other-room"
          ? presetAt(SHAPES, (command.index + 1) % LIBRARY_SIZE)
          : shape;
      const result = await world.store.replaceContent(
        replacementOf(staff, id, sent, { design: designInRoomOf(room) }),
      );
      expect(result).toEqual(expectedAnswer(command.attempt, revision));
      if (result.kind === "replaced") {
        revisions[command.index] = revision + 1;
        replacedSoFar += 1;
      }
    } else if (command.kind === "visibility") {
      const isHidden = (await world.statusOf(id)) === "hidden";
      await world.store.setVisibility({
        session: staff.session,
        presetId: id,
        status: isHidden ? "published" : "hidden",
      });
    } else {
      const order = await liveOrder(world.store);
      await world.store.moveTo({
        session: staff.session,
        presetId: id,
        toPosition: Math.min(command.toPosition, order.length),
        expectedOrder: order,
      });
    }

    for (const [index, presetId] of ids.entries()) {
      expect((await world.contentOf(presetId))?.revision).toBe(
        presetAt(revisions, index),
      );
    }
    const edits = (await world.auditEventsOf(staff.accountId)).filter(
      ({ action }) => action === "preset-edited",
    );
    expect(edits).toHaveLength(replacedSoFar);
  }
}
