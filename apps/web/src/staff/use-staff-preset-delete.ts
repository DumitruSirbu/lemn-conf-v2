"use client";

import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";

import {
  sendPresetDelete,
  type PresetWriteOutcome,
} from "./staff-preset-write";
import { inOrder, isPermutation, orderOf } from "./staff-preset-order-wire";
import type { StaffPresetWire } from "./staff-preset-wire";
import {
  useFocusAfterDelete,
  type ButtonRefFor,
  type FocusAfterDelete,
} from "./use-focus-after-delete";
import { useHasScreenLeft } from "./use-has-screen-left";
import {
  NO_NOTICE,
  reactToRefusedWrite,
  releasedAsFailed,
  type StaffPresetsReading,
} from "./use-staff-presets";

// Delete one preset (M13 P-19, W6e). "Șterge" on a card opens a question that names the preset; its confirmation sends
// one request through the screen's one write at a time, carrying the order the person saw so the server deletes nothing
// from a list someone else changed. Nothing leaves the grid before the `200`: a write that was not stored leaves the
// grid, the order and every `#n` as they were, and the question stays open with the failure (or the staff sheet, for a
// refused session). A `409` or a `404` means the list moved under the person: the list is read again and told, and the
// question closes. A preset the list no longer holds is never sent: the route would refuse such a body, and the list
// shown is already the fresh one, so the question closes with the line that it is gone. Nothing here offers to undo a
// deletion: it is final, and the question says so.

/** What the screen draws and presses of the delete question. */
export interface StaffPresetDelete {
  /** The preset the question is open on, as the list shows it now (its `#n` follows a move or a reload that lands while
   *  the question is open), or as it was last shown once the list no longer holds it; drawn while there is one. */
  readonly target: StaffPresetWire | undefined;
  /** True while the request is out. */
  readonly isBusy: boolean;
  /** The last confirmation was not stored (a limit, the outage, no answer, a refused right): the question says so. */
  readonly hasFailed: boolean;
  readonly open: (preset: StaffPresetWire) => void;
  readonly close: () => void;
  readonly confirm: () => void;
  /** A ref callback per card for its "Șterge" and for its "Editează în 3D", so focus can be given to either. */
  readonly deleteButtonRef: ButtonRefFor;
  readonly editButtonRef: ButtonRefFor;
  /** Where focus goes when the question has closed and what had it is gone. Read when the question closes. */
  readonly returnFocusFallbackRef: RefObject<HTMLElement | null>;
}

/** The question's subject: held by id, so what is drawn is read from the current list; the preset as it was when the
 *  question opened is kept only for a list that no longer holds it. */
interface QuestionSubject {
  readonly id: string;
  readonly lastShown: StaffPresetWire;
}

/** What one confirmation was made of: the preset, and the order the person saw it in. */
interface Deletion {
  readonly target: StaffPresetWire;
  readonly orderShown: readonly string[];
}

export function useStaffPresetDelete(
  reading: StaffPresetsReading,
  pageRef: RefObject<HTMLElement | null>,
): StaffPresetDelete {
  const { state } = reading;
  const [subject, setSubject] = useState<QuestionSubject | undefined>(
    undefined,
  );
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const focus = useFocusAfterDelete(pageRef, useLatestPresets(state));
  const target = presetOfSubject(subject, state);

  const open = useCallback(
    (preset: StaffPresetWire) => {
      if (state.phase !== "ready") return;
      setHasFailed(false);
      setSubject({ id: preset.id, lastShown: preset });
    },
    [state],
  );
  const close = useCallback(() => {
    if (subject !== undefined) focus.noteNeighbours(subject.id);
    setSubject(undefined);
  }, [focus, subject]);
  const confirm = useConfirmDeletion(reading, target, focus, {
    setSubject,
    setIsBusy,
    setHasFailed,
  });

  return {
    target,
    isBusy,
    hasFailed,
    open,
    close,
    confirm,
    deleteButtonRef: focus.deleteButtonRef,
    editButtonRef: focus.editButtonRef,
    returnFocusFallbackRef: focus.fallbackRef,
  };
}

interface QuestionSetters {
  readonly setSubject: (subject: QuestionSubject | undefined) => void;
  readonly setIsBusy: (isBusy: boolean) => void;
  readonly setHasFailed: (hasFailed: boolean) => void;
}

/** One confirmation at a time, through the screen's turn; a press that finds the turn held does nothing (W4b's
 *  rule). */
function useConfirmDeletion(
  reading: StaffPresetsReading,
  target: StaffPresetWire | undefined,
  focus: FocusAfterDelete,
  setters: QuestionSetters,
): () => void {
  const { state, announce, writeTurn } = reading;
  const { setSubject, setIsBusy, setHasFailed } = setters;
  const answer = useAnswerToDeletion(reading, focus, setters);

  const closeAsGone = useCallback(
    (presetId: string) => {
      focus.noteNeighbours(presetId);
      announce({ kind: "delete-gone" });
      setSubject(undefined);
    },
    [announce, focus, setSubject],
  );
  const startDeletion = useCallback(
    (deletion: Deletion) => {
      setIsBusy(true);
      setHasFailed(false);
      announce(NO_NOTICE);
      void sendDeletion(deletion, answer).then((outcome) => {
        setIsBusy(false);
        writeTurn.settle(outcome);
      });
    },
    [announce, answer, setHasFailed, setIsBusy, writeTurn],
  );

  return useCallback(() => {
    if (target === undefined || state.phase !== "ready") return;
    const orderShown = state.presets.map(({ id }) => id);
    if (!orderShown.includes(target.id)) closeAsGone(target.id);
    else if (writeTurn.begin()) startDeletion({ target, orderShown });
  }, [closeAsGone, startDeletion, state, target, writeTurn]);
}

