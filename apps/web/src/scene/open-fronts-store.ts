"use client";

import { create } from "zustand";

/**
 * **The open-fronts view: which cabinets the customer has opened to look inside, held outside the design.**
 *
 * A store of its own, like `camera-preset-store.ts` and for the same reason: an open door is a way of looking at the
 * kitchen, not part of it. It is never saved, never priced, never carried by a shared link, and no domain command
 * reads it — beside the records it would be offered to `hydrate` and to the save coalescer.
 *
 * While the view is on, a tap on a cabinet opens or closes it instead of selecting it (`kitchen-stage.tsx`), so the
 * editing panel stays shut; turning the view off closes every cabinet again.
 */
interface OpenFrontsState {
  /** Whether a tap on a cabinet opens it rather than selecting it. */
  readonly isOpenMode: boolean;
  /** The placement ids standing open. Replaced, never mutated, so a selector sees every change. */
  readonly openIds: ReadonlySet<string>;
  readonly setOpenMode: (isOpenMode: boolean) => void;
  readonly toggle: (placementId: string) => void;
  readonly openAll: (placementIds: readonly string[]) => void;
  readonly closeAll: () => void;
}

const NOTHING_OPEN: ReadonlySet<string> = new Set();

export const useOpenFronts = create<OpenFrontsState>((set) => ({
  isOpenMode: false,
  openIds: NOTHING_OPEN,
  setOpenMode: (isOpenMode) => {
    // Leaving the view shuts everything: a door left open would hide the cabinet the next tap edits.
    set(isOpenMode ? { isOpenMode } : { isOpenMode, openIds: NOTHING_OPEN });
  },
  toggle: (placementId) => {
    set((state) => {
      const next = new Set(state.openIds);
      if (next.has(placementId)) next.delete(placementId);
      else next.add(placementId);
      return { openIds: next };
    });
  },
  openAll: (placementIds) => {
    set({ openIds: new Set(placementIds) });
  },
  closeAll: () => {
    set({ openIds: NOTHING_OPEN });
  },
}));

/** The hardware tier sold without dampers (`priceBook.hardware.standard`, ADR 0070 decision 3); every other tier is
 *  soft-close. A design with no tier recorded is priced at the book's default, which is this one. */
const UNDAMPED_HARDWARE_TIER_ID = "hardware.standard";

/** Whether the kitchen's hinges and runners close on a damper, which is how the scene closes its fronts. */
export function isDampedHardwareTier(
  hardwareTierId: string | undefined,
): boolean {
  return (
    hardwareTierId !== undefined && hardwareTierId !== UNDAMPED_HARDWARE_TIER_ID
  );
}
