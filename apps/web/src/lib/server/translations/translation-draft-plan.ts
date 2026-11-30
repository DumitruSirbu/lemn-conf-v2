import type { AppLocale } from "@/i18n/routing";
import {
  admitRawText,
  admitText,
  type AdmissionRefusal,
  type AdmissionResult,
} from "@/translations/text-admission";
import {
  applyReviewRule,
  entryStatesOf,
  isFlaggedByOtherLanguage,
  type Authorship,
  type DraftReviewChange,
  type DraftTextChange,
  type ReviewReference,
} from "@/translations/text-status";

import type { KeyCatalogue } from "./translation-deployed";
import { effectiveOf, rowStatusInputOf } from "./translation-key-state";
import {
  cloneDraft,
  referencesEqual,
  type DraftState,
  type PublishedState,
} from "./translation-state";

// **What one draft change does to the draft** (M14 section 4 rules 2, 3 and 5; ADR 0188 R1 to R3). Pure: the draft and the
// published state in, the next draft or a closed refusal out. Four commands, each acting on one language of one key:
//
//  - `set`: a typed text, admitted against the file text of that language and stored with that file text as its base;
//  - `reset`: „Revino la textul din fișiere", the text back to the file's;
//  - `keep`: „Păstrez editarea mea", the stale text of an edit kept over the new file text, admitted again against it;
//  - `confirm`: „Textul rămâne valabil", the other language's change accepted without retyping.
//
// Each applies the review rule to the key's reference. A `set` that repeats what is already published, and a `reset` where
// nothing is published, remove the draft's change instead of adding one, so „Publică (N)" never counts a no-op.

export type DraftCommand =
  | {
      readonly kind: "set";
      readonly locale: AppLocale;
      readonly key: string;
      readonly text: string;
    }
  | {
      readonly kind: "reset" | "keep" | "confirm";
      readonly locale: AppLocale;
      readonly key: string;
    };

export type DraftPlanRefusal =
  | AdmissionRefusal
  | "nothing-to-keep"
  | "nothing-to-confirm";

export type DraftPlan =
  | { readonly kind: "planned"; readonly draft: DraftState }
  | { readonly kind: "refused"; readonly code: DraftPlanRefusal };

interface PlanInput {
  readonly published: PublishedState;
  readonly draft: DraftState;
  readonly authorship: Authorship;
  /** The keys this request may write: the deploy's and the active book's created rows (M14 W6). */
  readonly catalogue: KeyCatalogue;
}

interface TextTarget {
  readonly locale: AppLocale;
  readonly key: string;
}

export function planDraftChange(
  input: PlanInput,
  command: DraftCommand,
): DraftPlan {
  // A key of the deploy or of a row the active book holds; anything else, a deleted row's included, is unknown.
  if (!input.catalogue.isEditableKey(command.key)) {
    return refused("unknown-key");
  }
  switch (command.kind) {
    case "set":
      return planSet(input, command, command.text);
    case "reset":
      return planned(planTextChange(input, command, { kind: "reset" }));
    case "keep":
      return planKeep(input, command);
    case "confirm":
      return planConfirm(input, command);
  }
}

function planSet(
  input: PlanInput,
  target: TextTarget,
  text: string,
): DraftPlan {
  const admission = admissionOf(input.catalogue, target, text);
  if (!admission.ok) return refused(admission.code);
  return planned(planTextChange(input, target, { kind: "set", text }));
}

/** A deployed text is admitted as ICU against its file's text; a created row's word raw, against its authored word. */
function admissionOf(
  catalogue: KeyCatalogue,
  target: TextTarget,
  text: string,
): AdmissionResult {
  const baseText = catalogue.baseTextOf(target.locale, target.key) ?? "";
  return catalogue.readingOf(target.key) === "raw"
    ? admitRawText({ text, baseText })
    : admitText({ locale: target.locale, key: target.key, text, baseText });
}

function planKeep(input: PlanInput, target: TextTarget): DraftPlan {
  const status = rowStatusInputOf(
    target.key,
    input.published,
    input.draft,
    input.catalogue,
  );
  const entry = status.entries[target.locale];
  const isStale = entryStatesOf(status)[target.locale] === "stale";
  if (entry === null || !isStale) return refused("nothing-to-keep");
  return planSet(input, target, entry.text);
}

