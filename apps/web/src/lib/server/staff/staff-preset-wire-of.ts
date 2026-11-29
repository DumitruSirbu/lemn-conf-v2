import "server-only";

import {
  isShowablePresetName,
  presetNameFactsOfColumns,
} from "@lemnaria/configurator-domain";
import type { Finish } from "@lemnaria/configurator-domain";
import type { PresetWalls, StaffPreset } from "@lemnaria/persistence";

import {
  staffPresetImagePath,
  type StaffPresetWire,
} from "@/staff/staff-preset-wire";

/**
 * Named member by member, so a column the store later gains reaches no response until it is named here. A typed name
 * that fails Step 1's rule (a stray space, a bidi or control character) is omitted, as Step 1 omits it.
 */
export function staffPresetWireOf(preset: StaffPreset): StaffPresetWire {
  const walls = wallsWireOf(preset.walls);
  return {
    id: preset.id,
    position: preset.position,
    status: preset.status,
    shape: preset.shape,
    walls,
    ...(isShowablePresetName(preset.typedName)
      ? { typedName: preset.typedName }
      : {}),
    nameFacts: presetNameFactsOfColumns({
      shape: preset.shape,
      walls,
      finish: finishWireOf(preset.finish),
    }),
    imageUrl: staffPresetImagePath(preset.id),
  };
}

/** Only the finish's own members, so a row's finish that carries more never reaches the body. */
export function finishWireOf(finish: Finish | undefined): Finish | undefined {
  if (finish === undefined) return undefined;
  return finish.kind === "palette-entry"
    ? { kind: "palette-entry", entryId: finish.entryId }
    : { kind: "free-colour", value: finish.value };
}

function wallsWireOf({ aMm, bMm, cMm }: PresetWalls): PresetWalls {
  return {
    aMm,
    ...(bMm === undefined ? {} : { bMm }),
    ...(cMm === undefined ? {} : { cMm }),
  };
}
