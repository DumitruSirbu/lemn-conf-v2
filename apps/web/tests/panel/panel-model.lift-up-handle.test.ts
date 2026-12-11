// ADR 0195 Amendment A: a lift-up flap below the top row is held shut by its lift, so §9's Mâner section offers no push
// chip for it; every other body keeps all three.
import { describe, expect, it } from "vitest";

import { describePanel, type HandleSection } from "@/panel/panel-model";

import { ro } from "../support/romanian-content";
import { occupiedMeta, offers } from "../support/selection-meta";
import { noWidthIsFree } from "../support/width-options";
import { PAL_KITCHEN } from "../support/panel-material";

import type { SelectionMeta } from "@lemnaria/configurator-domain";

function handleSectionOf(meta: SelectionMeta): HandleSection {
  const panel = describePanel({
    content: ro,
    material: PAL_KITCHEN,
    meta,
    offers: offers(3),
    rejection: null,
    widthOptions: noWidthIsFree(meta.widthMm, meta.sizesMm),
    buildableWidthSpanMm: undefined,
    isBodyProbeAttached: true,
    canWrite: true,
    saveStatus: "idle",
  });
  if (panel.kind !== "open") throw new Error("expected an open panel");
  const section = panel.sections.find(
    (candidate): candidate is HandleSection => candidate.kind === "handle",
  );
  if (!section) throw new Error("expected a handle section");
  return section;
}

const chipValues = (section: HandleSection) =>
  section.chips.map((chip) => chip.value);

describe("the handle section of a lift-up", () => {
  it("offers every handle but push", () => {
    const section = handleSectionOf(
      occupiedMeta({ canHandle: true, refusesPushToOpen: true }),
    );

    expect(chipValues(section)).not.toContain("push");
    expect(chipValues(section).length).toBeGreaterThan(0);
  });

  it("marks the kitchen's handle as followed when the push it carried is not worn", () => {
    const section = handleSectionOf(
      occupiedMeta({
        canHandle: true,
        refusesPushToOpen: true,
        handle: "push",
      }),
    );

    expect(section.follow.isActive).toBe(true);
    expect(section.chips.some((chip) => chip.isActive)).toBe(false);
  });

  it("an ordinary cabinet still offers push", () => {
    expect(
      chipValues(handleSectionOf(occupiedMeta({ canHandle: true }))),
    ).toContain("push");
  });
});
