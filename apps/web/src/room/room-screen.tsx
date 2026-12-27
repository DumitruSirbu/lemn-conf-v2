"use client";

// Step 1's screen: the shape and the lengths on one screen (frame C1, `docs/design/mockups/Camera - forme 3D.dc.html`),
// then the presets and the composition. The top bar is drawn in every sub-state. A URL that names no shape draws the
// default L room, and the query sync writes that room into the URL on its settle: there is no shape screen any more. The step pill reuses `configure.step` and `configure.stepPill` at `step: 1`: the numbers
// are ICU arguments so a language change re-renders them, and the announced sentence has one leaf.
//
// Nothing here writes to a store, cookie or web storage: the URL is the room's only store (ADR 0111
// decision 3). From 1B the query is rewritten as the customer types by a debounced `router.replace`
// (`room-query-sync.ts`); going through Next's router, not `window.history`, keeps a browser Back working.
//
// The sub-state, marked fields and shape branch derive from `useSearchParams`, never from a parse
// handed down by the route: Next reuses a page segment on back/forward
// (`next/dist/docs/01-app/02-guides/upgrading/version-15.md:525`), so a prop describes the entry the
// customer left.
//
// Exception: 1C's surfaces read the draft, because the URL trails it by the settle interval and a
// reason read off the URL would appear and clear late. The reasons, red wall, note and *Continuă*'s
// state are the parse of the draft's own canonical query (`roomInDraft`); `<main>`'s markers stay the URL's.
import {
  APPROVED_ROOM_POLICY,
  type NewKitchenSettings,
  type RoomPolicy,
  type RoomShape,
} from "@lemnaria/configurator-domain";
import { useTranslations } from "next-intl";
// From `next/navigation`, not `@/i18n/navigation`: a query is the same in both locales.
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { AccountControl } from "@/account/session/account-control";
import { VisitorAccountCard } from "@/account/session/visitor-account-card";

// A temporary cross-route import of the editor's locale menu. Moving it to `src/chrome/` is not a
// relocation: `top-bar-box.test.ts` and `qa-w4-top-bar.adversarial.test.ts` are ADR 0104 structural
// guards asserting the locale cell's positioning lives in the component, which a `className` prop breaks.
import { LocaleMenu } from "@/app/configurator/configure/locale-menu";

import { DimensionsForm } from "./dimensions-form";
import { GenerationSteps } from "./generation-steps";
import type { RoomWallId } from "./wall-marks";
import { PresetChooser, PresetWait } from "./preset-list";
import {
  canContinueFrom,
  draftStateOf,
  presentOneC,
  roomInDraft,
} from "./one-c-surfaces";
import { OneCStatus } from "./one-c-status";
import {
  queryFromSearchParams,
  roomShapeInState,
  useRoomQuerySync,
} from "./room-query-sync";
import {
  useGeneration,
  usePresetCopy,
  type GenerationRun,
  type PresetCopy,
} from "./use-generation";
import { usePresets, type PresetOffers } from "./use-presets";
import styles from "./room.module.css";
import {
  missingLengthFields,
  withCornerDirection,
  withEnteredText,
  withRoomShape,
  type RoomDraft,
  type RoomLengthField,
} from "./room-draft";
import { RoomPicture } from "./room-picture";
import { RoomStatusLine } from "./room-status-line";
import { parseRoomUrlState } from "./room-url-state";
import { ShapePicker, ShapeRefusal } from "./shape-picker";
import { useTypingPause } from "./use-typing-pause";
import { ValidationSuggestion } from "./validation-suggestion";

/** The *Liniară* row's control, which the suggestion card moves focus to once it unmounts. */
const LINEAR_SHAPE_CONTROL_SELECTOR = '[data-testid="room-shape-linear"]';

/** The room the screen opens on when the URL names none (frame C1: *În formă de L*, corner on the left). */
const DEFAULT_ROOM_SHAPE: RoomShape = "L";

