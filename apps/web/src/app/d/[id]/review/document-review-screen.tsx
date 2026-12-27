"use client";

import type { DesignId } from "@lemnaria/configurator-domain";
import { useId, useRef, type ReactNode } from "react";

import { useKeepFocusAbove } from "@/components/use-keep-focus-above";
import { Link } from "@/i18n/navigation";
import { useContent } from "@/i18n/use-content";
import { editorHref } from "@/review/design-hrefs";
import {
  describeSaveRefusal,
  type AvailableDocumentReview,
  type DocumentRefusalView,
} from "@/review/document-review-model";
import type {
  KitchenSpecification,
  SpecificationRow,
} from "@/review/kitchen-specification";
import { DownloadPdfButton } from "@/review/download-pdf-button";
import { ReviewGroups } from "@/review/review-groups";
import type { ReviewGroupFields, ReviewRowDetail } from "@/review/review-model";
import { ReviewScene } from "@/review/review-scene";
import { useDocumentReview } from "@/review/use-document-review";
import { useWebGLSupport } from "@/scene/webgl-support";
import { useConfiguratorStore } from "@/store/configurator-store";

import { NamedBodies, TopBar } from "./review-chrome";
import styles from "./review.module.css";

/**
 * The review of a consumer organization's customer: the kitchen as words, with no price, no quote and no contact form.
 * It does not need WebGL to be useful, so a device that cannot show 3D gets the same summary without the scene, and the
 * scene is drawn only where it can be.
 */
export function DocumentReviewScreen({
  designId,
  organizationName,
}: {
  readonly designId: DesignId;
  /** The organization's own name, for the file's title property. Blank where the page gave none. */
  readonly organizationName: string;
}) {
  const review = useDocumentReview();
  const support = useWebGLSupport();
  const refusalSentenceId = useId();

  return (
    <main className={styles.screen}>
      <TopBar designId={designId} />
      <div className={styles.body}>
        {review.kind === "unavailable" ? (
          <UnavailableBody designId={designId} />
        ) : (
          <AvailableBody
            designId={designId}
            specification={review.specification}
            refusal={review.refusal}
            support={support}
            refusalSentenceId={refusalSentenceId}
          />
        )}
      </div>
      <DocumentBottomRegion
        refusal={review.refusal}
        refusalSentenceId={refusalSentenceId}
      >
        {(reasonIds) => (
          <DownloadPdfButton
            reasonIds={reasonIds}
            organizationName={organizationName}
          />
        )}
      </DocumentBottomRegion>
    </main>
  );
}

function AvailableBody({
  designId,
  specification,
  refusal,
  support,
  refusalSentenceId,
}: {
  readonly designId: DesignId;
  readonly specification: KitchenSpecification;
  readonly refusal: AvailableDocumentReview["refusal"];
  readonly support: ReturnType<typeof useWebGLSupport>;
  readonly refusalSentenceId: string;
}) {
  const content = useContent();
  const markedPlacementIds = new Set(
    refusal?.bodies.map((body) => body.placementId),
  );
  return (
    <>
      <div className={styles.head}>
        <h1 className={styles.title} data-section="title">
          {specification.title}
        </h1>
        <p className={styles.roomLine} data-section="roomLine">
          {specification.roomLine}
        </p>
      </div>
      <ReviewScene support={support} isCapturable>
        <Link
          prefetch={false}
          className={styles.view3d}
          href={editorHref(designId)}
        >
          {content.reviewScreen.view3d}
        </Link>
      </ReviewScene>
      <SettingsRow designId={designId} specification={specification} />
      <div className={styles.groups} data-section="groups">
        <ReviewGroups
          designId={designId}
          groups={groupFieldsOf(specification)}
          rowDetails={rowDetailsOf(specification)}
          markedPlacementIds={markedPlacementIds}
          refusalSentenceId={refusalSentenceId}
        />
      </div>
      {refusal === undefined ? null : (
        <NamedBodies
          designId={designId}
          refusal={refusal}
          refusalSentenceId={refusalSentenceId}
        />
      )}
    </>
  );
}

