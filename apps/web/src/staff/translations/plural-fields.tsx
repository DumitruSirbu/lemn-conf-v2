"use client";

import { useId, useRef } from "react";

import type { AppLocale } from "@/i18n/routing";
import type { StaffTranslationsCopy } from "@/i18n/staff-translations-copy";

import { ChipField, type ChipFieldHandle } from "./chip-field";
import type { FieldProblem } from "./field-check";
import type { FieldedText, FieldSegment, FieldView } from "./field-model";
import { FieldAlert } from "./field-notices";
import styles from "./translations.module.css";

// **The fields of one language of one text, in the side panel** (frames 2a and 2b). The message is one field; a plural has
// one field per form its language has (Romanian's three, Russian's four) with the numbers each form is for; a select has one
// per branch. A plural's own syntax is not here: it stays where the arms belong, as a locked chip in the field around them.

/** The numbers each plural form stands for, as the frames print them. Digits only, so they are not copy. */
const FORM_EXAMPLES: Readonly<
  Record<AppLocale, Readonly<Record<string, string>>>
> = {
  ro: { one: "1", few: "3, 19, 101", other: "20, 21, 100" },
  ru: {
    one: "1, 21",
    few: "2, 22, 102",
    many: "5, 11, 25",
    other: "1,5 · 2,5",
  },
};

export interface LocaleFieldsProps {
  readonly fielded: FieldedText;
  readonly locale: AppLocale;
  readonly copy: StaffTranslationsCopy;
  /** What names the message itself (an e-mail's „Subiect”); the language's „Textul în …” where not given. */
  readonly rootLabel?: string | undefined;
  readonly resetToken: string;
  readonly problem: FieldProblem | undefined;
  readonly onEdit: (fieldId: string, segments: readonly FieldSegment[]) => void;
}

export function LocaleFields(props: LocaleFieldsProps) {
  const { fielded, locale, copy, rootLabel } = props;
  const [root, ...arms] = fielded.fields;
  const rootName =
    rootLabel ?? copy.row.fieldLabel(copy.language.languageOn[locale]);
  const isRootShown = root !== undefined && !isOnlyBranchPlaces(root, arms);
  return (
    <div className={styles.localeFields} lang={locale}>
      {isRootShown ? (
        <FieldBlock
          {...props}
          field={root}
          name={rootName}
          example={undefined}
        />
      ) : null}
      {arms.map((field) => (
        <FieldBlock
          key={field.id}
          {...props}
          field={field}
          name={formNameOf(field, locale, copy)}
          example={exampleOf(field, locale)}
        />
      ))}
    </div>
  );
}

/** A message that is nothing but a plural or select has no words of its own around the arms to edit. */
function isOnlyBranchPlaces(
  root: FieldView,
  arms: readonly FieldView[],
): boolean {
  return (
    arms.length > 0 &&
    root.segments.every((segment) =>
      segment.kind === "words"
        ? segment.text.trim() === ""
        : segment.chip.kind === "branches",
    )
  );
}

function formNameOf(
  field: FieldView,
  locale: AppLocale,
  copy: StaffTranslationsCopy,
): string {
  const { branch } = field;
  if (branch === null) return "";
  const forms: Readonly<Record<string, string>> =
    copy.panel.pluralForms[locale];
  const isForm = field.branching === "plural" && Object.hasOwn(forms, branch);
  return isForm ? (forms[branch] ?? branch) : copy.panel.branchLabel(branch);
}

function exampleOf(field: FieldView, locale: AppLocale): string | undefined {
  const { branch } = field;
  if (branch === null || field.branching !== "plural") return undefined;
  return Object.hasOwn(FORM_EXAMPLES[locale], branch)
    ? FORM_EXAMPLES[locale][branch]
    : undefined;
}

function FieldBlock({
  field,
  name,
  example,
  locale,
  copy,
  resetToken,
  problem,
  onEdit,
}: LocaleFieldsProps & {
  readonly field: FieldView;
  readonly name: string;
  readonly example: string | undefined;
}) {
  const handleRef = useRef<ChipFieldHandle>(null);
  const alertId = useId();
  const ownProblem =
    problem !== undefined &&
    problem.kind !== "refused" &&
    problem.fieldId === field.id
      ? problem
      : undefined;
  return (
    <div className={styles.fieldBlock}>
      <span className={styles.fieldName} aria-hidden="true">
        {name}
        {example === undefined ? null : (
          <span className={styles.fieldExample}>
            {copy.panel.pluralExample(example)}
          </span>
        )}
      </span>
      <ChipField
        ref={handleRef}
        segments={field.segments}
        resetToken={`${resetToken}:${field.id}`}
        label={`${name} (${copy.language.languageOn[locale]})`}
        language={locale}
        isInvalid={ownProblem !== undefined}
        describedById={alertId}
        testId={`panel-field-${locale}-${field.id}`}
        words={copy.row}
        onEdit={(segments) => {
          onEdit(field.id, segments);
        }}
      />
      <FieldAlert
        id={alertId}
        problem={ownProblem}
        words={copy.row}
        onInsertChip={(chip) => handleRef.current?.insertChip(chip)}
      />
    </div>
  );
}
