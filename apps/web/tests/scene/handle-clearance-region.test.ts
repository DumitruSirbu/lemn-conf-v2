// What the handles keep clear of is read off the element the chrome hands over, in the canvas's own pixels. The
// elements are stand-ins that answer the three questions the measurement asks, with boxes in page coordinates.
import { describe, expect, it } from "vitest";

import { measureClearance } from "@/scene/handle-clearance-region";

interface PageBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

function standIn(box: PageBox, extra: object = {}): HTMLElement {
  return {
    getBoundingClientRect: () => ({
      ...box,
      right: box.left + box.width,
      bottom: box.top + box.height,
    }),
    ...extra,
  } as unknown as HTMLElement;
}

function canvasAt(box: PageBox): HTMLElement {
  return standIn(box, { clientWidth: box.width, clientHeight: box.height });
}

describe("measuring what the handles keep clear of", () => {
  it("gives the box relative to the canvas it is positioned in, not to the page", () => {
    const canvas = canvasAt({ left: 0, top: 56, width: 1020, height: 800 });
    const card = standIn(
      { left: 24, top: 56 + 644, width: 300, height: 132 },
      { offsetParent: canvas },
    );

    expect(measureClearance(card)).toEqual({
      covers: [{ left: 24, top: 644, right: 324, bottom: 776 }],
      canvas: { widthPx: 1020, heightPx: 800 },
    });
  });

  it("gives nothing for an element that is not drawn (no offset parent, as `display: none` leaves it)", () => {
    const hidden = standIn(
      { left: 0, top: 0, width: 300, height: 132 },
      { offsetParent: null },
    );

    expect(measureClearance(hidden)).toBeUndefined();
  });

  it("gives nothing for a box with no area", () => {
    const canvas = canvasAt({ left: 0, top: 0, width: 1440, height: 900 });
    const empty = standIn(
      { left: 24, top: 700, width: 0, height: 0 },
      { offsetParent: canvas },
    );

    expect(measureClearance(empty)).toBeUndefined();
  });
});
