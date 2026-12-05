// A store rig for the *Poziție* actions: a design, the store's own deletes that leave an empty strip to extend
// into, and the per-body answers the panel would be handed. Everything goes through the store's public surface.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  KITCHEN_L_DESIGN,
  MOVE_SIDES,
  positionActionsFor,
  type Design,
  type MoveSide,
  type PositionActions,
} from "@lemnaria/configurator-domain";
import { vi } from "vitest";

import { createConfiguratorStore } from "../../src/store/configurator-store";
import { createFakeProbeFactory } from "./fake-body-probe";

export const OCCURRED_AT = "2026-12-05T12:00:00.000Z";

/** `A|0.30`'s wall row: deleting these two leaves the strip `p10` and `p16` can extend into. */
export const CLEARED_STRIP_IDS = ["p8", "p15"] as const;

export type RigStore = ReturnType<typeof createRigStore>;

export interface Rig {
  readonly store: RigStore;
  readonly onDesignChanged: ReturnType<typeof vi.fn<(design: Design) => void>>;
}

export function createRigStore(options: {
  readonly design?: Design;
  readonly onDesignChanged?: (design: Design) => void;
  readonly probeAt?: ReturnType<typeof createFakeProbeFactory> | null;
}) {
  const probeAt =
    options.probeAt === null
      ? undefined
      : (options.probeAt ?? createFakeProbeFactory());
  return createConfiguratorStore({
    design: options.design ?? KITCHEN_L_DESIGN,
    catalogAt: buildKitchenLBodyCatalog,
    now: () => OCCURRED_AT,
    onDesignChanged: options.onDesignChanged ?? (() => undefined),
    ...(probeAt ? { probeAt } : {}),
  });
}

export function removeThroughTheStore(store: RigStore, ids: readonly string[]) {
  for (const id of ids) {
    store.getState().select({ kind: "placement", id });
    store.getState().remove();
  }
  store.getState().deselect();
}

/** The seeded L with the strip beside `p10`/`p16` emptied, and the save count reset to this case's own actions. */
export function clearedStripRig(
  probeAt: ReturnType<typeof createFakeProbeFactory> | null = null,
): Rig {
  const onDesignChanged = vi.fn<(design: Design) => void>();
  const store = createRigStore({
    onDesignChanged,
    ...(probeAt === null ? {} : { probeAt }),
  });
  removeThroughTheStore(store, CLEARED_STRIP_IDS);
  onDesignChanged.mockClear();
  return { store, onDesignChanged };
}

/** The seeded L's wall B with the fridge and the cupboard over it deleted: `p6` then has a move on both sides (the
 *  lower one swaps with `p5`, the higher one with the gap) and an *Extinde* towards the gap. */
export const FRIDGE_STRIP_IDS = ["p7", "p24"] as const;
export const PANTRY_ID = "p6";

export function fridgeStripRig(
  probeAt: ReturnType<typeof createFakeProbeFactory> | null = null,
): Rig {
  const onDesignChanged = vi.fn<(design: Design) => void>();
  const store = createRigStore({
    onDesignChanged,
    ...(probeAt === null ? {} : { probeAt }),
  });
  removeThroughTheStore(store, FRIDGE_STRIP_IDS);
  onDesignChanged.mockClear();
  return { store, onDesignChanged };
}

export function selectPlacement(store: RigStore, id: string): void {
  store.getState().select({ kind: "placement", id });
}

/** What the panel would be handed for `id`, asked of the store's own slices exactly as the hook asks. */
export function actionsOf(
  store: RigStore,
  id: string,
): PositionActions | undefined {
  const state = store.getState();
  const probeAt = state.probeAt;
  if (!probeAt) throw new Error("the rig store has no probe factory");
  return probeAt(cabinetDepthMmOf(state.design)).use((probe) =>
    positionActionsFor({
      design: state.design,
      catalog: state.catalog,
      columns: state.recordedColumns,
      target: { kind: "placement", id },
      probe,
    }),
  );
}

export const POSITION_KINDS = ["move", "extend"] as const;

export interface PositionCase {
  readonly id: string;
  readonly kind: (typeof POSITION_KINDS)[number];
  readonly side: MoveSide;
}

/** Every body x kind x side of the store as it stands: the exhaustive set a surface could ever tap. */
export function everyPositionCase(store: RigStore): readonly PositionCase[] {
  return store
    .getState()
    .records.flatMap(({ id }) =>
      POSITION_KINDS.flatMap((kind) =>
        MOVE_SIDES.map((side) => ({ id, kind, side })),
      ),
    );
}

export function runPositionCase(store: RigStore, action: PositionCase): void {
  if (action.kind === "move") store.getState().moveSelected(action.side);
  else store.getState().extendSelected(action.side);
}
