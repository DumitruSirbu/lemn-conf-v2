"use client";

import type { DesignId } from "@lemnaria/configurator-domain";

import { LocaleMenu } from "@/app/configurator/configure/locale-menu";
import { Link } from "@/i18n/navigation";
import { useContent } from "@/i18n/use-content";
import { editorHref } from "@/review/design-hrefs";
import type { NamedBody } from "@/review/review-model";

import styles from "./review.module.css";

export function TopBar({ designId }: { designId: DesignId }) {
  const content = useContent();
  return (
    <header className={styles.nav}>
      <Link
        prefetch={false}
        className={styles.back}
        href={editorHref(designId)}
        aria-label={content.configure.backAction}
        data-testid="review-back"
      >
        <span aria-hidden="true">‹</span>
      </Link>
      <span className={styles.navTitle} data-testid="review-top-bar-title">
        {content.reviewScreen.topBarTitle}
      </span>
      {/* The menu's cell carries the editor's rule under it, which the review's taller bar would show floating. */}
      <div className={styles.localeSlot}>
        <LocaleMenu />
      </div>
    </header>
  );
}

/** The bodies a refusal names, each a way to the editor with that body selected. The labels are the model's. */
export function NamedBodies({
  designId,
  refusal,
  refusalSentenceId,
}: {
  readonly designId: DesignId;
  readonly refusal: { readonly bodies: readonly NamedBody[] };
  readonly refusalSentenceId: string;
}) {
  if (refusal.bodies.length === 0) return null;
  return (
    <ul
      className={styles.named}
      aria-describedby={refusalSentenceId}
      data-testid="review-named-bodies"
    >
      {refusal.bodies.map((body) => (
        <li key={body.placementId}>
          <Link
            prefetch={false}
            className={styles.namedLink}
            href={editorHref(designId, { select: body.placementId })}
          >
            {body.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}
