"use client";

// §9's panel: one set of section components, two shells, the shell being a CSS branch
// (`editor-panel.module.css`), so nothing here can see the viewport. No product rule lives here:
// every section, disabled state and sentence arrives decided in the `PanelView`.
import { freeColourFinish, type Finish } from "@lemnaria/configurator-domain";
import {
  useEffect,
  useId,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
} from "react";

import { useContent } from "@/i18n/use-content";
import {
  applyPositionAction,
  clearPositionOutcome,
  usePositionOutcome,
} from "./position-actions";
import { LockIcon } from "@/components/lock-icon";
import { useConfiguratorStore } from "@/store/configurator-store";

import styles from "./editor-panel.module.css";
import {
  DoneIcon,
  ExtendArrowIcon,
  RemoveIcon,
  SectionIcon,
} from "./panel-icons";
import {
  isSheetSection,
  noticeWithConfirmation,
  sectionIndexOf,
  type ConfirmedPositionOutcome,
  type FinishChip,
  type FinishSection,
  type FollowTheKitchenChip,
  type HandleSection,
  type OfferRow,
  type PanelFooter,
  type PanelHeader,
  type PanelNotice,
  type PanelNoticeAction,
  type PanelSection,
  type PanelView,
  type PaletteSwatchSection,
  type PositionExtendButton,
  type PositionMoveButton,
  type PositionSection,
  type RalPickerSection,
  type ReplaceSection,
  type ScreenSide,
  type SectionIndexEntry,
  type SheetSection,
  type SheetSectionKind,
  type WidthChoiceSection,
  type WidthSection,
  type WidthStepButton,
  type WidthStepperSection,
} from "./panel-model";
import { useSheetSection, type SheetSectionControl } from "./use-sheet-section";

/** `view` is a prop so the screen above gates its instruction copy on the same value: §9's
 *  open/closed rule keeps one expression.
 *
 *  One DOM for both shells (DEVELOPMENT-SPEC §10.1). The phone sheet's collapsed and open states are data attributes
 *  that only the stylesheet's phone rules read; the desktop rail shows every section whatever they say. */
export function EditorPanel({ view }: { readonly view: PanelView }) {
  const deselect = useConfiguratorStore((state) => state.deselect);
  const content = useContent();
  const confirmation = usePositionConfirmation();
  const index =
    view.kind === "open" ? sectionIndexOf(view.sections) : NO_SECTIONS;
  const sheet = useSheetSection(index);
  const { bodyRef, pressSection } = useSectionPress(sheet);
  // The line belongs to the editor screen it was made on: leaving the screen (the review, a reload) must not bring it
  // back when the editor is built again over the same store.
  useEffect(() => clearPositionOutcome, []);

  if (view.kind === "closed") return null;

  return (
    <aside
      className={styles.shell}
      data-testid="editor-panel"
      data-sheet={sheet.shownKind === undefined ? "collapsed" : "open"}
      data-over-scene="true"
    >
      <span className={styles.grabber} aria-hidden="true" />
      <PanelHeaderRow
        header={view.header}
        footer={view.footer}
        onDone={deselect}
      />
      <PanelNoticeRow
        notice={noticeWithConfirmation(view, content, confirmation)}
      />
      <PanelBody
        bodyRef={bodyRef}
        sections={view.sections}
        shownKind={sheet.shownKind}
      />
      <SectionNav
        label={content.panel.sectionNavLabel}
        index={index}
        shownKind={sheet.shownKind}
        onShow={pressSection}
      />
    </aside>
  );
}

const NO_SECTIONS: readonly SectionIndexEntry[] = [];

/** What pressing a dock button does: nothing on the marked one, otherwise the next section opens at its top, not at
 *  the offset the last one was scrolled to. The body and the dock are siblings, so the ref lives with their parent. */
function useSectionPress(sheet: SheetSectionControl) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const pressSection = (kind: SheetSectionKind) => {
    if (kind === sheet.shownKind) return;
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    sheet.show(kind);
  };
  return { bodyRef, pressSection };
}

/** The scrolling body. What the customer is acting on stays at its top (the banner, the structural note and
 *  *Poziție*, which stick on the phone); the offered sections follow, one at a time on the phone. */
