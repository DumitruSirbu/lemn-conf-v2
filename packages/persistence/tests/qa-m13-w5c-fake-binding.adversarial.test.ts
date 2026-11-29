import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { StaffPresetStoreError } from "../src/staff-preset-store.js";
import type { BindWorkingCopyResult } from "../src/staff-preset-store.js";
import { newFakeStaffPresetWorld } from "./support/fake-staff-preset-world.js";
import type { FakeStaffPresetWorld } from "./support/fake-staff-preset-world.js";
import type { DeadSessionKind } from "./support/qa-m13-w1b-attack-contract.js";
import {
  ID_SHAPE,
  NAMED_NOT_IDS,
  NOT_STRINGS,
  idCandidate,
  validId,
} from "./support/qa-m13-w5c-id-candidates.js";
import { rejectionOf } from "./support/rejection-of.js";

/**
 * Adversarial tests of `FakeStaffPresetStore`'s working-copy binding: the order in which it judges a call, ids of every
 * near-miss shape, what a caller cannot choose, and a model of bindings against presets that leave and return.
 */
const NO_SUCH_PRESET_ID = "Z".repeat(21);
const DEAD_KINDS: readonly (DeadSessionKind | "revoked")[] = [
  "expired",
  "idle",
  "predates-a-password-change",
  "revoked",
];

async function deadMember(world: FakeStaffPresetWorld, kind: string) {
  return kind === "revoked"
    ? world.aStaffMemberWhoseSessionIsRevoked()
    : world.aStaffMemberWhoseSessionIs(kind as DeadSessionKind);
}

function required<Value>(value: Value | undefined): Value {
  if (value === undefined) throw new Error("the test expected a value");
  return value;
}

async function failureOf(
  pending: Promise<unknown>,
): Promise<StaffPresetStoreError> {
  const failure = await rejectionOf(pending);
  expect(failure).toBeInstanceOf(StaffPresetStoreError);
  return failure as StaffPresetStoreError;
}

describe("the fake judges a binding in the order the statement does", () => {
  it.each(DEAD_KINDS)(
    "answers not-recorded for a %s session whatever the preset and the design are, and changes nothing held",
    async (kind) => {
      const world = newFakeStaffPresetWorld();
      const live = await world.aStaffMember();
      const presetId = await world.aPreset();
      const boundDesign = world.aDesignId();
      await world.store.bindWorkingCopy({
        session: live.session,
        designId: boundDesign,
        presetId,
      });
      const dead = await deadMember(world, kind);
      const held = world.fake.heldWorkingCopies();

      for (const [designId, aPresetId] of [
        [world.aDesignId(), presetId],
        [world.aDesignId(), NO_SUCH_PRESET_ID],
        [boundDesign, presetId],
        [boundDesign, NO_SUCH_PRESET_ID],
      ] as const) {
        const failure = await failureOf(
          world.store.bindWorkingCopy({
            session: dead.session,
            designId,
            presetId: aPresetId,
          }),
        );

        expect(failure.failure).toBe("not-recorded");
      }
      expect(world.fake.heldWorkingCopies()).toEqual(held);
      expect(world.fake.heldAuditEvents()).toEqual([]);
    },
  );

  it.each(DEAD_KINDS)(
    "answers invalid-request, not not-recorded, for a malformed id from a %s session: judging comes first",
    async (kind) => {
      const world = newFakeStaffPresetWorld();
      const dead = await deadMember(world, kind);
      const presetId = await world.aPreset();

      const failures = [
        await failureOf(
          world.store.bindWorkingCopy({
            session: dead.session,
            designId: "../x",
            presetId,
          }),
        ),
        await failureOf(
          world.store.bindWorkingCopy({
            session: dead.session,
            designId: world.aDesignId(),
            presetId: "../x",
          }),
        ),
      ];

      expect(failures.map(({ failure }) => failure)).toEqual([
        "invalid-request",
        "invalid-request",
      ]);
      expect(world.fake.heldWorkingCopies()).toEqual([]);
    },
  );
});

