"use client";

import type { StaffTranslationsCopy } from "@/i18n/staff-translations-copy";

import type { FieldChip, FieldSegment } from "./field-model";
import styles from "./translations.module.css";

// **A value the application fills in, drawn as a locked chip** (frame 1·Valoare lipsă): `{price}`, `#`, `<b>`, and the
// place of a plural or select. A chip can be moved among the words and cannot be changed. The same chip is drawn two ways:
// as a React element where a text is only read (the diff of a „De revizuit” block, the e-mail preview's sample), and as a
// DOM node the editable field places among its words, where React must not own the children.

/** The three words a chip needs: its own label for a plural or select, and what hovering says. */
export type ChipWords = Pick<
  StaffTranslationsCopy["row"],
  "branchesChip" | "branchesTip" | "lockedValueTip"
>;

/** What a chip shows: the argument's own name, the `#`, the tag as written, or „name: forme”. */
export function chipLabelOf(chip: FieldChip, words: ChipWords): string {
  if (chip.kind === "branches") return words.branchesChip(chip.label);
  return chip.label;
}

function chipTipOf(chip: FieldChip, words: ChipWords): string {
  return chip.kind === "branches" ? words.branchesTip : words.lockedValueTip;
}

export function PlaceholderChip({
  chip,
  words,
}: {
  readonly chip: FieldChip;
  readonly words: ChipWords;
}) {
  return (
    <span
      className={styles.chip}
      data-chip-kind={chip.kind}
      title={chipTipOf(chip, words)}
    >
      <span className={styles.chipLock} aria-hidden="true" />
      {chipLabelOf(chip, words)}
    </span>
  );
}

/** A text read as words and chips, where nothing is edited. Every word is a text child: nothing here builds markup. */
export function ReadOnlySegments({
  segments,
  words,
}: {
  readonly segments: readonly FieldSegment[];
  readonly words: ChipWords;
}) {
  return (
    <>
      {segments.map((segment, index) =>
        segment.kind === "words" ? (
          <span key={index}>{segment.text}</span>
        ) : (
          <PlaceholderChip key={index} chip={segment.chip} words={words} />
        ),
      )}
    </>
  );
}

/**
 * The node an editable field places for a chip. `contenteditable="false"` makes it an atom: the caret cannot enter it and
 * a key press cannot change its letters; deleting it takes the whole chip, which the field then reports as missing.
 */
export function createChipElement(
  chip: FieldChip,
  words: ChipWords,
): HTMLSpanElement {
  const element = document.createElement("span");
  element.className = styles.chip ?? "";
  element.setAttribute("contenteditable", "false");
  element.dataset.chipKind = chip.kind;
  element.title = chipTipOf(chip, words);
  element.setAttribute("aria-readonly", "true");
  const lock = document.createElement("span");
  lock.className = styles.chipLock ?? "";
  lock.setAttribute("aria-hidden", "true");
  element.append(lock, document.createTextNode(chipLabelOf(chip, words)));
  return element;
}
