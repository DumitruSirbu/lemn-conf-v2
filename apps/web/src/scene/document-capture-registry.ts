// What a document's images are drawn from (M21 W7 S4): the one view-only canvas that offered itself, and whether its
// scene has settled. Separate from the preset thumbnail's registry (`capture-scene-image.ts`), which the editor's
// canvas feeds and which a document must never reach. A module-level singleton as that one is: the screen that asks is
// not in the canvas's tree.
import type { StillShot } from "./still-shot";

/** A canvas that can draw stills for a document. `draw` is synchronous and restores the live frame before it returns. */
export interface DocumentSnapshotter {
  readonly draw: (shot: StillShot) => HTMLCanvasElement;
  readonly isContextLost: () => boolean;
}

/** `absent`: no capturable canvas is mounted. `settling`: one is, and its camera has not landed and drawn the frames
 *  that follow. `ready`: its frames can be read. */
export type DocumentCaptureState = "absent" | "settling" | "ready";

let snapshotter: DocumentSnapshotter | null = null;
let isSceneSettled = false;
let isReady = false;
const listeners = new Set<() => void>();

/** Registered by the mounted capturable canvas and withdrawn when it unmounts, which also clears what it settled. */
export function registerDocumentSnapshotter(
  next: DocumentSnapshotter,
): () => void {
  snapshotter = next;
  isReady = false;
  notify();
  return () => {
    if (snapshotter !== next) return;
    snapshotter = null;
    isSceneSettled = false;
    isReady = false;
    notify();
  };
}

/** The scene's camera has landed. Kept even if it arrives before the canvas registers, and only a withdrawal clears it. */
export function markDocumentSceneSettled(): void {
  isSceneSettled = true;
}

export function hasDocumentSceneSettled(): boolean {
  return isSceneSettled;
}

/** The frames after the settle have been drawn: the registered canvas can be read. */
export function markDocumentCaptureReady(): void {
  if (snapshotter === null) return;
  isReady = true;
  notify();
}

export function documentCaptureState(): DocumentCaptureState {
  if (snapshotter === null) return "absent";
  return isReady ? "ready" : "settling";
}

export function subscribeDocumentCapture(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify(): void {
  for (const listener of [...listeners]) listener();
}

/** The registered canvas, whether or not it is ready. */
export function currentDocumentSnapshotter(): DocumentSnapshotter | null {
  return snapshotter;
}

export interface ReadyWait {
  readonly timeoutMs: number;
  readonly signal?: AbortSignal | undefined;
}

/**
 * The canvas once it is ready, or `null`: at once when none is mounted, and otherwise when it unmounts, the wait
 * times out or `signal` aborts. It always settles, so a page that is hidden (no frames) or left (the canvas gone)
 * cannot hang a capture.
 */
export function waitForReadySnapshotter(
  wait: ReadyWait,
): Promise<DocumentSnapshotter | null> {
  if (documentCaptureState() === "absent") return Promise.resolve(null);
  return new Promise((resolve) => {
    const finish = (answer: DocumentSnapshotter | null): void => {
      clearTimeout(timer);
      unsubscribe();
      wait.signal?.removeEventListener("abort", giveUp);
      resolve(answer);
    };
    const giveUp = (): void => {
      finish(null);
    };
    const check = (): void => {
      const state = documentCaptureState();
      if (state === "ready") finish(snapshotter);
      else if (state === "absent") finish(null);
    };
    const unsubscribe = subscribeDocumentCapture(check);
    const timer = setTimeout(giveUp, wait.timeoutMs);
    wait.signal?.addEventListener("abort", giveUp);
    if (wait.signal?.aborted) giveUp();
    else check();
  });
}
