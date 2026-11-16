import { fc } from "@fast-check/vitest";
import { readPresetAuditEntry } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { MAX_STAFF_AUDIT_IDLE_LIFETIME_SECONDS } from "../src/staff-audit-store.js";
import {
  STAFF_PRESET_LIST_CEILING,
  StaffPresetStoreError,
  deletedEntryOf,
  editedEntryOf,
  judgeVisibilityRequest,
  orderAfterMove,
  planDeletion,
  planMove,
  planReplacement,
  visibilityEntryOf,
} from "../src/staff-preset-store.js";
import type {
  DeletePresetRequest,
  MovePresetRequest,
  ReplacePresetContentRequest,
} from "../src/staff-preset-store.js";
import { designInRoomOf } from "./support/staff-preset-fixtures.js";

const SESSION = {
  sessionTokenHash: "a".repeat(64),
  idleLifetimeSeconds: {
    client: 2_592_000,
    operator: 43_200,
    administrator: 43_200,
  },
};
const idOf = (index: number) => index.toString().padStart(21, "0");
const ORDER = [idOf(1), idOf(2), idOf(3), idOf(4)];

function aMove(overrides: Partial<MovePresetRequest> = {}): MovePresetRequest {
  return {
    session: SESSION,
    presetId: idOf(3),
    toPosition: 1,
    expectedOrder: ORDER,
    ...overrides,
  };
}

function refusalOf(call: () => unknown): unknown {
  try {
    call();
  } catch (failure) {
    expect(failure).toBeInstanceOf(StaffPresetStoreError);
    expect(failure).toMatchObject({ failure: "invalid-request" });
    return (failure as StaffPresetStoreError).refusal;
  }
  throw new Error("expected the request to be refused");
}

describe("orderAfterMove", () => {
  const anyMove = fc
    .integer({ min: 1, max: STAFF_PRESET_LIST_CEILING })
    .chain((size) =>
      fc.record({
        size: fc.constant(size),
        moverIndex: fc.integer({ min: 0, max: size - 1 }),
        toPosition: fc.integer({ min: 1, max: size }),
      }),
    );

  it("is a permutation with the preset at its place and every other preset in its relative order, for any valid move", () => {
    fc.assert(
      fc.property(anyMove, ({ size, moverIndex, toPosition }) => {
        const order = Array.from({ length: size }, (_n, index) => idOf(index));
        const mover = order[moverIndex] ?? "";

        const after = orderAfterMove(order, mover, toPosition);

        expect([...after].sort()).toEqual([...order].sort());
        expect(after.indexOf(mover) + 1).toBe(toPosition);
        expect(after.filter((id) => id !== mover)).toEqual(
          order.filter((id) => id !== mover),
        );
      }),
    );
  });

  it("changes nothing for a move to the place the preset already has", () => {
    expect(orderAfterMove(ORDER, idOf(3), 3)).toEqual(ORDER);
  });

  it.each([
    [idOf(1), 4, [idOf(2), idOf(3), idOf(4), idOf(1)]],
    [idOf(4), 1, [idOf(4), idOf(1), idOf(2), idOf(3)]],
    [idOf(2), 3, [idOf(1), idOf(3), idOf(2), idOf(4)]],
  ])("moves %s to place %i", (presetId, toPosition, expected) => {
    expect(orderAfterMove(ORDER, presetId, toPosition)).toEqual(expected);
  });
});

