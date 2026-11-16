"use client";

import { useCallback, useState } from "react";

import { ownValueOf } from "./staff-kitchens-wire-reading";
import { sendPresetMove, type PresetWriteOutcome } from "./staff-preset-write";
import type { StaffPresetWire } from "./staff-preset-wire";
import {
  NO_NOTICE,
  reactToRefusedWrite,
  releasedAsFailed,
  type StaffPresetsReading,
} from "./use-staff-presets";

// Move one preset a place up or down (frames S5D to S5E). The new order is drawn at once, with the moved card saying it is
// moving, and the request carries the order the person saw, so the server moves nothing against a list someone else
// changed. A write that was not stored puts the order back at once: the screen never keeps an order the server does not
// hold. A refused session and a refused right are the page's own frames, a limit, the outage and no answer are one line,
// and a changed order is read again behind the page and told only once the list shown is the one just read. Nothing here
// offers to undo a move: the buttons on the same card are the way back.

export type PresetMoveDirection = "up" | "down";

/** Which control of which card should hold focus. A new object is a new request, even for the same card and direction. */
export interface PresetFocusRequest {
  readonly presetId: string;
  readonly direction: PresetMoveDirection;
}

export interface StaffPresetOrder {
  /** The preset whose move is out, if one is. */
  readonly movingId: string | undefined;
  readonly focusRequest: PresetFocusRequest | undefined;
  readonly movePreset: (
    presetId: string,
    direction: PresetMoveDirection,
  ) => void;
}

export function useStaffPresetOrder(
  reading: StaffPresetsReading,
): StaffPresetOrder {
  const { state, replacePresets, reloadInPlace, announce, writeTurn } = reading;
  const { begin, settle } = writeTurn;
  const [movingId, setMovingId] = useState<string | undefined>(undefined);
  const [focusRequest, setFocusRequest] = useState<
    PresetFocusRequest | undefined
  >(undefined);

  const movePreset = useCallback(
    (presetId: string, direction: PresetMoveDirection) => {
      if (state.phase !== "ready") return;
      const shown = state.presets;
      const toIndex = indexAfterMove(shown, presetId, direction);
      if (toIndex === undefined || !begin()) return;
      const askFocus = () => {
        setFocusRequest({ presetId, direction });
      };
      const orderBefore = shown.map(({ id }) => id);
      setMovingId(presetId);
      announce({ kind: "order-saving" });
      replacePresets((current) =>
        inOrder(current, movedTo(orderBefore, presetId, toIndex)),
      );
      askFocus();
      void sendPresetMove(presetId, {
        toPosition: toIndex + 1,
        expectedOrder: orderBefore,
      })
        .then((outcome) =>
          settleMove(outcome, orderBefore, {
            replacePresets,
            reloadInPlace,
            announce,
          }),
        )
        .catch(releasedAsFailed)
        .then((outcome) => {
          setMovingId(undefined);
          settle(outcome);
          askFocus();
        });
    },
    [announce, begin, reloadInPlace, replacePresets, settle, state],
  );

  return { movingId, focusRequest, movePreset };
}

type MoveReaction = Pick<
  StaffPresetsReading,
  "replacePresets" | "reloadInPlace" | "announce"
>;

/** What the page does with the answer to a move. The outcome is handed back so the turn is released with it. */
async function settleMove(
  outcome: PresetWriteOutcome,
  orderBefore: readonly string[],
  reaction: MoveReaction,
): Promise<PresetWriteOutcome> {
  const { replacePresets, announce } = reaction;
  const orderNow =
    outcome.kind === "succeeded" ? orderOf(outcome.body) : undefined;
  if (orderNow !== undefined && isPermutation(orderNow, orderBefore)) {
    replacePresets((current) => inOrder(current, orderNow));
    announce({ kind: "order-saved" });
    return outcome;
  }
  replacePresets((current) => inOrder(current, orderBefore));
  if (outcome.kind === "order-changed" || outcome.kind === "succeeded") {
    await readAgain(reaction);
  } else {
    reactToRefusedWrite(outcome, reaction, { kind: "order-failed" });
  }
  return outcome;
}

/** The list was found to be other than the person saw, or an answer that is no order was given: the order on screen is the
 *  one before, and the line says the current one was loaded only if it was. A refused session on the read is the staff
 *  sheet alone, as it is on the write. */
async function readAgain({
  reloadInPlace,
  announce,
}: MoveReaction): Promise<void> {
  const reloaded = await reloadInPlace();
  if (reloaded === "session-refused") {
    announce(NO_NOTICE);
    return;
  }
  announce({ kind: reloaded === "loaded" ? "order-changed" : "order-failed" });
}

/** The index the preset would have after one step, or `undefined` when it is not listed or the step leaves the list. */
function indexAfterMove(
  presets: readonly StaffPresetWire[],
  presetId: string,
  direction: PresetMoveDirection,
): number | undefined {
  const index = presets.findIndex(({ id }) => id === presetId);
  if (index < 0) return undefined;
  const target = direction === "up" ? index - 1 : index + 1;
  return target >= 0 && target < presets.length ? target : undefined;
}

/** The ids with `presetId` taken out and put at `index`; every other id keeps its relative order. */
function movedTo(
  order: readonly string[],
  presetId: string,
  index: number,
): readonly string[] {
  const others = order.filter((id) => id !== presetId);
  return [...others.slice(0, index), presetId, ...others.slice(index)];
}

/** The presets in the order of `ids`, each given the `#n` its place carries; a preset the ids do not name is dropped. */
function inOrder(
  presets: readonly StaffPresetWire[],
  ids: readonly string[],
): readonly StaffPresetWire[] {
  const byId = new Map(presets.map((preset) => [preset.id, preset]));
  return ids.flatMap((id, index) => {
    const preset = byId.get(id);
    return preset === undefined ? [] : [{ ...preset, position: index + 1 }];
  });
}

function orderOf(body: unknown): readonly string[] | undefined {
  const order = ownValueOf(body, "order");
  return Array.isArray(order) &&
    order.every((id): id is string => typeof id === "string")
    ? order
    : undefined;
}

/** The same ids, once each, in any order. */
function isPermutation(
  order: readonly string[],
  ids: readonly string[],
): boolean {
  return (
    order.length === ids.length &&
    new Set(order).size === order.length &&
    order.every((id) => ids.includes(id))
  );
}
