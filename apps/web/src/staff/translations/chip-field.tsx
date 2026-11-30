"use client";

import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type Ref,
} from "react";

import type { FieldChip, FieldSegment } from "./field-model";
import { createChipElement, type ChipWords } from "./placeholder-chip";
import styles from "./translations.module.css";

// **One editable field: words a person types, chips a person can only move** (A5-1). The field is a `contenteditable`
// whose children are text nodes and chip atoms, built here and never by React, so React never reconciles what a person
// has typed. What the field says is read back from the nodes, and a node is a chip only if this field placed it: a pasted
// or dragged-in element that merely looks like one is read as the words it holds, so it cannot stand in for a chip.
// Paste inserts plain text, and Enter never inserts a line break (a text has none: the admission refuses them).

export interface ChipFieldHandle {
  /** Puts a chip back at the end of the field, as the „+ valoare” button does. */
  readonly insertChip: (chip: FieldChip) => void;
  readonly focus: () => void;
}

export interface ChipFieldProps {
  /** The content the field starts from, and starts from again whenever `resetToken` changes. */
  readonly segments: readonly FieldSegment[];
  readonly resetToken: string;
  readonly label: string;
  readonly language: string;
  readonly isInvalid: boolean;
  readonly describedById?: string | undefined;
  readonly testId?: string | undefined;
  readonly words: ChipWords;
  readonly ref?: Ref<ChipFieldHandle>;
  /** After every change of the content, with what the field now says. */
  readonly onEdit: (segments: readonly FieldSegment[]) => void;
  /** When the person leaves the field. */
  readonly onBlur?: (() => void) | undefined;
  /** ⌘/Ctrl+Enter, the save key. */
  readonly onSaveKey?: (() => void) | undefined;
  /** Escape. */
  readonly onEscapeKey?: (() => void) | undefined;
  readonly onFocus?: (() => void) | undefined;
}

export function ChipField(props: ChipFieldProps) {
  const { segments, resetToken, words, onEdit } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const chipsRef = useRef(new Map<Node, FieldChip>());
  const segmentsRef = useRef(segments);
  segmentsRef.current = segments;

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    chipsRef.current = new Map();
    host.replaceChildren(
      ...nodesOf(segmentsRef.current, chipsRef.current, words),
    );
    // The content starts over only when the token says the text did, never because a word of copy was resolved again.
  }, [resetToken]);

  const reportContent = () => {
    const host = hostRef.current;
    if (host !== null) onEdit(segmentsRead(host, chipsRef.current));
  };

  useImperativeHandle(props.ref, () => ({
    insertChip: (chip) => {
      const host = hostRef.current;
      if (host === null) return;
      const element = createChipElement(chip, words);
      const caret = caretIn(host);
      if (caret === undefined) {
        const held = segmentsRead(host, chipsRef.current).filter(
          (segment) =>
            segment.kind === "chip" && segment.chip.source === chip.source,
        ).length;
        insertAtOffset(
          host,
          element,
          originalOffsetOf(chip, segmentsRef.current, held),
        );
      } else {
        caret.insertNode(element);
        caret.setStartAfter(element);
        caret.collapse(true);
      }
      chipsRef.current.set(element, chip);
      reportContent();
    },
    focus: () => {
      hostRef.current?.focus();
    },
  }));

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.metaKey || event.ctrlKey) props.onSaveKey?.();
      return;
    }
    if (event.key === "Escape") props.onEscapeKey?.();
  };

  return (
    <div
      ref={hostRef}
      className={styles.field}
      role="textbox"
      aria-multiline="false"
      aria-label={props.label}
      aria-invalid={props.isInvalid ? true : undefined}
      aria-describedby={props.describedById}
      lang={props.language}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      data-testid={props.testId}
      onInput={reportContent}
      onKeyDown={handleKeyDown}
      onPaste={(event) => {
        event.preventDefault();
        insertPlainText(event.clipboardData.getData("text/plain"));
        reportContent();
      }}
      onFocus={props.onFocus}
      onBlur={props.onBlur}
    />
  );
}

function nodesOf(
  segments: readonly FieldSegment[],
  chips: Map<Node, FieldChip>,
  words: ChipWords,
): readonly Node[] {
  return segments.flatMap((segment): readonly Node[] => {
    if (segment.kind === "words") {
      return segment.text === "" ? [] : [document.createTextNode(segment.text)];
    }
    const element = createChipElement(segment.chip, words);
    chips.set(element, segment.chip);
    return [element];
  });
}

/** What the field says now, from its nodes: the text nodes are words, a node this field placed is its chip, and anything
 *  else is read as the words inside it. Adjacent words are one run. */
export function segmentsRead(
  host: Node,
  chips: ReadonlyMap<Node, FieldChip>,
): readonly FieldSegment[] {
  const segments: FieldSegment[] = [];
  const addWords = (text: string) => {
    const last = segments[segments.length - 1];
    if (last?.kind === "words") {
      segments[segments.length - 1] = {
        kind: "words",
        text: last.text + text,
      };
    } else {
      segments.push({ kind: "words", text });
    }
  };
  const visit = (node: Node) => {
    const chip = chips.get(node);
    if (chip !== undefined) {
      segments.push({ kind: "chip", chip });
    } else if (node.nodeType === Node.TEXT_NODE) {
      addWords(node.textContent ?? "");
    } else if (node.nodeName !== "BR") {
      node.childNodes.forEach(visit);
    }
  };
  host.childNodes.forEach(visit);
  return segments;
}

/** A paste is words, on one line: a line break becomes a space, as a browser's single-line field does. */
function insertPlainText(pasted: string): void {
  const text = pasted.replace(/\s*[\r\n]+\s*/gu, " ");
  const selection = document.getSelection();
  if (selection === null || selection.rangeCount === 0) return;
  const range = selection.getRangeAt(0);
  range.deleteContents();
  const node = document.createTextNode(text);
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

/** The caret, when it is in the field and the person put it there. */
function caretIn(host: Node): Range | undefined {
  const selection = document.getSelection();
  if (selection === null || selection.rangeCount === 0) return undefined;
  const range = selection.getRangeAt(0);
  return host.contains(range.startContainer) && range.collapsed
    ? range
    : undefined;
}

/**
 * How many characters of words stood before the copy of this chip the field is missing, in the text the field started
 * from (`heldCopies` of it are still there): where a chip put back belongs when nobody has chosen a place for it.
 */
function originalOffsetOf(
  chip: FieldChip,
  original: readonly FieldSegment[],
  heldCopies: number,
): number {
  let skipped = heldCopies;
  let offset = 0;
  for (const segment of original) {
    if (segment.kind === "words") {
      offset += segment.text.length;
    } else if (segment.chip.source === chip.source) {
      if (skipped === 0) return offset;
      skipped -= 1;
    }
  }
  return offset;
}

/** Places `element` after the first `offset` characters of the field's words, or at the end when the words are shorter. */
function insertAtOffset(host: Node, element: Node, offset: number): void {
  let remaining = offset;
  for (const node of Array.from(host.childNodes)) {
    if (node.nodeType !== Node.TEXT_NODE) continue;
    const length = node.textContent?.length ?? 0;
    if (remaining <= length) {
      const rest = (node as Text).splitText(remaining);
      host.insertBefore(element, rest);
      return;
    }
    remaining -= length;
  }
  host.appendChild(element);
}
