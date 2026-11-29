"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  FinishSchema,
  isDesignId,
  isPresetShape,
  isShowablePresetName,
  presetNameFactsOfColumns,
  type Finish,
  type PresetShape,
} from "@lemnaria/configurator-domain";
import type { PresetWalls } from "@lemnaria/persistence";

import {
  classifySignedInAnswer,
  type AccountAnswer,
} from "@/account/account-answer";

import {
  sendPresetVisibility,
  type PresetWriteOutcome,
} from "./staff-preset-write";
import {
  STAFF_PRESET_LIST_PATH,
  staffPresetImagePath,
  type StaffPresetWire,
} from "./staff-preset-wire";
import { ownValueOf } from "./staff-kitchens-wire-reading";
import {
  askStaffRoute,
  failureOf,
  type StaffReadFailure,
} from "./staff-read-request";
import { raiseStaffSessionExpired } from "./staff-session-expiry";
import { useOneWriteAtATime } from "./use-one-write-at-a-time";

// The presets of the staff screen (frames S5A to S5C): every live preset, published or hidden, in Step 1's order, read
// once from `GET /api/staff/presets` and again only when the person asks ("Încearcă din nou") or has signed in again
// after a refused session. The list is never polled: a `429` or `503` waits for the person.
//
// The writes of the screen (a hide or show, a move, a delete) share one turn and one line of notice, both kept here, so
// a second write waits for the first and the page says one thing at a time. A write replaces the shown list in place; a
// list read again behind the page (after a refused move) never draws the loading frame and never loses the list it
// could not replace.

export type StaffPresetsState =
  | { readonly phase: "loading" }
  | { readonly phase: "failed"; readonly failure: StaffReadFailure }
  /** `403`: a staff session that does not hold `preset.manage`. */
  | { readonly phase: "forbidden" }
  | { readonly phase: "ready"; readonly presets: readonly StaffPresetWire[] };

/** The line a write leaves on the page: the order's saving, saved and failed words, the reload after a refused move,
 *  the failed hide or show, a preset found gone, a working copy that could not be started, and what became of a
 *  delete. A `429` is told as the failure it is (M13 P-7); its wait is the turn's. */
export type StaffPresetsNotice =
  | { readonly kind: "none" }
  | { readonly kind: "order-saving" }
  | { readonly kind: "order-saved" }
  | { readonly kind: "order-failed" }
  | { readonly kind: "order-changed" }
  | { readonly kind: "visibility-failed" }
  /** `404` of a hide, show or working copy: the preset is gone, and the list shown is the one read again. */
  | { readonly kind: "preset-gone" }
  /** A working copy that could not be started: a limit, the outage, no answer or an answer that is no design (P-7: one
   *  line for all of them). The preset is as it was. */
  | { readonly kind: "working-copy-failed" }
  /** `200` of a delete: the preset is gone from the list shown, and the line names it. */
  | { readonly kind: "preset-deleted"; readonly preset: StaffPresetWire }
  /** `409` of a delete: the list changed under the person, nothing was deleted, and the list shown is the one read
   *  again. */
  | { readonly kind: "delete-changed" }
  /** `404` of a delete: the preset was already gone, and the list shown is the one read again. */
  | { readonly kind: "delete-gone" }
  /** A delete answered `409` or `404` whose list could not be read again: the preset was not deleted by this
   *  request. */
  | { readonly kind: "delete-failed" };

export const NO_NOTICE: StaffPresetsNotice = { kind: "none" };

export type ReloadOutcome = "loaded" | "not-loaded" | "session-refused";

export interface StaffPresetsReading {
  readonly state: StaffPresetsState;
  /** "Încearcă din nou" after the list could not be had. */
  readonly retry: () => void;
  /** Swaps the shown list for what `update` makes of it; nothing happens unless a list is shown. */
  readonly replacePresets: (
    update: (current: readonly StaffPresetWire[]) => readonly StaffPresetWire[],
  ) => void;
  /** Reads the list again behind the page. Whether the list now shown is the one just read: a list that could not be had
   *  leaves the shown one as it is, a refused session is the staff sheet's, and a screen that has gone reads nothing. */
  readonly reloadInPlace: () => Promise<ReloadOutcome>;
  /** The one write at a time of the screen: a hide, a show, a move and a delete all take it. */
  readonly writeTurn: ReturnType<typeof useOneWriteAtATime>;
  readonly notice: StaffPresetsNotice;
  readonly announce: (notice: StaffPresetsNotice) => void;
}

