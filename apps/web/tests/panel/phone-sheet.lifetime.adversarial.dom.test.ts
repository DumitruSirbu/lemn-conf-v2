// @vitest-environment happy-dom
//
// What can end or change the phone sheet's open section from outside the panel, and what the section index does when
// a body stops offering the section that is open. `phone-sheet.dom.test.ts` covers the customer's own presses, a
// swap, a settings change and a remove; this file drives the store actions it never calls (a server copy taken, a
// reload, a save acknowledgement, a swap into a body without the open section) and the transitions between a
// cabinet, a slot and a cabinet again.
//
// happy-dom applies no CSS-module rule: what is asserted is the markup the stylesheet reads.
import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/use-content", async () => {
  const { ro } = await import("../support/romanian-content");
  return { useContent: () => ro };
});

import { useConfiguratorStore } from "@/store/configurator-store";

import {
  mountPhoneSheetRig,
  OTHER_CABINET_ID,
  SELECTED_ID,
  selectPlacement,
  selectVoid,
  type PhoneSheetRig,
} from "../support/phone-sheet-rig";

let rig: PhoneSheetRig;

beforeEach(() => {
  rig = mountPhoneSheetRig();
});

afterEach(() => {
  rig.unmount();
});

/** The same kitchen as a different object, as every copy that arrives from elsewhere is. */
function copyOf(design: Design): Design {
  return { ...design, placements: [...design.placements] };
}

function withoutPlacement(design: Design, id: string): Design {
  return {
    ...design,
    placements: design.placements.filter((placement) => placement.id !== id),
  };
}

const designNow = () => useConfiguratorStore.getState().design;

describe("a design that arrives from elsewhere while a section is open", () => {
  it("keeps the section open when the server's copy is taken and still holds the selected cabinet", () => {
    rig.open({ isClearingNeighbours: false });
    rig.press("section-nav-handle");
    const stored = copyOf(designNow());

    act(() => {
      useConfiguratorStore.getState().applyWriteAccess({
        designId: rig.designId,
        canWrite: true,
        stored: { design: stored, revision: "9" },
      });
    });

    expect(designNow()).toBe(stored);
    expect(useConfiguratorStore.getState().selection?.id).toBe(SELECTED_ID);
    expect(rig.markedButtons()).toEqual(["section-nav-handle"]);
    expect(rig.sheet()).toBe("open");
  });

  it("closes the panel when the server's copy has no such cabinet, and the next pick opens collapsed", () => {
    rig.open({ isClearingNeighbours: false });
    rig.press("section-nav-handle");
    const stored = withoutPlacement(designNow(), SELECTED_ID);

    act(() => {
      useConfiguratorStore.getState().applyWriteAccess({
        designId: rig.designId,
        canWrite: true,
        stored: { design: stored, revision: "9" },
      });
    });
    expect(rig.has("editor-panel")).toBe(false);
    selectPlacement(OTHER_CABINET_ID);

    expect(rig.sheet()).toBe("collapsed");
    expect(rig.markedButtons()).toEqual([]);
  });

  it("is not moved by a save acknowledgement or by any save status", () => {
    rig.open({ isClearingNeighbours: false });
    rig.press("section-nav-finish");

    act(() => {
      const store = useConfiguratorStore.getState();
      store.setSaveStatus("saving");
      store.applySaved({
        id: rig.designId,
        revision: "2",
        savedDesign: copyOf(designNow()),
      });
      store.setSaveStatus("idle");
    });

    expect(rig.markedButtons()).toEqual(["section-nav-finish"]);
    expect(rig.sheet()).toBe("open");
    expect(rig.shownKinds()).toEqual(["finish"]);
    expect(designNow().placements).toEqual(KITCHEN_L_DESIGN.placements);
  });

  it("closes the panel when the design is loaded again, and the same cabinet then opens collapsed", () => {
    rig.open({ isClearingNeighbours: false });
    rig.press("section-nav-handle");

    act(() => {
      useConfiguratorStore.getState().hydrate({
        design: copyOf(KITCHEN_L_DESIGN),
        designId: rig.designId,
        revision: "5",
        canWrite: true,
      });
    });
    expect(rig.has("editor-panel")).toBe(false);
    selectPlacement(SELECTED_ID);

    expect(rig.sheet()).toBe("collapsed");
    expect(rig.markedButtons()).toEqual([]);
  });

  it("closes the panel when another design replaces this one, whose ids may mean other bodies", () => {
    rig.open({ isClearingNeighbours: false });
    rig.press("section-nav-width");

    act(() => {
      useConfiguratorStore.getState().hydrate({
        design: withoutPlacement(KITCHEN_L_DESIGN, "p0"),
        designId: "another-design",
        revision: "1",
        canWrite: true,
      });
    });
    selectPlacement(SELECTED_ID);

    expect(rig.sheet()).toBe("collapsed");
  });
});