/** Which field each wall letter on the picture stands for. */
const WALL_OF_FIELD: Readonly<Partial<Record<RoomLengthField, RoomWallId>>> = {
  wallA: "A",
  wallB: "B",
  wallC: "C",
};

export interface RoomScreenProps {
  /** The policy the cards are offered against; the CTA reads it rather than spelling a shape's letter. */
  readonly policy?: RoomPolicy;
  /** The six settings a kitchen created from this screen starts with, as of the page's load (A-9). They go to the
   *  generated kitchen and to the copy of a preset; a saved kitchen never reads them. Absent: the reference kitchen's. */
  readonly newKitchenSettings?: NewKitchenSettings;
  /** The cabinet types the visitor may not add, as of the page's load: empty when nothing is locked. The presets that
   *  hold one are shown locked and cannot be chosen. */
  readonly cabinetLocks?: readonly string[];
}

/** One source for the pill and the sentence it announces, so they cannot disagree about the step. */
const STEP_ONE_OF_FOUR = { step: 1, totalSteps: 4 } as const;

export function RoomScreen({
  policy = APPROVED_ROOM_POLICY,
  newKitchenSettings,
  cabinetLocks,
}: RoomScreenProps) {
  const liveQuery = queryFromSearchParams(useSearchParams());
  const liveState = parseRoomUrlState(liveQuery, policy);
  const shapeInTheUrl = roomShapeInState(liveState);
  // The composition lives here so the top bar, drawn above the branch, can title the screen. It is
  // client state, not a URL sub-state: a new query key is stripped by the settle, a new path segment
  // 404s under the proxy allow-list, and an addressable composition URL would re-run generation on
  // every reload and mint a second design.
  const generation = useGeneration(newKitchenSettings);
  // The presets read for the room continued from live until composition is on screen or the customer leaves (see
  // ADR 0139), and so does the copy of one the customer chose: every way out of Step 1's presets ends all three, so
  // they go through this one `leave`.
  const presets = usePresets();
  const presetCopy = usePresetCopy(newKitchenSettings, cabinetLocks);
  const { leave: leaveGeneration } = generation;
  const { clear: clearPresets } = presets;
  const { reset: resetPresetCopy } = presetCopy;
  const leave = useCallback(() => {
    leaveGeneration();
    clearPresets();
    resetPresetCopy();
  }, [leaveGeneration, clearPresets, resetPresetCopy]);
  const run: GenerationRun = { ...generation, leave };
  // Title and body read this one expression, so they cannot disagree about the sub-state. 1D and 1E are titled as 1F
  // is: *Preset*.
  const isComposing =
    shapeInTheUrl !== undefined &&
    (run.state.phase !== "idle" || isShowingPresets(presets));

  // A URL that names no shape names no room to compose for, so the run ends. This ends a run and
  // starts none, and is idempotent under StrictMode. It does not catch a browser Back out of 1F: that
  // lands on a URL that still names the shape (`departTo("presets")` pushes the room's own query).
  useEffect(() => {
    if (shapeInTheUrl === undefined) leave();
  }, [shapeInTheUrl, leave]);

  // A history traversal out of composition clears the run and shows the form. Both entries around 1F
  // carry the same query, so only the event can tell the traversal apart; without it Back leaves 1F
  // on screen. Nothing about composition is written to or read from the URL, and `leave` is idempotent.
  useEffect(() => {
    window.addEventListener("popstate", leave);
    return () => {
      window.removeEventListener("popstate", leave);
    };
  }, [leave]);

  return (
    // The traversal gate and the visual pass read the sub-state off these markers. They live on the
    // screen, derived from the live query, so they cannot disagree with the branch taken below.
    <main
      className={styles.screen}
      // Focusable by script only: where focus goes when the visitor's card is dismissed and its button goes with it.
      tabIndex={-1}
      data-room-substate={liveState.substate}
      data-marked-fields={liveState.markedFields.join(",")}
    >
      <RoomTopBar isComposing={isComposing} />
      <DimensionsStep
        seedShape={shapeInTheUrl ?? DEFAULT_ROOM_SHAPE}
        policy={policy}
        run={run}
        presets={presets}
        presetCopy={presetCopy}
        {...(cabinetLocks === undefined ? {} : { cabinetLocks })}
      />
      {/* Fixed over Step 1's foot and out of the layout; it keeps to the form, where the foot is the one it clears, and
          not to the presets and the composition, which have their own. */}
      {isComposing ? null : <VisitorAccountCard />}
    </main>
  );
}

