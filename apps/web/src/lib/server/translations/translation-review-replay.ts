import { routing, type AppLocale } from "@/i18n/routing";
import {
  applyReviewRule,
  isFlaggedByOtherLanguage,
  type ConfirmMarker,
  type DraftTextChange,
  type ReviewReference,
  type TextsByLocale,
} from "@/translations/text-status";

import type { KeyCatalogue } from "./translation-deployed";
import { effectiveOf, rowStatusInputOf } from "./translation-key-state";
import {
  cloneDraft,
  emptyDraftState,
  type PublishedState,
} from "./translation-state";

// **A key's reference, rebuilt from what its draft still holds** (ADR 0188 R3). The draft keeps one reference per
// key and no history of the changes that wrote it, so undoing one change cannot subtract that change's share. Instead the
// changes that remain (a text change per language, and a confirm) are applied again, in the order they were made, to the
// published state. Used where a text change is taken back; every other command applies the rule once, to the reference
// as it stands.

const LOCALES: readonly AppLocale[] = routing.locales;

export interface ReplayedReview {
  /** *V(K)* after the remaining changes; `null` when none is left. */
  readonly reference: ReviewReference | null;
  /** The confirm, when it still had a flag to confirm after the changes made before it. */
  readonly confirm: ConfirmMarker | undefined;
}

export interface RemainingChanges {
  readonly key: string;
  readonly published: PublishedState;
  readonly catalogue: KeyCatalogue;
  readonly textChanges: Readonly<
    Record<AppLocale, DraftTextChange | undefined>
  >;
  readonly confirm: ConfirmMarker | undefined;
}

type Operation =
  | {
      readonly kind: "text";
      readonly at: string;
      readonly locale: AppLocale;
      readonly change: DraftTextChange;
    }
  | {
      readonly kind: "confirm";
      readonly at: string;
      readonly marker: ConfirmMarker;
    };

export function replayedReview(remaining: RemainingChanges): ReplayedReview {
  const { key, published, catalogue } = remaining;
  const progressive = cloneDraft(emptyDraftState());
  const effectiveNow = () =>
    effectiveOf(rowStatusInputOf(key, published, progressive, catalogue));
  let reference = published.reviews.get(key) ?? null;
  let confirm: ConfirmMarker | undefined;
  for (const operation of operationsInOrder(remaining)) {
    if (operation.kind === "text") {
      const effectiveBefore = effectiveNow();
      progressive.texts[operation.locale].set(key, operation.change);
      reference = applyReviewRule(
        { effective: effectiveBefore, reference },
        {
          kind: "edit",
          locale: operation.locale,
          textAfter: effectiveNow()[operation.locale],
        },
      );
    } else if (isAnyLanguageFlagged(effectiveNow(), reference)) {
      reference = applyReviewRule(
        { effective: effectiveNow(), reference },
        { kind: "confirm" },
      );
      confirm = operation.marker;
    }
  }
  return { reference, confirm };
}

/** Oldest first; a text change before a confirm made in the same instant. */
function operationsInOrder(remaining: RemainingChanges): readonly Operation[] {
  const texts = LOCALES.flatMap((locale): Operation[] => {
    const change = remaining.textChanges[locale];
    return change === undefined
      ? []
      : [{ kind: "text", at: change.at, locale, change }];
  });
  const confirms: Operation[] =
    remaining.confirm === undefined
      ? []
      : [
          {
            kind: "confirm",
            at: remaining.confirm.at,
            marker: remaining.confirm,
          },
        ];
  return [...texts, ...confirms].sort(byTime);
}

/** ISO instants sort as text; a tie keeps the order given (`Array.prototype.sort` is stable). */
function byTime(first: Operation, second: Operation): number {
  if (first.at === second.at) return 0;
  return first.at < second.at ? -1 : 1;
}

function isAnyLanguageFlagged(
  effective: TextsByLocale,
  reference: ReviewReference | null,
): boolean {
  return LOCALES.some((locale) =>
    isFlaggedByOtherLanguage({ locale, effective, reference }),
  );
}