type Step =
  | { readonly kind: "state"; readonly state: StaffPresetsState }
  | { readonly kind: "sign-in" }
  | { readonly kind: "aborted" };

const LOADING: StaffPresetsState = { phase: "loading" };
const UNREADABLE: StaffPresetsState = {
  phase: "failed",
  failure: { kind: "failed" },
};

export function useStaffPresets(): StaffPresetsReading {
  const [state, setState] = useState<StaffPresetsState>(LOADING);
  const controllerRef = useRef<AbortController | undefined>(undefined);
  const hasScreenGoneRef = useRef(false);

  const read = useCallback(function read(): void {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    void readPresets(controller.signal).then((step) => {
      if (step.kind === "aborted") return;
      if (step.kind === "sign-in") {
        raiseStaffSessionExpired({
          askAgain: () => {
            if (!controller.signal.aborted) read();
          },
        });
        return;
      }
      setState(step.state);
    });
  }, []);

  useEffect(() => {
    hasScreenGoneRef.current = false;
    read();
    return () => {
      hasScreenGoneRef.current = true;
      controllerRef.current?.abort();
    };
  }, [read]);

  const retry = useCallback(() => {
    setState(LOADING);
    read();
  }, [read]);

  const replacePresets = useCallback<StaffPresetsReading["replacePresets"]>(
    (update) => {
      setState((current) =>
        current.phase === "ready"
          ? { phase: "ready", presets: update(current.presets) }
          : current,
      );
    },
    [],
  );

  const reloadInPlace = useCallback(
    async function reloadInPlace(): Promise<ReloadOutcome> {
      // A write answered after the screen went must not start a read: its controller would be a fresh one that the
      // unmount's abort never reached.
      if (hasScreenGoneRef.current) return "not-loaded";
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      const step = await readPresets(controller.signal);
      if (step.kind === "aborted") return "not-loaded";
      if (step.kind === "sign-in") {
        raiseStaffSessionExpired({
          askAgain: () => {
            if (!controller.signal.aborted) void reloadInPlace();
          },
        });
        return "session-refused";
      }
      if (!isShownInPlace(step.state)) return "not-loaded";
      setState(step.state);
      return step.state.phase === "ready" ? "loaded" : "not-loaded";
    },
    [],
  );

  const writeTurn = useOneWriteAtATime();
  const [notice, announce] = useState<StaffPresetsNotice>(NO_NOTICE);

  return {
    state,
    retry,
    replacePresets,
    reloadInPlace,
    writeTurn,
    notice,
    announce,
  };
}

/** A list read behind the page replaces the shown one only when it is a list, or says the account may not see it: the
 *  loading frame and the failed frame are for a person who has no list yet. */
function isShownInPlace(state: StaffPresetsState): boolean {
  return state.phase === "ready" || state.phase === "forbidden";
}

// ---------------------------------------------------------------------------------------------------------------------
// Hide and show (frame S5F). No confirmation, and no word that promises an undo: the toast says what is now so, and the
// toggle on the same card is the way back. The card is not changed before the answer: a status that was not stored is
// never drawn.

/** How long the toast stays on the page. Long enough to read a sentence of two clauses once, short enough not to cover
 *  the cards it is about. */
export const TOAST_VISIBLE_MS = 6000;

/** What a hide or show tells the person once it is stored: the status the preset now has, and the preset. */
export interface StaffPresetToast {
  readonly status: StaffPresetWire["status"];
  readonly preset: StaffPresetWire;
}

