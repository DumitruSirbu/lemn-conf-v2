// How long the phone sheet's open section lives (DEVELOPMENT-SPEC §10.1). The store's own discriminator: `select` and
// `deselect` write a selection and leave the design alone, every applied command writes both, so a new selection on
// the same design is a pick and a new selection on a new design is a command.
import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import type { SectionIndexEntry } from "@/panel/panel-model";
import {
  sheetStateAfter,
  sheetStateAt,
  sheetStateWithin,
  type SheetObservation,
  type SheetState,
} from "@/panel/use-sheet-section";

const DESIGN: Design = KITCHEN_L_DESIGN;
/** A different object, as every applied command produces. */
const EDITED_DESIGN: Design = { ...KITCHEN_L_DESIGN };

const cabinet = (id: string): SheetObservation["selection"] => ({
  kind: "placement",
  id,
});
const slot = (id: string): SheetObservation["selection"] => ({
  kind: "void",
  id,
});

function openAt(id: string, design: Design = DESIGN): SheetState {
  return {
    ...sheetStateAt({ selection: cabinet(id), design }),
    openKind: "handle",
  };
}

/** What the panel paints for a state over a body's section index. */
const shownOf = (state: SheetState, index: readonly SectionIndexEntry[]) =>
  sheetStateWithin(state, index).openKind;

const INDEX: readonly SectionIndexEntry[] = [
  { kind: "replace", label: "r", count: 3 },
  { kind: "finish", label: "f" },
  { kind: "handle", label: "h" },
];

const REPLACE_ONLY: readonly SectionIndexEntry[] = [
  { kind: "replace", label: "r" },
];

describe("the sheet when something is picked", () => {
  it("opens collapsed on a cabinet", () => {
    const state = sheetStateAt({ selection: cabinet("p1"), design: DESIGN });

    expect(shownOf(state, INDEX)).toBeUndefined();
  });

  it("opens at its one section on an empty slot", () => {
    const state = sheetStateAt({ selection: slot("v1"), design: DESIGN });

    expect(shownOf(state, REPLACE_ONLY)).toBe("replace");
  });

  it("picking another cabinet closes the section the previous one had open", () => {
    const next = sheetStateAfter(openAt("p1"), {
      selection: cabinet("p2"),
      design: DESIGN,
    });

    expect(shownOf(next, INDEX)).toBeUndefined();
  });

  it("selecting again after a deselect opens collapsed, though the panel never unmounted", () => {
    const deselected = sheetStateAfter(openAt("p1"), {
      selection: null,
      design: DESIGN,
    });

    const reselected = sheetStateAfter(deselected, {
      selection: cabinet("p1"),
      design: DESIGN,
    });

    expect(shownOf(reselected, INDEX)).toBeUndefined();
  });

  it("tapping the cabinet that is already selected leaves the open section where it is", () => {
    const state = openAt("p1");

    const next = sheetStateAfter(state, {
      selection: cabinet("p1"),
      design: DESIGN,
    });

    expect(next).toBe(state);
  });
});

describe("the sheet when a command runs", () => {
  it("keeps the open section through a swap, which mints a new placement id", () => {
    const next = sheetStateAfter(openAt("p1"), {
      selection: cabinet("p99"),
      design: EDITED_DESIGN,
    });

    expect(shownOf(next, INDEX)).toBe("handle");
  });

  it("keeps the open section when the design changes under the same selection", () => {
    const next = sheetStateAfter(openAt("p1"), {
      selection: cabinet("p1"),
      design: EDITED_DESIGN,
    });

    expect(shownOf(next, INDEX)).toBe("handle");
  });

  it("closes when a command leaves nothing selected, so the next pick is collapsed", () => {
    const cleared = sheetStateAfter(openAt("p1"), {
      selection: null,
      design: EDITED_DESIGN,
    });

    const picked = sheetStateAfter(cleared, {
      selection: cabinet("p1"),
      design: EDITED_DESIGN,
    });

    expect(shownOf(picked, INDEX)).toBeUndefined();
  });

  it("opens at its one section when removing a cabinet leaves a slot selected", () => {
    const next = sheetStateAfter(openAt("p1"), {
      selection: slot("v1"),
      design: EDITED_DESIGN,
    });

    expect(shownOf(next, REPLACE_ONLY)).toBe("replace");
  });

  it("keeps the replace list open when inserting into a slot selects the new body", () => {
    const inSlot = sheetStateAt({ selection: slot("v1"), design: DESIGN });

    const inserted = sheetStateAfter(inSlot, {
      selection: cabinet("p50"),
      design: EDITED_DESIGN,
    });

    expect(shownOf(inserted, INDEX)).toBe("replace");
  });
});

describe("the section that is shown", () => {
  it("is none when the body in front of the customer no longer offers it", () => {
    const state = openAt("p1");
    const withoutHandle = INDEX.filter((entry) => entry.kind !== "handle");

    expect(shownOf(state, withoutHandle)).toBeUndefined();
  });

  it("does not come back on a later body that offers it again", () => {
    const withoutHandle = INDEX.filter((entry) => entry.kind !== "handle");
    const settledOnTheBodyWithoutIt = sheetStateWithin(
      openAt("p1"),
      withoutHandle,
    );

    const laterBody = sheetStateAfter(settledOnTheBodyWithoutIt, {
      selection: cabinet("p2"),
      design: EDITED_DESIGN,
    });

    expect(shownOf(laterBody, INDEX)).toBeUndefined();
  });

  it("is the same state object while the section is offered, so no render is spent on it", () => {
    const state = openAt("p1");

    expect(sheetStateWithin(state, INDEX)).toBe(state);
  });
});
