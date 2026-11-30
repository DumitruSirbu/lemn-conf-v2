"use client";

import { useTranslations } from "next-intl";

import type { AppLocale } from "@/i18n/routing";
import { staffPathOf } from "@/staff/staff-paths";
import { createdRowKeyOfMintedId } from "@/translations/created-row-keys";

import styles from "./item-screen.module.css";
import editStyles from "./price-edit.module.css";

// The name of a row the dashboard created, shown on the row's own page **as it was written** and not editable here: its
// words, in both languages, are edited in Traduceri (M14 W6, ADR 0188 R6, owner ruling O-4). The authored Romanian stays
// the row's base text. A rename already in the stored draft is still accepted by the server and still published.

export interface CreatedNameFieldProps {
  readonly locale: AppLocale;
  /** The row's minted id: the Traduceri row is found by the key built from it. */
  readonly rowId: string;
  /** The label of the field, already in the reader's language. */
  readonly nameLabel: string;
  /** The row's authored name. */
  readonly name: string;
}

export function CreatedNameField({
  locale,
  rowId,
  nameLabel,
  name,
}: CreatedNameFieldProps) {
  const translate = useTranslations();
  const link = translationsLinkOf(locale, rowId);
  return (
    <>
      <div className={styles.words}>
        <span className={styles.wordsLabel}>{nameLabel}</span>
        <span className={styles.wordsValue}>{name}</span>
      </div>
      {link === undefined ? null : (
        <div className={styles.actions}>
          <a className={editStyles.action} data-tone="primary" href={link}>
            {translate("priceDashboard.common.translateAction")}
          </a>
        </div>
      )}
    </>
  );
}

/** Traduceri, opened on the row's name (the page takes the key as its search); none for a row with no minted id. */
function translationsLinkOf(
  locale: AppLocale,
  rowId: string,
): string | undefined {
  const search = createdRowKeyOfMintedId(rowId, "name");
  return search === undefined
    ? undefined
    : `${staffPathOf(locale, "translations")}?search=${encodeURIComponent(search)}`;
}
