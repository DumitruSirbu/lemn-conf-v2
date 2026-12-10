"use client";

// The camera chips over the scene (ADR 0130 D9). On the phone the row folds to the left, to the chip of the view shown,
// and opens to the right onto every view, so the open-fronts switch beside it has room for its words; choosing a view
// folds it again. Desktop always draws the whole row.
import type { CameraPresetId } from "@lemnaria/three-adapter";

import { useContent } from "@/i18n/use-content";

import styles from "./configure.module.css";

/** Where the stylesheet stops folding the row (`configure.module.css`, its desktop block). */
const PHONE_QUERY = "(max-width: 899.98px)";

export interface CameraPresetRowProps {
  readonly presetIds: readonly CameraPresetId[];
  readonly shownPresetId: CameraPresetId;
  readonly isBelowBadge: boolean;
  readonly isOpen: boolean;
  readonly onOpenChange: (isOpen: boolean) => void;
  readonly onStandAt: (presetId: CameraPresetId) => void;
}

export function CameraPresetRow(props: CameraPresetRowProps) {
  const content = useContent().configure;

  return (
    <div
      className={styles.presets}
      data-below-badge={props.isBelowBadge}
      data-open={props.isOpen}
      data-over-scene="true"
    >
      <div
        className={styles.presetChips}
        data-over-scene="true"
        role="group"
        aria-label={content.cameraGroupLabel}
      >
        {props.presetIds.map((presetId) => (
          <button
            key={presetId}
            type="button"
            className={styles.preset}
            aria-pressed={presetId === props.shownPresetId}
            onClick={() => {
              chooseView(props, presetId);
            }}
          >
            {content.cameraPresets[presetId]}
          </button>
        ))}
      </div>
      <button
        type="button"
        className={styles.presetFold}
        aria-expanded={props.isOpen}
        aria-label={
          props.isOpen ? content.cameraRowCollapse : content.cameraRowExpand
        }
        title={
          props.isOpen ? content.cameraRowCollapse : content.cameraRowExpand
        }
        data-testid="camera-row-fold"
        onClick={() => {
          props.onOpenChange(!props.isOpen);
        }}
      >
        <ChevronGlyph isPointingLeft={props.isOpen} />
      </button>
    </div>
  );
}

/** Every tap stands the camera at its view, the shown one included (which brings an orbited camera back). On the
 *  phone the folded row shows only the shown view's chip, so a tap on it also opens or folds the row; any other
 *  choice folds it. */
function chooseView(
  props: CameraPresetRowProps,
  presetId: CameraPresetId,
): void {
  props.onStandAt(presetId);
  if (!window.matchMedia(PHONE_QUERY).matches) return;
  const isShown = presetId === props.shownPresetId;
  props.onOpenChange(isShown ? !props.isOpen : false);
}

function ChevronGlyph({
  isPointingLeft,
}: {
  readonly isPointingLeft: boolean;
}) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d={isPointingLeft ? "M10 3.5L5.5 8l4.5 4.5" : "M6 3.5L10.5 8 6 12.5"}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
