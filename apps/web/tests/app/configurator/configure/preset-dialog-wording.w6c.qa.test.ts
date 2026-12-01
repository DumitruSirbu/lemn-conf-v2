// M13 W6c QA: which words each refusal gets in each dialog, and that the two new lines are sentences of their own, in both
// languages, with no ellipsis or figure. (The Romanian text itself is `ro.json`'s, read by key; ADR 0188 D9 retired the copy lock.)
// The 390 and 1440 reading of the same lines is a rendered check (the sibling DOM test reads the text only), which
// `configurator-verify-visual` owes at the close.
import { describe, expect, it } from "vitest";

import {
  resolvePresetUpdateCopy,
  type ContentTranslator,
} from "@/i18n/content";
import {
  savingWording,
  updatingWording,
} from "@/app/configurator/configure/preset-dialog-wording";
import {
  UPDATE_ONLY_REFUSAL_REASONS,
  type PresetFailureReason,
} from "@/persistence/preset-update-refusal";

import {
  CATALOGUES,
  contentFor,
  translatorFor,
} from "../../../support/catalogues";

/** Typed so a reason added to the union is a compile error here until it is listed. */
const EVERY_REASON_LISTED = {
  findings: true,
  missingSink: true,
  missingHob: true,
  missingSinkAndHob: true,
  stale: true,
  nameRefused: true,
  imageRefused: true,
  tooLarge: true,
  libraryFull: true,
  presetLimit: true,
  saveLimit: true,
  unavailable: true,
  failed: true,
  presetChanged: true,
  roomDiffers: true,
  presetGone: true,
} as const satisfies Record<PresetFailureReason, true>;
const EVERY_REASON = Object.keys(
  EVERY_REASON_LISTED,
) as readonly PresetFailureReason[];

describe("the update-only refusals are the three an update alone can earn", () => {
  it("lists changed, room differs and gone, and no other", () => {
    expect([...UPDATE_ONLY_REFUSAL_REASONS].sort()).toEqual(
      ["presetChanged", "presetGone", "roomDiffers"].sort(),
    );
  });
});

describe.each(CATALOGUES)("the dialog's words in %s", (locale, messages) => {
  const content = contentFor(locale, messages);
  const update = resolvePresetUpdateCopy(
    translatorFor(locale, messages) as unknown as ContentTranslator,
  );
  const saving = savingWording(content.presetSave);
  const updating = updatingWording(content.presetSave, update);

  it.each(EVERY_REASON)("%s has a line in both dialogs", (reason) => {
    expect(saving.refusalLine(reason).trim()).not.toBe("");
    expect(updating.refusalLine(reason).trim()).not.toBe("");
  });

  it("a new preset's dialog never reads the gone line, nor the changed or room lines", () => {
    for (const reason of UPDATE_ONLY_REFUSAL_REASONS) {
      expect(saving.refusalLine(reason)).toBe(
        content.presetSave.refusal.failed,
      );
    }
  });

  it("an update's dialog reads the gone line for a gone preset, and a new preset's dialog the full-library line", () => {
    expect(updating.refusalLine("presetGone")).toBe(update.gone);
    expect(saving.refusalLine("libraryFull")).toBe(
      content.presetSave.refusal.libraryFull,
    );
    expect(saving.refusalLine("presetGone")).not.toBe(update.gone);
  });

  it("the other update refusals keep their lines", () => {
    expect(updating.refusalLine("presetChanged")).toBe(update.changed);
    expect(updating.refusalLine("roomDiffers")).toBe(update.roomDiffers);
    expect(updating.refusalLine("unavailable")).toBe(update.failed);
    expect(updating.refusalLine("failed")).toBe(update.failed);
    expect(updating.refusalLine("saveLimit")).toBe(
      content.presetSave.refusal.saveLimit,
    );
    expect(updating.refusalLine("presetLimit")).toBe(
      content.presetSave.refusal.presetLimit,
    );
  });

  it("the two new lines are their own sentences, end as sentences and carry no ellipsis or figure", () => {
    const newLines = [content.presetSave.refusal.libraryFull, update.gone];
    const everyOtherLine = [
      ...Object.entries(content.presetSave.refusal)
        .filter(([reason]) => reason !== "libraryFull")
        .map(([, line]) => line),
      update.failed,
      update.changed,
      update.roomDiffers,
    ];

    for (const line of newLines) {
      expect(line).not.toMatch(/…|\.\.\./);
      expect(line).not.toMatch(/\d/);
      expect(line).toMatch(/[.]$/);
      expect(everyOtherLine).not.toContain(line);
    }
  });
});
