import { useEffect, useRef, type RefObject } from "react";

import {
  useAccountKitchensCopy,
  useStaffPresetsCopy,
} from "@/i18n/use-content";

import { useTextAfterFirstPaint } from "./staff-kitchens-states";
import type { StaffPresetWire } from "./staff-preset-wire";
import styles from "./staff-presets.module.css";
import type { ButtonRefFor } from "./use-focus-after-delete";
import type { PresetDragOfCard } from "./use-preset-drag";
import type {
  PresetFocusRequest,
  PresetMoveDirection,
} from "./use-staff-preset-order";

// `data-mark` has two jobs: the stylesheet draws a control's glyph by it, and focus is given back to a control by it.
// The edge "Mută" controls and a pending "Editează în 3D" are `aria-disabled`, never `disabled`, so they stay
// reachable and keep focus. The drag handle is for a pointer and a finger: it is named, and can hold focus when a
// drop gives it back, but it is not a tab stop, since it has no key action and the "Mută" buttons are the keyboard's
// way. The marks ("⋮⋮", "▲", "▼") are drawn by the stylesheet: no glyph is text. The picture is a plain `<img>`,
// never `next/image`, so a staff address never reaches the optimiser's cache.

/** The name stands beside the picture, so the picture adds nothing for a screen reader to say. */
const DECORATIVE_IMAGE_ALT = "";

/** What the screen lets a card do. A press of a control that cannot act (an edge, a write already out) reaches the
 *  screen's one write at a time and is ignored there. */
export interface StaffPresetControls {
  /** The preset whose move is out: its card says so. */
  readonly movingId: string | undefined;
  readonly focusRequest: PresetFocusRequest | undefined;
  readonly onMove: (presetId: string, direction: PresetMoveDirection) => void;
  readonly onToggleVisibility: (preset: StaffPresetWire) => void;
  /** False while a write is out or a `429` is held: a press on a handle then starts no drag. */
  readonly canStartDrag: () => boolean;
  /** A card dragged by its handle was released over the card at `toIndex`. */
  readonly onMoveTo: (presetId: string, toIndex: number) => void;
  /** The preset whose working copy is being made: its "Editează în 3D" is off. */
  readonly workingCopyId: string | undefined;
  /** "Editează în 3D": asks for a private working copy and opens it in the editor. */
  readonly onEditIn3d: (presetId: string) => void;
  /** Opens the close-only preview on this preset. */
  readonly onPreview: (presetId: string) => void;
  /** The ref callback of a card's "Previzualizează", so focus can go back to it when the preview closes. */
  readonly previewButtonRef: (
    presetId: string,
  ) => (button: HTMLButtonElement | null) => void;
  /** Opens the question that deletes this preset. */
  readonly onDelete: (preset: StaffPresetWire) => void;
  /** The ref callbacks of a card's "Șterge" and "Editează în 3D", so focus can go to either after the question
   *  closes. */
  readonly deleteButtonRef: ButtonRefFor;
  readonly editButtonRef: ButtonRefFor;
}

