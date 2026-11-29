import type { PresetAuditAction } from "@lemnaria/configurator-domain";

export const AUDITED_PRESET_ID = "P".repeat(21);

interface Positions {
  readonly from: number;
  readonly to: number;
}

const DEFAULT_POSITIONS: Positions = { from: 3, to: 1 };

/** The stored detail the domain accepts for a preset action, with the preset's id and its positions as asked. */
export function presetAuditDetailOf(
  action: PresetAuditAction,
  presetId: string = AUDITED_PRESET_ID,
  positions: Positions = DEFAULT_POSITIONS,
): Record<string, unknown> {
  if (action === "preset-moved") return { presetId, ...positions };
  if (action === "preset-deleted") return { presetId, from: positions.from };
  return { presetId };
}
