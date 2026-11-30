import {
  editorModelOf,
  type ChipKind,
  type EditorModel,
  type EditorNode,
} from "@/translations/editor-fields";
import type { AppLocale } from "@/i18n/routing";
import type { TextReading } from "@/translations/text-overlay";

// **What the page edits** (M14 W5; ADR 0188 D4). A text is shown as fields of words and locked chips. This module is the
// pure half of that: it reads a deployed-shape text into fields, puts edited fields back into the one text the server
// admits, and says which chips an edit lost or doubled. It owns no DOM and no React, so each rule is a plain test.
//
// A field is one container of the text: the message itself, or one arm of a plural or select. A plural or select element
// stands in its container as one more locked chip (`branches`), so the position the arms belong at is never lost when a
// person moves a chip around the words beside it.

/** What a chip stands for in a field: an editor chip, or the place of a plural or select element. */
export type FieldChipKind = ChipKind | "branches";

export interface FieldChip {
  readonly kind: FieldChipKind;
  /** What the chip shows: an argument or tag name, `#`, or the argument a plural or select is over. */
  readonly label: string;
  /** The exact source of an editor chip; for `branches`, the place's own name. Equal sources are the same chip. */
  readonly source: string;
  /** For `branches` only: which of the container's plural or select elements it stands for, in source order. */
  readonly branchIndex?: number;
}

export type FieldSegment =
  | { readonly kind: "words"; readonly text: string }
  | { readonly kind: "chip"; readonly chip: FieldChip };

export interface FieldView {
  /** `root`, or the path of arms the editor model names (`plural:count/few`). */
  readonly id: string;
  /** The plural or select branch this field is, or `null` for the message itself. */
  readonly branch: string | null;
  readonly branching: "plural" | "select" | null;
  readonly segments: readonly FieldSegment[];
}

export interface FieldedText {
  readonly model: EditorModel;
  readonly fields: readonly FieldView[];
}

/**
 * Reads a text into fields. Throws the parser's `SyntaxError` for a text it refuses. A **raw** text (a Catalog row's word,
 * M14 W6) is never parsed: it is one field of words, so a `{` or a `<` in it is a character and not a chip.
 */
export function fieldedTextOf(
  text: string,
  locale: AppLocale,
  reading: TextReading = "icu",
): FieldedText {
  const model: EditorModel =
    reading === "raw"
      ? { nodes: [{ kind: "words", text }] }
      : editorModelOf(text, locale);
  return { model, fields: fieldsOf(model.nodes, "root", null, null) };
}

/** The text the fields stand for, with each field's segments taken from `edited` (by field id) where it has them. */
export function textOfFields(
  fielded: FieldedText,
  edited: ReadonlyMap<string, readonly FieldSegment[]>,
): string {
  const initial = new Map(fielded.fields.map((field) => [field.id, field]));
  return textOfContainer({
    nodes: fielded.model.nodes,
    id: "root",
    initial,
    edited,
  });
}

interface ContainerRead {
  readonly nodes: readonly EditorNode[];
  readonly id: string;
  readonly initial: ReadonlyMap<string, FieldView>;
  readonly edited: ReadonlyMap<string, readonly FieldSegment[]>;
}

function textOfContainer(read: ContainerRead): string {
  const { nodes, id, initial, edited } = read;
  const segments = edited.get(id) ?? initial.get(id)?.segments ?? [];
  const branchNodes = nodes.filter(
    (node): node is Extract<EditorNode, { kind: "branches" }> =>
      node.kind === "branches",
  );
  return segments
    .map((segment) => {
      if (segment.kind === "words") return segment.text;
      if (segment.chip.kind !== "branches") return segment.chip.source;
      const node = branchNodes[segment.chip.branchIndex ?? 0];
      return node === undefined ? "" : textOfBranches(node, { ...read, id });
    })
    .join("");
}

function textOfBranches(
  node: Extract<EditorNode, { kind: "branches" }>,
  read: ContainerRead,
): string {
  const arms = node.arms
    .map(
      (arm) =>
        arm.opening +
        textOfContainer({
          ...read,
          nodes: arm.nodes,
          id: armIdOf(read.id, node, arm.branch),
        }),
    )
    .join("");
  return arms + node.closing;
}

function armIdOf(
  containerId: string,
  node: Extract<EditorNode, { kind: "branches" }>,
  branch: string,
): string {
  const prefix = containerId === "root" ? "" : `${containerId}/`;
  return `${prefix}${node.branching}:${node.argument}/${branch}`;
}

function fieldsOf(
  nodes: readonly EditorNode[],
  id: string,
  branch: string | null,
  branching: "plural" | "select" | null,
): readonly FieldView[] {
  const segments: FieldSegment[] = [];
  const arms: FieldView[] = [];
  let branchIndex = 0;
  for (const node of nodes) {
    if (node.kind === "words") {
      segments.push({ kind: "words", text: node.text });
    } else if (node.kind === "chip") {
      segments.push({
        kind: "chip",
        chip: { kind: node.chip, label: node.label, source: node.source },
      });
    } else {
      segments.push({
        kind: "chip",
        chip: {
          kind: "branches",
          label: node.argument,
          source: `branches:${node.argument}:${String(branchIndex)}`,
          branchIndex,
        },
      });
      branchIndex += 1;
      for (const arm of node.arms) {
        arms.push(
          ...fieldsOf(
            arm.nodes,
            armIdOf(id, node, arm.branch),
            arm.branch,
            node.branching,
          ),
        );
      }
    }
  }
  return [{ id, branch, branching, segments }, ...arms];
}

// ---------------------------------------------------------------------------------------------------------------------
// Chips an edit lost or doubled

export interface ChipDifference {
  /** Chips the edit no longer holds, one entry per missing copy. */
  readonly missing: readonly FieldChip[];
  /** Chips the edit holds more often than the original, one entry per extra copy. */
  readonly extra: readonly FieldChip[];
}

export function chipsOf(
  segments: readonly FieldSegment[],
): readonly FieldChip[] {
  return segments.flatMap((segment) =>
    segment.kind === "chip" ? [segment.chip] : [],
  );
}

/** Compares the chips of one field before and after an edit, by source and with multiplicity: a chip moved is not a chip
 *  lost, and a chip copied is a chip too many. */
export function chipDifferenceOf(
  original: readonly FieldSegment[],
  edited: readonly FieldSegment[],
): ChipDifference {
  const wanted = chipsOf(original);
  const held = chipsOf(edited);
  return {
    missing: surplusOf(wanted, held),
    extra: surplusOf(held, wanted),
  };
}

/** The members of `source` that `removed` does not cover, counting each source as often as it occurs. */
function surplusOf(
  source: readonly FieldChip[],
  removed: readonly FieldChip[],
): readonly FieldChip[] {
  const remaining = [...removed];
  return source.filter((chip) => {
    const index = remaining.findIndex(
      (candidate) => candidate.source === chip.source,
    );
    if (index === -1) return true;
    remaining.splice(index, 1);
    return false;
  });
}

export function isSameChipSet(difference: ChipDifference): boolean {
  return difference.missing.length === 0 && difference.extra.length === 0;
}

/** The text of one field's words with no chip: what a person reads in a cell that holds nothing else. */
export function plainWordsOf(segments: readonly FieldSegment[]): string {
  return segments
    .map((segment) => (segment.kind === "words" ? segment.text : ""))
    .join("");
}
