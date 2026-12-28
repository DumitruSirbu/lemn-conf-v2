// M21 W5 QA (W5-1, the guard's second direction). `cabinet-lock-guard.property.test.ts` holds that nothing is ever
// ACCEPTED that adds a locked type. It cannot see a guard that refuses too much: a store that refuses every command would
// pass it. This is the differential: two stores are run in lockstep from one design, one with the page's lock list and one
// with none, through the same random command, and after every step:
//
//   - if the unlocked store's result adds a locked type to the state before it, by the DOMAIN's own judge under a tiering
//     built here (never by `lockedTypeAddedBy`), the locked store refused it as CABINET_TYPE_LOCKED, kept the design it had
//     (same reference), and scheduled no save;
//   - otherwise the locked store did exactly what the unlocked one did, and said nothing about a lock.
//
// It adds to the existing property: several locked types at once (wall, base, tall, the fridge), a list that arrives or
// changes in the middle of a sequence, a start at the deep depth, the whole-kitchen press as an action, a different seed,
// and the floors that make both directions non-vacuous.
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

import {
  createConfiguratorStore,
  type ConfiguratorState,
} from "../../src/store/configurator-store";
import { createFakeProbeFactory } from "../support/fake-body-probe";
import {
  PREMIUM_TYPE_ID,
  kitchenHoldingPremium,
  kitchenHoldingTwoPremium,
} from "../support/premium-candidates";

const OCCURRED_AT = "2026-12-27T12:00:00.000Z";
const RUNS = 220;
const SEED = 7_410_227;
const MAX_STEPS = 12;
const INSERTABLE_IDS = INSERTABLE_BODY_DEFINITIONS.map(([buildId]) => buildId);
const WIDTHS_MM = [300, 450, 600, 800, 1000] as const;
const DEPTHS_MM = [600, 700] as const;
const SIDES = ["lower", "higher"] as const;
const FREE = freeConsumerEntitlements(0);

type Store = ReturnType<typeof createConfiguratorStore>;

type Action =
  | {
      readonly kind: "insert";
      readonly pick: number;
      readonly buildId: string;
      /** Insert one of the locked types instead: the sweep must spend most of its inserts where the guard decides. */
      readonly fromLocks: boolean;
    }
  | { readonly kind: "remove"; readonly pick: number }
  | { readonly kind: "width"; readonly pick: number; readonly mm: number }
  | {
      readonly kind: "move";
      readonly pick: number;
      readonly side: (typeof SIDES)[number];
    }
  | {
      readonly kind: "extend";
      readonly pick: number;
      readonly side: (typeof SIDES)[number];
    }
  | { readonly kind: "depth"; readonly mm: number }
  | { readonly kind: "press"; readonly mm: number }
  | { readonly kind: "relock"; readonly locks: readonly string[] };

const lockListArbitrary = fc.subarray(INSERTABLE_IDS, {
  minLength: 1,
  maxLength: 4,
});

const actionArbitrary: fc.Arbitrary<Action> = fc.oneof(
  {
    weight: 7,
    arbitrary: fc.record({
      kind: fc.constant("insert" as const),
      pick: fc.nat(),
      buildId: fc.constantFrom(...INSERTABLE_IDS),
      fromLocks: fc.boolean(),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("remove" as const),
      pick: fc.nat(),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("width" as const),
      pick: fc.nat(),
      mm: fc.constantFrom(...WIDTHS_MM),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("move" as const),
      pick: fc.nat(),
      side: fc.constantFrom(...SIDES),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("extend" as const),
      pick: fc.nat(),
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
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("press" as const),
      mm: fc.constantFrom(...DEPTHS_MM),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("relock" as const),
      locks: lockListArbitrary,
    }),
  },
);

function storeOf(design: Design, onDesignChanged: () => void): Store {
  return createConfiguratorStore({
    design,
    catalogAt: buildKitchenLBodyCatalog,
    now: () => OCCURRED_AT,
    probeAt: createFakeProbeFactory(),
    onDesignChanged,
  });
}

function deepKitchenOf(design: Design): Design {
  const store = storeOf(design, () => undefined);
  store.getState().setCabinetDepth(700);
  return store.getState().design;
}

const STARTS: readonly Design[] = [
  KITCHEN_L_DESIGN,
  kitchenHoldingPremium(),
  kitchenHoldingTwoPremium(),
  deepKitchenOf(KITCHEN_L_DESIGN),
  deepKitchenOf(kitchenHoldingPremium()),
];

/** The server's judgement, built from the domain's own pieces and this run's list, not from the client's judge. */
function serverTieringOf(
  design: Design,
  locks: readonly string[],
): CabinetTiering {
  return {
    catalog: buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
    tierOf: (buildId) =>
      locks.includes(buildId) ? "premium" : cabinetTierOf(buildId),
  };
}

function addsALockedType(
  before: Design,
  after: Design,
  locks: readonly string[],
): boolean {
  const additions = addedGatedPlacements(
    { stored: before, candidate: after },
    serverTieringOf(after, locks),
  );
  return lockedAdditionsOf(additions, FREE).length > 0;
}

function selectNth(store: Store, pick: number): void {
  const { records, voids } = store.getState();
  const targets = [
    ...records.map(({ id }) => ({ kind: "placement" as const, id })),
    ...voids.map(({ id }) => ({ kind: "void" as const, id })),
  ];
  const target = targets[pick % targets.length];
  if (target !== undefined) store.getState().select(target);
}