function planConfirm(input: PlanInput, target: TextTarget): DraftPlan {
  const status = rowStatusInputOf(
    target.key,
    input.published,
    input.draft,
    input.catalogue,
  );
  const before = {
    effective: effectiveOf(status),
    reference: status.reference,
  };
  const isFlagged = isFlaggedByOtherLanguage({
    locale: target.locale,
    effective: before.effective,
    reference: before.reference,
  });
  if (!isFlagged) return refused("nothing-to-confirm");
  const next = cloneDraft(input.draft);
  writeReference({
    next,
    input,
    key: target.key,
    reference: applyReviewRule(before, { kind: "confirm" }),
    beforeReference: before.reference,
  });
  return planned(next);
}

type TextCommand =
  | { readonly kind: "set"; readonly text: string }
  | { readonly kind: "reset" };

function planTextChange(
  input: PlanInput,
  target: TextTarget,
  command: TextCommand,
): DraftState {
  const { published, draft, catalogue } = input;
  const { locale, key } = target;
  const before = rowStatusInputOf(key, published, draft, catalogue);
  const existing = draft.texts[locale].get(key);
  const change = nextTextChange({ input, target, command, existing });
  const next = cloneDraft(draft);
  if (change === undefined) next.texts[locale].delete(key);
  else next.texts[locale].set(key, change);

  const isRevert = existing !== undefined && change === undefined;
  if (isRevert && !hasTextChange(next, key)) {
    // The reference the reverted change wrote goes with it (§4 rule 2).
    next.reviews.delete(key);
    return next;
  }
  const after = rowStatusInputOf(key, published, next, catalogue);
  const beforeEffective = effectiveOf(before);
  writeReference({
    next,
    input,
    key,
    reference: applyReviewRule(
      { effective: beforeEffective, reference: before.reference },
      { kind: "edit", locale, textAfter: effectiveOf(after)[locale] },
    ),
    beforeReference: before.reference,
  });
  return next;
}

/** The draft's change for the language after the command, or `undefined` for none (the draft then holds nothing for it). */
function nextTextChange(parts: {
  readonly input: PlanInput;
  readonly target: TextTarget;
  readonly command: TextCommand;
  readonly existing: DraftTextChange | undefined;
}): DraftTextChange | undefined {
  const { input, target, command, existing } = parts;
  const publishedEntry = input.published.texts[target.locale].get(target.key);
  const { authorship } = input;
  if (command.kind === "reset") {
    if (publishedEntry === undefined) return undefined;
    return existing?.kind === "reset"
      ? existing
      : { kind: "reset", ...authorship };
  }
  const fileText = input.catalogue.baseTextOf(target.locale, target.key);
  const { text } = command;
  const repeatsPublished =
    publishedEntry !== undefined
      ? publishedEntry.text === text && publishedEntry.base === fileText
      : text === fileText;
  if (repeatsPublished) return undefined;
  const repeatsDraft =
    existing?.kind === "set" &&
    existing.text === text &&
    existing.base === fileText;
  return repeatsDraft
    ? existing
    : { kind: "set", text, base: fileText, ...authorship };
}

function hasTextChange(draft: DraftState, key: string): boolean {
  return draft.texts.ro.has(key) || draft.texts.ru.has(key);
}

/**
 * Lays the key's new reference into the draft: left alone when the rule did not change it, removed when it is the
 * published one again, a `clear` when it is gone and one is published, the new texts otherwise.
 */
function writeReference(parts: {
  readonly next: ReturnType<typeof cloneDraft>;
  readonly input: PlanInput;
  readonly key: string;
  readonly reference: ReviewReference | null;
  readonly beforeReference: ReviewReference | null;
}): void {
  const { next, input, key, reference, beforeReference } = parts;
  if (referencesEqual(reference, beforeReference)) return;
  const publishedReference = input.published.reviews.get(key) ?? null;
  if (referencesEqual(reference, publishedReference)) {
    next.reviews.delete(key);
    return;
  }
  const change: DraftReviewChange =
    reference === null
      ? { kind: "clear", ...input.authorship }
      : { ro: reference.ro, ru: reference.ru, ...input.authorship };
  next.reviews.set(key, change);
}

function planned(draft: DraftState): DraftPlan {
  return { kind: "planned", draft };
}

function refused(code: DraftPlanRefusal): DraftPlan {
  return { kind: "refused", code };
}
