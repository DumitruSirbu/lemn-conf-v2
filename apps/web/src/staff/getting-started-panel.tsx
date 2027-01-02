"use client";

import { useId, type ReactNode } from "react";

import {
  gettingStartedStepsOf,
  type GettingStartedProgress,
  type GettingStartedStep,
} from "@lemnaria/configurator-domain";

import { useCopyText } from "@/done/use-copy-text";
import type { AppLocale } from "@/i18n/routing";
import { useStaffKitchensCopy } from "@/i18n/use-content";

import styles from "./getting-started-panel.module.css";
import { staffPathOf } from "./staff-paths";

// The first-run steps of a new organization's kitchens page (see the M20 W3 plan, D1 to D9). It stores nothing and asks
// for nothing: the server's facts and the list's own answer say which steps are open, and a step is drawn or absent,
// never ticked. The links are plain anchors, so that drawing the panel prefetches nothing.

export function GettingStartedPanel({
  locale,
  facts,
  sentKitchenTotal,
}: GettingStartedProgress & { readonly locale: AppLocale }) {
  const copy = useStaffKitchensCopy().gettingStarted;
  const titleId = useId();
  const steps = gettingStartedStepsOf({ facts, sentKitchenTotal });
  if (facts === undefined || steps.length === 0) return null;
  const drawn: Readonly<Record<GettingStartedStep, ReactNode>> = {
    prices: <PricesStep key="prices" locale={locale} />,
    preset: <PresetStep key="preset" locale={locale} />,
    share: <ShareStep key="share" shareLink={facts.shareLink} />,
  };
  return (
    <section
      className={styles.panel}
      aria-labelledby={titleId}
      data-testid="getting-started-panel"
    >
      <h2 id={titleId} className={styles.title}>
        {copy.title}
      </h2>
      <p className={styles.text}>{copy.intro}</p>
      <ol className={styles.steps}>{steps.map((step) => drawn[step])}</ol>
    </section>
  );
}

function PricesStep({ locale }: { readonly locale: AppLocale }) {
  const copy = useStaffKitchensCopy().gettingStarted;
  return (
    <li className={styles.step} data-testid="getting-started-prices">
      <h3 className={styles.stepTitle}>{copy.pricesTitle}</h3>
      <p className={styles.text}>{copy.pricesBody}</p>
      <a className={styles.action} href={staffPathOf(locale, "cabinets")}>
        {copy.pricesLink}
      </a>
    </li>
  );
}

/** Relative, so it stays on the host the staff session is held for: a kitchen is saved as a preset only there. */
function PresetStep({ locale }: { readonly locale: AppLocale }) {
  const copy = useStaffKitchensCopy().gettingStarted;
  return (
    <li className={styles.step} data-testid="getting-started-preset">
      <h3 className={styles.stepTitle}>{copy.presetTitle}</h3>
      <p className={styles.text}>{copy.presetBody}</p>
      <a className={styles.action} href={`/${locale}/configurator/room`}>
        {copy.presetLink}
      </a>
    </li>
  );
}

/** The link is shown whole, as the server wrote it: it is what a customer is sent, and what is selected when the
 *  clipboard refuses. */
function ShareStep({ shareLink }: { readonly shareLink: string }) {
  const copy = useStaffKitchensCopy().gettingStarted;
  const {
    isCopied,
    hasCopyFailed,
    copy: copyLink,
    shownTextRef,
  } = useCopyText(shareLink);
  const linkId = useId();
  const copiedWords = isCopied ? copy.shareCopied : null;
  return (
    <li className={styles.step} data-testid="getting-started-share">
      <h3 className={styles.stepTitle}>{copy.shareTitle}</h3>
      <p className={styles.text}>{copy.shareBody}</p>
      <span
        ref={shownTextRef}
        id={linkId}
        dir="ltr"
        className={styles.link}
        data-testid="getting-started-share-link"
      >
        {shareLink}
      </span>
      <button
        type="button"
        className={styles.action}
        aria-describedby={linkId}
        onClick={copyLink}
      >
        {copy.shareCopy}
      </button>
      <p role="status" className={styles.feedback}>
        {hasCopyFailed ? copy.shareCopyFailed : copiedWords}
      </p>
    </li>
  );
}