function PanelBody({
  bodyRef,
  sections,
  shownKind,
}: {
  readonly bodyRef: RefObject<HTMLDivElement | null>;
  readonly sections: readonly PanelSection[];
  readonly shownKind: SheetSectionKind | undefined;
}) {
  return (
    <div className={styles.body} ref={bodyRef} data-testid="panel-body">
      <div className={styles.pinned}>
        {sections
          .filter((section) => !isSheetSection(section))
          .map((section) => (
            <PanelSectionView key={section.kind} section={section} />
          ))}
      </div>
      {sections.filter(isSheetSection).map((section) => (
        <SheetSectionSlot
          key={section.kind}
          section={section}
          isShown={section.kind === shownKind}
        />
      ))}
    </div>
  );
}

/** Wraps a section so the phone's stylesheet can hide it by data attribute. A wrapper rather than a prop, as the
 *  finish view is shared with the global settings sheet, which has no phone sheet to hide it in. */
function SheetSectionSlot({
  section,
  isShown,
}: {
  readonly section: SheetSection;
  readonly isShown: boolean;
}) {
  return (
    <div
      className={styles.sheetSection}
      data-sheet-section={section.kind}
      data-shown={isShown ? "true" : "false"}
    >
      <PanelSectionView section={section} />
    </div>
  );
}

/** The phone sheet's dock, hidden on the desktop rail by the stylesheet. The buttons are navigation, so they are
 *  never disabled: only the controls inside a section carry the editability reason. Outside the *Poziție* row on
 *  purpose, whose arrow keys move a cabinet. */
function SectionNav({
  label,
  index,
  shownKind,
  onShow,
}: {
  readonly label: string;
  readonly index: readonly SectionIndexEntry[];
  readonly shownKind: SheetSectionKind | undefined;
  readonly onShow: (kind: SheetSectionKind) => void;
}) {
  if (index.length === 0) return null;
  return (
    <nav
      className={styles.sectionNav}
      aria-label={label}
      data-testid="section-nav"
    >
      {index.map((entry) => (
        <button
          key={entry.kind}
          type="button"
          className={styles.sectionNavButton}
          data-testid={`section-nav-${entry.kind}`}
          aria-current={entry.kind === shownKind ? "true" : undefined}
          onClick={() => {
            onShow(entry.kind);
          }}
        >
          <SectionIcon kind={entry.kind} className={styles.sectionNavIcon} />
          <span className={styles.sectionNavLabel}>{entry.label}</span>
          {entry.count === undefined ? null : (
            <>
              {" "}
              <span className={styles.sectionNavCount}>{entry.count}</span>
            </>
          )}
        </button>
      ))}
    </nav>
  );
}

/** What the last *Poziție* action did, from whichever control applied it: the row, its keys or a canvas handle. The
 *  one apply path records it and drops it when it stops being true (`applyPositionAction`). */
function usePositionConfirmation(): ConfirmedPositionOutcome | undefined {
  return usePositionOutcome((state) => state.outcome) ?? undefined;
}

/** The panel-wide message, under the header and above the scrolling body. `role="status"`, not
 *  `alert`: the edit is already applied.
 *
 *  Always rendered, empty when silent: a live region mounted with its first message can be announced
 *  late or not at all. Empty it collapses (`[data-empty="true"]`) and must never be `display: none`,
 *  which would remove it from the accessibility tree.
 *
 *  The action buttons sit inside the live region on purpose: retry changes the sentence beside it,
 *  and that re-announcement is a screen-reader user's only confirmation the press happened. */
function PanelNoticeRow({
  notice,
}: {
  readonly notice: PanelNotice | undefined;
}) {
  return (
    <p
      className={styles.notice}
      data-empty={notice ? "false" : "true"}
      data-tone={notice?.tone}
      data-notice={notice?.kind}
      role="status"
      data-testid="panel-notice"
    >
      {notice?.message ?? ""}
      {notice?.actions?.map((action) => (
        <PanelNoticeButton key={action.kind} action={action} />
      ))}
    </p>
  );
}

const NOTICE_ACTION_TEST_IDS: Record<PanelNoticeAction["kind"], string> = {
  "retry-access-check": "panel-access-retry",
  "reload-stored": "panel-conflict-reload",
  "overwrite-stored": "panel-conflict-overwrite",
};