/** 1D or 1E is on screen: the presets are being found for the room, or have been and are being chosen from. */
function isShowingPresets(presets: PresetOffers): boolean {
  return presets.state.status === "loading" || presets.state.status === "ready";
}

/** Only the title changes in composition; the pill still resolves the step leaves at `step: 1`. */
function RoomTopBar({ isComposing }: { readonly isComposing: boolean }) {
  const translate = useTranslations();

  return (
    <div className={styles.topBar}>
      <header className={styles.topBarCell}>
        <span className={styles.wordmark} data-testid="top-bar-wordmark">
          {translate("brand")}
        </span>
        {/* The pill's accessible name is the sentence naming the step, since "1/4" reads aloud as two
            numbers and a slash. `role="img"` rather than a visually hidden span: the containment gate
            cannot tell a clipped hidden span from one squeezed off the row. */}
        <span
          className={styles.stepPill}
          role="img"
          aria-label={translate("configure.step", STEP_ONE_OF_FOUR)}
          data-testid="top-bar-step"
        >
          {translate("configure.stepPill", STEP_ONE_OF_FOUR)}
        </span>
        <span className={styles.title} data-testid="top-bar-title">
          {translate(isComposing ? "room.compose.title" : "room.title")}
        </span>
      </header>
      <AccountControl cellClassName={styles.account ?? ""} />
      <LocaleMenu />
    </div>
  );
}

/** The refusal's id while a shape is refused. */
function refusalIdFor(
  refusedShape: RoomShape | undefined,
  refusalId: string,
): string | undefined {
  return refusedShape === undefined ? undefined : refusalId;
}

interface DimensionsStepProps {
  /** Seeds the first draft only; a later URL naming another shape re-seeds through the sync. */
  readonly seedShape: RoomShape;
  readonly policy: RoomPolicy;
  readonly run: GenerationRun;
  readonly presets: PresetOffers;
  readonly presetCopy: PresetCopy;
  /** The cabinet types the visitor may not add: the presets that hold one are shown locked. */
  readonly cabinetLocks?: readonly string[];
}

/**
 * The form (sub-states 1B and 1C) and what follows it, over a draft this component owns and a URL the sync keeps in
 * step with it.
 *
 * 1F is drawn from inside here and this component never unmounts for it: unmounting would drop the
 * convergence loop with a departure armed and a flush in flight, and *Înapoi* would have to re-seed
 * the form from the URL. With `useRoomQuerySync` mounted above the branch, leaving 1F is a pure
 * state clear and the draft survives.
 */
