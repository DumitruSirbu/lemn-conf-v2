import { StaffPresetCard, type StaffPresetControls } from "./staff-preset-card";
import type { StaffPresetWire } from "./staff-preset-wire";
import styles from "./staff-presets.module.css";

/** The cards of frame S5B in Step 1's order: four columns on a desktop, one on a phone (the stylesheet turns them on). A
 *  card is kept by its preset's id, so a move carries the card with it and never hands its controls to another. */
export function StaffPresetsGrid({
  presets,
  controls,
}: {
  readonly presets: readonly StaffPresetWire[];
  readonly controls: StaffPresetControls;
}) {
  return (
    <ol className={styles.grid} role="list" data-testid="staff-presets-list">
      {presets.map((preset, index) => (
        <StaffPresetCard
          key={preset.id}
          preset={preset}
          isFirst={index === 0}
          isLast={index === presets.length - 1}
          controls={controls}
        />
      ))}
    </ol>
  );
}
