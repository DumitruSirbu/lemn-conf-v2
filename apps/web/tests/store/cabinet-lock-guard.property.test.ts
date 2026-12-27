// M21 W5 S5, the property (W5-1): over random sequences of store actions, no locked type's resolved count ever rises, at
// any step, against any earlier state. "Never above the count at load" would pass for a remove followed by a re-insert,
// which the server refuses after a save in between; so every earlier state is held against every later one, by the
// domain's own judge under the server's tiering (`cabinetTierOf` with `wall-lift` made premium), not by this guard's.
import {
  addedGatedPlacements,
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  cabinetTierOf,
  freeConsumerEntitlements,
  INSERTABLE_BODY_DEFINITIONS,
  KITCHEN_L_DESIGN,
  lockedAdditionsOf,
  type CabinetTiering,
  type Design,
} from "@lemnaria/configurator-domain";
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { createConfiguratorStore } from "../../src/store/configurator-store";
import { createFakeProbeFactory } from "../support/fake-body-probe";
import {
  PREMIUM_TYPE_ID,
  SEEDED_KITCHEN,
  kitchenHoldingPremium,
  kitchenHoldingTwoPremium,
} from "../support/premium-candidates";

const OCCURRED_AT = "2026-12-27T12:00:00.000Z";
const RUNS = 250;
const SEED = 20261227;
const MAX_STEPS = 14;
const INSERTABLE_IDS = INSERTABLE_BODY_DEFINITIONS.map(([buildId]) => buildId);
const WIDTHS_MM = [300, 400, 450, 500, 600, 700, 800, 900, 1000] as const;
const DEPTHS_MM = [600, 700] as const;
const SIDES = ["lower", "higher"] as const;
const FREE = freeConsumerEntitlements(0);

type Action =
  | { readonly kind: "select"; readonly pick: number }
  | { readonly kind: "insert"; readonly pick: number; readonly buildId: string }
  | { readonly kind: "remove" }
  | { readonly kind: "width"; readonly mm: number }
  | { readonly kind: "move"; readonly side: (typeof SIDES)[number] }
  | { readonly kind: "extend"; readonly side: (typeof SIDES)[number] }
  | { readonly kind: "depth"; readonly mm: number };

const actionArbitrary: fc.Arbitrary<Action> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("select" as const),
      pick: fc.nat(),
    }),
  },
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant("insert" as const),
      pick: fc.nat(),
      buildId: fc.oneof(
        { weight: 4, arbitrary: fc.constant(PREMIUM_TYPE_ID) },
        { weight: 3, arbitrary: fc.constantFrom(...INSERTABLE_IDS) },
      ),
    }),
  },
  { weight: 3, arbitrary: fc.constant({ kind: "remove" as const }) },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("width" as const),
      mm: fc.constantFrom(...WIDTHS_MM),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("move" as const),
      side: fc.constantFrom(...SIDES),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("extend" as const),
      side: fc.constantFrom(...SIDES),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("depth" as const),
      mm: fc.constantFrom(...DEPTHS_MM),
    }),
  },
);

const STARTS = [
  SEEDED_KITCHEN,
  kitchenHoldingPremium(),
  kitchenHoldingTwoPremium(),
] as const;
const startArbitrary = fc.constantFrom(...STARTS);

type Store = ReturnType<typeof createConfiguratorStore>;

/** The server's tiering of a design, with one type made premium as a route test makes it. */
function serverTieringOf(design: Design, premiumType: string): CabinetTiering {
  return {
    catalog: buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
    tierOf: (buildId) =>
      buildId === premiumType ? "premium" : cabinetTierOf(buildId),
  };
}

/** The states a sequence passed through, and what the guard said along it. */
interface Run {
  readonly states: readonly Design[];
  readonly refusedAsLocked: number;
  readonly premiumInsertsAttempted: number;
}

function runSequence(
  start: Design,
  actions: readonly Action[],
  lockedTypes: readonly string[],
): Run {
  const store = createConfiguratorStore({
    design: start,
    catalogAt: buildKitchenLBodyCatalog,
    now: () => OCCURRED_AT,
    probeAt: createFakeProbeFactory(),
  });
  store.getState().applyCabinetLocks(lockedTypes);
  const states: Design[] = [start];
  let refusedAsLocked = 0;
  let premiumInsertsAttempted = 0;
  for (const action of actions) {
    if (action.kind === "insert" && action.buildId === PREMIUM_TYPE_ID)
      premiumInsertsAttempted += 1;
    perform(store, action);
    if (action.kind === "insert" && isRefusedAsLocked(store))
      refusedAsLocked += 1;
    states.push(store.getState().design);
  }
  return { states, refusedAsLocked, premiumInsertsAttempted };
}