function DimensionsStep({
  seedShape,
  policy,
  run,
  presets,
  presetCopy,
  cabinetLocks,
}: DimensionsStepProps) {
  const translate = useTranslations();
  const { draft, setDraft, departTo } = useRoomQuerySync(seedShape);
  const { typing, noteKeystroke, noteEdit, endPause } = useTypingPause(draft);
  const draftState = draftStateOf(draft, policy);
  const { surfaces: oneC, isContinueActive: canContinue } = presentOneC({
    draft,
    draftState,
    policy,
    typing,
  });
  const noteId = useId();
  const refusalId = useId();
  const suggestionId = useId();
  const questionId = useId();
  const statusId = useId();
  const fieldIdPrefix = useId();
  const refusedShape = oneC.isShapeRefused ? draft.shape : undefined;
  const dimensionsBodyRef = useRef<HTMLDivElement>(null);
  const [previewedShape, setPreviewedShape] = useState<RoomShape | undefined>(
    undefined,
  );
  // Set by *Continuă* pressed over empty fields, which then turn red and are named in the status line; cleared by a
  // change of shape, which asks for other fields.
  const [hasRequestedFields, setHasRequestedFields] = useState(false);
  const missingFields = missingLengthFields(draft);
  const requestedFields = hasRequestedFields ? missingFields : [];

  function fieldIdOf(field: RoomLengthField): string {
    return `${fieldIdPrefix}${field}`;
  }
  // Whether the composition on screen was reached by choosing to generate over a list of presets, which 1F must not
  // answer with "no preset fits". Set by that choice and cleared by the next *Continuă*; nothing else reads it.
  const [wasOfferedPresets, setWasOfferedPresets] = useState(false);

  function edit(nextDraft: RoomDraft): void {
    noteEdit({ before: draft, after: nextDraft });
    setDraft(nextDraft);
  }

  /** The one place a shape is chosen: the rows and the suggestion card both call it, so the card writes and
   *  navigates nothing the row would not. Choosing the shape already chosen changes nothing. */
  function chooseShape(shape: RoomShape): void {
    setPreviewedShape(undefined);
    if (shape === draft.shape) return;
    setHasRequestedFields(false);
    edit(withRoomShape(draft, shape));
  }

  /** Runs the *Liniară* row's handler, then moves focus to that row, since the card that had focus
   *  has unmounted. The row is found by `data-testid` rather than a ref shared across two files. */
  function chooseLinearFromSuggestion(): void {
    chooseShape("linear");
    dimensionsBodyRef.current
      ?.querySelector<HTMLInputElement>(LINEAR_SHAPE_CONTROL_SELECTOR)
      ?.focus();
  }

  /** *Continuă* over empty fields: they turn red, the status line names them, and focus goes to the first, whose
   *  description is that line. */
  function requestMissingFields(fields: readonly RoomLengthField[]): void {
    setHasRequestedFields(true);
    const [firstMissing] = fields;
    if (firstMissing !== undefined) {
      document.getElementById(fieldIdOf(firstMissing))?.focus();
    }
  }

  /**
   * The one place Step 1's work starts, and it is an event handler: `reactStrictMode` double-invokes effects in
   * development, so an effect would read the listing twice, build two kits and mint two design rows.
   *
   * The departure flushes first, then the presets for the room are found (1D). Composition does not run beside them: a
   * composition writes a design and opens the editor on it, so it starts only when there is nothing to choose from,
   * and `presets.begin` calls `composeWhenNoOffers` in the task that learns so, with no frame of the form between 1D
   * and 1F. A run the customer left meanwhile calls nothing. With offers the list (1E) waits for a choice: a preset
   * (`presetCopy`) or `generateInstead`. Over a room the domain refuses
   * (mid-burst the button can still be active over a 1C draft) the tap ends the pause so the reasons
   * appear, and calls no `departTo`: that would push the refused query as a history entry.
   */
  function continueFromLengths(): void {
    if (missingFields.length > 0 && !oneC.isShapeRefused) {
      requestMissingFields(missingFields);
      return;
    }
    const room = roomInDraft(draftState);
    if (room === undefined || !canContinueFrom(draft, policy)) {
      endPause();
      return;
    }
    setWasOfferedPresets(false);
    departTo("presets");
    presets.begin(room, () => {
      run.compose(room);
    });
  }

  /** 1E's way out: generate for the room the offers were read for, and forget them. Composition starts in this tap. */
  function generateInstead(): void {
    const { room } = presets.state;
    if (room === undefined) return;
    setWasOfferedPresets(true);
    presets.clear();
    run.compose(room);
  }

  if (run.state.phase !== "idle") {
    return (
      <GenerationSteps
        run={run.state}
        onBack={run.leave}
        onRetry={run.retryHandoff}
        wasOfferedPresets={wasOfferedPresets}
      />
    );
  }

  const { status: presetStatus, room: presetRoom } = presets.state;
  if (presetRoom !== undefined && presetStatus === "loading") {
    return <PresetWait room={presetRoom} onBack={run.leave} />;
  }
  if (presetRoom !== undefined && presetStatus === "ready") {
    return (
      <PresetChooser
        room={presetRoom}
        offers={presets.state.offers}
        copy={presetCopy}
        {...(cabinetLocks === undefined ? {} : { cabinetLocks })}
        onBack={run.leave}
        onSkip={generateInstead}
      />
    );
  }

  return (
    <>
      <div className={styles.dimensionsBody} ref={dimensionsBodyRef}>
        <div className={styles.intro}>
          <h2 className={styles.question} id={questionId}>
            {translate("room.shapeQuestion")}
          </h2>
          <p className={styles.lead}>{translate("room.shapeLead")}</p>
        </div>
        <ShapePicker
          chosenShape={draft.shape}
          cornerDirection={draft.cornerDirection}
          labelledBy={questionId}
          describedBy={refusalIdFor(refusedShape, refusalId)}
          onChoose={chooseShape}
          onPeek={setPreviewedShape}
        />
        <ShapeRefusal id={refusalId} refusedShape={refusedShape} />
        <RoomPicture
          draft={draft}
          previewedShape={previewedShape}
          flaggedWalls={flaggedWallsOf(oneC.markedWalls, requestedFields)}
          fieldIdOf={fieldIdOf}
        />
        <DimensionsForm
          draft={draft}
          fieldReasons={oneC.fieldReasons}
          unreadableFields={oneC.unreadableFields}
          suggestionId={oneC.isLinearSuggested ? suggestionId : undefined}
          fieldIdOf={fieldIdOf}
          requestedFields={requestedFields}
          statusId={statusId}
          onEnterLength={(field, text) => {
            const typed = withEnteredText(draft, { field, text });
            noteKeystroke({ before: draft, after: typed });
            setDraft(typed);
          }}
          onChooseCorner={(direction) => {
            edit(withCornerDirection(draft, direction));
          }}
        />
        <p className={styles.measureNote} data-testid="room-measure-note">
          {translate("room.measureNote")}
        </p>
        <OneCStatus
          roomReasons={oneC.roomReasons}
          isNoteShown={oneC.isNoteShown}
          noteId={noteId}
          // A room-level reason names no field, so it is the only surface left to reference the
          // suggestion from when it fires with zero field reasons (e.g. ROOM_TOO_SMALL_FOR_KITCHEN).
          suggestionId={
            oneC.isLinearSuggested && oneC.fieldReasons.length === 0
              ? suggestionId
              : undefined
          }
        >
          <ValidationSuggestion
            isShown={oneC.isLinearSuggested}
            id={suggestionId}
            onChooseLinear={chooseLinearFromSuggestion}
          />
        </OneCStatus>
      </div>
      <div className={styles.dimensionsFooter}>
        <RoomStatusLine
          id={statusId}
          room={roomInDraft(draftState)}
          missingFields={missingFields}
          isRequested={hasRequestedFields}
        />
        {/* Never `disabled`: pressed early it says what is missing (frame C1). It looks ready only once it leads on. */}
        <button
          type="button"
          className={styles.cta}
          data-ready={canContinue}
          aria-describedby={
            oneC.isNoteShown ? `${statusId} ${noteId}` : statusId
          }
          data-testid="room-continue"
          onClick={continueFromLengths}
        >
          {translate("room.continue")}
        </button>
      </div>
    </>
  );
}

/** The walls the picture paints red: those the domain refuses, and those *Continuă* asked to be filled. */
function flaggedWallsOf(
  markedWalls: readonly { readonly wall: RoomWallId }[],
  requestedFields: readonly RoomLengthField[],
): ReadonlySet<RoomWallId> {
  const requestedWalls = requestedFields.flatMap((field) => {
    const wall = WALL_OF_FIELD[field];
    return wall === undefined ? [] : [wall];
  });
  return new Set([
    ...markedWalls.map((marked) => marked.wall),
    ...requestedWalls,
  ]);
}
