// M7B U5 S1, acceptance criterion 3 (backlog 76): which walls a shape has is one fact, the domain's
// `wallsOf`, and the form's field list and the picture's pins must both agree with it.
//
// `requiredFieldsFor` derives from `wallsOf`; the picture's pin table (`room-shape-pictures.ts`) is written by
// hand from the design's frames, so this file is what fails when either drifts from the domain: it walks **every shape the type names** —
// `EVERY_SHAPE` is a `Record<RoomShape, …>`, so a fourth shape is a compile error here before it is a
// test that never ran — and checks the form's fields, the picture's pins and the parser's marked
// fields against the domain's answer, each independently of the others.
import { wallsOf, type RoomShape } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { roomShapePicture } from "@/room/room-shape-pictures";
import { parseRoomUrlState, requiredFieldsFor } from "@/room/room-url-state";

const EVERY_SHAPE = {
  linear: true,
  L: true,
  U: true,
} as const satisfies Readonly<Record<RoomShape, true>>;

const SHAPES = Object.keys(EVERY_SHAPE) as readonly RoomShape[];

describe.each(SHAPES)("%s: one enumeration of its walls", (shape) => {
  const walls = wallsOf(shape);

  it("has at least wall A, so the tests below are not vacuous", () => {
    expect(walls).toContain("A");
  });

  it("is entered in one field per wall the domain gives it, then the height", () => {
    expect(requiredFieldsFor(shape)).toEqual([
      ...walls.map((wall) => `wall${wall}`),
      "height",
    ]);
  });

  it("is pinned on its picture at exactly the walls the domain gives it", () => {
    const { pins } = roomShapePicture(shape, "left");

    expect(Object.keys(pins)).toEqual([...walls]);
  });

  it("is asked, at 1B, for exactly the fields the domain's walls name", () => {
    const state = parseRoomUrlState({ shape });

    expect(state.substate).toBe("1B");
    if (state.substate !== "1B") return;
    const asked = state.markedFields.filter((field) => field !== "direction");
    expect(asked).toEqual([...requiredFieldsFor(shape)]);
  });
});

describe("the enumeration is the domain's, not a copy the web keeps", () => {
  it("has a shape with more walls than another, so the walls really do differ by shape", () => {
    const counts = SHAPES.map((shape) => wallsOf(shape).length);

    expect(new Set(counts).size).toBe(SHAPES.length);
  });
});
