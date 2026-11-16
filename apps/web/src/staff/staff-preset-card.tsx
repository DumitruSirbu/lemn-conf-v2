import { useStaffPresetsCopy } from "@/i18n/use-content";

import type { StaffPresetWire } from "./staff-preset-wire";
import styles from "./staff-presets.module.css";

// The edge "Mută" controls are `aria-disabled`, never `disabled`, so they stay reachable. The marks ("⋮⋮", "▲", "▼")
// are drawn by the stylesheet: no glyph is text. The picture is a plain `<img>`, never `next/image`, so a staff
// address never reaches the optimiser's cache.

/** The name stands beside the picture, so the picture adds nothing for a screen reader to say. */
const DECORATIVE_IMAGE_ALT = "";

export function StaffPresetCard({
  preset,
  isFirst,
  isLast,
}: {
  readonly preset: StaffPresetWire;
  readonly isFirst: boolean;
  readonly isLast: boolean;
}) {
  const { card: copy } = useStaffPresetsCopy();
  const name = copy.name(preset);
  const isHidden = preset.status === "hidden";
  return (
    <li
      className={styles.card}
      data-testid="staff-preset-card"
      data-status={preset.status}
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
          aria-label={copy.dragNamed(name)}
        />
      </div>
      <span className={styles.name} data-testid="staff-preset-name">
        {name}
      </span>
      <span className={styles.meta} data-testid="staff-preset-meta">
        {copy.meta(preset.nameFacts)}
      </span>
      <button
        type="button"
        className={styles.primary}
        aria-label={copy.editNamed(name)}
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
        >
          {copy.moveDown}
        </button>
      </div>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.secondary}
          data-tone="accent"
          aria-label={isHidden ? copy.showNamed(name) : copy.hideNamed(name)}
        >
          {isHidden ? copy.show : copy.hide}
        </button>
        <button
          type="button"
          className={styles.secondary}
          aria-label={copy.previewNamed(name)}
        >
          {copy.preview}
        </button>
      </div>
    </li>
  );
}
