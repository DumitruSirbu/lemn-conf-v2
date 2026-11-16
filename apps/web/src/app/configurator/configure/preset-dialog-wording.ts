import type { Content, PresetUpdateCopy } from "@/i18n/content";

import {
  isUpdateOnlyRefusal,
  type PresetFailureReason,
} from "@/persistence/preset-update-refusal";

type PresetSaveCopy = Content["presetSave"];

/** What the preset dialog says, which is the same dialog for a new preset and for the update of one. */
export interface DialogWording {
  readonly title: string;
  readonly intro: string;
  readonly confirm: string;
  /** The line a stored preset is told by, given the name it was stored under. */
  readonly savedLine: (name: string) => string;
  readonly refusalLine: (reason: PresetFailureReason) => string;
}

/** The words of a new preset. An update-only refusal cannot reach it and would read as a failure. */
export function savingWording(copy: PresetSaveCopy): DialogWording {
  return {
    title: copy.open,
    intro: copy.intro,
    confirm: copy.confirm,
    savedLine: () => copy.saved,
    refusalLine: (reason) =>
      isUpdateOnlyRefusal(reason) ? copy.refusal.failed : copy.refusal[reason],
  };
}

/** An update's words: S5K's line for a failure, the save's own sentence for a refusal of the kitchen itself. */
export function updatingWording(
  copy: PresetSaveCopy,
  update: PresetUpdateCopy,
): DialogWording {
  return {
    title: update.open,
    intro: update.intro,
    confirm: update.confirm,
    savedLine: update.saved,
    refusalLine: (reason) => updateRefusalLine(reason, copy, update),
  };
}

function updateRefusalLine(
  reason: PresetFailureReason,
  copy: PresetSaveCopy,
  update: PresetUpdateCopy,
): string {
  switch (reason) {
    case "presetChanged":
      return update.changed;
    case "roomDiffers":
      return update.roomDiffers;
    case "presetGone":
      return update.gone;
    case "unavailable":
    case "failed":
      return update.failed;
    default:
      return copy.refusal[reason];
  }
}
