// The phone sheet's section buttons as a value (DEVELOPMENT-SPEC §10.1): one per offered section in §9's order, a
// function of the sections alone. Expected labels are read from the resolved `ro` content because `describePanel`
// publishes resolved sentences, so there is no descriptor to assert on.
import type {
  CatalogOffer,
  MoveVerdict,
  PositionActions,
  RejectionDetail,
  SelectionMeta,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  describePanel,
  sectionIndexOf,
  type OpenPanel,
} from "@/panel/panel-model";

import { PAL_KITCHEN } from "../support/panel-material";
import { ro } from "../support/romanian-content";
import {
  cornerReturnMeta,
  occupiedMeta,
  offers,
  slotMeta,
} from "../support/selection-meta";

interface Case {
  readonly meta: SelectionMeta;
  readonly offers: readonly CatalogOffer[];
  readonly rejection?: RejectionDetail;
  readonly positionActions?: PositionActions;
}

const AVAILABLE: MoveVerdict = { status: "available", acrossCorner: false };
const BOTH_SIDES_FREE: PositionActions = {
  move: { lower: AVAILABLE, higher: AVAILABLE },
};

function panelFor(testCase: Case): OpenPanel {
  const panel = describePanel({
    content: ro,
    material: PAL_KITCHEN,
    meta: testCase.meta,
    offers: testCase.offers,
    rejection: testCase.rejection ?? null,
    widthOptions: [],
    buildableWidthSpanMm: undefined,
    positionActions: testCase.positionActions,
    isBodyProbeAttached: true,
    canWrite: true,
    saveStatus: "idle",
  });
  if (panel.kind !== "open") throw new Error("expected an open panel");
  return panel;
}

const kindsOf = (panel: OpenPanel) =>
  sectionIndexOf(panel.sections).map((entry) => entry.kind);

describe("the phone sheet's section index", () => {
  it("lists replace, finish and handle in §9's order for an ordinary cabinet", () => {
    const panel = panelFor({ meta: occupiedMeta(), offers: offers(3) });

    expect(kindsOf(panel)).toEqual(["replace", "finish", "handle"]);
  });

  it("labels each button with its section's own title, so no second copy of the wording exists", () => {
    const panel = panelFor({ meta: occupiedMeta(), offers: offers(3) });

    expect(sectionIndexOf(panel.sections).map((entry) => entry.label)).toEqual([
      ro.panel.replaceTitleOccupied,
      ro.panel.finishTitle,
      ro.panel.handleTitle,
    ]);
  });

  it("counts the replace list by its rows", () => {
    const panel = panelFor({ meta: occupiedMeta(), offers: offers(8) });

    expect(sectionIndexOf(panel.sections)[0]).toMatchObject({
      kind: "replace",
      count: 8,
    });
  });

  it("publishes no count at all, never a zero, when the replace list is empty", () => {
    const panel = panelFor({ meta: occupiedMeta(), offers: [] });

    const replace = sectionIndexOf(panel.sections).find(
      (entry) => entry.kind === "replace",
    );
    expect(replace).toBeDefined();
    expect(replace).not.toHaveProperty("count");
  });

  it("omits the sections the body does not offer, and keeps the others", () => {
    const panel = panelFor({
      meta: occupiedMeta({ canHandle: false, canFinish: false }),
      offers: offers(2),
    });

    expect(kindsOf(panel)).toEqual(["replace"]);
  });

  it("gives an empty slot its one button, labelled with the slot's title", () => {
    const panel = panelFor({ meta: slotMeta(), offers: offers(4) });

    expect(sectionIndexOf(panel.sections)).toEqual([
      { kind: "replace", label: ro.panel.replaceTitleEmpty, count: 4 },
    ]);
  });

  it("does not index the banner, the structural note or the position row, which stay in view", () => {
    const panel = panelFor({
      meta: cornerReturnMeta(),
      offers: [],
      rejection: {
        code: "MOVE_NO_NEIGHBOUR",
        params: { label: { kind: "bodyKind", bodyKind: "base_cabinet" } },
      },
      positionActions: BOTH_SIDES_FREE,
    });

    const present = panel.sections.map((section) => section.kind);
    expect(present).toContain("structural");
    expect(present).toContain("rejection");
    expect(present).toContain("position");
    expect(kindsOf(panel)).not.toContain("structural");
    expect(kindsOf(panel)).not.toContain("rejection");
    expect(kindsOf(panel)).not.toContain("position");
  });

  it("is empty for a body that offers nothing to open, so the sheet has no button row", () => {
    const panel = panelFor({
      meta: occupiedMeta({
        canReplace: false,
        canFinish: false,
        canHandle: false,
      }),
      offers: [],
    });

    expect(sectionIndexOf(panel.sections)).toEqual([]);
  });
});
