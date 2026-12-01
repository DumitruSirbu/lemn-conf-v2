// **ICU text ⇄ editor fields.** The panel never shows ICU syntax: an argument, a `#` and a tag are locked chips, a plural
// text gets one field per category and a select text one per branch, and the only things an administrator types are the
// *words* between them.
//
// The model is a lossless reading of the source: every byte of the text is either a words slot or the exact source of a
// chip or of the syntax around an arm, so an unchanged model serialises to exactly the text it was read from (spacing and
// skeletons included). Editing replaces words slots and nothing else. Pure and client-safe.
import {
  parse,
  TYPE,
  type MessageFormatElement,
} from "@formatjs/icu-messageformat-parser";

import type { AppLocale } from "@/i18n/routing";

/** What a chip stands for. */
export type ChipKind =
  | "argument"
  | "number"
  | "date"
  | "time"
  | "pound"
  | "tag-open"
  | "tag-close";

export type EditorNode =
  | { readonly kind: "words"; readonly text: string }
  | {
      readonly kind: "chip";
      readonly chip: ChipKind;
      /** The argument or tag name; `#` for a pound. */
      readonly label: string;
      /** The exact source text, which serialises back unchanged. */
      readonly source: string;
    }
  | {
      readonly kind: "branches";
      readonly branching: "plural" | "select";
      readonly argument: string;
      readonly arms: readonly EditorArm[];
      /** The syntax closing the last arm and the element: `}}`. */
      readonly closing: string;
    };

export interface EditorArm {
  /** The branch: a CLDR category, an `=n` value or a select's own name. */
  readonly branch: string;
  /** The syntax before the arm's content: the element's opening for the first, `} few {` for the next. */
  readonly opening: string;
  readonly nodes: readonly EditorNode[];
}

export interface EditorModel {
  readonly nodes: readonly EditorNode[];
}

/** One field of the panel: the message itself, or one arm of a plural or select. */
export interface EditorField {
  /** `root`, or the path of arms: `plural:count/few`. */
  readonly id: string;
  readonly argument: string | null;
  readonly branch: string | null;
  readonly parts: readonly (
    | { readonly kind: "words"; readonly slot: number; readonly text: string }
    | { readonly kind: "chip"; readonly chip: ChipKind; readonly label: string }
  )[];
}

/** Reads a text into the editor's model. Throws the parser's `SyntaxError` for a text it refuses. */
export function editorModelOf(text: string, locale: AppLocale): EditorModel {
  const elements = parse(text, {
    locale: new Intl.Locale(locale),
    captureLocation: true,
  });
  return { nodes: nodesOf(elements, text) };
}

/** The text a model stands for. An unchanged model gives back exactly the text it was read from. */
export function serialiseEditorModel(model: EditorModel): string {
  return serialiseNodes(model.nodes);
}

/** The editable words, in source order, one entry per words slot (an empty one where two chips meet). */
export function wordSlotsOf(model: EditorModel): readonly string[] {
  return collectSlots(model.nodes);
}

/** A model whose words slots are replaced, in source order. The count must match: the structure cannot change. */
export function withWordSlots(
  model: EditorModel,
  words: readonly string[],
): EditorModel {
  const expected = wordSlotsOf(model).length;
  if (words.length !== expected) {
    throw new Error(
      `withWordSlots: ${String(words.length)} word slots given for ${String(expected)}`,
    );
  }
  const remaining = [...words];
  return { nodes: replaceSlots(model.nodes, remaining) };
}

/** The fields of the panel, the message first and then each arm in source order. */
export function editorFieldsOf(model: EditorModel): readonly EditorField[] {
  const slotCounter = { next: 0 };
  return fieldsOf(model.nodes, "root", null, null, slotCounter);
}

/** The nodes of one container, always alternating: words, structure, words, …, words. A slot is present, empty, wherever
 *  two chips meet, so there is somewhere to type. */
function nodesOf(
  elements: readonly MessageFormatElement[],
  source: string,
): readonly EditorNode[] {
  const nodes: EditorNode[] = [];
  let pendingWords = "";
  const flushWords = (): void => {
    nodes.push({ kind: "words", text: pendingWords });
    pendingWords = "";
  };
  for (const element of elements) {
    const location = locationOf(element);
    if (element.type === TYPE.literal) {
      pendingWords += source.slice(location.start, location.end);
      continue;
    }
    flushWords();
    if (element.type === TYPE.tag) {
      nodes.push(...tagNodesOf(element, source, location));
    } else if (element.type === TYPE.select || element.type === TYPE.plural) {
      nodes.push(branchesOf(element, source, location));
    } else {
      nodes.push({
        kind: "chip",
        chip: chipKindOf(element),
        label: element.type === TYPE.pound ? "#" : labelOf(element),
        source: source.slice(location.start, location.end),
      });
    }
  }
  flushWords();
  return nodes;
}

