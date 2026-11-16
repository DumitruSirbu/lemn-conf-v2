// What only an update can be refused for; pressing again cures none of them. It stands apart from `preset-save-client.ts`
// so the dialog's wording can name it without the client's network half.
import type { PresetRefusalReason } from "./preset-save-client";

export const UPDATE_ONLY_REFUSAL_REASONS = [
  "presetChanged",
  "roomDiffers",
  "presetGone",
] as const;

export type PresetUpdateRefusalReason =
  (typeof UPDATE_ONLY_REFUSAL_REASONS)[number];

/** Why a save or an update did not store the preset: the save's refusals, and those only an update meets. */
export type PresetFailureReason =
  | PresetRefusalReason
  | PresetUpdateRefusalReason;

export function isUpdateOnlyRefusal(
  reason: PresetFailureReason,
): reason is PresetUpdateRefusalReason {
  return (UPDATE_ONLY_REFUSAL_REASONS as readonly string[]).includes(reason);
}