function PanelNoticeButton({ action }: { readonly action: PanelNoticeAction }) {
  const performNoticeAction = useNoticeActions();
  return (
    <button
      type="button"
      className={styles.noticeAction}
      data-testid={NOTICE_ACTION_TEST_IDS[action.kind]}
      onClick={() => {
        performNoticeAction(action.kind);
      }}
    >
      {action.label}
    </button>
  );
}

/** `reload-stored` is `location.reload()`, not a store action: it discards this browser's unsaved
 *  design, and modelling it as state would imply the store survives it. */
function useNoticeActions(): (kind: PanelNoticeAction["kind"]) => void {
  const retryWriteAccessCheck = useConfiguratorStore(
    (state) => state.retryWriteAccessCheck,
  );
  const overwriteConflict = useConfiguratorStore(
    (state) => state.overwriteConflict,
  );
  return (kind) => {
    if (kind === "retry-access-check") retryWriteAccessCheck();
    else if (kind === "overwrite-stored") overwriteConflict();
    else window.location.reload();
  };
}

/** ADR 0199 decision 2: the sheet has no footer, so its header carries everything that used to sit at its foot. A
 *  two-column grid with three children in reading order: the text column (title, details, price), the actions
 *  cluster (bin, ✓, the bin's reason) and the flag region, which spans both columns on a row of its own beneath them.
 *  It stays outside the scrolling body, so the two buttons are always on screen (§11 row 41). `footer` is the model's
 *  name for the group (decision 12), not a place on screen. */
function PanelHeaderRow({
  header,
  footer,
  onDone,
}: {
  readonly header: PanelHeader;
  readonly footer: PanelFooter;
  readonly onDone: () => void;
}) {
  return (
    <header className={styles.header}>
      <div className={styles.headerText}>
        <span className={styles.headerLabel} data-testid="panel-label">
          {header.label}
        </span>
        <span className={styles.headerDetail} data-testid="panel-detail">
          {header.detail}
        </span>
        <HeaderPrice price={footer.price} />
      </div>
      <HeaderActions footer={footer} onDone={onDone} />
      <HeaderPriceFlag warning={footer.overflowWarning} />
    </header>
  );
}

/** §9 item 7's running total, absent on a failed or unsupplied pricing query: a zero or a dash would read as free.
 *  Label and amount at one size, told apart by weight (ADR 0107 d6). The stylesheet hides it on the rail, where the
 *  top bar states the same figure. */
function HeaderPrice({ price }: { readonly price: PanelFooter["price"] }) {
  if (price === undefined) return null;
  return (
    <p
      className={styles.headerPrice}
      data-testid="panel-price"
      aria-live="polite"
    >
      <span className={styles.headerPriceLabel}>{price.label}</span>
      <span
        className={styles.headerPriceAmount}
        data-testid="panel-price-total"
      >
        {price.amountText}
      </span>
    </p>
  );
}

/** §10's viewing model: the ✓ (*Gata*) only clears the selection; every edit is already applied. The × that did the
 *  same is gone (ADR 0199 decision 2). Both buttons are icons named by their model labels, and the bin's reason stays
 *  on screen beside it (§13.1: the reason travels with the greyed control). */
function HeaderActions({
  footer,
  onDone,
}: {
  readonly footer: PanelFooter;
  readonly onDone: () => void;
}) {
  const remove = useConfiguratorStore((state) => state.remove);
  return (
    <div className={styles.headerActions}>
      <div className={styles.headerButtons}>
        {footer.canDelete ? (
          <button
            type="button"
            className={styles.remove}
            data-testid="panel-remove"
            aria-label={footer.removeLabel}
            disabled={footer.isRemoveDisabled}
            onClick={remove}
          >
            <RemoveIcon className={styles.removeIcon} />
          </button>
        ) : null}
        <button
          type="button"
          className={styles.done}
          data-testid="panel-done"
          aria-label={footer.doneLabel}
          onClick={onDone}
        >
          <DoneIcon className={styles.doneIcon} />
        </button>
      </div>
      {footer.canDelete && footer.removeDisabledReason !== undefined ? (
        <span className={styles.headerReason} data-testid="panel-remove-reason">
          {footer.removeDisabledReason}
        </span>
      ) : null}
    </div>
  );
}

/** ADR 0065 decision 7b's flag, on the phone the only one on screen, the sheet covering the bar. Mounted whether or not
 *  there is a warning, so its arrival is announced, and `display: contents`, so the warning is the header grid's own
 *  item and can span both columns under the buttons (ADR 0199 decision 3). */