describe("the fake and the ids of a binding, against the shape of an id", () => {
  it.each(NAMED_NOT_IDS)(
    "refuses a design id of %s and holds nothing",
    async (_name, designId) => {
      const world = newFakeStaffPresetWorld();
      const staff = await world.aStaffMember();
      const presetId = await world.aPreset();

      const failure = await failureOf(
        world.store.bindWorkingCopy({
          session: staff.session,
          designId,
          presetId,
        }),
      );

      expect(failure).toMatchObject({
        failure: "invalid-request",
        refusal: "DESIGN_ID_NOT_WELL_FORMED",
      });
      expect(world.fake.heldWorkingCopies()).toEqual([]);
      expect(await world.store.bindingOf(designId)).toEqual({ kind: "none" });
    },
  );

  it.each([...NAMED_NOT_IDS, ...NOT_STRINGS])(
    "refuses a preset id of %s and holds nothing",
    async (_name, presetId) => {
      const world = newFakeStaffPresetWorld();
      const staff = await world.aStaffMember();

      const failure = await failureOf(
        world.store.bindWorkingCopy({
          session: staff.session,
          designId: world.aDesignId(),
          presetId: presetId as string,
        }),
      );

      expect(failure).toMatchObject({ refusal: "PRESET_ID_NOT_WELL_FORMED" });
      expect(world.fake.heldWorkingCopies()).toEqual([]);
    },
  );

  it.each(NOT_STRINGS)(
    "refuses %s as a design id and reads it as no binding",
    async (_name, designId) => {
      const world = newFakeStaffPresetWorld();
      const staff = await world.aStaffMember();
      const presetId = await world.aPreset();

      const failure = await failureOf(
        world.store.bindWorkingCopy({
          session: staff.session,
          designId: designId as string,
          presetId,
        }),
      );

      expect(failure).toMatchObject({ refusal: "DESIGN_ID_NOT_WELL_FORMED" });
      expect(await world.store.bindingOf(designId as string)).toEqual({
        kind: "none",
      });
    },
  );

  it("over every candidate near the shape, binds a design exactly when its id is of the shape, and a preset id of the shape that names nothing is preset-not-found", async () => {
    await fc.assert(
      fc.asyncProperty(idCandidate, idCandidate, async (designId, presetId) => {
        const world = newFakeStaffPresetWorld();
        const staff = await world.aStaffMember();
        const outcome = await world.store
          .bindWorkingCopy({ session: staff.session, designId, presetId })
          .catch((error: unknown) => error);

        if (!ID_SHAPE.test(designId)) {
          expect(outcome).toMatchObject({
            failure: "invalid-request",
            refusal: "DESIGN_ID_NOT_WELL_FORMED",
          });
        } else if (!ID_SHAPE.test(presetId)) {
          expect(outcome).toMatchObject({
            failure: "invalid-request",
            refusal: "PRESET_ID_NOT_WELL_FORMED",
          });
        } else {
          expect(outcome).toEqual({ kind: "preset-not-found" });
        }
        expect(world.fake.heldWorkingCopies()).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });

  it("over every design id of the shape, binds it and reads it back by the same id and no other", async () => {
    await fc.assert(
      fc.asyncProperty(validId, validId, async (designId, otherDesignId) => {
        const world = newFakeStaffPresetWorld();
        const staff = await world.aStaffMember();
        const presetId = await world.aPreset();

        const result = await world.store.bindWorkingCopy({
          session: staff.session,
          designId,
          presetId,
        });

        expect(result).toEqual({ kind: "bound" });
        expect(await world.store.bindingOf(designId)).toEqual({
          kind: "bound",
          presetId,
        });
        if (otherDesignId !== designId) {
          expect(await world.store.bindingOf(otherDesignId)).toEqual({
            kind: "none",
          });
        }
      }),
      { numRuns: 100 },
    );
  });
});

describe("what a caller cannot choose in the fake", () => {
  it("records the live session's account whatever account members the request and the session carry", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const bystander = await world.aStaffMember();
    const presetId = await world.aPreset();
    const designId = world.aDesignId();
    const injected = {
      accountId: bystander.accountId,
      createdByAccountId: bystander.accountId,
      actorAccountId: bystander.accountId,
    };

    await world.store.bindWorkingCopy({
      session: { ...staff.session, ...injected },
      designId,
      presetId,
      ...injected,
    } as Parameters<typeof world.store.bindWorkingCopy>[0]);

    expect(await world.bindingRowsOf(designId)).toEqual([
      { presetId, createdByAccountId: staff.accountId },
    ]);
  });

  it("reads each member of a request once", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset();
    const designId = world.aDesignId();
    const reads = { design: 0, preset: 0 };

    await world.store.bindWorkingCopy({
      session: staff.session,
      get designId() {
        reads.design += 1;
        return reads.design === 1 ? designId : "../changed";
      },
      get presetId() {
        reads.preset += 1;
        return reads.preset === 1 ? presetId : "../changed";
      },
    });

    expect(reads).toEqual({ design: 1, preset: 1 });
    expect(await world.bindingRowsOf(designId)).toEqual([
      { presetId, createdByAccountId: staff.accountId },
    ]);
  });

  it("holds copies: changing what heldWorkingCopies answered does not change a binding", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset();
    const designId = world.aDesignId();
    await world.store.bindWorkingCopy({
      session: staff.session,
      designId,
      presetId,
    });

    const [held] = world.fake.heldWorkingCopies();
    (held as { presetId: string }).presetId = NO_SUCH_PRESET_ID;

    expect(await world.store.bindingOf(designId)).toEqual({
      kind: "bound",
      presetId,
    });
  });
});

