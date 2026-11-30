"use client";

import type { AppLocale } from "@/i18n/routing";
import type { StaffTranslationsCopy } from "@/i18n/staff-translations-copy";
import type { PanelKeyWire } from "@/translations/panel-wire";

import { ReadOnlySegments } from "./placeholder-chip";
import { readableSegmentsOf } from "./row-model";
import styles from "./translations.module.css";
import type { TextSaving, TextWrite } from "./use-text-save";

// **„De revizuit”, under the row** (frame 1; §4 rules 3 and 4). Two kinds, which may stand together: a developer changed the
// file text under the person's edit (before and now side by side, the edit below, „Păstrez editarea mea” and „Folosesc
// textul din fișiere”), or the other language of the text changed (what it said when this one was last looked at, and what
// it says now, with „Textul rămâne valabil”). Each button is one draft change; the server derives what the row becomes.

export function ReviewBlocks({
  rowId,
  keyWire,
  locale,
  title,
  copy,
  saving,
}: {
  readonly rowId: string;
  readonly keyWire: PanelKeyWire;
  readonly locale: AppLocale;
  /** What names the key where a row holds several (an e-mail's fields); empty for a row of one key. */
  readonly title: string | undefined;
  readonly copy: StaffTranslationsCopy;
  readonly saving: TextSaving;
}) {
  const review = keyWire.review[locale];
  if (review === null) return null;
  const act = (kind: "keep" | "reset" | "confirm") => {
    const write: TextWrite = {
      rowId,
      key: keyWire.key,
      locale,
      change: { kind },
    };
    void saving.write([write]);
  };
  return (
    <div
      className={styles.review}
      data-testid="translation-review"
      lang={locale}
    >
      {title === undefined ? null : (
        <code className={styles.reviewKey}>{title}</code>
      )}
      {review.file === null ? null : (
        <FileChange
          file={review.file}
          locale={locale}
          copy={copy}
          onKeep={() => {
            act("keep");
          }}
          onUseFiles={() => {
            act("reset");
          }}
        />
      )}
      {review.other === null ? null : (
        <OtherChange
          other={review.other}
          copy={copy}
          onConfirm={() => {
            act("confirm");
          }}
        />
      )}
    </div>
  );
}

function FileChange({
  file,
  locale,
  copy,
  onKeep,
  onUseFiles,
}: {
  readonly file: NonNullable<
    NonNullable<PanelKeyWire["review"][AppLocale]>["file"]
  >;
  readonly locale: AppLocale;
  readonly copy: StaffTranslationsCopy;
  readonly onKeep: () => void;
  readonly onUseFiles: () => void;
}) {
  const { review } = copy.row;
  return (
    <section className={styles.reviewPart} data-kind="file">
      <h3 className={styles.reviewHeading}>
        {review.fileHeading(copy.language.languageOn[locale])}
      </h3>
      <p className={styles.reviewWhy}>{review.fileWhy}</p>
      <Comparison
        before={file.before}
        now={file.now}
        beforeLabel={review.before}
        nowLabel={review.now}
        locale={locale}
        copy={copy}
      />
      <p className={styles.reviewMine}>
        <strong>{review.mine}</strong>{" "}
        <TextOf text={file.mine} locale={locale} copy={copy} />
      </p>
      <div className={styles.reviewActions}>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={onKeep}
        >
          {review.keepMine}
        </button>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={onUseFiles}
        >
          {review.useFiles}
        </button>
      </div>
    </section>
  );
}

function OtherChange({
  other,
  copy,
  onConfirm,
}: {
  readonly other: NonNullable<
    NonNullable<PanelKeyWire["review"][AppLocale]>["other"]
  >;
  readonly copy: StaffTranslationsCopy;
  readonly onConfirm: () => void;
}) {
  const { review } = copy.row;
  return (
    <section className={styles.reviewPart} data-kind="other">
      <h3 className={styles.reviewHeading}>
        {review.otherHeading(copy.language.languageOn[other.language])}
      </h3>
      <p className={styles.reviewWhy}>{review.otherWhy}</p>
      <Comparison
        before={other.before}
        now={other.now}
        beforeLabel={review.before}
        nowLabel={review.nowOther}
        locale={other.language}
        copy={copy}
      />
      <div className={styles.reviewActions}>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={onConfirm}
        >
          {review.stillValid}
        </button>
      </div>
    </section>
  );
}

function Comparison({
  before,
  now,
  beforeLabel,
  nowLabel,
  locale,
  copy,
}: {
  readonly before: string | null;
  readonly now: string | null;
  readonly beforeLabel: string;
  readonly nowLabel: string;
  readonly locale: AppLocale;
  readonly copy: StaffTranslationsCopy;
}) {
  return (
    <div className={styles.comparison}>
      <div className={styles.comparisonColumn}>
        <span className={styles.comparisonLabel}>{beforeLabel}</span>
        <span lang={locale}>
          <TextOf text={before} locale={locale} copy={copy} />
        </span>
      </div>
      <div className={styles.comparisonColumn} data-side="now">
        <span className={styles.comparisonLabel}>{nowLabel}</span>
        <span lang={locale}>
          <TextOf text={now} locale={locale} copy={copy} />
        </span>
      </div>
    </div>
  );
}

/** A text drawn as it reads, chips and all; „(lipsă)” where a language had none. */
export function TextOf({
  text,
  locale,
  copy,
}: {
  readonly text: string | null;
  readonly locale: AppLocale;
  readonly copy: StaffTranslationsCopy;
}) {
  if (text === null) return <span>{copy.dialogs.publish.noPreviousText}</span>;
  return (
    <ReadOnlySegments
      segments={readableSegmentsOf(text, locale)}
      words={copy.row}
    />
  );
}
