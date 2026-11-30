"use client";

import { useCallback, useRef, useState } from "react";

import type { AppLocale } from "@/i18n/routing";
import type { PanelKeyWire } from "@/translations/panel-wire";

import { raiseStaffSessionExpired } from "../staff-session-expiry";
import {
  sendDraftSave,
  type DraftSaveRequest,
  type WriteOutcome,
} from "./translations-requests";
import type {
  TranslationsListState,
  TranslationsListing,
} from "./use-translations-list";

// **Saving a text** (M14 W5; ADR 0188 R1 to R3, security read S9). Every change to a draft is one `PUT` that names the
// state of the key it was made from; the server refuses it as `changed-meanwhile` when the key moved. So the page makes
// its writes one at a time, and after each one reads the row again, so that the next write names what the row is now and
// not what it was when the person looked. A failed write keeps what was typed: the field is the person's until it is saved.

export type SaveFailure =
  | { readonly kind: "connection" }
  | { readonly kind: "changed-meanwhile" }
  | { readonly kind: "refused"; readonly code: string | undefined };

/** What one language of one key says about its last save, beside the text. */
export type CellSave =
  | { readonly kind: "idle" }
  | { readonly kind: "saving" }
  | { readonly kind: "saved" }
  | {
      readonly kind: "failed";
      readonly failure: SaveFailure;
      /** The text the failed save carried, which „Reîncearcă” sends again. */
      readonly text: string | undefined;
    };

export type TextChange =
  | { readonly kind: "set"; readonly text: string }
  | { readonly kind: "reset" | "keep" | "confirm" };

export interface TextWrite {
  readonly rowId: string;
  readonly key: string;
  readonly locale: AppLocale;
  readonly change: TextChange;
}

export type WritesResult =
  | { readonly kind: "saved" }
  | {
      readonly kind: "failed";
      readonly write: TextWrite;
      readonly failure: SaveFailure;
    };

export interface TextSaving {
  readonly cellOf: (key: string, locale: AppLocale) => CellSave;
  /** Writes in order, one at a time, stopping at the first that is not stored. */
  readonly write: (writes: readonly TextWrite[]) => Promise<WritesResult>;
}

const IDLE: CellSave = { kind: "idle" };

export function useTextSaving(listing: TranslationsListing): TextSaving {
  const [cells, setCells] = useState<ReadonlyMap<string, CellSave>>(new Map());
  const stateRef = useRef(listing.state);
  stateRef.current = listing.state;
  const refreshRef = useRef(listing.refreshRow);
  refreshRef.current = listing.refreshRow;
  const reloadRef = useRef(listing.reloadInPlace);
  reloadRef.current = listing.reloadInPlace;
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());

  const mark = useCallback((write: TextWrite, save: CellSave) => {
    setCells((current) =>
      new Map(current).set(cellIdOf(write.key, write.locale), save),
    );
  }, []);

  const writeOne = useCallback(
    async (write: TextWrite): Promise<SaveFailure | undefined> => {
      const key = keyOf(stateRef.current, write.rowId, write.key);
      if (key === undefined) return { kind: "changed-meanwhile" };
      mark(write, { kind: "saving" });
      const outcome = await sendDraftSave(requestOf(write, key));
      const failure = failureOf(outcome);
      if (failure === undefined) {
        await refreshRef.current(write.rowId);
        mark(write, { kind: "saved" });
        return undefined;
      }
      reactToRefusal(outcome, reloadRef.current);
      if (failure.kind === "changed-meanwhile") {
        await refreshRef.current(write.rowId);
      }
      mark(write, {
        kind: "failed",
        failure,
        text: write.change.kind === "set" ? write.change.text : undefined,
      });
      return failure;
    },
    [mark],
  );

  const write = useCallback(
    (writes: readonly TextWrite[]): Promise<WritesResult> => {
      const turn = queueRef.current.then(async (): Promise<WritesResult> => {
        for (const next of writes) {
          const failure = await writeOne(next);
          if (failure !== undefined) {
            return { kind: "failed", write: next, failure };
          }
        }
        return { kind: "saved" };
      });
      queueRef.current = turn.catch(() => undefined);
      return turn;
    },
    [writeOne],
  );

  const cellOf = useCallback(
    (key: string, locale: AppLocale): CellSave =>
      cells.get(cellIdOf(key, locale)) ?? IDLE,
    [cells],
  );

  return { cellOf, write };
}

function cellIdOf(key: string, locale: AppLocale): string {
  return `${locale}:${key}`;
}

function keyOf(
  state: TranslationsListState,
  rowId: string,
  key: string,
): PanelKeyWire | undefined {
  if (state.phase !== "ready") return undefined;
  return state.page.rows
    .find((row) => row.id === rowId)
    ?.keys.find((candidate) => candidate.key === key);
}

function requestOf(write: TextWrite, key: PanelKeyWire): DraftSaveRequest {
  const expected = {
    ro: key.texts.ro,
    ru: key.texts.ru,
    reference: key.reference,
  };
  const { key: name, locale, change } = write;
  return change.kind === "set"
    ? { kind: "set", locale, key: name, text: change.text, expected }
    : { kind: change.kind, locale, key: name, expected };
}

function failureOf(outcome: WriteOutcome): SaveFailure | undefined {
  switch (outcome.kind) {
    case "succeeded":
      return undefined;
    case "refused":
      return { kind: "refused", code: outcome.code };
    case "changed-meanwhile":
      return { kind: "changed-meanwhile" };
    default:
      return { kind: "connection" };
  }
}

/** A refused session is the staff sheet's, with what was typed kept; an account that may not write asks the list again,
 *  which draws the page's own frame for it. */
function reactToRefusal(
  outcome: WriteOutcome,
  reloadInPlace: () => Promise<boolean>,
): void {
  if (outcome.kind === "unauthenticated") {
    raiseStaffSessionExpired({ keepsTypedText: true });
  } else if (outcome.kind === "forbidden") {
    void reloadInPlace();
  }
}