function HeaderPriceFlag({
  warning,
}: {
  readonly warning: PanelFooter["overflowWarning"];
}) {
  return (
    <div
      className={styles.headerPriceRegion}
      role="status"
      data-testid="panel-price-flag-region"
    >
      {warning === undefined ? null : (
        <span
          className={styles.headerPriceWarning}
          data-testid="panel-price-overflow"
        >
          {warning}
        </span>
      )}
    </div>
  );
}

function PanelSectionView({ section }: { readonly section: PanelSection }) {
  switch (section.kind) {
    case "position":
      return <PositionSectionView section={section} />;
    case "rejection":
      return (
        <p
          className={styles.rejection}
          role="status"
          data-testid="panel-rejection"
        >
          <span className={styles.rejectionMark} aria-hidden="true">
            !
          </span>
          {section.message}
        </p>
      );
    case "structural":
      return (
        <section className={styles.section} data-testid="section-structural">
          <div className={styles.sectionHead}>
            <span className={styles.sectionTitle}>{section.title}</span>
          </div>
          <p className={styles.note}>{section.message}</p>
        </section>
      );
    case "locked-body":
      return (
        <p
          className={styles.note}
          role="note"
          data-testid="panel-locked-body-note"
        >
          {section.message}
        </p>
      );
    case "replace":
      return <ReplaceSectionView section={section} />;
    case "finish":
      return <CabinetFinishSection section={section} />;
    case "handle":
      return <HandleSectionView section={section} />;
    case "width":
      return <WidthSectionView section={section} />;
  }
}

/** The *Poziție* row (ADR 0191). A refused control stays focusable and `aria-disabled`, so Tab reaches it and the
 *  reason in its name is read; native `disabled` would drop it from the tab order. ←/→ are handled on the row
 *  itself, so they act only while focus is inside it: a text field, the RAL picker, a menu, a dialog or the width
 *  stepper never bubbles a key to here. */
function PositionSectionView({
  section,
}: {
  readonly section: PositionSection;
}) {
  const { move, extend, moveOnKey } = usePositionActions(section);
  const titleId = useId();
  const moveWord = useContent().panel.position.moveWord;
  const [leftMove, rightMove] = section.moves;
  return (
    <section
      className={styles.positionSection}
      data-testid="section-position"
      aria-labelledby={titleId}
    >
      <div className={styles.positionHead}>
        <span className={styles.sectionTitle} id={titleId}>
          {section.title}
        </span>
      </div>
      <div
        className={styles.positionRow}
        role="group"
        aria-labelledby={titleId}
        data-testid="position-row"
        onKeyDown={moveOnKey}
      >
        {/* One segmented control on both shells, ‹ | Mută | ›: the word between the arrows is drawn, not read, as each
            arrow carries its whole name. */}
        <div className={styles.positionMoves}>
          <PositionMoveView button={leftMove} onPress={move} />
          <span className={styles.positionMoveWord} aria-hidden="true">
            {moveWord}
          </span>
          <PositionMoveView button={rightMove} onPress={move} />
        </div>
        {section.extensions.length === 0 ? null : (
          <div className={styles.positionExtensions}>
            {section.extensions.map((button) => (
              <PositionExtendView
                key={button.screenSide}
                button={button}
                extendWord={section.extendWord}
                onPress={extend}
              />
            ))}
          </div>
        )}
      </div>
      <PositionReasonLines section={section} />
    </section>
  );
}

const SCREEN_SIDE_OF_KEY: Readonly<Record<string, "left" | "right">> = {
  ArrowLeft: "left",
  ArrowRight: "right",
};

/** The row's three ways in: a press on a move, a press on an extension, a key on the row. Each goes through the one
 *  apply path, which confirms only if the held design changed, so a refused tap confirms nothing. */