describe("planMove", () => {
  it("names the places the preset leaves and takes, and the order after", () => {
    expect(planMove(aMove())).toMatchObject({
      presetId: idOf(3),
      from: 3,
      to: 1,
      expectedOrder: ORDER,
      nextOrder: [idOf(3), idOf(1), idOf(2), idOf(4)],
    });
  });

  it("holds copies: a later write to the caller's order or session changes nothing it planned", () => {
    const expectedOrder = [...ORDER];
    const session = {
      sessionTokenHash: SESSION.sessionTokenHash,
      idleLifetimeSeconds: { ...SESSION.idleLifetimeSeconds },
    };

    const plan = planMove(aMove({ expectedOrder, session }));
    expectedOrder.reverse();
    session.idleLifetimeSeconds.operator = 1;

    expect(plan.expectedOrder).toEqual(ORDER);
    expect(plan.session.idleLifetimeSeconds.operator).toBe(43_200);
  });

  it("reads the order and the session once, so a getter cannot answer differently after the check", () => {
    let orderReads = 0;
    const request = {
      ...aMove(),
      get expectedOrder() {
        orderReads += 1;
        return orderReads === 1 ? ORDER : [idOf(9)];
      },
    };

    const plan = planMove(request);

    expect(plan.expectedOrder).toEqual(ORDER);
    expect(orderReads).toBe(1);
  });

  it.each([
    [
      "a preset that is not in the order",
      { presetId: idOf(9) },
      "PRESET_NOT_IN_ORDER",
    ],
    ["an empty order", { expectedOrder: [] }, "PRESET_NOT_IN_ORDER"],
    ["a place of zero", { toPosition: 0 }, "POSITION_NOT_IN_ORDER"],
    ["a place past the end", { toPosition: 5 }, "POSITION_NOT_IN_ORDER"],
    ["a fractional place", { toPosition: 1.5 }, "POSITION_NOT_IN_ORDER"],
    [
      "a place that is not a number",
      { toPosition: "1" as unknown as number },
      "POSITION_NOT_IN_ORDER",
    ],
    [
      "an id twice",
      { expectedOrder: [...ORDER, idOf(1)] },
      "ORDER_NOT_WELL_FORMED",
    ],
    [
      "a malformed id in the order",
      { expectedOrder: [...ORDER, "short"] },
      "ORDER_NOT_WELL_FORMED",
    ],
    [
      "an order that is not a list",
      { expectedOrder: "abc" as unknown as string[] },
      "ORDER_NOT_WELL_FORMED",
    ],
    ["a malformed preset id", { presetId: "x" }, "PRESET_ID_NOT_WELL_FORMED"],
  ])("refuses %s", (_name, overrides, refusal) => {
    expect(refusalOf(() => planMove(aMove(overrides)))).toBe(refusal);
  });

  it("refuses an order one longer than the ceiling, and accepts one of exactly the ceiling", () => {
    const ids = Array.from({ length: STAFF_PRESET_LIST_CEILING + 1 }, (_n, i) =>
      idOf(i),
    );

    expect(
      refusalOf(() =>
        planMove(aMove({ presetId: ids[0] ?? "", expectedOrder: ids })),
      ),
    ).toBe("ORDER_TOO_LONG");
    expect(
      planMove(
        aMove({ presetId: ids[0] ?? "", expectedOrder: ids.slice(0, -1) }),
      ).nextOrder,
    ).toHaveLength(STAFF_PRESET_LIST_CEILING);
  });

  it.each([
    [
      "a hash that is not 64 hexadecimal characters",
      { ...SESSION, sessionTokenHash: "nope" },
    ],
    [
      "an idle lifetime of zero",
      {
        ...SESSION,
        idleLifetimeSeconds: { ...SESSION.idleLifetimeSeconds, operator: 0 },
      },
    ],
    [
      "a role without an idle lifetime",
      { ...SESSION, idleLifetimeSeconds: { client: 1, operator: 1 } },
    ],
    [
      "an idle lifetime past the longest the audit store bounds",
      {
        ...SESSION,
        idleLifetimeSeconds: {
          ...SESSION.idleLifetimeSeconds,
          administrator: MAX_STAFF_AUDIT_IDLE_LIFETIME_SECONDS + 1,
        },
      },
    ],
  ])("refuses a session with %s", (_name, session) => {
    expect(
      refusalOf(() => planMove(aMove({ session: session as never }))),
    ).toBe("SESSION_NOT_WELL_FORMED");
  });
});

function aDeletion(
  overrides: Partial<DeletePresetRequest> = {},
): DeletePresetRequest {
  return {
    session: SESSION,
    presetId: idOf(3),
    expectedOrder: ORDER,
    ...overrides,
  };
}

