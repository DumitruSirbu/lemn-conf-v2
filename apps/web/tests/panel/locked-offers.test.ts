// M21 W5 S7: the owner's ruling of 2026-12-27. A premium cabinet the visitor cannot add is shown locked, after the usable
// rows; the row of the cabinet in place is never locked; and with nothing locked the list is what it always was.
import { describe, expect, it } from "vitest";

import {
  describePanel,
  type OfferRow,
  type PanelSection,
  type ReplaceSection,
} from "@/panel/panel-model";

import { entryLabel, type CatalogOffer } from "@lemnaria/configurator-domain";
import { PAL_KITCHEN } from "../support/panel-material";
import { ro } from "../support/romanian-content";
import { occupiedMeta, offer, slotMeta } from "../support/selection-meta";
import { noWidthIsFree } from "../support/width-options";

import type { SelectionMeta } from "@lemnaria/configurator-domain";

const LOCKED_TYPE = "wall-lift";
const OTHER_LOCKED_TYPE = "open-shelf";

function offerOf(buildId: string, overrides: Partial<CatalogOffer> = {}) {
  return offer({ buildId, label: entryLabel(buildId), ...overrides });
}

/** Three usable rows around two that would be locked, in an order that makes a partition visible. */
const MIXED_OFFERS: readonly CatalogOffer[] = [
  offerOf(LOCKED_TYPE),
  offerOf("wall-cabinet"),
  offerOf(OTHER_LOCKED_TYPE),
  offerOf("hood"),
  offerOf("base-cabinet"),
];

type Overrides = Partial<Parameters<typeof describePanel>[0]>;

function replaceSectionFor(
  meta: SelectionMeta,
  offers: readonly CatalogOffer[],
  overrides: Overrides = {},
): ReplaceSection {
  const panel = describePanel({
    content: ro,
    material: PAL_KITCHEN,
    meta,
    offers,
    rejection: null,
    widthOptions: noWidthIsFree(meta.widthMm, meta.sizesMm),
    buildableWidthSpanMm: undefined,
    isBodyProbeAttached: true,
    canWrite: true,
    saveStatus: "idle",
    ...overrides,
  });
  if (panel.kind !== "open") throw new Error("expected an open panel");
  const section = panel.sections.find(isReplace);
  if (section === undefined) throw new Error("expected a replace section");
  return section;
}

function isReplace(section: PanelSection): section is ReplaceSection {
  return section.kind === "replace";
}

function idsOf(rows: readonly OfferRow[]): string[] {
  return rows.map((row) => row.buildId);
}

describe("a premium cabinet the visitor cannot add", () => {
  it("is a row of the list, last, with the catalogue's reason and the lock mark", () => {
    const { rows } = replaceSectionFor(slotMeta(), MIXED_OFFERS, {
      lockedCabinetTypes: [LOCKED_TYPE],
    });

    const locked = rows.at(-1);
    expect(locked?.buildId).toBe(LOCKED_TYPE);
    expect(locked?.isLocked).toBe(true);
    expect(locked?.secondaryLine).toBe(ro.panel.offerLocked);
    expect(locked?.isDisabled).toBe(false);
  });

  it("puts every locked row after every usable one, each group in offersFor's order", () => {
    const { rows } = replaceSectionFor(slotMeta(), MIXED_OFFERS, {
      lockedCabinetTypes: [LOCKED_TYPE, OTHER_LOCKED_TYPE],
    });

    expect(idsOf(rows)).toEqual([
      "wall-cabinet",
      "hood",
      "base-cabinet",
      LOCKED_TYPE,
      OTHER_LOCKED_TYPE,
    ]);
    expect(
      rows.filter((row) => row.isLocked === true).map((row) => row.buildId),
    ).toEqual([LOCKED_TYPE, OTHER_LOCKED_TYPE]);
  });

  it("adds no row and removes none, and the count line counts the locked ones", () => {
    const withLocks = replaceSectionFor(slotMeta(), MIXED_OFFERS, {
      lockedCabinetTypes: [LOCKED_TYPE, OTHER_LOCKED_TYPE],
    });
    const without = replaceSectionFor(slotMeta(), MIXED_OFFERS);

    expect([...idsOf(withLocks.rows)].sort()).toEqual(
      [...idsOf(without.rows)].sort(),
    );
    expect(withLocks.countLine).toBe(without.countLine);
  });

  it("is never the row of the cabinet in place, which is not locked and keeps its place among the usable rows", () => {
    const offers = [
      offerOf(LOCKED_TYPE, { isCurrent: true }),
      offerOf("wall-cabinet"),
      offerOf(OTHER_LOCKED_TYPE),
    ];

    const { rows } = replaceSectionFor(occupiedMeta(), offers, {
      lockedCabinetTypes: [LOCKED_TYPE, OTHER_LOCKED_TYPE],
    });

    expect(idsOf(rows)).toEqual([
      LOCKED_TYPE,
      "wall-cabinet",
      OTHER_LOCKED_TYPE,
    ]);
    expect(rows[0]).toMatchObject({ isCurrent: true });
    expect(rows[0]).not.toHaveProperty("isLocked");
    expect(rows[2]?.isLocked).toBe(true);
  });

  it("keeps the read-only reason and the native disabled ahead of the lock, and the lock still orders it last", () => {
    const { rows } = replaceSectionFor(slotMeta(), MIXED_OFFERS, {
      lockedCabinetTypes: [LOCKED_TYPE],
      canWrite: false,
    });

    const locked = rows.at(-1);
    expect(locked?.buildId).toBe(LOCKED_TYPE);
    expect(locked?.isLocked).toBe(true);
    expect(locked?.isDisabled).toBe(true);
    expect(locked?.secondaryLine).not.toBe(ro.panel.offerLocked);
    expect(locked?.secondaryLine).toBe(rows[0]?.secondaryLine);
  });

  it("keeps the probe's reason ahead of the lock while the model is preparing", () => {
    const { rows } = replaceSectionFor(slotMeta(), MIXED_OFFERS, {
      lockedCabinetTypes: [LOCKED_TYPE],
      isBodyProbeAttached: false,
    });

    const locked = rows.at(-1);
    expect(locked?.isDisabled).toBe(true);
    expect(locked?.secondaryLine).toBe(ro.panel.probeUnavailable);
  });
});

describe("with nothing locked", () => {
  it.each([
    ["no list at all", {}],
    ["an empty list", { lockedCabinetTypes: [] }],
    [
      "a list that names no offered type",
      { lockedCabinetTypes: ["tall-fridge-housing"] },
    ],
  ])("%s leaves the section exactly as it was", (_name, overrides) => {
    const asked = replaceSectionFor(slotMeta(), MIXED_OFFERS, overrides);
    const before = replaceSectionFor(slotMeta(), MIXED_OFFERS);

    expect(asked).toEqual(before);
    expect(asked.rows.some((row) => "isLocked" in row)).toBe(false);
  });

  it("keeps offersFor's order, whatever it was", () => {
    const { rows } = replaceSectionFor(slotMeta(), MIXED_OFFERS, {
      lockedCabinetTypes: [],
    });

    expect(idsOf(rows)).toEqual(MIXED_OFFERS.map((entry) => entry.buildId));
  });
});
