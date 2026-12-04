// **Guards that the desktop Step 1 footer rules declare `align-items: center`** — M7C wave C1
// slice S1, FB-007 and FB-009 (frames: D1B `:190`; since the owner's ruling of 2026-12-03, frame C1's
// footer too). The shape screen and its footer are gone: the one-screen form's footer is
// `.dimensionsFooter`, a column on the phone and a row on the desktop. It pins the declaration in the two
// desktop rules and is the guard a pull request runs. It does not prove the controls are centred: a
// child's `align-self` would leave this green, though a later rule overriding `align-items` no longer does. Computed
// layout is measured by `tests/e2e/qa-m7c-c1-footer-centring.adversarial.desktop.e2e.spec.ts`.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { declarationsFor } from "../support/css-declarations";

const ROOM_CSS = readFileSync(
  resolve(import.meta.dirname, "../../src/room/room.module.css"),
  "utf8",
);
const DESKTOP = "@media (min-width: 900px)";

/** Every declaration of the property on the footer, anywhere in the sheet, as `[media, value]`. The whole list, so
 *  that a later desktop rule undoing the first is a second entry rather than text the first rule still holds. */
function declaredOn(
  className: string,
  property: string,
): readonly (readonly [string, string])[] {
  return declarationsFor(ROOM_CSS, className, property).map(
    ({ media, value }) => [media, value] as const,
  );
}

describe("the desktop Step 1 footers", () => {
  it("centres the dimensions and composition footers' controls on the cross axis", () => {
    expect(declaredOn("dimensionsFooter", "align-items")).toEqual([
      [DESKTOP, "center"],
    ]);
    expect(declaredOn("composeFooter", "align-items")).toEqual([
      [DESKTOP, "center"],
    ]);
  });

  it("keeps the frame's 88 px height, which the centring is measured against", () => {
    expect(declaredOn("dimensionsFooter", "height")).toEqual([
      [DESKTOP, "88px"],
    ]);
    expect(declaredOn("composeFooter", "height")).toEqual([[DESKTOP, "88px"]]);
  });

  it("stacks the status line over the button on the phone and sets them side by side on the desktop", () => {
    // Frame M0 puts the line above a full-width button; frame C1 puts it left of the button.
    expect(declaredOn("dimensionsFooter", "flex-direction")).toEqual([
      ["", "column"],
      [DESKTOP, "row"],
    ]);
  });

  it("leaves no rule for the shape screen's footer, which the one-screen form replaced", () => {
    expect(declaredOn("footer", "align-items")).toEqual([]);
    expect(declaredOn("footer", "height")).toEqual([]);
  });
});
