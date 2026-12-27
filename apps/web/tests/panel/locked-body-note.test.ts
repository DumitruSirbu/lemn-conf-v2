// M21 W5 S6 (R11a): the note a panel gives, before the action, for a body of a type the visitor may not add. Removing it or
// swapping it out is for good in this session, so the panel says so first, once, above the replace list.
import { describe, expect, it } from "vitest";

import { describePanel, type PanelSection } from "@/panel/panel-model";

import { ro } from "../support/romanian-content";
import {
  cornerReturnMeta,
  occupiedMeta,
  offers,
  slotMeta,
} from "../support/selection-meta";
import { noWidthIsFree } from "../support/width-options";
import { PAL_KITCHEN } from "../support/panel-material";

import type { SelectionMeta } from "@lemnaria/configurator-domain";

function inputFor(meta: SelectionMeta): Parameters<typeof describePanel>[0] {
  return {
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
  };
}

type Overrides = Partial<Parameters<typeof describePanel>[0]>;

/** The panel as the app builds it, told the body is of a locked type unless `overrides` says otherwise. */
function panelFor(meta: SelectionMeta, overrides: Overrides = {}) {
  const panel = describePanel({
    ...inputFor(meta),
    isSelectedBodyOfLockedType: true,
    ...overrides,
  });
  if (panel.kind !== "open") throw new Error("expected an open panel");
  return panel;
}

function kindsOf(sections: readonly PanelSection[]): string[] {
  return sections.map((section) => section.kind);
}

describe("the note for a body of a locked type", () => {
  it("is drawn once, with the catalogue's sentence, before the replace section", () => {
    const { sections } = panelFor(occupiedMeta());

    const kinds = kindsOf(sections);
    expect(kinds.filter((kind) => kind === "locked-body")).toHaveLength(1);
    expect(kinds.indexOf("locked-body")).toBeLessThan(kinds.indexOf("replace"));
    expect(sections.find((section) => section.kind === "locked-body")).toEqual({
      kind: "locked-body",
      message: ro.panel.lockedBodyNote,
    });
  });

  it("is the one note for a body that can be removed and swapped alike, so it speaks of neither action alone", () => {
    const { sections, footer } = panelFor(occupiedMeta());

    expect(footer.canDelete).toBe(true);
    expect(kindsOf(sections)).toContain("replace");
    expect(
      kindsOf(sections).filter((kind) => kind === "locked-body"),
    ).toHaveLength(1);
  });

  it("is not drawn when the fact is false", () => {
    expect(
      kindsOf(
        panelFor(occupiedMeta(), { isSelectedBodyOfLockedType: false })
          .sections,
      ),
    ).not.toContain("locked-body");
  });

  it("is not drawn when the caller says nothing about the body", () => {
    const panel = describePanel(inputFor(occupiedMeta()));

    expect(panel.kind === "open" ? kindsOf(panel.sections) : []).not.toContain(
      "locked-body",
    );
  });

  it("is not drawn for an empty slot, which has nothing to remove or swap out", () => {
    expect(kindsOf(panelFor(slotMeta()).sections)).not.toContain("locked-body");
  });

  it("is not drawn on a panel that cannot edit, where neither removing nor swapping is offered", () => {
    for (const canWrite of [false, "checking", "check-failed"] as const) {
      expect(
        kindsOf(panelFor(occupiedMeta(), { canWrite }).sections),
      ).not.toContain("locked-body");
    }
  });

  it("is not drawn for a structural body, which offers neither", () => {
    expect(kindsOf(panelFor(cornerReturnMeta()).sections)).not.toContain(
      "locked-body",
    );
  });

  it("is drawn after a rejection banner and the structural explanation, so what the last action did is read first", () => {
    const withBanner = panelFor(occupiedMeta(), {
      rejection: { code: "TARGET_NOT_FOUND", params: {} },
    });

    expect(kindsOf(withBanner.sections).slice(0, 2)).toEqual([
      "rejection",
      "locked-body",
    ]);
  });
});