function isRefusedAsLocked(store: Store): boolean {
  return store.getState().lastRejection?.code === "CABINET_TYPE_LOCKED";
}

function perform(store: Store, action: Action): void {
  const state = store.getState();
  switch (action.kind) {
    case "select":
      selectNth(store, action.pick);
      return;
    case "insert":
      selectNth(store, action.pick);
      state.insert(action.buildId);
      return;
    case "remove":
      state.remove();
      return;
    case "width":
      state.setWidth(action.mm);
      return;
    case "move":
      state.moveSelected(action.side);
      return;
    case "extend":
      state.extendSelected(action.side);
      return;
    case "depth":
      state.setCabinetDepth(action.mm);
      return;
  }
}

/** One of the bodies and empty slots the design has now: a pick from the current state, never a stale id. */
function selectNth(store: Store, pick: number): void {
  const { records, voids } = store.getState();
  const targets = [
    ...records.map(({ id }) => ({ kind: "placement" as const, id })),
    ...voids.map(({ id }) => ({ kind: "void" as const, id })),
  ];
  const target = targets[pick % targets.length];
  if (target !== undefined) store.getState().select(target);
}

/** The server's judgement of every pair of an earlier and a later state: whether the later one adds a locked type. */
function pairsThatAdd(
  states: readonly Design[],
  premiumType: string,
): readonly [number, number][] {
  const offending: [number, number][] = [];
  for (let earlier = 0; earlier < states.length; earlier += 1) {
    for (let later = earlier + 1; later < states.length; later += 1) {
      const stored = states[earlier];
      const candidate = states[later];
      if (stored === undefined || candidate === undefined) continue;
      const additions = addedGatedPlacements(
        { stored, candidate },
        serverTieringOf(candidate, premiumType),
      );
      if (lockedAdditionsOf(additions, FREE).length > 0)
        offending.push([earlier, later]);
    }
  }
  return offending;
}

const programArbitrary = fc.tuple(
  startArbitrary,
  fc.array(actionArbitrary, { minLength: 1, maxLength: MAX_STEPS }),
);

describe("no locked type's resolved count rises at any step, against any earlier state", () => {
  it("holds for every pair of states of every random sequence, with wall-lift locked", () => {
    let refusals = 0;
    let attempts = 0;
    fc.assert(
      fc.property(programArbitrary, ([start, actions]) => {
        const run = runSequence(start, actions, [PREMIUM_TYPE_ID]);
        refusals += run.refusedAsLocked;
        attempts += run.premiumInsertsAttempted;
        expect(pairsThatAdd(run.states, PREMIUM_TYPE_ID)).toEqual([]);
      }),
      { numRuns: RUNS, seed: SEED },
    );

    // The floor: locked inserts were attempted, and the guard is what refused them.
    expect(attempts).toBeGreaterThan(RUNS);
    expect(refusals).toBeGreaterThan(RUNS / 5);
  });

  it("is not vacuous: the same sequences, with nothing locked, do add the type, and the pair check sees it", () => {
    let runsThatAdded = 0;
    fc.assert(
      fc.property(programArbitrary, ([start, actions]) => {
        const run = runSequence(start, actions, []);
        if (pairsThatAdd(run.states, PREMIUM_TYPE_ID).length > 0)
          runsThatAdded += 1;
      }),
      { numRuns: RUNS, seed: SEED },
    );

    expect(runsThatAdded).toBeGreaterThan(RUNS / 10);
  });

  it("holds when the type that is locked is a basic one the seeded kitchen also holds, so a rebuilt body is no addition", () => {
    const LOCKED_SEEDED_TYPE = "wall-cabinet";
    fc.assert(
      fc.property(
        fc.array(actionArbitrary, { minLength: 1, maxLength: MAX_STEPS }),
        (actions) => {
          const run = runSequence(KITCHEN_L_DESIGN, actions, [
            LOCKED_SEEDED_TYPE,
          ]);
          expect(pairsThatAdd(run.states, LOCKED_SEEDED_TYPE)).toEqual([]);
        },
      ),
      { numRuns: RUNS, seed: SEED },
    );
  });
});
