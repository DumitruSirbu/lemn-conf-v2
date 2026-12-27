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
 * because the pictures are drawn from it. The wait is bounded: up to `SCENE_WAIT_BEFORE_IT_APPEARS_MS` (20 s) from the
 * mount while no canvas has appeared yet (a slow phone still loading the 3D), then the capture's own limit (5 s) from the
 * moment one begins settling; after that the PDF is made without the pictures. A device with no 3D has no picture to wait for.
 *
 * When the file is made, a visible link to it appears, which is the one thing a phone's browser will always follow; the
 * file is also offered once on its own. A file that lacks a picture, on a device that can show 3D, keeps the button beside
 * its link, so a second press can build it again with the pictures a slow phone had not finished loading the first time.
 */
export function DownloadPdfButton({
  reasonIds,
}: {
  readonly reasonIds: readonly string[];
}) {
  const isRefused = reasonIds.length > 0;
  const { state, build } = useKitchenPdf({ isRefused });
  const support = useWebGLSupport();
  const isSceneReady = useIsSceneReady();
  const isWorking = state.kind === "preparing" || !isSceneReady;
  const isButtonOffered =
    state.kind !== "ready" ||
    (state.isMissingPictures && support !== "unsupported");

  return (
    <div className={styles.pdfAction}>
      {state.kind === "ready" ? <ReadyLink state={state} /> : null}
      {isButtonOffered ? (
        <PressButton
          state={state}
          reasonIds={reasonIds}
          isOff={isRefused || isWorking}
          isPreparing={isWorking && !isRefused}
          onPress={build}
        />
      ) : null}
    </div>
  );
}

/** The button, with its polite status and, after a failure, the sentence that says so and the button there to try again. */
function PressButton({
  state,
  reasonIds,
  isOff,
  isPreparing,
  onPress,
}: {
  readonly state: KitchenPdfState;
  readonly reasonIds: readonly string[];
  readonly isOff: boolean;
  readonly isPreparing: boolean;
  readonly onPress: () => void;
}) {
  const content = useContent();
  const failureId = useId();
  const { download, preparing, failed } = content.review.document;
  const isSecondBuild = state.kind === "ready";
  return (
    <>
      <span role="status" className={styles.visuallyHidden}>
        {isPreparing ? preparing : ""}
      </span>
      {state.kind === "failed" ? (
        <p role="alert" className={styles.refusal} id={failureId}>
          {failed}
        </p>
      ) : null}
      <button
        type="button"
        className={isSecondBuild ? styles.ctaSecondary : styles.cta}
        aria-disabled={isOff}
        aria-describedby={describedBy(reasonIds, state, failureId)}
        data-testid="review-download-pdf"
        onClick={() => {
          if (!isOff) onPress();
        }}
      >
        {isPreparing ? preparing : download}
      </button>
    </>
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

/** How long a phone still loading the 3D, with no canvas yet, is waited for from the mount. */
export const SCENE_WAIT_BEFORE_IT_APPEARS_MS = 20_000;

/** True where there is no scene to wait for, where its frames can be read, or once the wait has run its course. */
function useIsSceneReady(): boolean {
  const support = useWebGLSupport();
  const capture = useDocumentCaptureState();
  const hasWaitedForCanvas = useHasElapsed(SCENE_WAIT_BEFORE_IT_APPEARS_MS);
  const hasWaitedForSettle = useHasElapsedWhile(
    DOCUMENT_CAPTURE_TIMEOUT_MS,
    capture === "settling",
  );
  if (support === "unsupported" || capture === "ready") return true;
  return capture === "absent" ? hasWaitedForCanvas : hasWaitedForSettle;
}

/** True once `waitMs` has passed since the mount. */
function useHasElapsed(waitMs: number): boolean {
  return useHasElapsedWhile(waitMs, true);
}

/** True once `waitMs` has passed with `isCounting` true throughout; a pause starts the count over. */
function useHasElapsedWhile(waitMs: number, isCounting: boolean): boolean {
  const [hasElapsed, setHasElapsed] = useState(false);
  useEffect(() => {
    if (!isCounting) return;
    const timer = setTimeout(() => {
      setHasElapsed(true);
    }, waitMs);
    return () => {
      clearTimeout(timer);
    };
  }, [waitMs, isCounting]);
  return hasElapsed;
}

/** The link to the made file. Focus moves to it, since the button that was pressed may be gone, and the file is offered once. */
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
    <a
      ref={linkRef}
      className={styles.cta}
      href={state.url}
      download={state.fileName}
      data-testid="review-open-pdf"
    >
      {content.review.document.open}
    </a>
  );
}