function SettingsRow({
  designId,
  specification,
}: {
  readonly designId: DesignId;
  readonly specification: KitchenSpecification;
}) {
  const content = useContent();
  return (
    <div className={styles.settingsRow} data-section="settingsRow">
      <div className={styles.settingsText}>
        <ul className={styles.specSettings} data-testid="review-settings">
          {specification.settings.map((setting) => (
            <li key={setting.key} data-setting={setting.key}>
              <span className={styles.specLabel}>{setting.label}</span>{" "}
              <span className={styles.specValue}>{setting.value}</span>
            </li>
          ))}
        </ul>
        <HardwareCounts specification={specification} />
        <span className={styles.settingsHeading}>
          {content.globalSettings.title}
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
  );
}

/** The mechanisms the kitchen carries, one counted line each. A kitchen with none has no heading either. */
function HardwareCounts({
  specification,
}: {
  readonly specification: KitchenSpecification;
}) {
  const content = useContent();
  const lines = content.hardwareCountLines(specification.hardware);
  if (lines.length === 0) return null;
  return (
    <div data-testid="review-hardware">
      <span className={styles.specLabel}>
        {content.review.hardwareCountHeading}
      </span>
      <ul className={styles.specSettings}>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

/** A kitchen with no body: no rows and no scene, only the title and the way back; the reason stands in the bottom
 *  region. */
function UnavailableBody({ designId }: { readonly designId: DesignId }) {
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
    </>
  );
}

/**
 * Pinned at the foot: why the document cannot be made, in sentences that mention no price or offer, and `children`, the
 * seam for the control that makes it. `children` is handed the ids of the sentences standing here, so a control that is
 * off can be described by them. With nothing to say and no control, no region is drawn.
 *
 * Only a premium-locked design is refused for its save status: every other status leaves the document on.
 */
export function DocumentBottomRegion({
  refusal,
  refusalSentenceId,
  children,
}: {
  readonly refusal: DocumentRefusalView | undefined;
  readonly refusalSentenceId: string;
  readonly children?: (reasonIds: readonly string[]) => ReactNode;
}) {
  const content = useContent();
  const saveStatus = useConfiguratorStore((state) => state.saveStatus);
  const saveRefusalId = useId();
  const regionRef = useRef<HTMLDivElement>(null);
  useKeepFocusAbove(regionRef);
  const saveRefusal = describeSaveRefusal(saveStatus, content);
  const reasonIds = [
    ...(refusal === undefined ? [] : [refusalSentenceId]),
    ...(saveRefusal === undefined ? [] : [saveRefusalId]),
  ];
  if (reasonIds.length === 0 && children === undefined) return null;
  return (
    <div className={styles.bottom} ref={regionRef} data-testid="review-bottom">
      {refusal === undefined ? null : (
        <p
          id={refusalSentenceId}
          className={styles.refusal}
          data-section="refusal"
        >
          {refusal.sentence}
        </p>
      )}
      {saveRefusal === undefined ? null : (
        <p
          id={saveRefusalId}
          className={styles.refusal}
          data-testid="review-save-refusal"
        >
          {saveRefusal}
        </p>
      )}
      {children === undefined ? null : (
        <div className={styles.buyRow} data-testid="review-document-action">
          {children(reasonIds)}
        </div>
      )}
    </div>
  );
}

function groupFieldsOf(
  specification: KitchenSpecification,
): readonly ReviewGroupFields[] {
  return specification.groups.map((group) => ({
    key: group.key,
    heading: group.heading,
    rows: group.rows.map((row) => ({ key: row.placementId, label: row.label })),
  }));
}

function rowDetailsOf(
  specification: KitchenSpecification,
): Readonly<Record<string, ReviewRowDetail>> {
  return Object.fromEntries(
    specification.groups
      .flatMap((group) => group.rows)
      .map((row) => [row.placementId, rowDetailOf(row)]),
  );
}

/** The two lines of a cabinet's row: its name, then its size, its own finish and its handle where it has them. */
function rowDetailOf(row: SpecificationRow): ReviewRowDetail {
  return {
    name: row.name,
    facts: [
      row.size,
      ...(row.finish === undefined ? [] : [row.finish]),
      ...(row.handle === undefined ? [] : [row.handle]),
    ],
  };
}