function usePositionActions(section: PositionSection) {
  const move = (button: PositionMoveButton) => {
    if (button.isDisabled) return;
    applyPositionAction(
      { kind: "move", side: button.domainSide },
      { kind: "move", screenSide: button.screenSide },
    );
  };
  const extend = (button: PositionExtendButton) => {
    if (button.isDisabled) return;
    applyPositionAction(
      { kind: "extend", side: button.domainSide },
      { kind: "extend", widthMm: button.widthMm },
    );
  };
  const moveOnKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    // A held key repeats: one press is one swap, however long the finger stays down.
    if (event.repeat) return;
    const screenSide = SCREEN_SIDE_OF_KEY[event.key];
    if (screenSide === undefined) return;
    event.preventDefault();
    const button = section.moves.find((m) => m.screenSide === screenSide);
    if (button) move(button);
  };
  return { move, extend, moveOnKey };
}

function PositionMoveView({
  button,
  onPress,
}: {
  readonly button: PositionMoveButton;
  readonly onPress: (button: PositionMoveButton) => void;
}) {
  return (
    <button
      type="button"
      className={styles.positionMove}
      data-testid={`position-move-${button.screenSide}`}
      data-side={button.screenSide}
      aria-label={button.accessibleName}
      aria-disabled={button.isDisabled}
      onClick={() => {
        onPress(button);
      }}
    >
      <span className={styles.positionArrow} aria-hidden="true">
        ‹
      </span>
    </button>
  );
}

function PositionExtendView({
  button,
  extendWord,
  onPress,
}: {
  readonly button: PositionExtendButton;
  readonly extendWord: string;
  readonly onPress: (button: PositionExtendButton) => void;
}) {
  return (
    <button
      type="button"
      className={styles.positionExtend}
      data-testid={`position-extend-${button.screenSide}`}
      data-side={button.screenSide}
      aria-label={button.accessibleName}
      aria-disabled={button.isDisabled}
      onClick={() => {
        onPress(button);
      }}
    >
      <span className={styles.positionLine}>
        <span>{extendWord}</span>
        <span className={styles.positionExtendStack}>
          <span className={styles.positionAmount}>{button.label}</span>
          <ExtendArrowIcon className={styles.positionExtendArrow} />
        </span>
      </span>
    </button>
  );
}

/** A refusal's sentence is drawn here, under the row, on both shells, and never inside a pill. One line per distinct
 *  sentence, whole, prefixed by the move's arrow when only that one move carries it. `aria-hidden`: the same sentence
 *  is in the button's accessible name, which is the one copy a reader gets. */
function PositionReasonLines({
  section,
}: {
  readonly section: PositionSection;
}) {
  const lines = reasonLinesOf(section);
  if (lines.length === 0) return null;
  return (
    <div
      className={styles.positionReasons}
      aria-hidden="true"
      data-testid="position-reasons"
    >
      {lines.map((line) => (
        <p key={line.reason} className={styles.positionReason}>
          {line.side === undefined ? null : (
            <span className={styles.positionReasonArrow} data-side={line.side}>
              ‹
            </span>
          )}
          {line.reason}
        </p>
      ))}
    </div>
  );
}

interface ReasonLine {
  readonly reason: string;
  /** The one move that carries this sentence; absent when both moves or only an extension do. */
  readonly side: ScreenSide | undefined;
}

/** One line per distinct sentence, in the order the controls are drawn. A line is arrowed when exactly one of the two
 *  moves carries its sentence, whether or not an extension carries it too: only a move has an arrow to point back to,
 *  so a sentence on both moves, or on extensions alone, has none. */
function reasonLinesOf(section: PositionSection): readonly ReasonLine[] {
  const reasons = new Set(
    [...section.moves, ...section.extensions].flatMap((button) =>
      button.reason === undefined ? [] : [button.reason],
    ),
  );
  return [...reasons].map((reason) => {
    const movesWithIt = section.moves.filter((move) => move.reason === reason);
    const [only] = movesWithIt;
    return {
      reason,
      side:
        movesWithIt.length === 1 && only !== undefined
          ? only.screenSide
          : undefined,
    };
  });
}

function ReplaceSectionView({ section }: { readonly section: ReplaceSection }) {
  const insert = useConfiguratorStore((state) => state.insert);
  return (
    <section className={styles.section} data-testid="section-replace">
      <div className={styles.sectionHead}>
        <span className={styles.sectionTitle}>{section.title}</span>
        {section.countLine ? (
          <span className={styles.count} data-testid="replace-count">
            {section.countLine}
          </span>
        ) : null}
      </div>
      {/* §13.1: a row list, not a grid; at 390 px the whole strip is the tap target. */}
      <ul className={styles.rows} data-testid="replace-rows">
        {section.rows.map((row) => (
          <OfferRowView key={row.buildId} row={row} onPick={insert} />
        ))}
      </ul>
      {section.emptyLine ? (
        <p className={styles.emptyLine} data-testid="replace-empty">
          {section.emptyLine}
        </p>
      ) : null}
    </section>
  );
}

