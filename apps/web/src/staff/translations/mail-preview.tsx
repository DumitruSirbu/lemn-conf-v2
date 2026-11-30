"use client";

import { useEffect, useState } from "react";

import { endonymOf } from "@/i18n/locale-endonyms";
import type { AppLocale } from "@/i18n/routing";
import type { StaffTranslationsCopy } from "@/i18n/staff-translations-copy";
import type { MailPreviewWire } from "@/translations/panel-wire";

import { sendPreview } from "./translations-requests";
import styles from "./translations.module.css";

// **The e-mail as the customer will read it** (frame 2b; security read N1). The server renders the real message with the
// values typed and not yet saved, after admitting them; here its subject and its plain text are shown as React text, which
// is a text node and never markup, so nothing the typed words hold can run or load anything (A5-7). The HTML the route also
// returns is not drawn at all: a frame would inherit the page's policy and could show more than the text says.

/** How long the preview waits after the last key before it asks the server. */
export const PREVIEW_SETTLE_MS = 400;

type PreviewState =
  | { readonly kind: "pending" }
  | { readonly kind: "failed" }
  | { readonly kind: "previewed"; readonly mail: MailPreviewWire };

export interface MailPreviewProps {
  readonly mailName: string;
  readonly locale: AppLocale;
  /** The values typed and not yet saved, by e-mail field. */
  readonly fields: Readonly<Record<string, string>>;
  readonly copy: StaffTranslationsCopy;
  readonly sender: string;
}

export function MailPreview(props: MailPreviewProps) {
  const { mailName, locale, fields, copy, sender } = props;
  const [state, setState] = useState<PreviewState>({ kind: "pending" });
  const fieldsKey = JSON.stringify(fields);

  useEffect(() => {
    let isCurrent = true;
    setState({ kind: "pending" });
    const timer = setTimeout(() => {
      void sendPreview({
        mail: mailName,
        locale,
        fields: JSON.parse(fieldsKey) as Record<string, string>,
      }).then((outcome) => {
        if (!isCurrent) return;
        setState(
          outcome.kind === "succeeded" && isPreviewWire(outcome.body)
            ? { kind: "previewed", mail: outcome.body }
            : { kind: "failed" },
        );
      });
    }, PREVIEW_SETTLE_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [mailName, locale, fieldsKey]);

  return (
    <aside
      className={styles.preview}
      aria-label={copy.panel.mailPreviewTitle(endonymOf(locale))}
      lang={locale}
      data-testid="translation-mail-preview"
    >
      <h3 className={styles.previewTitle}>
        {copy.panel.mailPreviewTitle(endonymOf(locale))}
      </h3>
      <p className={styles.previewFrom}>{copy.panel.mailPreviewFrom(sender)}</p>
      <div role="status" className={styles.previewBody}>
        {state.kind === "pending" ? copy.panel.mailPreviewPending : null}
        {state.kind === "failed" ? copy.panel.mailPreviewFailed : null}
        {state.kind === "previewed" ? (
          <>
            <strong className={styles.previewSubject}>
              {state.mail.subject}
            </strong>
            <span className={styles.previewText}>{state.mail.text}</span>
          </>
        ) : null}
      </div>
      <p className={styles.previewHint}>{copy.panel.mailPreviewHint}</p>
    </aside>
  );
}

function isPreviewWire(body: unknown): body is MailPreviewWire {
  return (
    typeof body === "object" &&
    body !== null &&
    "subject" in body &&
    typeof body.subject === "string" &&
    "text" in body &&
    typeof body.text === "string"
  );
}