describe("planDeletion", () => {
  it("names the order that remains and the place the preset had in the order seen", () => {
    expect(planDeletion(aDeletion())).toMatchObject({
      presetId: idOf(3),
      from: 3,
      expectedOrder: ORDER,
      remaining: [idOf(1), idOf(2), idOf(4)],
    });
  });

  it("plans an empty order that remains for the only preset", () => {
    expect(
      planDeletion(aDeletion({ presetId: idOf(1), expectedOrder: [idOf(1)] })),
    ).toMatchObject({ from: 1, remaining: [] });
  });

  it("holds copies: a later write to the caller's order or session changes nothing it planned", () => {
    const expectedOrder = [...ORDER];
    const session = {
      sessionTokenHash: SESSION.sessionTokenHash,
      idleLifetimeSeconds: { ...SESSION.idleLifetimeSeconds },
    };

    const plan = planDeletion(aDeletion({ expectedOrder, session }));
    expectedOrder.reverse();
    session.idleLifetimeSeconds.operator = 1;

    expect(plan.expectedOrder).toEqual(ORDER);
    expect(plan.remaining).toEqual([idOf(1), idOf(2), idOf(4)]);
    expect(plan.session.idleLifetimeSeconds.operator).toBe(43_200);
  });

  it("reads the order once, so a getter cannot answer differently after the check", () => {
    let orderReads = 0;
    const request = {
      ...aDeletion(),
      get expectedOrder() {
        orderReads += 1;
        return orderReads === 1 ? ORDER : [idOf(9)];
      },
    };

    const plan = planDeletion(request);

    expect(plan.expectedOrder).toEqual(ORDER);
    expect(orderReads).toBe(1);
  });

  it.each([
    [
      "a preset that is not in the order",
      { presetId: idOf(9) },
      "PRESET_NOT_IN_ORDER",
    ],
    ["an empty order", { expectedOrder: [] }, "PRESET_NOT_IN_ORDER"],
    [
      "an id twice",
      { expectedOrder: [...ORDER, idOf(1)] },
      "ORDER_NOT_WELL_FORMED",
    ],
    [
      "a malformed id in the order",
      { expectedOrder: [...ORDER, "short"] },
      "ORDER_NOT_WELL_FORMED",
    ],
    [
      "an order that is not a list",
      { expectedOrder: "abc" as unknown as string[] },
      "ORDER_NOT_WELL_FORMED",
    ],
    ["a malformed preset id", { presetId: "x" }, "PRESET_ID_NOT_WELL_FORMED"],
  ])("refuses %s", (_name, overrides, refusal) => {
    expect(refusalOf(() => planDeletion(aDeletion(overrides)))).toBe(refusal);
  });

  it("names the operation it was refused for, so a refused delete is not reported as a refused move", () => {
    try {
      planDeletion(aDeletion({ presetId: idOf(9) }));
    } catch (failure) {
      expect(failure).toMatchObject({ operation: "delete a preset" });
      return;
    }
    throw new Error("expected the request to be refused");
  });

  it("refuses an order one longer than the ceiling, and accepts one of exactly the ceiling", () => {
    const ids = Array.from({ length: STAFF_PRESET_LIST_CEILING + 1 }, (_n, i) =>
      idOf(i),
    );

    expect(
      refusalOf(() =>
        planDeletion(aDeletion({ presetId: ids[0] ?? "", expectedOrder: ids })),
      ),
    ).toBe("ORDER_TOO_LONG");
    expect(
      planDeletion(
        aDeletion({ presetId: ids[0] ?? "", expectedOrder: ids.slice(0, -1) }),
      ).remaining,
    ).toHaveLength(STAFF_PRESET_LIST_CEILING - 1);
  });

  it("refuses a session that is not well formed", () => {
    expect(
      refusalOf(() =>
        planDeletion(
          aDeletion({ session: { ...SESSION, sessionTokenHash: "nope" } }),
        ),
      ),
    ).toBe("SESSION_NOT_WELL_FORMED");
  });

  it("leaves the order that remains as the order seen without the preset, for any order and any member", () => {
    const anyDeletion = fc
      .integer({ min: 1, max: STAFF_PRESET_LIST_CEILING })
      .chain((size) =>
        fc.record({
          size: fc.constant(size),
          targetIndex: fc.integer({ min: 0, max: size - 1 }),
        }),
      );

    fc.assert(
      fc.property(anyDeletion, ({ size, targetIndex }) => {
        const order = Array.from({ length: size }, (_n, index) => idOf(index));
        const presetId = order[targetIndex] ?? "";

        const plan = planDeletion(
          aDeletion({ presetId, expectedOrder: order }),
        );

        expect(plan.from).toBe(targetIndex + 1);
        expect(plan.remaining).toEqual([
          ...order.slice(0, targetIndex),
          ...order.slice(targetIndex + 1),
        ]);
      }),
    );
  });
});

describe("deletedEntryOf", () => {
  it("names the preset and the place it had, as an entry the domain reads back", () => {
    const entry = deletedEntryOf(idOf(3), 3);

    expect(entry).toEqual({
      action: "preset-deleted",
      detail: { presetId: idOf(3), from: 3 },
    });
    expect(readPresetAuditEntry(entry.action, entry.detail)).toEqual({
      ok: true,
      entry,
    });
  });
});