describe("a pick after a pick", () => {
  it("never carries a section from one cabinet to the next and back", () => {
    rig.open();
    rig.press("section-nav-handle");

    rig.pick(OTHER_CABINET_ID);
    rig.press("section-nav-finish");
    rig.pick(SELECTED_ID);

    expect(rig.sheet()).toBe("collapsed");
    expect(rig.markedButtons()).toEqual([]);
  });

  it("opens a picked slot at its one section even when a cabinet's section was open", () => {
    rig.open();
    rig.press("section-nav-handle");
    rig.press("panel-remove");
    const slot = useConfiguratorStore.getState().selection;
    if (slot?.kind !== "void") throw new Error("expected a slot selected");
    rig.pick(OTHER_CABINET_ID);
    rig.press("section-nav-width");

    selectVoid(slot.id);

    expect(rig.markedButtons()).toEqual(["section-nav-replace"]);
    expect(rig.navKinds()).toEqual(["replace"]);
  });

  it("collapses when a cabinet is picked straight from a slot, with no dismissal between", () => {
    rig.open();
    rig.press("panel-remove");
    expect(useConfiguratorStore.getState().selection?.kind).toBe("void");
    expect(rig.markedButtons()).toEqual(["section-nav-replace"]);

    rig.pick(OTHER_CABINET_ID);

    expect(rig.sheet()).toBe("collapsed");
    expect(rig.markedButtons()).toEqual([]);
  });

  it("keeps a slot open at its one section when another slot is picked", () => {
    rig.open();
    rig.press("panel-remove");
    const first = useConfiguratorStore.getState().selection;
    rig.pick(OTHER_CABINET_ID);
    rig.press("panel-remove");
    const second = useConfiguratorStore.getState().selection;
    if (first?.kind !== "void" || second?.kind !== "void") {
      throw new Error("expected two slots");
    }
    expect(second.id).not.toBe(first.id);

    selectVoid(first.id);

    expect(rig.markedButtons()).toEqual(["section-nav-replace"]);
    expect(rig.sheet()).toBe("open");
  });
});

describe("a section the body stops offering", () => {
  /** A swap that takes the open section away, found by scanning the replace list of each cabinet (an oven hob has no
   *  handle, an open shelf has neither a finish nor a handle), and a swap back to a body that offers it again. */
  const CASES = [
    {
      selectId: "p0",
      open: "handle",
      swapTo: "base-hob-oven",
      swapBack: "base-cabinet",
    },
    {
      selectId: "p17",
      open: "finish",
      swapTo: "open-shelf",
      swapBack: "wall-cabinet",
    },
    {
      selectId: "p17",
      open: "handle",
      swapTo: "open-shelf",
      swapBack: "wall-lift",
    },
  ] as const;

  function swapTo(buildId: string): void {
    act(() => {
      useConfiguratorStore.getState().insert(buildId);
    });
  }

  describe.each(CASES)(
    "$open open on $selectId, swapped to $swapTo",
    ({ selectId, open, swapTo: lacking, swapBack }) => {
      beforeEach(() => {
        rig.open({ selectId, isClearingNeighbours: false });
        rig.press(`section-nav-${open}`);
        expect(rig.markedButtons()).toEqual([`section-nav-${open}`]);
      });

      it("is a body that really lacks the section, so the cases below are not vacuous", () => {
        swapTo(lacking);

        expect(rig.navKinds()).not.toContain(open);
      });

      it("marks no button, shows no section and is collapsed, and nothing throws", () => {
        swapTo(lacking);

        expect(rig.markedButtons()).toEqual([]);
        expect(rig.shownKinds()).toEqual([]);
        expect(rig.sheet()).toBe("collapsed");
      });

      it("does not come back marked when a later swap lands on a body that offers it again", () => {
        swapTo(lacking);

        swapTo(swapBack);

        expect(rig.navKinds()).toContain(open);
        expect(rig.markedButtons()).toEqual([]);
        expect(rig.sheet()).toBe("collapsed");
      });

      it("still lets the customer open another section of the new body", () => {
        swapTo(lacking);
        const [firstKind] = rig.navKinds();
        if (firstKind === undefined) throw new Error("the body has no buttons");

        rig.press(`section-nav-${firstKind}`);

        expect(rig.markedButtons()).toEqual([`section-nav-${firstKind}`]);
        expect(rig.shownKinds()).toEqual([firstKind]);
      });
    },
  );

  it("keeps a section the new body still offers marked", () => {
    rig.open({ selectId: "p17", isClearingNeighbours: false });
    rig.press("section-nav-width");

    swapTo("open-shelf");

    expect(rig.markedButtons()).toEqual(["section-nav-width"]);
  });
});

describe("the section buttons when the browser cannot read the bodies", () => {
  it("stay pressable and mark what was pressed with no body probe attached", () => {
    rig.open({ isProbeAttached: false, isClearingNeighbours: false });

    const navButtons = rig.navKinds();
    expect(navButtons.length).toBeGreaterThan(0);
    for (const kind of navButtons) {
      rig.press(`section-nav-${kind}`);
      expect(rig.markedButtons()).toEqual([`section-nav-${kind}`]);
    }
  });

  it("stay pressable and mark what was pressed on a read-only copy, for every section", () => {
    rig.open({ canWrite: false, isClearingNeighbours: false });

    for (const kind of rig.navKinds()) {
      rig.press(`section-nav-${kind}`);
      expect(rig.markedButtons()).toEqual([`section-nav-${kind}`]);
      expect(rig.shownKinds()).toEqual([kind]);
    }
  });
});
