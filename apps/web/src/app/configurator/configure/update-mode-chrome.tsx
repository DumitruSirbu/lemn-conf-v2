"use client";

import { useLocale } from "next-intl";
import type { ReactNode } from "react";

import { usePresetUpdateCopy } from "@/i18n/use-content";
import { staffPathOf } from "@/staff/staff-paths";

import styles from "./configure.module.css";

const BACK_GLYPH = "‹";

/** The editor's way back: the presets screen while a preset is updated, else what the screen passes (Step 1's link). */
export function EditorBackLink({
  showUpdateChrome,
  children,
}: {
  readonly showUpdateChrome: boolean;
  readonly children: ReactNode;
}) {
  return showUpdateChrome ? <PresetsBackLink /> : children;
}

/** The way out of an update: the staff list, as a plain anchor so that the press is a full page load. */
function PresetsBackLink() {
  const locale = useLocale();
  const copy = usePresetUpdateCopy();
  return (
    <a
      className={styles.presetsBack}
      href={staffPathOf(locale, "presets")}
      data-testid="presets-back"
    >
      <span aria-hidden="true">{BACK_GLYPH}</span>
      <span>{copy.presetsBack}</span>
    </a>
  );
}

/** "Editezi un preset", over the scene's top-left (the badge of frame S5H's preview). */
export function UpdateModeBadge() {
  const copy = usePresetUpdateCopy();
  return (
    <p
      className={styles.updateBadge}
      data-testid="update-badge"
      data-over-scene="true"
    >
      {copy.badge}
    </p>
  );
}