describe("judgeVisibilityRequest and visibilityEntryOf", () => {
  it("names a hide and a show by their own audit action, with the preset in the detail", () => {
    expect(visibilityEntryOf(idOf(1), "hidden")).toEqual({
      action: "preset-hidden",
      detail: { presetId: idOf(1) },
    });
    expect(visibilityEntryOf(idOf(1), "published")).toEqual({
      action: "preset-shown",
      detail: { presetId: idOf(1) },
    });
  });

  it("refuses a status outside the two a preset can have, and a malformed id", () => {
    expect(
      refusalOf(() =>
        judgeVisibilityRequest({
          session: SESSION,
          presetId: idOf(1),
          status: "deleted" as never,
        }),
      ),
    ).toBe("STATUS_NOT_LISTED");
    expect(
      refusalOf(() =>
        judgeVisibilityRequest({
          session: SESSION,
          presetId: "x",
          status: "hidden",
        }),
      ),
    ).toBe("PRESET_ID_NOT_WELL_FORMED");
  });
});

describe("planReplacement", () => {
  function aReplacement(
    overrides: Partial<ReplacePresetContentRequest> = {},
  ): ReplacePresetContentRequest {
    return {
      session: SESSION,
      presetId: idOf(1),
      expectedRevision: 1,
      design: designInRoomOf("U"),
      typedName: "Mea",
      thumbnail: Uint8Array.of(1, 2, 255),
      thumbnailType: "image/png",
      ...overrides,
    };
  }

  it("takes the room the update must find from the design's own room, a wall the shape lacks being absent", () => {
    expect(planReplacement(aReplacement()).room).toEqual({
      shape: "U",
      walls: { aMm: 3200, bMm: 2400, cMm: 2800 },
      heightMm: 2600,
    });
    expect(
      planReplacement(aReplacement({ design: designInRoomOf("linear") })).room,
    ).toEqual({ shape: "linear", walls: { aMm: 3200 }, heightMm: 2600 });
  });

  it("takes the finish from the design, as the generated name would, and the image as hex", () => {
    const plan = planReplacement(aReplacement());

    expect(JSON.parse(plan.finishJson ?? "null")).toEqual({
      kind: "palette-entry",
      entryId: "pal.alb",
    });
    expect(plan.thumbnailHex).toBe("0102ff");
    expect(plan.documentJson).toBe(JSON.stringify(designInRoomOf("U")));
  });

  it("plans an absent typed name as null, which is a cleared name and not the old one kept", () => {
    const nameless: ReplacePresetContentRequest = {
      session: SESSION,
      presetId: idOf(1),
      expectedRevision: 1,
      design: designInRoomOf("U"),
      thumbnail: Uint8Array.of(1),
      thumbnailType: "image/png",
    };

    expect(planReplacement(nameless).typedName).toBeNull();
    expect(planReplacement(aReplacement()).typedName).toBe("Mea");
  });

  it.each([
    ["a revision of 0", { expectedRevision: 0 }, "REVISION_NOT_WELL_FORMED"],
    [
      "a negative revision",
      { expectedRevision: -1 },
      "REVISION_NOT_WELL_FORMED",
    ],
    [
      "a fractional revision",
      { expectedRevision: 1.5 },
      "REVISION_NOT_WELL_FORMED",
    ],
    [
      "a revision that is not a number",
      { expectedRevision: "1" as never },
      "REVISION_NOT_WELL_FORMED",
    ],
    [
      "a revision whose successor would not fit the column",
      { expectedRevision: 2_147_483_647 },
      "REVISION_NOT_WELL_FORMED",
    ],
    ["a malformed id", { presetId: "x" }, "PRESET_ID_NOT_WELL_FORMED"],
    ["an empty typed name", { typedName: "" }, "CONTENT_NOT_STORABLE"],
    [
      "a typed name with a control character",
      { typedName: "a\u0007b" },
      "CONTENT_NOT_STORABLE",
    ],
    [
      "an image of no bytes",
      { thumbnail: new Uint8Array() },
      "CONTENT_NOT_STORABLE",
    ],
    [
      "an image type outside the three",
      { thumbnailType: "image/gif" as never },
      "CONTENT_NOT_STORABLE",
    ],
    ["a design with no room", { design: {} as never }, "CONTENT_NOT_STORABLE"],
  ] as const)("refuses %s", (_name, overrides, code) => {
    const refusal = refusalOf(() =>
      planReplacement(
        aReplacement(overrides as Partial<ReplacePresetContentRequest>),
      ),
    );

    expect(refusal).toBe(code);
  });

  it("names the preset alone in its audit entry", () => {
    expect(editedEntryOf(idOf(1))).toEqual({
      action: "preset-edited",
      detail: { presetId: idOf(1) },
    });
  });
});
