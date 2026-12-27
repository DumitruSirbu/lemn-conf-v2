// M21 W5 S7, the property (W5-1, as corrected 2026-12-27): over random openings of the real generator's rooms (straight,
// L, right-hand L, U), the rows offered with a list are the same set as without it; the usable rows come first in
// `offersFor`'s order and the locked rows after them in `offersFor`'s order; and only a listed type that is not the body
// in place is ever locked. With nothing locked the rows are `offersFor`'s own.
import { fc } from "@fast-check/vitest";
import {
  cabinetDepthMmOf,
  describeSelection,
  kitchenHandleSettingsOf,
  offersFor,
  type CatalogOffer,
  type CommandTarget,
  type Design,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { describePanel, type OfferRow } from "@/panel/panel-model";

import { PAL_KITCHEN } from "../support/panel-material";
import { createRigStore } from "../support/position-action-rig";
import { ro } from "../support/romanian-content";
import { noWidthIsFree } from "../support/width-options";
import { VARIED_ARMS, variedKitchensOf } from "../support/varied-kitchens";

const RUNS = 600;
const SEED = 20261227;
const KITCHENS_PER_ARM = 6;
const PREMIUM_TYPE_ID = "wall-lift";

interface Opening {
  readonly arm: string;
  readonly offers: readonly CatalogOffer[];
  readonly rowsOf: (
    lockedTypes: readonly string[] | undefined,
  ) => readonly OfferRow[];
}

/** Every opening of a generated kitchen: each empty slot and each body, with the offers the panel would be handed. */
function openingsOf(armName: string, design: Design): Opening[] {
  const store = createRigStore({ design });
  const state = store.getState();
  const targets: CommandTarget[] = [
    ...state.records.map(({ id }) => ({ kind: "placement" as const, id })),
    ...state.voids.map(({ id }) => ({ kind: "void" as const, id })),
  ];
  return targets.flatMap((target): Opening[] => {
    const meta = describeSelection({
      records: state.records,
      voids: state.voids,
      catalog: state.catalog,
      target,
      kitchenSettings: kitchenHandleSettingsOf(state.design.settings),
    });
    if (!meta?.canReplace) return [];
    const offers = offersFor({
      records: state.records,
      voids: state.voids,
      columns: state.recordedColumns,
      catalog: state.catalog,
      target,
      cabinetDepthMm: cabinetDepthMmOf(state.design),
    });
    const rowsOf = (
      lockedTypes: readonly string[] | undefined,
    ): readonly OfferRow[] => {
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
        ...(lockedTypes === undefined
          ? {}
          : { lockedCabinetTypes: lockedTypes }),
      });
      if (panel.kind !== "open") return [];
      const section = panel.sections.find(
        (candidate) => candidate.kind === "replace",
      );
      return section?.kind === "replace" ? section.rows : [];
    };
    return [{ arm: armName, offers, rowsOf }];
  });
}

const OPENINGS: readonly Opening[] = VARIED_ARMS.flatMap((arm) =>
  variedKitchensOf(arm)
    .slice(0, KITCHENS_PER_ARM)
    .flatMap(({ design }) => openingsOf(arm.name, design)),
);

/** A list drawn from what is offered at the opening, with `wall-lift` often in it: a type nobody offers locks nothing. */
function listArbitrary(opening: Opening): fc.Arbitrary<readonly string[]> {
  const offered = opening.offers.map((entry) => entry.buildId);
  return fc.oneof(
    { weight: 3, arbitrary: fc.constant([PREMIUM_TYPE_ID]) },
    { weight: 2, arbitrary: fc.subarray(offered) },
    { weight: 1, arbitrary: fc.constant([]) },
  );
}

const openingArbitrary = fc.constantFrom(...OPENINGS);

describe("the replace list with locked types, over generated kitchens' openings", () => {
  it("has openings in every arm to be run over, so the sweep is not empty", () => {
    for (const arm of VARIED_ARMS) {
      expect(
        OPENINGS.filter((opening) => opening.arm === arm.name).length,
      ).toBeGreaterThan(0);
    }
  });

  it("offers the same set, usable rows first and locked rows last, each group in offersFor's order", () => {
    const wallLiftOfferedIn = new Set<string>();
    fc.assert(
      fc.property(
        openingArbitrary.chain((opening) =>
          fc.tuple(fc.constant(opening), listArbitrary(opening)),
        ),
        ([opening, list]) => {
          const base = opening.rowsOf(undefined).map((row) => row.buildId);
          const rows = opening.rowsOf(list);
          const ids = rows.map((row) => row.buildId);
          const isLockedRow = (row: OfferRow) => row.isLocked === true;
          const expectedLocked = opening.offers
            .filter((entry) => !entry.isCurrent && list.includes(entry.buildId))
            .map((entry) => entry.buildId);

          expect([...ids].sort()).toEqual([...base].sort());
          expect(rows.filter(isLockedRow).map((row) => row.buildId)).toEqual(
            expectedLocked,
          );
          expect(ids).toEqual([
            ...base.filter((id) => !expectedLocked.includes(id)),
            ...base.filter((id) => expectedLocked.includes(id)),
          ]);
          expect(rows.filter((row) => row.isCurrent).some(isLockedRow)).toBe(
            false,
          );
          if (list.length === 0)
            expect(rows).toEqual(opening.rowsOf(undefined));
          if (list.includes(PREMIUM_TYPE_ID) && ids.includes(PREMIUM_TYPE_ID)) {
            wallLiftOfferedIn.add(opening.arm);
          }
        },
      ),
      { numRuns: RUNS, seed: SEED },
    );

    // The floor: in every shape the list was run over, a `wall-lift` row was offered and sat among the locked ones at least once.
    expect([...wallLiftOfferedIn].sort()).toEqual(
      VARIED_ARMS.map((arm) => arm.name).sort(),
    );
  });

  it("is offersFor's own order, row for row, when nothing is locked", () => {
    fc.assert(
      fc.property(openingArbitrary, (opening) => {
        expect(opening.rowsOf([]).map((row) => row.buildId)).toEqual(
          opening.offers.map((entry) => entry.buildId),
        );
      }),
      { numRuns: RUNS, seed: SEED },
    );
  });
});