type Answer = (
  outcome: PresetWriteOutcome,
  deletion: Deletion,
) => Promise<PresetWriteOutcome>;

/** The request and its answer's reaction, as one outcome: a chain that threw is a failure, so the turn is never left
 *  held. */
function sendDeletion(
  deletion: Deletion,
  answer: Answer,
): Promise<PresetWriteOutcome> {
  return sendPresetDelete(deletion.target.id, {
    expectedOrder: deletion.orderShown,
  })
    .then((outcome) => answer(outcome, deletion))
    .catch(releasedAsFailed);
}

/** What the page does with the answer. An answer after the screen has gone does nothing at all. */
function useAnswerToDeletion(
  reading: StaffPresetsReading,
  focus: FocusAfterDelete,
  { setSubject, setHasFailed }: Omit<QuestionSetters, "setIsBusy">,
): Answer {
  const { replacePresets, reloadInPlace, announce } = reading;
  const hasLeft = useHasScreenLeft();
  const reaction = useMemo<Reaction>(
    () => ({
      replacePresets,
      reloadInPlace,
      announce,
      setSubject,
      setHasFailed,
      hasLeft,
    }),
    [
      announce,
      hasLeft,
      reloadInPlace,
      replacePresets,
      setHasFailed,
      setSubject,
    ],
  );
  return useCallback(
    async (outcome, deletion) => {
      if (hasLeft()) return outcome;
      // The neighbours are those of the list as it is now, before the answer changes it: a move or a reload may have
      // landed since the question opened.
      focus.noteNeighbours(deletion.target.id);
      await react(outcome, deletion, reaction);
      return outcome;
    },
    [focus, hasLeft, reaction],
  );
}

type Reaction = Pick<
  StaffPresetsReading,
  "replacePresets" | "reloadInPlace" | "announce"
> &
  Omit<QuestionSetters, "setIsBusy"> & { readonly hasLeft: () => boolean };

async function react(
  outcome: PresetWriteOutcome,
  deletion: Deletion,
  reaction: Reaction,
): Promise<void> {
  switch (outcome.kind) {
    case "succeeded":
      tellDeleted(outcome, deletion, reaction);
      return;
    case "order-changed":
      await readAgain("delete-changed", reaction);
      return;
    case "not-found":
      await readAgain("delete-gone", reaction);
      return;
    default:
      keepQuestionOpen(outcome, reaction);
  }
}

/** One batch: the card, the line and the question go together, so the focus the question gives back finds the grid
 *  as it now is. */
function tellDeleted(
  outcome: Extract<PresetWriteOutcome, { kind: "succeeded" }>,
  deletion: Deletion,
  { replacePresets, announce, setSubject }: Reaction,
): void {
  replacePresets((current) => withoutDeleted(current, outcome, deletion));
  announce({ kind: "preset-deleted", preset: deletion.target });
  setSubject(undefined);
}

/** The list moved under the person: it is read again, and the question closes with the line, or with none when the read
 *  was a refused session (the staff sheet is then alone), or with the failure when the list could not be read. */
async function readAgain(
  line: "delete-changed" | "delete-gone",
  { reloadInPlace, announce, setSubject, hasLeft }: Reaction,
): Promise<void> {
  const reloaded = await reloadInPlace();
  if (hasLeft()) return;
  announce(
    reloaded === "session-refused"
      ? NO_NOTICE
      : { kind: reloaded === "loaded" ? line : "delete-failed" },
  );
  setSubject(undefined);
}

/** Not stored: the question stays, with the failure line, or with the staff sheet alone for a refused session. */
function keepQuestionOpen(
  outcome: PresetWriteOutcome,
  { announce, reloadInPlace, setHasFailed }: Reaction,
): void {
  reactToRefusedWrite(outcome, { announce, reloadInPlace }, NO_NOTICE);
  setHasFailed(outcome.kind !== "unauthenticated");
}

/**
 * The presets left, in the order the server says they are in when that is the order shown without the deleted one, and
 * in that order otherwise (the `200` says the preset is gone; the rest is what the person saw), each with the `#n` its
 * place now carries.
 */
function withoutDeleted(
  presets: readonly StaffPresetWire[],
  outcome: Extract<PresetWriteOutcome, { kind: "succeeded" }>,
  { target, orderShown }: Deletion,
): readonly StaffPresetWire[] {
  const remainder = orderShown.filter((id) => id !== target.id);
  const order = orderOf(outcome.body);
  return inOrder(
    presets,
    order !== undefined && isPermutation(order, remainder) ? order : remainder,
  );
}

/** The preset the question is about, read from the list now shown; the one it was opened on if the list lost it. */
function presetOfSubject(
  subject: QuestionSubject | undefined,
  state: StaffPresetsReading["state"],
): StaffPresetWire | undefined {
  if (subject === undefined) return undefined;
  const listed =
    state.phase === "ready"
      ? state.presets.find(({ id }) => id === subject.id)
      : undefined;
  return listed ?? subject.lastShown;
}

/** The list as last drawn, for what runs after an answer and must not read a list from the press. */
function useLatestPresets(
  state: StaffPresetsReading["state"],
): RefObject<readonly StaffPresetWire[]> {
  const presetsRef = useRef<readonly StaffPresetWire[]>([]);
  useLayoutEffect(() => {
    presetsRef.current = state.phase === "ready" ? state.presets : [];
  });
  return presetsRef;
}
