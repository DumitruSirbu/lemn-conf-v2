"use client";

import type { DesignId } from "@lemnaria/configurator-domain";
import { useId, useRef } from "react";

import { useKeepFocusAbove } from "@/components/use-keep-focus-above";
import { WebGLUnavailable } from "@/components/webgl-unavailable";
import { Link } from "@/i18n/navigation";
import { useContent } from "@/i18n/use-content";
import { OpenEditorLink } from "@/review/open-editor-link";
import { editorHref } from "@/review/design-hrefs";
import { listWholeKitchenRows } from "@/price/price-breakdown-model";
import { usePriceDisplay, useReviewMode } from "@/price/price-book-provider";
import { ReviewGroups, ReviewWholeKitchenRows } from "@/review/review-groups";
import {
  type AvailableReview,
  type ReviewView,
  type PriceFreeReview,
  priceFreeWholeKitchenRows,
  refusalSentenceOf,
  type RefusedSubmit,
} from "@/review/review-model";
import { ReviewScene } from "@/review/review-scene";
import { useReview } from "@/review/use-review";
import { useSaveWait, type SaveWait } from "@/review/use-save-wait";
import { useWebGLSupport } from "@/scene/webgl-support";

import { DocumentReviewScreen } from "./document-review-screen";
import { NamedBodies, TopBar } from "./review-chrome";

import styles from "./review.module.css";

/**
 * The review of the design the store holds, by what the organization's page decided it is for: a quote
 * (`QuoteReviewScreen`) or a PDF of the kitchen (`DocumentReviewScreen`). The two are separate components so each calls
 * its own hooks unconditionally, and the PDF one never prices the design.
 */
export function ReviewScreen({
  designId,
  organizationName,
}: {
  designId: DesignId;
  /** Given only for a consumer organization, whose document carries it; a quote screen has no use for it. */
  organizationName?: string | undefined;
}) {
  return useReviewMode() === "pdf" ? (
    <DocumentReviewScreen
      designId={designId}
      organizationName={organizationName ?? ""}
    />
  ) : (
    <QuoteReviewScreen designId={designId} />
  );
}

/**
 * The review of a manufacturer's customer (frames 3A and 3B). On a device that cannot show the kitchen it is the
 * editor's own exit and nothing of the review, since a price would be offered for a configuration that cannot be
 * seen; while that is still being asked it is the editor's loading line and no figure.
 */
function QuoteReviewScreen({ designId }: { designId: DesignId }) {
  const content = useContent();
  const support = useWebGLSupport();

  if (support === "unsupported") return <WebGLUnavailable />;
  if (support === "probing") {
    return (
      <main className={styles.screen}>
        <p className={styles.loading}>{content.configure.loading}</p>
      </main>
    );
  }
  return <ReviewPage designId={designId} />;
}

function ReviewPage({ designId }: { designId: DesignId }) {
  const review = useReview();
  const refusalSentenceId = useId();
  const saveWaitSentenceId = useId();
  const saveWait = useSaveWait();

  return (
    <main className={styles.screen}>
      <TopBar designId={designId} />
      <div className={styles.body}>
        {review.kind === "unavailable" ? (
          <UnavailableBody
            designId={designId}
            submit={review.submit}
            refusalSentenceId={refusalSentenceId}
          />
        ) : (
          <AvailableBody
            designId={designId}
            review={review}
            refusalSentenceId={refusalSentenceId}
          />
        )}
      </div>
      <BottomRegion
        review={review}
        refusalSentenceId={refusalSentenceId}
        saveWait={saveWait}
        saveWaitSentenceId={saveWaitSentenceId}
        designId={designId}
      />
    </main>
  );
}

interface BodyProps {
  readonly designId: DesignId;
  readonly refusalSentenceId: string;
}

/** The sections in `REVIEW_READING_ORDER`, each tagged with its name; the scene and the named bodies are the
 *  screen's own and carry no tag. */
function AvailableBody({
  designId,
  review,
  refusalSentenceId,
}: BodyProps & { readonly review: AvailableReview | PriceFreeReview }) {
  const content = useContent();
  const wholeKitchenRows =
    review.kind === "available"
      ? listWholeKitchenRows(review)
      : priceFreeWholeKitchenRows(review);
  const markedPlacementIds = new Set(
    review.submit.kind === "refused"
      ? review.submit.bodies.map((body) => body.placementId)
      : [],
  );
  return (
    <>
      <div className={styles.head}>
        <h1 className={styles.title} data-section="title">
          {review.title}
        </h1>
        <p className={styles.roomLine} data-section="roomLine">
          {review.roomLine}
        </p>
      </div>
      <ReviewScene support="supported">
        <Link
          prefetch={false}
          className={styles.view3d}
          href={editorHref(designId)}
        >
          {content.reviewScreen.view3d}
        </Link>
      </ReviewScene>
      <div className={styles.settingsRow} data-section="settingsRow">
        <div className={styles.settingsText}>
          <span className={styles.settingsNames}>
            {review.settingsRow.settings.map((setting) => (
              <span key={setting}>{setting}</span>
            ))}
          </span>
          <span className={styles.settingsHeading}>
            {review.settingsRow.heading}
          </span>
        </div>
        <Link
          prefetch={false}
          className={styles.action}
          href={editorHref(designId, { settings: "open" })}
        >
          {content.reviewScreen.changeSettings}
        </Link>
      </div>
      <div className={styles.groups} data-section="groups">
        <ReviewGroups
          designId={designId}
          groups={review.groups}
          rowDetails={review.rowDetails}
          markedPlacementIds={markedPlacementIds}
          refusalSentenceId={refusalSentenceId}
        />
      </div>
      <div data-section="wholeKitchenRows">
        <ReviewWholeKitchenRows rows={wholeKitchenRows} />
      </div>
      {review.kind === "available" ? (
        <NotIncluded lines={review.notIncluded.lines} />
      ) : null}
      {review.kind === "available" ? (
        <div className={styles.disclaimer} data-section="disclaimer">
          <p className={styles.disclaimerLine}>{review.disclaimer.rounding}</p>
          <p className={styles.disclaimerLine}>{review.disclaimer.notice}</p>
        </div>
      ) : null}
      {review.submit.kind === "refused" ? (
        <NamedBodies
          designId={designId}
          refusal={review.submit}
          refusalSentenceId={refusalSentenceId}
        />
      ) : null}
    </>
  );
}