function OfferRowView({
  row,
  onPick,
}: {
  readonly row: OfferRow;
  readonly onPick: (buildId: string) => void;
}) {
  const content = useContent();
  return (
    <li>
      <button
        type="button"
        className={styles.row}
        data-testid={`offer-${row.buildId}`}
        data-current={row.isCurrent ? "true" : "false"}
        {...lockedAttributesOf(row)}
        disabled={row.isDisabled}
        onClick={() => {
          if (row.isLocked) return;
          onPick(row.buildId);
        }}
      >
        <OfferThumbnail url={row.thumbnailUrl} />
        <span className={styles.rowText}>
          <span className={styles.rowName}>{row.label}</span>
          <span className={styles.rowMeta}>{row.secondaryLine}</span>
        </span>
        {row.isLocked ? <LockIcon className={styles.rowLockIcon} /> : null}
        {row.isCurrent ? (
          <span className={styles.badge}>{content.panel.currentBadge}</span>
        ) : null}
      </button>
    </li>
  );
}

/** A locked row stays focusable and `aria-disabled` (so Tab reaches it and its reason is read), and its handler does
 * nothing; a row that is also read-only or probe-pending keeps the native `disabled` it always had, with its own
 * reason, and is marked only so the stylesheet and a test can tell it is locked. Nothing is added to an unlocked
 * row. */
function lockedAttributesOf(row: OfferRow): {
  "aria-disabled"?: true;
  "data-locked"?: "true";
} {
  if (!row.isLocked) return {};
  return row.isDisabled
    ? { "data-locked": "true" }
    : { "aria-disabled": true, "data-locked": "true" };
}

/** §13.4 requires a CSS `background-image`, not an `<img>`: an unresolved value paints an empty tile,
 *  where an `<img>` fires a failed request and shows a broken-image glyph. Decorative, so
 *  `aria-hidden`: the row already names the cabinet. */
function OfferThumbnail({ url }: { readonly url: string | undefined }) {
  return (
    <span
      className={styles.rowThumb}
      style={
        url === undefined ? undefined : { backgroundImage: `url("${url}")` }
      }
      data-testid="row-thumb"
      aria-hidden="true"
    />
  );
}

/** The shared colour control wired to the per-placement command; the store read lives here because
 *  the global settings sheet renders the same control against a pending choice (ADR 0099 decision 9). */
function CabinetFinishSection({
  section,
}: {
  readonly section: FinishSection;
}) {
  const setFinish = useConfiguratorStore((state) => state.setFinish);
  const clearFinish = useConfiguratorStore((state) => state.clearFinish);
  return (
    <FinishSectionView
      section={section}
      onPick={setFinish}
      onFollow={clearFinish}
    />
  );
}

/** ADR 0071 decision 3's three controls, chosen by `section.control` (from the material's
 *  declaration); nothing here may count chips. Exported for the global settings sheet (ADR 0099
 *  decision 9): it reads no store, because what a press writes is the caller's. */
export function FinishSectionView({
  section,
  onPick,
  onFollow,
}: {
  readonly section: FinishSection;
  readonly onPick: (finish: Finish) => void;
  /** ADR 0099 decision 8's press. Absent on the global settings sheet, which is that level, where
   *  `section.follow` is absent too. */
  readonly onFollow?: () => void;
}) {
  const follow =
    section.follow !== undefined && onFollow !== undefined
      ? { chip: section.follow, onFollow }
      : undefined;
  return section.control === "ral-picker" ? (
    <RalPickerView
      section={section}
      onPick={onPick}
      {...(follow === undefined ? {} : { follow })}
    />
  ) : (
    <PaletteSwatchView
      section={section}
      onPick={onPick}
      {...(follow === undefined ? {} : { follow })}
    />
  );
}

/** The chip and its press, which arrive together or not at all. */
interface FollowTheKitchenStep {
  readonly chip: FollowTheKitchenChip;
  readonly onFollow: () => void;
}