export function useStaffPresetVisibility(reading: StaffPresetsReading): {
  readonly toast: StaffPresetToast | undefined;
  readonly toggleVisibility: (preset: StaffPresetWire) => void;
} {
  const { writeTurn, replacePresets, announce, reloadInPlace } = reading;
  const { begin, settle } = writeTurn;
  const [toast, setToast] = useState<StaffPresetToast | undefined>(undefined);

  useEffect(() => {
    if (toast === undefined) return undefined;
    const timer = setTimeout(() => {
      setToast(undefined);
    }, TOAST_VISIBLE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [toast]);

  const answerVisibility = useCallback(
    async (
      outcome: PresetWriteOutcome,
      preset: StaffPresetWire,
      status: StaffPresetWire["status"],
    ): Promise<PresetWriteOutcome> => {
      if (isVisibilityStored(outcome, preset.id, status)) {
        replacePresets((current) => withStatus(current, preset.id, status));
        setToast({ status, preset });
      } else if (outcome.kind === "not-found") {
        await readAfterPresetGone(
          { announce, reloadInPlace },
          { kind: "visibility-failed" },
        );
      } else {
        reactToRefusedWrite(
          outcome,
          { announce, reloadInPlace },
          { kind: "visibility-failed" },
        );
      }
      return outcome;
    },
    [announce, reloadInPlace, replacePresets],
  );

  const toggleVisibility = useCallback(
    (preset: StaffPresetWire) => {
      if (!begin()) return;
      const status = preset.status === "hidden" ? "published" : "hidden";
      announce(NO_NOTICE);
      setToast(undefined);
      void sendPresetVisibility(preset.id, { status })
        .then((outcome) => answerVisibility(outcome, preset, status))
        .catch(releasedAsFailed)
        .then(settle);
    },
    [announce, answerVisibility, begin, settle],
  );

  return { toast: toastOfListedPreset(toast, reading.state), toggleVisibility };
}

/** A toast about a preset the list no longer holds (it was deleted since) is not told: it would say a card is shown or
 *  hidden that is not there. */
function toastOfListedPreset(
  toast: StaffPresetToast | undefined,
  state: StaffPresetsState,
): StaffPresetToast | undefined {
  const isListed =
    toast !== undefined &&
    state.phase === "ready" &&
    state.presets.some(({ id }) => id === toast.preset.id);
  return isListed ? toast : undefined;
}

/** A `200` that names this preset and the status asked for. Anything else is not a stored change. */
function isVisibilityStored(
  outcome: PresetWriteOutcome,
  presetId: string,
  status: StaffPresetWire["status"],
): boolean {
  return (
    outcome.kind === "succeeded" &&
    ownValueOf(outcome.body, "id") === presetId &&
    ownValueOf(outcome.body, "status") === status
  );
}

function withStatus(
  presets: readonly StaffPresetWire[],
  presetId: string,
  status: StaffPresetWire["status"],
): readonly StaffPresetWire[] {
  return presets.map((preset) =>
    preset.id === presetId ? { ...preset, status } : preset,
  );
}

/**
 * What a write that was not stored does to the page, whichever write it was (P-7): a refused session is the staff sheet,
 * with nothing typed to keep; an account without the right asks the list again, which draws the page's own frame for it;
 * and a limit, the outage and no answer are one line, the write's failure.
 */
export function reactToRefusedWrite(
  outcome: PresetWriteOutcome,
  reading: Pick<StaffPresetsReading, "announce" | "reloadInPlace">,
  failed: StaffPresetsNotice,
): void {
  if (outcome.kind === "unauthenticated") {
    reading.announce(NO_NOTICE);
    raiseStaffSessionExpired();
    return;
  }
  reading.announce(failed);
  if (outcome.kind === "forbidden") void reloadAfterForbidden(reading);
}

/** An account without the right asks the list again; a session refused on that read is the sheet alone, as on a write. */
async function reloadAfterForbidden({
  announce,
  reloadInPlace,
}: Pick<StaffPresetsReading, "announce" | "reloadInPlace">): Promise<void> {
  if ((await reloadInPlace()) === "session-refused") announce(NO_NOTICE);
}

/** The preset a write named is gone: the list is read again, and the line says so only if the list now shown is the one
 *  just read; otherwise it is the write's own failure line, `failed`. A refused session on that read is the sheet alone. */
export async function readAfterPresetGone(
  {
    announce,
    reloadInPlace,
  }: Pick<StaffPresetsReading, "announce" | "reloadInPlace">,
  failed: StaffPresetsNotice,
): Promise<void> {
  const reloaded = await reloadInPlace();
  if (reloaded === "session-refused") {
    announce(NO_NOTICE);
    return;
  }
  announce(reloaded === "loaded" ? { kind: "preset-gone" } : failed);
}

/** What a write whose chain threw is settled as, so the one write at a time is never left held. */
export function releasedAsFailed(): PresetWriteOutcome {
  return { kind: "failed" };
}

/** Asks for the list and tells what came of it. Never throws: a network that is gone is a failure like any other. */
async function readPresets(signal: AbortSignal): Promise<Step> {
  const reading = await askStaffRoute(STAFF_PRESET_LIST_PATH, signal);
  switch (reading.kind) {
    case "aborted":
      return { kind: "aborted" };
    case "offline":
      return stateStep({ phase: "failed", failure: { kind: "offline" } });
    case "answered":
      return stepOf(reading.answer);
  }
}

function stepOf(answer: AccountAnswer): Step {
  // The staff list's flow reads `200` as data and has no refusal of one kitchen; the presets list asks no more of it.
  // The library past the list's ceiling answers the same `503` as a store that cannot be read.
  const outcome = classifySignedInAnswer("kitchens", answer);
  switch (outcome.kind) {
    case "received":
      return stateStep(readyOrUnreadable(outcome.body));
    case "unauthenticated":
      return { kind: "sign-in" };
    case "forbidden":
      return stateStep({ phase: "forbidden" });
    default:
      return stateStep({ phase: "failed", failure: failureOf(outcome) });
  }
}

function stateStep(state: StaffPresetsState): Step {
  return { kind: "state", state };
}

// ---------------------------------------------------------------------------------------------------------------------
// The wire, read member by member. A member the screen does not name is ignored, so the wire may grow; one it names and
// finds malformed makes the whole list unreadable, since a list with a preset missing would say the wrong `#n`. That
// includes a list whose places are not exactly 1 to n in order, one that names a preset twice, and a preset whose walls
// are not the walls its shape has. The finish is the one member that degrades: a finish that is not a finish is no
// finish, as on the server, and the preset keeps its place.

function readyOrUnreadable(body: unknown): StaffPresetsState {
  const presets = presetsFrom(ownValueOf(body, "presets"));
  return presets === undefined ? UNREADABLE : { phase: "ready", presets };
}

function presetsFrom(value: unknown): StaffPresetWire[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const presets: StaffPresetWire[] = [];
  for (const entry of value as unknown[]) {
    const preset = presetFrom(entry);
    if (preset === undefined) return undefined;
    presets.push(preset);
  }
  return isOneToNInOrder(presets) && hasDistinctIds(presets)
    ? presets
    : undefined;
}

function isOneToNInOrder(presets: readonly StaffPresetWire[]): boolean {
  return presets.every((preset, index) => preset.position === index + 1);
}

function hasDistinctIds(presets: readonly StaffPresetWire[]): boolean {
  return new Set(presets.map((preset) => preset.id)).size === presets.length;
}

function presetFrom(value: unknown): StaffPresetWire | undefined {
  const id = ownValueOf(value, "id");
  const position = ownValueOf(value, "position");
  const status = ownValueOf(value, "status");
  const shape = ownValueOf(value, "shape");
  const walls = wallsFrom(ownValueOf(value, "walls"));
  if (typeof id !== "string" || !isDesignId(id)) return undefined;
  if (!isPositiveInteger(position)) return undefined;
  if (status !== "published" && status !== "hidden") return undefined;
  if (!isPresetShape(shape) || walls === undefined) return undefined;
  if (!wallsFitShape(shape, walls)) return undefined;
  // The only address a card may load an image from is this preset's own staff image route.
  if (ownValueOf(value, "imageUrl") !== staffPresetImagePath(id)) {
    return undefined;
  }
  const typedName = ownValueOf(value, "typedName");
  return {
    id,
    position,
    status,
    shape,
    walls,
    ...(isShowablePresetName(typedName) ? { typedName } : {}),
    nameFacts: presetNameFactsOfColumns({
      shape,
      walls,
      finish: finishFrom(ownValueOf(ownValueOf(value, "nameFacts"), "finish")),
    }),
    imageUrl: staffPresetImagePath(id),
  };
}

function wallsFrom(value: unknown): PresetWalls | undefined {
  const aMm = ownValueOf(value, "aMm");
  const bMm = ownValueOf(value, "bMm");
  const cMm = ownValueOf(value, "cMm");
  if (!isPositiveInteger(aMm)) return undefined;
  if (bMm !== undefined && !isPositiveInteger(bMm)) return undefined;
  if (cMm !== undefined && !isPositiveInteger(cMm)) return undefined;
  return {
    aMm,
    ...(bMm === undefined ? {} : { bMm }),
    ...(cMm === undefined ? {} : { cMm }),
  };
}

/** The walls a room of this shape has: A for a straight room, A and B for an L, A, B and C for a U. */
function wallsFitShape(shape: PresetShape, walls: PresetWalls): boolean {
  if (shape === "linear")
    return walls.bMm === undefined && walls.cMm === undefined;
  if (shape === "L") return walls.bMm !== undefined && walls.cMm === undefined;
  return walls.bMm !== undefined && walls.cMm !== undefined;
}

function finishFrom(value: unknown): Finish | undefined {
  const finish = FinishSchema.safeParse(value);
  return finish.success ? finish.data : undefined;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}