/** A review that cannot be shown: no figure, no zero, no rows, no not-included block and no scene, only why and the
 *  way back. */
function UnavailableBody({
  designId,
  submit,
  refusalSentenceId,
}: BodyProps & { readonly submit: RefusedSubmit }) {
  const content = useContent();
  return (
    <>
      <div className={styles.head}>
        <h1 className={styles.title}>{content.review.title}</h1>
      </div>
      <Link
        prefetch={false}
        className={styles.unavailableBack}
        href={editorHref(designId)}
        data-testid="review-unavailable-back"
      >
        {content.configure.backAction}
      </Link>
      <NamedBodies
        designId={designId}
        refusal={submit}
        refusalSentenceId={refusalSentenceId}
      />
    </>
  );
}

function NotIncluded({ lines }: { readonly lines: readonly string[] }) {
  const content = useContent();
  const headingId = useId();
  return (
    <section
      className={styles.notIncluded}
      aria-labelledby={headingId}
      data-section="notIncluded"
    >
      <h2 id={headingId} className={styles.notIncludedHeading}>
        {content.priceBreakdown.notIncluded}
      </h2>
      {lines.map((line) => (
        <p key={line} className={styles.notIncludedLine}>
          {line}
        </p>
      ))}
    </section>
  );
}

/** Pinned: the flagged total's sentence when flagged, the refusal's when refused, the save's while it is owed, the
 *  figure, the call to action. The call to action is never off without a sentence standing in this same region. */
function BottomRegion({
  review,
  refusalSentenceId,
  saveWait,
  saveWaitSentenceId,
  designId,
}: {
  readonly review: ReviewView;
  readonly refusalSentenceId: string;
  readonly saveWait: SaveWait;
  readonly saveWaitSentenceId: string;
  readonly designId: DesignId;
}) {
  const content = useContent();
  const display = usePriceDisplay();
  const submit = review.submit;
  const regionRef = useRef<HTMLDivElement>(null);
  useKeepFocusAbove(regionRef);
  return (
    <div className={styles.bottom} ref={regionRef} data-testid="review-bottom">
      {review.kind === "available" && review.overflowWarning !== undefined ? (
        <p className={styles.flagged} data-section="overflowWarning">
          {review.overflowWarning}
        </p>
      ) : null}
      {submit.kind === "refused" ? (
        <p
          id={refusalSentenceId}
          className={styles.refusal}
          data-section="refusal"
        >
          {refusalSentenceOf(content, submit.code, display)}
        </p>
      ) : null}
      {saveWait.kind === "waiting" ? (
        <p
          id={saveWaitSentenceId}
          className={saveWait.hasFailed ? styles.refusal : styles.waiting}
          data-testid="review-save-wait"
        >
          {saveWait.sentence}
        </p>
      ) : null}
      {saveWait.kind === "waiting" && saveWait.isSettledInTheEditor ? (
        <OpenEditorLink
          designId={designId}
          review={review}
          className={styles.openEditor}
          data-testid="review-open-editor"
        />
      ) : null}
      <div className={styles.buyRow}>
        {review.kind === "available" ? (
          <p className={styles.figure} data-section="figure">
            <span className={styles.figureLabel}>{review.figure.label}</span>
            <span className={styles.figureAmount}>
              {review.figure.amountText}
            </span>
          </p>
        ) : null}
        <CallToAction
          designId={designId}
          reasonIds={[
            ...(submit.kind === "refused" ? [refusalSentenceId] : []),
            ...(saveWait.kind === "waiting" ? [saveWaitSentenceId] : []),
          ]}
        />
      </div>
    </div>
  );
}

/** A link when nothing stands in its way, otherwise off and announced with the sentences that say why. */
function CallToAction({
  designId,
  reasonIds,
}: {
  readonly designId: DesignId;
  readonly reasonIds: readonly string[];
}) {
  const content = useContent();
  if (reasonIds.length === 0) {
    return (
      <Link
        className={styles.cta}
        href={`/d/${designId}/contact`}
        prefetch={false}
        data-section="callToAction"
        data-testid="review-cta"
      >
        {content.reviewScreen.callToAction}
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={styles.cta}
      aria-disabled="true"
      aria-describedby={reasonIds.join(" ")}
      data-section="callToAction"
      data-testid="review-cta"
    >
      {content.reviewScreen.callToAction}
    </button>
  );
}