/** ADR 0099 decision 8's reset, on its own full-width row under the colour control, never inside the
 *  scrolling chip row where it could scroll out of sight. It uses `.followRow`, not `.swatch`, so
 *  swatch styling cannot make it look like a colour. */
function FollowTheKitchenButton({
  step,
  testId,
}: {
  readonly step: FollowTheKitchenStep;
  readonly testId: string;
}) {
  return (
    <button
      type="button"
      className={styles.followRow}
      data-testid={testId}
      data-follow="true"
      aria-pressed={step.chip.isActive}
      disabled={step.chip.isDisabled}
      onClick={step.onFollow}
    >
      <span className={styles.followRowLabel}>{step.chip.label}</span>
      {step.chip.detail === undefined ? null : (
        <span className={styles.followRowDetail}>{step.chip.detail}</span>
      )}
      <ChipReason reason={step.chip.reason} />
    </button>
  );
}

/** PAL's decors and veneer's two woods: one projection, two layouts (a full-width list, a side-by-side pair). */
function PaletteSwatchView({
  section,
  onPick,
  follow,
}: {
  readonly section: PaletteSwatchSection;
  readonly onPick: (finish: Finish) => void;
  readonly follow?: FollowTheKitchenStep;
}) {
  return (
    <section
      className={styles.section}
      data-testid="section-finish"
      data-finish-control={section.control}
    >
      <span className={styles.sectionTitle}>{section.title}</span>
      <div
        // Chosen from the declared shape, never from how many chips arrived.
        className={
          section.control === "decor-list" ? styles.chipRow : styles.woodPair
        }
        data-testid="colour-options"
      >
        {section.chips.map((chip) => (
          <SwatchButton key={chip.value} chip={chip} onPick={onPick} />
        ))}
      </div>
      {/* Outside `colour-options` so the way back does not scroll away with the colours. */}
      {follow === undefined ? null : (
        <FollowTheKitchenButton step={follow} testId="finish-follow-kitchen" />
      )}
      <p className={styles.note}>{section.note}</p>
    </section>
  );
}

/** Paints from the adapter's hex, published as a custom property because a stylesheet cannot import
 *  a constant; a wood's grain derives from that same property, so no second colour is authored in CSS. */
function SwatchButton({
  chip,
  onPick,
}: {
  readonly chip: FinishChip;
  readonly onPick: (finish: Finish) => void;
}) {
  return (
    <button
      type="button"
      className={styles.swatch}
      style={{ "--swatch-colour": chip.swatchColor } as CSSProperties}
      data-testid={`finish-${chip.value}`}
      data-wood={chip.isWood ? "true" : "false"}
      aria-pressed={chip.isActive}
      disabled={chip.isDisabled}
      onClick={() => {
        onPick(chip.finish);
      }}
    >
      <span className={styles.swatchColor} aria-hidden="true" />
      <span className={styles.swatchLabel}>{chip.label}</span>
      <ChipReason reason={chip.reason} />
    </button>
  );
}

/** MDF's control: a native colour input. The value is lower-cased before it is written: `FinishSchema`
 *  admits both cases and no reader case-folds (ADR 0081 decision 1), so `#ECEEEB` and `#eceeeb`
 *  would be two different colours. */
function RalPickerView({
  section,
  onPick,
  follow,
}: {
  readonly section: RalPickerSection;
  readonly onPick: (finish: Finish) => void;
  readonly follow?: FollowTheKitchenStep;
}) {
  return (
    <section
      className={styles.section}
      data-testid="section-finish"
      data-finish-control="ral-picker"
    >
      <span className={styles.sectionTitle}>{section.title}</span>
      <label className={styles.picker}>
        <input
          type="color"
          className={styles.pickerInput}
          data-testid="finish-colour-picker"
          value={section.value}
          disabled={section.isDisabled}
          onChange={(event) => {
            onPick(freeColourFinish(event.target.value.toLowerCase()));
          }}
        />
        <span className={styles.pickerLabel}>{section.label}</span>
      </label>
      {/* Without this an MDF cabinet has no way to stop choosing: every hex is a choice. */}
      {follow === undefined ? null : (
        <FollowTheKitchenButton step={follow} testId="finish-follow-kitchen" />
      )}
      <ChipReason reason={section.reason} />
      <p className={styles.note}>{section.note}</p>
    </section>
  );
}

