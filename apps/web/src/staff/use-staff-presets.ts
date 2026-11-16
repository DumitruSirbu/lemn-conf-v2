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

// The presets of the staff screen (frames S5A to S5C): every live preset, published or hidden, in Step 1's order, read
// once from `GET /api/staff/presets` and again only when the person asks ("Încearcă din nou") or has signed in again after
// a refused session. The list is never polled: a `429` or `503` waits for the person.

export type StaffPresetsState =
  | { readonly phase: "loading" }
  | { readonly phase: "failed"; readonly failure: StaffReadFailure }
  /** `403`: a staff session that does not hold `preset.manage`. */
  | { readonly phase: "forbidden" }
  | { readonly phase: "ready"; readonly presets: readonly StaffPresetWire[] };

export interface StaffPresetsReading {
  readonly state: StaffPresetsState;
  /** "Încearcă din nou" after the list could not be had. */
  readonly retry: () => void;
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
    read();
    return () => {
      controllerRef.current?.abort();
    };
  }, [read]);

  const retry = useCallback(() => {
    setState(LOADING);
    read();
  }, [read]);

  return { state, retry };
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
  // The staff list's flow reads `200` as data and has no refusal of one kitchen; the presets list asks no more of it. The
  // library past the list's ceiling answers the same `503` as a store that cannot be read.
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