export function StaffPresetCard({
  preset,
  isFirst,
  isLast,
  controls,
  drag,
}: {
  readonly preset: StaffPresetWire;
  readonly isFirst: boolean;
  readonly isLast: boolean;
  readonly controls: StaffPresetControls;
  readonly drag: PresetDragOfCard;
}) {
  const { card: copy } = useStaffPresetsCopy();
  const name = copy.name(preset);
  const isHidden = preset.status === "hidden";
  const cardRef = useRef<HTMLLIElement>(null);
  useFocusWhenRequested(preset.id, controls.focusRequest, cardRef);
  return (
    <li
      ref={cardRef}
      className={styles.card}
      data-testid="staff-preset-card"
      data-status={preset.status}
      data-moving={controls.movingId === preset.id ? true : undefined}
      data-drag={drag.role}
    >
      <div className={styles.thumbnail}>
        <img
          src={preset.imageUrl}
          alt={DECORATIVE_IMAGE_ALT}
          className={styles.image}
          data-testid="staff-preset-image"
        />
      </div>
      <div className={styles.head}>
        <div className={styles.identity}>
          <span className={styles.position} data-testid="staff-preset-position">
            {`#${String(preset.position)}`}
          </span>
          <span
            className={styles.badge}
            data-testid="staff-preset-badge"
            data-status={preset.status}
          >
            {isHidden ? copy.badgeHidden : copy.badgeVisible}
          </span>
        </div>
        <button
          type="button"
          className={styles.handle}
          data-mark="drag"
          data-testid="staff-preset-handle"
          tabIndex={-1}
          aria-label={copy.dragNamed(name)}
          {...drag.handleProps}
        />
      </div>
      <span className={styles.name} data-testid="staff-preset-name">
        {name}
      </span>
      <span className={styles.meta} data-testid="staff-preset-meta">
        {copy.meta(preset.nameFacts)}
      </span>
      {controls.movingId === preset.id ? <MovingRow /> : null}
      {controls.workingCopyId === preset.id ? <CopyingRow /> : null}
      <button
        type="button"
        className={styles.primary}
        data-testid="staff-preset-edit"
        ref={controls.editButtonRef(preset.id)}
        aria-label={copy.editNamed(name)}
        aria-disabled={controls.workingCopyId === preset.id ? true : undefined}
        onClick={() => {
          controls.onEditIn3d(preset.id);
        }}
      >
        {copy.edit}
      </button>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.secondary}
          data-mark="up"
          data-testid="staff-preset-move-up"
          aria-label={copy.moveUpNamed(name)}
          aria-disabled={isFirst ? true : undefined}
          onClick={() => {
            controls.onMove(preset.id, "up");
          }}
        >
          {copy.moveUp}
        </button>
        <button
          type="button"
          className={styles.secondary}
          data-mark="down"
          data-testid="staff-preset-move-down"
          aria-label={copy.moveDownNamed(name)}
          aria-disabled={isLast ? true : undefined}
          onClick={() => {
            controls.onMove(preset.id, "down");
          }}
        >
          {copy.moveDown}
        </button>
      </div>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.secondary}
          data-tone="accent"
          data-testid="staff-preset-toggle"
          aria-label={isHidden ? copy.showNamed(name) : copy.hideNamed(name)}
          onClick={() => {
            controls.onToggleVisibility(preset);
          }}
        >
          {isHidden ? copy.show : copy.hide}
        </button>
        <button
          type="button"
          className={styles.secondary}
          data-testid="staff-preset-preview"
          aria-haspopup="dialog"
          aria-label={copy.previewNamed(name)}
          ref={controls.previewButtonRef(preset.id)}
          onClick={() => {
            controls.onPreview(preset.id);
          }}
        >
          {copy.preview}
        </button>
      </div>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.secondary}
          data-tone="danger"
          data-testid="staff-preset-delete"
          aria-haspopup="dialog"
          aria-label={copy.deleteNamed(name)}
          ref={controls.deleteButtonRef(preset.id)}
          onClick={() => {
            controls.onDelete(preset);
          }}
        >
          {copy.delete}
        </button>
      </div>
    </li>
  );
}

/** The moving card's own line (frame S5D). */
function MovingRow() {
  const { card: copy } = useStaffPresetsCopy();
  return <BusyRow sentence={copy.moving} />;
}

/** The card whose working copy is being made says so, in the words of the account area's own "Duplică": no frame draws
 *  this state, and it is the same act (a private copy being made). */
function CopyingRow() {
  const { duplicate } = useAccountKitchensCopy();
  return <BusyRow sentence={duplicate.pending} />;
}

/** A card's own line while a write of its own is out. Its words arrive after the first paint, so the live region it is
 *  announces them as a change and not as what it was drawn with. */
function BusyRow({ sentence }: { readonly sentence: string }) {
  const words = useTextAfterFirstPaint(sentence);
  return (
    <div className={styles.busy} role="status" data-testid="staff-preset-busy">
      <span className={styles.busyMark} aria-hidden="true" />
      {words}
    </div>
  );
}

/**
 * A move that reorders the cards may drop the focus the browser held on the pressed control (a node moved in the page is
 * blurred). When asked, focus goes back to the moved card's own button, but only if it has fallen to the page: a person who
 * has gone to another control is not taken from it.
 */
function useFocusWhenRequested(
  presetId: string,
  request: PresetFocusRequest | undefined,
  cardRef: RefObject<HTMLLIElement | null>,
): void {
  useEffect(() => {
    if (request?.presetId !== presetId) return;
    const { activeElement } = document;
    if (activeElement === null || activeElement === document.body) {
      const button = cardRef.current?.querySelector<HTMLButtonElement>(
        `[data-mark="${request.control}"]`,
      );
      button?.focus();
    }
  }, [cardRef, presetId, request]);
}
