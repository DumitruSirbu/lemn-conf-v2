"use client";

import { useId } from "react";
import { createPortal } from "react-dom";

import { AccountDialog } from "@/account/account-dialog";
import { FormNotice } from "@/account/account-form-parts";
import { useStaffPresetsCopy } from "@/i18n/use-content";

import type { StaffPresetWire } from "./staff-preset-wire";
import styles from "./staff-presets.module.css";
import type { StaffPresetDelete } from "./use-staff-preset-delete";

// The question of a card's "Șterge" (M13 P-19, frames S5I and S5I2 for the focus and the keys, S3E for the colour). It
// opens on "Anulează", names the preset as its card does and shows its picture, says the deletion is final and points
// to "Ascunde" as the way that can be taken back. Its confirmation is red because it deletes. While the request is out
// the confirmation reads "Se șterge…" and is `aria-busy`; the dialog's own actions keep their boxes. Nothing in it
// offers an undo.

/** The picture stands beside the name, so it adds nothing for a screen reader to say. */
const DECORATIVE_IMAGE_ALT = "";

/** Drawn into the frame's `<main>`, as the dialog asks, so the rest of the page goes inert; mounted only while a
 *  preset is being asked about, so it is never part of the server's page. */
export function StaffPresetDeleteDialog({
  deletion,
}: {
  readonly deletion: StaffPresetDelete;
}) {
  const { target } = deletion;
  if (target === undefined) return null;
  return createPortal(
    <DeleteQuestion preset={target} deletion={deletion} />,
    document.querySelector("main") ?? document.body,
  );
}

function DeleteQuestion({
  preset,
  deletion,
}: {
  readonly preset: StaffPresetWire;
  readonly deletion: StaffPresetDelete;
}) {
  const { deletion: copy } = useStaffPresetsCopy();
  const summaryId = useId();
  return (
    <AccountDialog
      kind="destructive"
      title={copy.title}
      description={copy.body}
      alsoDescribedById={summaryId}
      confirm={{
        label: copy.confirm,
        busyLabel: copy.busy,
        isBusy: deletion.isBusy,
        onPress: deletion.confirm,
      }}
      cancel={{ label: copy.cancel, onPress: deletion.close }}
      returnFocusFallbackRef={deletion.returnFocusFallbackRef}
    >
      <PresetSummary id={summaryId} preset={preset} />
      {deletion.hasFailed ? (
        <FormNotice tone="error" title={copy.failedTitle}>
          {copy.failedBody}
        </FormNotice>
      ) : null}
    </AccountDialog>
  );
}

/** The preset as its card names it: its `#n`, its name and its picture. */
function PresetSummary({
  id,
  preset,
}: {
  readonly id: string;
  readonly preset: StaffPresetWire;
}) {
  const { card } = useStaffPresetsCopy();
  return (
    <div
      id={id}
      className={styles.deleteSummary}
      data-testid="staff-preset-delete-summary"
    >
      <span className={styles.deleteThumbnail}>
        <img
          src={preset.imageUrl}
          alt={DECORATIVE_IMAGE_ALT}
          className={styles.image}
          data-testid="staff-preset-delete-image"
        />
      </span>
      <span className={styles.deleteIdentity}>
        <span className={styles.position}>{`#${String(preset.position)}`}</span>
        <span className={styles.name}>{card.name(preset)}</span>
      </span>
    </div>
  );
}
