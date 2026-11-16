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
// offers to undo a move: the buttons on the same card are the way back. A drag of the handle (`use-preset-drag.ts`) is the
// same move to another place: it names the index it was dropped on and goes through the same write, so it is refused,
// answered and told in the same words.

export type PresetMoveDirection = "up" | "down";

/** The control a move came from, which is the one focus goes back to: a button of the card, or its drag handle. */
export type PresetMoveControl = PresetMoveDirection | "drag";

/** Which control of which card should hold focus. A new object is a new request, even for the same card and control. */
export interface PresetFocusRequest {
  readonly presetId: string;
  readonly control: PresetMoveControl;
}

export interface StaffPresetOrder {
  /** The preset whose move is out, if one is. */
  readonly movingId: string | undefined;
  readonly focusRequest: PresetFocusRequest | undefined;
  readonly movePreset: (
    presetId: string,
    direction: PresetMoveDirection,
  ) => void;
  /** Moves a preset to the place `toIndex` (from 0) holds in the list shown. A place it already holds sends nothing. */
  readonly movePresetTo: (presetId: string, toIndex: number) => void;
  /** True while a write is out or a `429` has not run out: the one write at a time would turn a move away. */
  readonly isWriteHeld: () => boolean;
}

export function useStaffPresetOrder(
  reading: StaffPresetsReading,
): StaffPresetOrder {
  const { state, replacePresets, reloadInPlace, announce, writeTurn } = reading;
  const { begin, settle, isHeld } = writeTurn;
  const [movingId, setMovingId] = useState<string | undefined>(undefined);
  const [focusRequest, setFocusRequest] = useState<
    PresetFocusRequest | undefined
  >(undefined);

  const moveTo = useCallback(
    (presetId: string, toIndex: number, control: PresetMoveControl) => {
      if (state.phase !== "ready") return;
      const shown = state.presets;
      if (!isAnotherPlace(shown, presetId, toIndex) || !begin()) return;
      const askFocus = () => {
        setFocusRequest({ presetId, control });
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

  const movePreset = useCallback(
    (presetId: string, direction: PresetMoveDirection) => {
      const shown = state.phase === "ready" ? state.presets : [];
      const toIndex = indexAfterStep(shown, presetId, direction);
      if (toIndex !== undefined) moveTo(presetId, toIndex, direction);
    },
    [moveTo, state],
  );

  const movePresetTo = useCallback(
    (presetId: string, toIndex: number) => {
      moveTo(presetId, toIndex, "drag");
    },
    [moveTo],
  );

  return {
    movingId,
    focusRequest,
    movePreset,
    movePresetTo,
    isWriteHeld: isHeld,
  };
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

/** The index one step from the preset's own, or `undefined` when it is not listed. Whether that is a place of the list is
 *  `isAnotherPlace`'s to say. */
function indexAfterStep(
  presets: readonly StaffPresetWire[],
  presetId: string,
  direction: PresetMoveDirection,
): number | undefined {
  const index = presets.findIndex(({ id }) => id === presetId);
  if (index < 0) return undefined;
  return direction === "up" ? index - 1 : index + 1;
}

/** True when the preset is listed and `toIndex` is a place of the list other than the one it holds. */
function isAnotherPlace(
  presets: readonly StaffPresetWire[],
  presetId: string,
  toIndex: number,
): boolean {
  const index = presets.findIndex(({ id }) => id === presetId);
  return (
    index >= 0 && toIndex !== index && toIndex >= 0 && toIndex < presets.length
  );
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