type Operation =
  | {
      readonly kind: "bind";
      readonly design: number;
      readonly preset: number;
      readonly member: number;
    }
  | { readonly kind: "remove"; readonly preset: number }
  | { readonly kind: "return"; readonly preset: number }
  | { readonly kind: "flip"; readonly preset: number }
  | { readonly kind: "read"; readonly design: number };

const COUNT = 3;
const index = fc.integer({ min: 0, max: COUNT - 1 });
const operation: fc.Arbitrary<Operation> = fc.oneof(
  fc.record({
    kind: fc.constant("bind" as const),
    design: index,
    preset: index,
    member: fc.integer({ min: 0, max: 1 }),
  }),
  fc.record({ kind: fc.constant("remove" as const), preset: index }),
  fc.record({ kind: fc.constant("return" as const), preset: index }),
  fc.record({ kind: fc.constant("flip" as const), preset: index }),
  fc.record({ kind: fc.constant("read" as const), design: index }),
);

interface ModelBinding {
  readonly presetIndex: number;
  readonly memberIndex: number;
}

describe("bindings against presets that are removed, hidden and returned, checked against a model", () => {
  it("answers each call as a model of one binding per design and a binding that answers only for a live preset does", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(operation, { minLength: 1, maxLength: 25 }),
        async (operations) => {
          const world = newFakeStaffPresetWorld();
          const members = [
            await world.aStaffMember(),
            await world.aStaffMember(),
          ];
          const presets = [
            await world.aPreset(),
            await world.aPreset(),
            await world.aPreset(),
          ];
          const designs = [
            world.aDesignId(),
            world.aDesignId(),
            world.aDesignId(),
          ];
          const planted = world.fake.heldPresets();
          const isPresent = new Set([0, 1, 2]);
          const bindings = new Map<number, ModelBinding>();

          for (const step of operations) {
            if (step.kind === "bind") {
              const result = await world.store.bindWorkingCopy({
                session: members[step.member]?.session as never,
                designId: designs[step.design] ?? "",
                presetId: presets[step.preset] ?? "",
              });

              let expected: BindWorkingCopyResult["kind"] = "bound";
              if (!isPresent.has(step.preset)) expected = "preset-not-found";
              else if (bindings.has(step.design)) expected = "already-bound";
              if (expected === "bound") {
                bindings.set(step.design, {
                  presetIndex: step.preset,
                  memberIndex: step.member,
                });
              }
              expect(result.kind).toBe(expected);
            } else if (step.kind === "remove") {
              world.fake.unplant(presets[step.preset] ?? "");
              isPresent.delete(step.preset);
            } else if (step.kind === "return") {
              if (!isPresent.has(step.preset)) {
                const row = planted.find(
                  ({ id }) => id === presets[step.preset],
                );
                world.fake.plant(required(row));
                isPresent.add(step.preset);
              }
            } else if (step.kind === "flip") {
              if (isPresent.has(step.preset)) {
                const status = await world.statusOf(presets[step.preset] ?? "");
                await world.store.setVisibility({
                  session: members[0]?.session as never,
                  presetId: presets[step.preset] ?? "",
                  status: status === "hidden" ? "published" : "hidden",
                });
              }
            }

            for (const [designIndex, design] of designs.entries()) {
              const held = bindings.get(designIndex);
              const expectedRead =
                held !== undefined && isPresent.has(held.presetIndex)
                  ? { kind: "bound", presetId: presets[held.presetIndex] }
                  : { kind: "none" };
              expect(await world.store.bindingOf(design)).toEqual(expectedRead);
            }
          }

          expect(
            world.fake
              .heldWorkingCopies()
              .map(({ designId, presetId, createdByAccountId }) => ({
                designId,
                presetId,
                createdByAccountId,
              })),
          ).toEqual(
            [...bindings].map(([designIndex, held]) => ({
              designId: designs[designIndex],
              presetId: presets[held.presetIndex],
              createdByAccountId: members[held.memberIndex]?.accountId,
            })),
          );
        },
      ),
      { numRuns: 150 },
    );
  });

  it("answers bound again when a removed preset returns under its own id, because the row never left", async () => {
    const world = newFakeStaffPresetWorld();
    const staff = await world.aStaffMember();
    const presetId = await world.aPreset();
    const [saved] = world.fake.heldPresets();
    const designId = world.aDesignId();
    await world.store.bindWorkingCopy({
      session: staff.session,
      designId,
      presetId,
    });

    world.fake.unplant(presetId);
    const whileGone = await world.store.bindingOf(designId);
    world.fake.plant(required(saved));

    expect(whileGone).toEqual({ kind: "none" });
    expect(await world.store.bindingOf(designId)).toEqual({
      kind: "bound",
      presetId,
    });
  });
});
