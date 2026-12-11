"use client";

import { useContent } from "@/i18n/use-content";
import { useConfiguratorStore } from "@/store/configurator-store";

import styles from "./open-fronts-toggle.module.css";
import { useOpenFronts } from "./open-fronts-store";

/**
 * The switch into the open-fronts view, over the scene. On, a tap on a cabinet opens or closes it (its doors swing,
 * its drawers run out, a lift-up flap rises) instead of opening the editing panel, and one chip opens or closes every
 * cabinet at once. Off, everything is closed and a tap selects again.
 *
 * Turning it on clears the selection, so the panel and the selection marks are not left over a cabinet the next tap
 * would open rather than edit.
 */
export function OpenFrontsToggle({
  isBelowBadge,
  isHiddenOnPhone = false,
}: {
  isBelowBadge: boolean;
  /** The phone's camera row is open across the scene's top (`camera-preset-row.tsx`) and takes this row's place. */
  isHiddenOnPhone?: boolean;
}) {
  const content = useContent().configure.openFronts;
  const isOpenMode = useOpenFronts((state) => state.isOpenMode);
  const hasAnyOpen = useOpenFronts((state) => state.openIds.size > 0);
  const setOpenMode = useOpenFronts((state) => state.setOpenMode);
  const openAll = useOpenFronts((state) => state.openAll);
  const closeAll = useOpenFronts((state) => state.closeAll);
  const deselect = useConfiguratorStore((state) => state.deselect);

  return (
    <div
      className={styles.group}
      data-hidden-on-phone={isHiddenOnPhone}
      data-open-mode={isOpenMode}
      data-over-scene="true"
      data-below-badge={isBelowBadge}
    >
      <button
        type="button"
        role="switch"
        aria-checked={isOpenMode}
        className={styles.toggle}
        data-testid="open-fronts-toggle"
        onClick={() => {
          if (!isOpenMode) deselect();
          setOpenMode(!isOpenMode);
        }}
      >
        <DoorIcon isOpen={isOpenMode} />
        <span className={styles.toggleLabel}>{content.toggle}</span>
        <span className={styles.track} aria-hidden="true">
          <span className={styles.thumb} />
        </span>
      </button>
      {isOpenMode && (
        <button
          type="button"
          className={styles.all}
          data-testid="open-fronts-all"
          title={hasAnyOpen ? content.closeAll : content.openAll}
          onClick={() => {
            if (hasAnyOpen) closeAll();
            else
              openAll(
                useConfiguratorStore
                  .getState()
                  .records.map((record) => record.id),
              );
          }}
        >
          <PairIcon isOpen={!hasAnyOpen} />
          <span className={styles.label}>
            {hasAnyOpen ? content.closeAll : content.openAll}
          </span>
        </button>
      )}
    </div>
  );
}

/** The hint the scene's bottom stack shows while the view is on, in place of the orbit hint. */
export function useOpenFrontsHint(): string | null {
  const content = useContent().configure.openFronts;
  const isOpenMode = useOpenFronts((state) => state.isOpenMode);
  return isOpenMode ? content.hint : null;
}

/** The open-all chip's icon on the phone, where its words do not fit: a pair of doors, drawn as the action does — open
 *  for "open all", shut for "close all". */
function PairIcon({ isOpen }: { isOpen: boolean }) {
  return (
    <svg
      className={styles.pairIcon}
      viewBox="0 0 20 20"
      width="16"
      height="16"
      aria-hidden="true"
    >
      <rect
        x="2.5"
        y="2.5"
        width="15"
        height="15"
        rx="1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      {isOpen ? (
        <path
          d="M2.5 2.5 L6.5 4.5 L6.5 19 L2.5 17.5 Z M17.5 2.5 L13.5 4.5 L13.5 19 L17.5 17.5 Z"
          fill="currentColor"
          fillOpacity="0.18"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      ) : (
        <line
          x1="10"
          y1="2.5"
          x2="10"
          y2="17.5"
          stroke="currentColor"
          strokeWidth="1.4"
        />
      )}
    </svg>
  );
}

function DoorIcon({ isOpen }: { isOpen: boolean }) {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 20 20"
      width="16"
      height="16"
      aria-hidden="true"
    >
      <rect
        x="3"
        y="2.5"
        width="14"
        height="15"
        rx="1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      {isOpen ? (
        <path
          d="M3 2.5 L9.5 5 L9.5 19 L3 17.5 Z"
          fill="currentColor"
          fillOpacity="0.18"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      ) : (
        <line
          x1="10"
          y1="2.5"
          x2="10"
          y2="17.5"
          stroke="currentColor"
          strokeWidth="1.4"
        />
      )}
    </svg>
  );
}