/** A tag's opening chip, its children, its closing chip: they stay in the container, as siblings. */
function tagNodesOf(
  element: Extract<MessageFormatElement, { type: TYPE.tag }>,
  source: string,
  location: { readonly start: number; readonly end: number },
): readonly EditorNode[] {
  const closing = `</${element.value}>`;
  const openingEnd = source.indexOf(">", location.start) + 1;
  return [
    tagChip(
      "tag-open",
      element.value,
      source.slice(location.start, openingEnd),
    ),
    ...nodesOf(element.children, source),
    tagChip(
      "tag-close",
      element.value,
      source.slice(location.end - closing.length, location.end),
    ),
  ];
}

function tagChip(chip: ChipKind, name: string, source: string): EditorNode {
  return {
    kind: "chip",
    chip,
    label: chip === "tag-open" ? `<${name}>` : `</${name}>`,
    source,
  };
}

function branchesOf(
  element: Extract<MessageFormatElement, { type: TYPE.select | TYPE.plural }>,
  source: string,
  location: { readonly start: number; readonly end: number },
): EditorNode {
  const armEntries = Object.entries(element.options).map(
    ([branch, option]) => ({
      branch,
      option,
      location: locationOf(option),
    }),
  );
  const arms = armEntries.map((entry, index) => {
    const contentStart = entry.location.start + 1;
    const previous = armEntries[index - 1];
    const openingStart =
      previous === undefined ? location.start : previous.location.end - 1;
    return {
      branch: entry.branch,
      opening: source.slice(openingStart, contentStart),
      nodes: nodesOf(entry.option.value, source),
    };
  });
  const lastArm = armEntries[armEntries.length - 1];
  return {
    kind: "branches",
    branching: element.type === TYPE.select ? "select" : "plural",
    argument: element.value,
    arms,
    closing: source.slice(
      lastArm === undefined ? location.end : lastArm.location.end - 1,
      location.end,
    ),
  };
}

function locationOf(element: {
  readonly location?: {
    readonly start: { readonly offset: number };
    readonly end: { readonly offset: number };
  };
}): { readonly start: number; readonly end: number } {
  if (element.location === undefined) {
    throw new Error("editorModelOf: the parser returned no location");
  }
  return {
    start: element.location.start.offset,
    end: element.location.end.offset,
  };
}

function chipKindOf(element: MessageFormatElement): ChipKind {
  if (element.type === TYPE.pound) return "pound";
  if (element.type === TYPE.number) return "number";
  if (element.type === TYPE.date) return "date";
  if (element.type === TYPE.time) return "time";
  return "argument";
}

function labelOf(element: MessageFormatElement): string {
  return "value" in element && typeof element.value === "string"
    ? element.value
    : "";
}

function serialiseNodes(nodes: readonly EditorNode[]): string {
  return nodes
    .map((node) => {
      if (node.kind === "words") return node.text;
      if (node.kind === "chip") return node.source;
      return (
        node.arms
          .map((arm) => arm.opening + serialiseNodes(arm.nodes))
          .join("") + node.closing
      );
    })
    .join("");
}

function collectSlots(nodes: readonly EditorNode[]): readonly string[] {
  return nodes.flatMap((node) => {
    if (node.kind === "words") return [node.text];
    if (node.kind === "chip") return [];
    return node.arms.flatMap((arm) => collectSlots(arm.nodes));
  });
}

function replaceSlots(
  nodes: readonly EditorNode[],
  remaining: string[],
): readonly EditorNode[] {
  return nodes.map((node): EditorNode => {
    if (node.kind === "words") {
      return { kind: "words", text: remaining.shift() ?? "" };
    }
    if (node.kind === "chip") return node;
    return {
      ...node,
      arms: node.arms.map((arm) => ({
        ...arm,
        nodes: replaceSlots(arm.nodes, remaining),
      })),
    };
  });
}

function fieldsOf(
  nodes: readonly EditorNode[],
  id: string,
  argument: string | null,
  branch: string | null,
  slotCounter: { next: number },
): readonly EditorField[] {
  const parts: EditorField["parts"][number][] = [];
  const nestedFields: EditorField[] = [];
  for (const node of nodes) {
    if (node.kind === "words") {
      parts.push({ kind: "words", slot: slotCounter.next, text: node.text });
      slotCounter.next += 1;
    } else if (node.kind === "chip") {
      parts.push({ kind: "chip", chip: node.chip, label: node.label });
    } else {
      for (const arm of node.arms) {
        nestedFields.push(
          ...fieldsOf(
            arm.nodes,
            `${id === "root" ? "" : `${id}/`}${node.branching}:${node.argument}/${arm.branch}`,
            node.argument,
            arm.branch,
            slotCounter,
          ),
        );
      }
    }
  }
  return [{ id, argument, branch, parts }, ...nestedFields];
}
