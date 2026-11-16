"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { isDesignId } from "@lemnaria/configurator-domain";

import type { AppLocale } from "@/i18n/routing";
import { withCreateDesignLock } from "@/persistence/create-design-lock";

import { ownValueOf } from "./staff-kitchens-wire-reading";
import {
  sendPresetWorkingCopy,
  type PresetWriteOutcome,
} from "./staff-preset-write";
import {
  NO_NOTICE,
  reactToRefusedWrite,
  readAfterPresetGone,
  releasedAsFailed,
  type StaffPresetsReading,
} from "./use-staff-presets";

// "Editează în 3D" (M13 P-11, W5h): the card asks the server for a private working copy of the preset and, once it is
// minted and bound, leaves for that design's editor. The page is left by a full navigation, never the client router:
// the copy's write-token and visitor cookies arrive with the answer, and the editor page reads them on its first server
// render (and on a phone it is the mobile editor that opens).
//
// The route is the second mint that can rotate the visitor (ADR 0114 H6), so the call runs under the same browser-wide
// lock as `POST /api/designs`: two tabs never rotate the visitor at once. The copy takes the screen's one write at a
// time, so a second press, or a press on another card, sends nothing while it is out. A copy that opens keeps the turn
// held, because the page is going: nothing may start a second one while it unloads. A page restored from the
// back-forward cache is loaded again by the screen (`useReloadOnPageRestore`), so the held turn is never seen.

export interface PresetWorkingCopy {
  /** The preset whose copy is being made: its "Editează în 3D" is off. */
  readonly pendingId: string | undefined;
  readonly startWorkingCopy: (presetId: string) => void;
}

export function usePresetWorkingCopy(
  reading: StaffPresetsReading,
  locale: AppLocale,
): PresetWorkingCopy {
  const { writeTurn, announce, reloadInPlace } = reading;
  const { begin, settle } = writeTurn;
  const [pendingId, setPendingId] = useState<string | undefined>(undefined);
  const hasLeftRef = useRef(false);

  useEffect(() => {
    hasLeftRef.current = false;
    return () => {
      hasLeftRef.current = true;
    };
  }, []);

  const hasLeft = useCallback(() => hasLeftRef.current, []);

  const startWorkingCopy = useCallback(
    (presetId: string) => {
      if (!begin()) return;
      announce(NO_NOTICE);
      setPendingId(presetId);
      void withCreateDesignLock(() =>
        sendPresetWorkingCopy(presetId, () => !hasLeft()),
      )
        .then((outcome) =>
          outcome === undefined
            ? undefined
            : answerWorkingCopy(
                outcome,
                { announce, reloadInPlace },
                { locale, hasLeft },
              ),
        )
        .catch(releasedAsFailed)
        .then((outcome) => {
          if (outcome === undefined) return;
          setPendingId(undefined);
          settle(outcome);
        });
    },
    [announce, begin, hasLeft, locale, reloadInPlace, settle],
  );

  return { pendingId, startWorkingCopy };
}

type WorkingCopyReaction = Pick<
  StaffPresetsReading,
  "announce" | "reloadInPlace"
>;

/** Where the answer is told: this page, in its locale, while it is still the page. */
interface AnswerPage {
  readonly locale: AppLocale;
  readonly hasLeft: () => boolean;
}

/**
 * What the page does with the answer. `undefined` says the turn is not released: the editor is being opened, or the
 * page has gone, in which case nothing is done at all and a copy that was made stays an orphan (R-10).
 */
async function answerWorkingCopy(
  outcome: PresetWriteOutcome,
  reaction: WorkingCopyReaction,
  { locale, hasLeft }: AnswerPage,
): Promise<PresetWriteOutcome | undefined> {
  if (hasLeft()) return undefined;
  const designId = designIdOf(outcome);
  if (designId !== undefined) {
    window.location.assign(editorPathOf(locale, designId));
    return undefined;
  }
  if (outcome.kind === "not-found") {
    await readAfterPresetGone(reaction, { kind: "working-copy-failed" });
  } else {
    reactToRefusedWrite(outcome, reaction, { kind: "working-copy-failed" });
  }
  return outcome;
}

/** The design the server made, and only that: an answer whose id is not a design id is no copy. */
function designIdOf(outcome: PresetWriteOutcome): string | undefined {
  if (outcome.kind !== "succeeded") return undefined;
  const id = ownValueOf(outcome.body, "id");
  return typeof id === "string" && isDesignId(id) ? id : undefined;
}

function editorPathOf(locale: AppLocale, designId: string): string {
  return `/${locale}/d/${designId}`;
}
