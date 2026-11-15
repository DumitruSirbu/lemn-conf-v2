import "server-only";

import { isShowablePresetName } from "@lemnaria/configurator-domain";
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
  return {
    id: preset.id,
    position: preset.position,
    status: preset.status,
    shape: preset.shape,
    walls: wallsWireOf(preset.walls),
    ...(isShowablePresetName(preset.typedName)
      ? { typedName: preset.typedName }
      : {}),
    imageUrl: staffPresetImagePath(preset.id),
  };
}

function wallsWireOf({ aMm, bMm, cMm }: PresetWalls): PresetWalls {
  return {
    aMm,
    ...(bMm === undefined ? {} : { bMm }),
    ...(cMm === undefined ? {} : { cMm }),
  };
}
