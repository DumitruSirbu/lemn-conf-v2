"use client";

import { cameraPresetsForRoom } from "@lemnaria/three-adapter";
import dynamic from "next/dynamic";
import { useMemo, type ReactNode } from "react";

import styles from "@/app/d/[id]/review/review.module.css";
import { useContent } from "@/i18n/use-content";
import { useCameraPreset } from "@/scene/camera-preset-store";
import { presetForRoom, type SceneView } from "@/scene/scene-view";
import type { WebGLSupportState } from "@/scene/webgl-support";
import { useConfiguratorStore } from "@/store/configurator-store";

// The view-only canvas, fetched on the screen that shows it and never rendered on the server.
const ViewOnlyKitchenCanvas = dynamic(
  () =>
    import("@/scene/kitchen-canvas").then(
      (canvasModule) => canvasModule.ViewOnlyKitchenCanvas,
    ),
  { ssr: false, loading: SceneLoading },
);

/**
 * The kitchen as the review shows it: the editor's scene with the room's own camera views as chips. It neither
 * orbits nor selects, so the views change only by the chips. It draws the design the session store holds, so the
 * screen that places it hydrates the store first, and it takes that screen's answer about WebGL rather than asking
 * again: without WebGL it renders nothing, the screen answering with the editor's exit.
 *
 * The view is the editor's remembered one (`useCameraPreset`): one camera for one customer, so a language switch
 * does not send the review back to the overview either.
 */
export function ReviewScene({
  support,
  isCapturable,
  onSettled,
  children,
}: {
  readonly support: WebGLSupportState;
  /** Offers the picture to a document that wants stills of it. Off unless the screen asks. */
  readonly isCapturable?: boolean;
  /** Told once the picture's camera has landed. */
  readonly onSettled?: () => void;
  /** Drawn over the picture, in its corner: the screen's own link into the editor. */
  readonly children?: ReactNode;
}) {
  const content = useContent();
  const room = useConfiguratorStore((state) => state.design.room);
  const presetId = useCameraPreset((state) => state.presetId);
  const standAt = useCameraPreset((state) => state.standAt);

  const view = useMemo<SceneView>(
    () => ({ kind: "preset", id: presetId }),
    [presetId],
  );
  const cameraPresets = useMemo(() => cameraPresetsForRoom(room), [room]);
  // The stored id may be one this room has outgrown; the button pressed is the one the scene actually frames.
  const resolvedPresetId = useMemo(
    () => presetForRoom(presetId, room).id,
    [presetId, room],
  );

  if (support === "unsupported") return null;

  return (
    <div className={styles.scene} data-testid="review-scene">
      <div className={styles.picture}>
        <KitchenPicture
          support={support}
          view={view}
          {...(isCapturable ? { isCapturable } : {})}
          {...(onSettled ? { onSettled } : {})}
          fallback={
            <div className={styles.sceneLoading}>
              {content.configure.loading}
            </div>
          }
        />
        {children}
      </div>
      <div
        className={styles.presets}
        role="group"
        aria-label={content.configure.cameraGroupLabel}
      >
        {cameraPresets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={styles.preset}
            aria-pressed={preset.id === resolvedPresetId}
            onClick={() => {
              standAt(preset.id);
            }}
          >
            {content.configure.cameraPresets[preset.id]}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The picture alone, with no views to choose from: the view-only canvas at `view` once WebGL is known to be there, and
 * `fallback` while it is still being asked and where it is missing. The review and the confirmation both mount it, so
 * they draw the one canvas.
 */
export function KitchenPicture({
  support,
  view,
  isCapturable,
  onSettled,
  fallback,
}: {
  readonly support: WebGLSupportState;
  readonly view: SceneView;
  /** Offers the canvas to a document that wants stills of it. Absent means no: the confirmation passes none. */
  readonly isCapturable?: boolean;
  readonly onSettled?: () => void;
  readonly fallback: ReactNode;
}) {
  return support === "supported" ? (
    <ViewOnlyKitchenCanvas
      view={view}
      {...(isCapturable ? { isCapturable } : {})}
      {...(onSettled ? { onSettled } : {})}
    />
  ) : (
    fallback
  );
}

function SceneLoading() {
  return (
    <div className={styles.sceneLoading}>{useContent().configure.loading}</div>
  );
}