function HandleSectionView({ section }: { readonly section: HandleSection }) {
  const setHandle = useConfiguratorStore((state) => state.setHandle);
  const clearHandle = useConfiguratorStore((state) => state.clearHandle);
  return (
    <section className={styles.section} data-testid="section-handle">
      <span className={styles.sectionTitle}>{section.title}</span>
      <div className={styles.chipRow}>
        {section.chips.map((chip) => (
          <button
            key={chip.value}
            type="button"
            className={styles.chip}
            data-testid={`handle-${chip.value}`}
            aria-pressed={chip.isActive}
            disabled={chip.isDisabled}
            onClick={() => {
              setHandle(chip.value);
            }}
          >
            {chip.label}
            <ChipReason reason={chip.reason} />
          </button>
        ))}
      </div>
      <FollowTheKitchenButton
        step={{ chip: section.follow, onFollow: clearHandle }}
        testId="handle-follow-kitchen"
      />
    </section>
  );
}

/** §13.1's reason for a disabled chip. A disabled button is not focusable, so the reason must be
 *  readable without reaching the control. */
function ChipReason({ reason }: { readonly reason: string | undefined }) {
  if (reason === undefined) return null;
  return <span className={styles.chipReason}>{reason}</span>;
}

/** §9's width control, in two shapes (ADR 0035 decision 3); the model's `control` picks one. */
function WidthSectionView({ section }: { readonly section: WidthSection }) {
  return section.control === "stepper" ? (
    <WidthStepperView section={section} />
  ) : (
    <WidthChoiceView section={section} />
  );
}

/** ADR 0035 decision 1's `+50` / `−50`. The width is an `<output>` between the buttons, so a screen
 *  reader announces a step. A button at a bound stays mounted and disabled with its reason, never
 *  removed. */
function WidthStepperView({
  section,
}: {
  readonly section: WidthStepperSection;
}) {
  const setWidth = useConfiguratorStore((state) => state.setWidth);
  return (
    <section className={styles.section} data-testid="section-width">
      <div className={styles.sectionHead}>
        <span className={styles.sectionTitle}>{section.title}</span>
      </div>
      <div className={styles.stepper}>
        <WidthStepView step={section.steps[0]} onStep={setWidth} />
        <output className={styles.stepperValue} data-testid="width-value">
          {section.valueLabel}
        </output>
        <WidthStepView step={section.steps[1]} onStep={setWidth} />
      </div>
      <p className={styles.note}>{section.note}</p>
    </section>
  );
}

function WidthStepView({
  step,
  onStep,
}: {
  readonly step: WidthStepButton;
  readonly onStep: (widthMm: number) => void;
}) {
  return (
    <button
      type="button"
      className={styles.widthStep}
      data-testid={`width-step-${step.direction}`}
      // `aria-label` replaces the contents in the accessible name, so it goes only on an enabled
      // button; a disabled one must announce its reason.
      {...(step.reason === undefined ? { "aria-label": step.ariaLabel } : {})}
      disabled={step.isDisabled}
      onClick={() => {
        onStep(step.widthMm);
      }}
    >
      {step.label}
      <ChipReason reason={step.reason} />
    </button>
  );
}

/** ADR 0035 decision 3's discrete choice, for widths that are genuinely a set. `state` drives styling
 *  only; clickability (`isDisabled`) and the reason are the model's. */
function WidthChoiceView({
  section,
}: {
  readonly section: WidthChoiceSection;
}) {
  const setWidth = useConfiguratorStore((state) => state.setWidth);
  return (
    <section className={styles.section} data-testid="section-width">
      <div className={styles.sectionHead}>
        <span className={styles.sectionTitle}>{section.title}</span>
        <span className={styles.widthValue} data-testid="width-value">
          {section.valueLabel}
        </span>
      </div>
      <div className={styles.chipRow}>
        {section.chips.map((chip) => (
          <button
            key={chip.widthMm}
            type="button"
            className={styles.widthChip}
            data-testid={`width-${String(chip.widthMm)}`}
            data-state={chip.state}
            aria-pressed={chip.state === "active"}
            disabled={chip.isDisabled}
            onClick={() => {
              setWidth(chip.widthMm);
            }}
          >
            {chip.label}
            <ChipReason reason={chip.reason} />
          </button>
        ))}
      </div>
      <p className={styles.note}>{section.note}</p>
    </section>
  );
}