/** A refusal stays on the store until another command or a selection replaces it: forget the last step's. */
function clearRejection(store: Store): void {
  const { selection, select, deselect } = store.getState();
  if (selection === null) deselect();
  else select(selection);
}

function perform(store: Store, action: Action): void {
  const state: ConfiguratorState = store.getState();
  switch (action.kind) {
    case "insert":
      selectNth(store, action.pick);
      state.insert(action.buildId);
      return;
    case "remove":
      selectNth(store, action.pick);
      state.remove();
      return;
    case "width":
      selectNth(store, action.pick);
      state.setWidth(action.mm);
      return;
    case "move":
      selectNth(store, action.pick);
      state.moveSelected(action.side);
      return;
    case "extend":
      selectNth(store, action.pick);
      state.extendSelected(action.side);
      return;
    case "depth":
      state.setCabinetDepth(action.mm);
      return;
    case "press":
      state.applyWholeKitchenSettings({
        cabinetDepthMm: action.mm,
        availableMaterialTierIds: [],
        availableHardwareTierIds: [],
      });
      return;
    case "relock":
      return;
  }
}

interface Tally {
  steps: number;
  refusedForTheLock: number;
  acceptedWhileLocked: number;
  falseRefusals: string[];
  missedRefusals: string[];
}

function runLockstep(
  start: Design,
  initialLocks: readonly string[],
  actions: readonly Action[],
  tally: Tally,
): void {
  let saves = { locked: 0, free: 0 };
  let locks = initialLocks;
  const build = (design: Design): { locked: Store; free: Store } => {
    const locked = storeOf(design, () => (saves.locked += 1));
    locked.getState().applyCabinetLocks(locks);
    return { locked, free: storeOf(design, () => (saves.free += 1)) };
  };
  let { locked, free } = build(start);
  for (const [at, action] of actions.entries()) {
    if (action.kind === "relock") {
      locks = action.locks;
      locked.getState().applyCabinetLocks(locks);
      continue;
    }
    clearRejection(locked);
    clearRejection(free);
    const before = locked.getState().design;
    const savesBefore = saves.locked;
    const resolved = withLockedTypeResolved(action, locks);
    perform(locked, resolved);
    perform(free, resolved);
    tally.steps += 1;
    const wanted = free.getState().design;
    const got = locked.getState().design;
    const mustRefuse =
      wanted !== before && addsALockedType(before, wanted, locks);
    const said = locked.getState().lastRejection?.code;
    if (mustRefuse) {
      tally.refusedForTheLock += 1;
      if (
        got !== before ||
        said !== "CABINET_TYPE_LOCKED" ||
        saves.locked !== savesBefore
      )
        tally.missedRefusals.push(`${String(at)}:${action.kind}`);
    } else {
      if (wanted !== before) tally.acceptedWhileLocked += 1;
      if (
        said === "CABINET_TYPE_LOCKED" ||
        JSON.stringify(got) !== JSON.stringify(wanted)
      )
        tally.falseRefusals.push(`${String(at)}:${action.kind}`);
    }
    if (got !== wanted) {
      // The two have parted; both start again from the state the locked store holds, with its selection.
      const selection = locked.getState().selection;
      ({ locked, free } = build(got));
      saves = { locked: 0, free: 0 };
      if (selection !== null) {
        locked.getState().select(selection);
        free.getState().select(selection);
      }
    }
  }
}

function withLockedTypeResolved(
  action: Action,
  locks: readonly string[],
): Action {
  if (action.kind !== "insert" || !action.fromLocks) return action;
  const buildId = locks[action.pick % locks.length];
  return buildId === undefined ? action : { ...action, buildId };
}

function emptyTally(): Tally {
  return {
    steps: 0,
    refusedForTheLock: 0,
    acceptedWhileLocked: 0,
    falseRefusals: [],
    missedRefusals: [],
  };
}

const programArbitrary = fc.tuple(
  fc.constantFrom(...STARTS),
  lockListArbitrary,
  fc.array(actionArbitrary, { minLength: 2, maxLength: MAX_STEPS }),
);

describe("the guard refuses exactly what adds a locked type, and nothing else", () => {
  it("over random sequences from every start, with several types locked and the list changing mid-run", () => {
    const tally = emptyTally();
    fc.assert(
      fc.property(programArbitrary, ([start, locks, actions]) => {
        runLockstep(start, locks, actions, tally);
      }),
      { numRuns: RUNS, seed: SEED },
    );

    expect(
      tally.falseRefusals,
      "refused, or changed, though nothing locked was added",
    ).toEqual([]);
    expect(tally.missedRefusals, "let a locked type in").toEqual([]);
    // The floors: the sweep refused many commands and accepted many, so neither direction is vacuous.
    expect(tally.refusedForTheLock).toBeGreaterThan(RUNS / 4);
    expect(tally.acceptedWhileLocked).toBeGreaterThan(RUNS);
  });

  it("is not vacuous at the premium type the other property uses: wall-lift locked refuses wall-lift inserts", () => {
    const tally = emptyTally();
    fc.assert(
      fc.property(
        fc.array(actionArbitrary, { minLength: 3, maxLength: MAX_STEPS }),
        (actions) => {
          runLockstep(KITCHEN_L_DESIGN, [PREMIUM_TYPE_ID], actions, tally);
        },
      ),
      { numRuns: RUNS, seed: SEED + 2 },
    );

    expect(tally.falseRefusals).toEqual([]);
    expect(tally.missedRefusals).toEqual([]);
  });
});
