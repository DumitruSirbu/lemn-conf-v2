// The grid of preset cards as a DOM test draws it. State is the module's, so a suite calls `unmountGrid` in
// `afterEach` and each test draws its own.
import {
  presetNameFactsOfColumns,
  type Finish,
  type PresetShape,
} from "@lemnaria/configurator-domain";
import type { PresetStatus, PresetWalls } from "@lemnaria/persistence";
import { createElement } from "react";

import type { StaffPresetControls } from "@/staff/staff-preset-card";
import { StaffPresetsGrid } from "@/staff/staff-presets-grid";
import {
  staffPresetImagePath,
  type StaffPresetWire,
} from "@/staff/staff-preset-wire";

import {
  allIn,
  mountInCatalogue,
  requireIn,
  type MountedScreen,
  type TestLocale,
} from "./render-with-intl";
import { PRESET_CARD, staffPresetIdOf } from "./staff-presets-wire";

export interface PresetOptions {
  readonly status?: PresetStatus;
  readonly shape?: PresetShape;
  readonly walls?: PresetWalls;
  readonly typedName?: string;
  readonly finish?: Finish;
}

let drawn: MountedScreen | undefined;

/** Controls that do nothing: a card drawn on its own is read, not pressed. */
export const INERT_CONTROLS: StaffPresetControls = {
  movingId: undefined,
  focusRequest: undefined,
  onMove: () => undefined,
  onMoveTo: () => undefined,
  canStartDrag: () => false,
  onToggleVisibility: () => undefined,
  workingCopyId: undefined,
  onEditIn3d: () => undefined,
  onPreview: () => undefined,
  previewButtonRef: () => () => undefined,
  onDelete: () => undefined,
  deleteButtonRef: () => () => undefined,
  editButtonRef: () => () => undefined,
};

/** Walls for `shape` from the first sizes given: one for a linear kitchen, two for an L, three for a U. */
export function wallsOfShape(
  shape: PresetShape,
  sizes: readonly number[],
): PresetWalls {
  const [aMm = 1, bMm = 1, cMm = 1] = sizes;
  if (shape === "linear") return { aMm };
  if (shape === "L") return { aMm, bMm };
  return { aMm, bMm, cMm };
}

/** A preset as the screen's reader hands it over: facts made the way the reader makes them, at `#position`. */
export function presetAt(
  position: number,
  {
    status = "published",
    shape = "L",
    walls = wallsOfShape(shape, [3200, 2400, 2000]),
    typedName,
    finish,
  }: PresetOptions = {},
): StaffPresetWire {
  const id = staffPresetIdOf(position);
  return {
    id,
    position,
    status,
    shape,
    walls,
    ...(typedName === undefined ? {} : { typedName }),
    nameFacts: presetNameFactsOfColumns({ shape, walls, finish }),
    imageUrl: staffPresetImagePath(id),
  };
}

/** One card for each preset, in order: a tuple of as many cards as presets given, so a test may name each. */
export function drawGrid<const Presets extends readonly StaffPresetWire[]>(
  locale: TestLocale,
  presets: Presets,
  controls: StaffPresetControls = INERT_CONTROLS,
): { [Index in keyof Presets]: HTMLElement } {
  drawn?.unmount();
  drawn = mountInCatalogue(
    createElement(StaffPresetsGrid, { presets, controls }),
    locale,
  );
  return allIn(drawn.container, PRESET_CARD) as {
    [Index in keyof Presets]: HTMLElement;
  };
}

/** The grid the test last drew, while it is still mounted. */
export function drawnGrid(): MountedScreen | undefined {
  return drawn;
}

export function unmountGrid(): void {
  drawn?.unmount();
  drawn = undefined;
}

export function part(card: HTMLElement, name: string): HTMLElement {
  return requireIn(card, `[data-testid="staff-preset-${name}"]`);
}

export function isMarkedDisabled(control: HTMLElement): boolean {
  return control.getAttribute("aria-disabled") === "true";
}
