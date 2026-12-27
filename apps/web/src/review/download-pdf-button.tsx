"use client";

import { useEffect, useId, useRef, useState } from "react";

import styles from "@/app/d/[id]/review/review.module.css";
import { DOCUMENT_CAPTURE_TIMEOUT_MS } from "@/document/capture-document-images";
import {
  useKitchenPdf,
  type KitchenPdfState,
} from "@/document/use-kitchen-pdf";
import { useContent } from "@/i18n/use-content";
import { useDocumentCaptureState } from "@/scene/use-document-capture-state";
import { useWebGLSupport } from "@/scene/webgl-support";

/**
 * The consumer review's one action: make the kitchen's PDF and hand it over. It is off, with the sentences that say why
 * standing beside it, when the review refuses the document. It is also off while the picture is still being prepared,
 * because the pictures are drawn from it, but never for longer than the capture's own limit: after that the PDF is made
 * without them. A device with no 3D has no picture to wait for.
 *
 * When the file is made, the button gives way to a visible link to it, which is the one thing a phone's browser will
 * always follow; the file is also offered once on its own.
 */
export function DownloadPdfButton({
  reasonIds,
  organizationName,
}: {
  readonly reasonIds: readonly string[];
  readonly organizationName: string;
}) {
  const content = useContent();
  const { state, build } = useKitchenPdf(organizationName);
  const isSceneReady = useIsSceneReady();
  const failureId = useId();
  const isRefused = reasonIds.length > 0;
  const isWorking = state.kind === "preparing" || !isSceneReady;
  const sayPreparing = isWorking && !isRefused;
  const { download, preparing, failed } = content.review.document;

  if (state.kind === "ready") return <ReadyLink state={state} />;
  return (
    <div className={styles.pdfAction}>
      <span role="status" className={styles.visuallyHidden}>
        {sayPreparing ? preparing : ""}
      </span>
      {state.kind === "failed" ? (
        <p role="alert" className={styles.refusal} id={failureId}>
          {failed}
        </p>
      ) : null}
      <button
        type="button"
        className={styles.cta}
        aria-disabled={isRefused || isWorking}
        aria-describedby={describedBy(reasonIds, state, failureId)}
        data-testid="review-download-pdf"
        onClick={() => {
          if (!isRefused && !isWorking) build();
        }}
      >
        {sayPreparing ? preparing : download}
      </button>
    </div>
  );
}

function describedBy(
  reasonIds: readonly string[],
  state: KitchenPdfState,
  failureId: string,
): string | undefined {
  const ids = [...reasonIds, ...(state.kind === "failed" ? [failureId] : [])];
  return ids.length === 0 ? undefined : ids.join(" ");
}

/** True where there is no scene to wait for, where its frames can be read, or once the wait has run its course. */
function useIsSceneReady(): boolean {
  const support = useWebGLSupport();
  const capture = useDocumentCaptureState();
  const hasWaitedLongEnough = useHasWaitedForTheScene();
  return (
    support === "unsupported" || capture === "ready" || hasWaitedLongEnough
  );
}

function useHasWaitedForTheScene(): boolean {
  const [hasWaited, setHasWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setHasWaited(true);
    }, DOCUMENT_CAPTURE_TIMEOUT_MS);
    return () => {
      clearTimeout(timer);
    };
  }, []);
  return hasWaited;
}

/** The link to the made file. Focus moves to it, since the button that was pressed is gone, and the file is offered once. */
function ReadyLink({
  state,
}: {
  readonly state: Extract<KitchenPdfState, { kind: "ready" }>;
}) {
  const content = useContent();
  const linkRef = useRef<HTMLAnchorElement>(null);
  const offeredUrl = useRef<string | null>(null);

  useEffect(() => {
    linkRef.current?.focus();
    if (offeredUrl.current === state.url) return;
    offeredUrl.current = state.url;
    linkRef.current?.click();
  }, [state.url]);

  return (
    <div className={styles.pdfAction}>
      <a
        ref={linkRef}
        className={styles.cta}
        href={state.url}
        download={state.fileName}
        data-testid="review-open-pdf"
      >
        {content.review.document.open}
      </a>
    </div>
  );
}
