"use client";

// The one sentence under a preset dialog's content (`Presete.dc.html` `ST`): a toned box with a spinner or a glyph
// and the sentence, in a reserved 44 px area so the buttons below do not jump. The Preview pop-up and the save dialog
// both draw it.
import styles from "./preset-status-notice.module.css";

export type PresetStatusTone = "progress" | "error" | "warn" | "ok";

/** A way forward the sentence points to, drawn beside it and outside its live region. */
export interface PresetStatusLink {
  readonly label: string;
  readonly href: string;
  readonly testId: string;
}

export interface PresetStatus {
  readonly tone: PresetStatusTone;
  readonly sentence: string;
  readonly link?: PresetStatusLink;
}

/** Marks no locale has a say in: a tone is told by its glyph as well as its colour. */
const GLYPH_BY_TONE: Readonly<
  Record<Exclude<PresetStatusTone, "progress">, string>
> = {
  error: "!",
  warn: "!",
  ok: "✓",
};

/**
 * `status` is `undefined` while there is nothing to say. The live region is rendered anyway, so that it exists before
 * the sentence it will announce; its text is the sentence alone, with the mark outside it.
 */
export function PresetStatusNotice({
  status,
  testId,
}: {
  readonly status: PresetStatus | undefined;
  readonly testId: string;
}) {
  return (
    <div className={styles.area}>
      <div className={styles.notice} data-tone={status?.tone}>
        {status === undefined ? null : <Mark tone={status.tone} />}
        <p
          role="status"
          aria-live="polite"
          className={styles.sentence}
          data-testid={testId}
        >
          {status?.sentence}
        </p>
        {status?.link === undefined ? null : (
          <a
            className={styles.link}
            href={status.link.href}
            data-testid={status.link.testId}
          >
            {status.link.label}
          </a>
        )}
      </div>
    </div>
  );
}

function Mark({ tone }: { readonly tone: PresetStatusTone }) {
  if (tone === "progress") {
    return <span className={styles.spinner} aria-hidden="true" />;
  }
  return (
    <span className={styles.glyph} aria-hidden="true">
      {GLYPH_BY_TONE[tone]}
    </span>
  );
}
