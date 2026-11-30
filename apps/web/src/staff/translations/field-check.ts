import type { AppLocale } from "@/i18n/routing";
import type { StaffTranslationsCopy } from "@/i18n/staff-translations-copy";
import { admitRawText, admitText } from "@/translations/text-admission";
import type { TextReading } from "@/translations/text-overlay";

import {
  chipDifferenceOf,
  isSameChipSet,
  textOfFields,
  type FieldChip,
  type FieldedText,
  type FieldSegment,
} from "./field-model";
import { chipLabelOf } from "./placeholder-chip";

// **What is wrong with a field, before anything is sent** (A5-1). The chips are checked first, because they are what a
// person can lose by accident and what the server's own refusals would only call „structura s-a schimbat”: a missing or a
// doubled value is named, and offered back. Whatever passes is then asked of the same admission the server runs again on
// save, so the words a person is told in the field are the words the server would have refused it with.

export type FieldProblem =
  | {
      readonly kind: "missing-chip";
      readonly fieldId: string;
      readonly chips: readonly FieldChip[];
    }
  | {
      readonly kind: "extra-chip";
      readonly fieldId: string;
      readonly chips: readonly FieldChip[];
    }
  | { readonly kind: "refused"; readonly code: string };

export interface FieldCheck {
  /** The text the edited fields stand for. */
  readonly text: string;
  /** Whether it differs from the text the fields started from. */
  readonly isChanged: boolean;
  readonly problem: FieldProblem | undefined;
}

export interface FieldCheckInput {
  readonly fielded: FieldedText;
  /** The fields as the person has them, by field id; a field not named is as it started. */
  readonly edited: ReadonlyMap<string, readonly FieldSegment[]>;
  readonly locale: AppLocale;
  readonly key: string;
  /** The text shown before the edit. */
  readonly shownText: string;
  /** The same language's deployed text, which admission compares against; `""` for a Catalog row's Russian. */
  readonly deployedText: string;
  /** `raw` for a Catalog row's word, which is admitted as plain text and has no chips (M14 W6). */
  readonly reading?: TextReading;
}

export function checkFields(input: FieldCheckInput): FieldCheck {
  const { fielded, edited, locale, key, shownText, deployedText } = input;
  const text = textOfFields(fielded, edited);
  const isChanged = text !== shownText;
  const chipProblem = chipProblemOf(fielded, edited);
  if (chipProblem !== undefined)
    return { text, isChanged, problem: chipProblem };
  if (!isChanged) return { text, isChanged, problem: undefined };
  const admitted =
    input.reading === "raw"
      ? admitRawText({ text, baseText: deployedText })
      : admitText({ locale, key, text, baseText: deployedText });
  return {
    text,
    isChanged,
    problem: admitted.ok ? undefined : { kind: "refused", code: admitted.code },
  };
}

function chipProblemOf(
  fielded: FieldedText,
  edited: ReadonlyMap<string, readonly FieldSegment[]>,
): FieldProblem | undefined {
  for (const field of fielded.fields) {
    const segments = edited.get(field.id);
    if (segments === undefined) continue;
    const difference = chipDifferenceOf(field.segments, segments);
    if (isSameChipSet(difference)) continue;
    return difference.missing.length > 0
      ? { kind: "missing-chip", fieldId: field.id, chips: difference.missing }
      : { kind: "extra-chip", fieldId: field.id, chips: difference.extra };
  }
  return undefined;
}

type ProblemWords = Pick<
  StaffTranslationsCopy["row"],
  | "missingValue"
  | "extraValue"
  | "refusals"
  | "branchesChip"
  | "branchesTip"
  | "lockedValueTip"
>;

/** What a person is told of a problem, in the words of the panel. A code the catalogue has no word for is the generic
 *  refusal of a text, never a bare code. */
export function problemWordsOf(
  problem: FieldProblem,
  words: ProblemWords,
): string {
  if (problem.kind === "refused") return refusalWordsOf(problem.code, words);
  const [first] = problem.chips;
  const name = first === undefined ? "" : chipLabelOf(first, words);
  return problem.kind === "missing-chip"
    ? words.missingValue(name)
    : words.extraValue(name);
}

export function refusalWordsOf(
  code: string | undefined,
  words: Pick<ProblemWords, "refusals">,
): string {
  const refusals: Readonly<Record<string, string>> = words.refusals;
  const isWorded = code !== undefined && Object.hasOwn(refusals, code);
  return isWorded ? (refusals[code] ?? "") : words.refusals["shape-differs"];
}
