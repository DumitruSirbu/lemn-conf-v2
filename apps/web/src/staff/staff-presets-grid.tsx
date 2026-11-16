import { StaffPresetCard } from "./staff-preset-card";
import type { StaffPresetWire } from "./staff-preset-wire";
import styles from "./staff-presets.module.css";

/** The cards of frame S5B in Step 1's order: four columns on a desktop, one on a phone (the stylesheet turns them on). */
export function StaffPresetsGrid({
  presets,
}: {
  readonly presets: readonly StaffPresetWire[];
}) {
  return (
    <ol className={styles.grid} role="list" data-testid="staff-presets-list">
      {presets.map((preset, index) => (
        <StaffPresetCard
          key={preset.id}
          preset={preset}
          isFirst={index === 0}
          isLast={index === presets.length - 1}
        />
      ))}
    </ol>
  );
}
