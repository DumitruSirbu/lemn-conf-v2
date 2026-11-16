// W8a QA RED 2: a value outside a closed vocabulary does not survive, whatever parsed the document before. An optional
// member is dropped and the rest of the kitchen is kept; a required one (a wall, the room's shape) refuses the whole
// projection with `NOT_A_CLOSED_VALUE`, and no identifier is minted for a refused document.
import { describe, expect, it, vi } from "vitest";

import type { Design } from "../../src/design.js";
import {
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
} from "../../src/fixtures/kitchen-l-design.js";
import {
  presetFromCustomerDesign,
  type CustomerDesignProjectionContext,
} from "../../src/preset/preset-from-customer-design.js";

const PLANTED = "PLANTED:";

const A_COLUMN = {
  wall: "A",
  alongMm: 400,
  widthMm: 300,
  y0Mm: 0,
  topMm: 820,
  depthMm: 600,
} as const;

function contextWithCounter(): CustomerDesignProjectionContext {
  let minted = 0;
  return {
    catalog: KITCHEN_L_BODY_CATALOG,
    heldMaterialTierIds: [],
    heldHardwareTierIds: [],
    freshPlacementId: () => `fresh-${String(minted++)}`,
    occurredAt: "2030-01-02T03:04:05.678Z",
  };
}

function projectedOf(design: Design): Design {
  const projection = presetFromCustomerDesign(design, contextWithCounter());
  if (!projection.ok) throw new Error("the projection was refused");
  return projection.design;
}

function withFirstBody(
  change: (body: Record<string, unknown>) => void,
): Design {
  const design = structuredClone(KITCHEN_L_DESIGN);
  const [first] = design.placements;
  if (first === undefined) throw new Error("no body");
  change(first.body as unknown as Record<string, unknown>);
  return design;
}

describe("an optional member outside its vocabulary is dropped, and the rest of the kitchen is kept", () => {
  it.each([
    [
      "a free colour that is not #rrggbb",
      { kind: "free-colour", value: `${PLANTED} Ion` },
    ],
    [
      "a palette entry that is not declared",
      { kind: "palette-entry", entryId: `${PLANTED}x` },
    ],
    ["a finish of a kind that is not one", { kind: `${PLANTED}kind` }],
  ])("a body finish that is %s", (_what, finish) => {
    const input = withFirstBody((body) => {
      body["finish"] = finish;
    });

    const output = projectedOf(input);

    expect(output.placements[0]?.body).not.toHaveProperty("finish");
    expect(output.placements[0]?.body.buildId).toBe(
      input.placements[0]?.body.buildId,
    );
    expect(JSON.stringify(output)).not.toContain(PLANTED);
  });

  it("a body handle that is not steel, black or push; a kitchen's handle, top-row handle and finish likewise", () => {
    const input: Design = {
      ...withFirstBody((body) => {
        body["handle"] = `${PLANTED}handle`;
      }),
      settings: {
        cabinetDepthMm: 600,
        handle: `${PLANTED}h` as never,
        topRowHandle: `${PLANTED}t` as never,
        finish: { kind: "free-colour", value: PLANTED },
      },
    };

    const output = projectedOf(input);

    expect(output.placements[0]?.body).not.toHaveProperty("handle");
    expect(output.settings).toStrictEqual({ cabinetDepthMm: 600 });
  });

  it("a corner direction that is not left or right", () => {
    const input: Design = {
      ...KITCHEN_L_DESIGN,
      room: {
        ...KITCHEN_L_DESIGN.room,
        cornerDirection: `${PLANTED}d` as never,
      },
    };

    const output = projectedOf(input);

    expect(output.room).not.toHaveProperty("cornerDirection");
    expect(output.room.widthMm).toBe(KITCHEN_L_DESIGN.room.widthMm);
  });
});

describe("a required member outside its vocabulary refuses the whole projection", () => {
  it.each([
    [
      "a placement's wall",
      (design: Design) => {
        (design.placements[0] as { wall: string }).wall = `${PLANTED}wall`;
      },
    ],
    [
      "an empty column's wall",
      (design: Design) => {
        design.emptyColumns = [
          { ...A_COLUMN, wall: `${PLANTED}wall` as never },
        ];
      },
    ],
    [
      "a column extent's wall",
      (design: Design) => {
        design.columnExtents = [
          { ...A_COLUMN, wall: `${PLANTED}wall` as never },
        ];
      },
    ],
    [
      "the room's shape",
      (design: Design) => {
        (design.room as { shape: string }).shape = `${PLANTED}shape`;
      },
    ],
  ])("%s, minting no identifier", (_what, plant) => {
    const input = structuredClone(KITCHEN_L_DESIGN);
    plant(input);
    const context = contextWithCounter();
    const mint = vi.fn(context.freshPlacementId);

    const outcome = presetFromCustomerDesign(input, {
      ...context,
      freshPlacementId: mint,
    });

    expect(outcome).toEqual({ ok: false, code: "NOT_A_CLOSED_VALUE" });
    expect(mint).not.toHaveBeenCalled();
  });

  it("asks the catalogue first: a body it does not hold is UNKNOWN_BUILD_ID even beside a wall outside its enum", () => {
    const input = withFirstBody((body) => {
      body["buildId"] = `${PLANTED}build`;
    });
    (input.placements[1] as { wall: string }).wall = `${PLANTED}wall`;

    expect(presetFromCustomerDesign(input, contextWithCounter())).toEqual({
      ok: false,
      code: "UNKNOWN_BUILD_ID",
    });
  });
});
