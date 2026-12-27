// What a document waits on (M21 W7 S4, C-9): a canvas that is mounted, has settled and has drawn its frames. The wait
// must always end: no canvas answers at once, and a canvas that never settles, is withdrawn or is given up on ends it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  currentDocumentSnapshotter,
  documentCaptureState,
  hasDocumentSceneSettled,
  markDocumentCaptureReady,
  markDocumentSceneSettled,
  registerDocumentSnapshotter,
  subscribeDocumentCapture,
  waitForReadySnapshotter,
  type DocumentSnapshotter,
} from "@/scene/document-capture-registry";

const SNAPSHOTTER: DocumentSnapshotter = {
  draw: () => {
    throw new Error("not drawn here");
  },
  isContextLost: () => false,
};
const WAIT_MS = 5_000;

let withdraw: (() => void) | null = null;

function mount(snapshotter = SNAPSHOTTER): void {
  withdraw = registerDocumentSnapshotter(snapshotter);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  withdraw?.();
  withdraw = null;
  vi.useRealTimers();
});

describe("the state a button reads", () => {
  it("is absent with no canvas, settling once one registers, ready once it says so, absent again when it goes", () => {
    expect(documentCaptureState()).toBe("absent");

    mount();
    expect(documentCaptureState()).toBe("settling");

    markDocumentCaptureReady();
    expect(documentCaptureState()).toBe("ready");

    withdraw?.();
    expect(documentCaptureState()).toBe("absent");
  });

  it("tells a subscriber each change, and stops when it unsubscribes", () => {
    const heard = vi.fn();
    const unsubscribe = subscribeDocumentCapture(heard);

    mount();
    markDocumentCaptureReady();
    expect(heard).toHaveBeenCalledTimes(2);

    unsubscribe();
    withdraw?.();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("ignores a ready signal when no canvas is mounted", () => {
    markDocumentCaptureReady();

    expect(documentCaptureState()).toBe("absent");
  });

  it("drops a settle that arrives while no canvas is mounted, so the next canvas starts unsettled", () => {
    markDocumentSceneSettled();

    mount();

    expect(hasDocumentSceneSettled()).toBe(false);
  });

  it("does not hand the next canvas what the one before it settled and was ready for", () => {
    mount();
    markDocumentSceneSettled();
    markDocumentCaptureReady();
    withdraw?.();

    mount();

    expect(hasDocumentSceneSettled()).toBe(false);
    expect(documentCaptureState()).toBe("settling");
  });

  it("does not hand a canvas mounted while another is still registered the other's settle or readiness", () => {
    mount();
    markDocumentSceneSettled();
    markDocumentCaptureReady();

    mount();

    expect(hasDocumentSceneSettled()).toBe(false);
    expect(documentCaptureState()).toBe("settling");
  });

  it("leaves a registered canvas's settle and readiness alone when an earlier canvas withdraws late", () => {
    mount();
    const staleWithdraw = withdraw;
    withdraw = registerDocumentSnapshotter({ ...SNAPSHOTTER });
    markDocumentSceneSettled();
    markDocumentCaptureReady();

    staleWithdraw?.();

    expect(hasDocumentSceneSettled()).toBe(true);
    expect(documentCaptureState()).toBe("ready");
  });

  it("is a different canvas's to withdraw: a stale withdrawal leaves the registered one", () => {
    mount();
    const staleWithdraw = withdraw;
    const next: DocumentSnapshotter = { ...SNAPSHOTTER };
    withdraw = registerDocumentSnapshotter(next);

    staleWithdraw?.();

    expect(currentDocumentSnapshotter()).toBe(next);
  });
});

describe("waitForReadySnapshotter", () => {
  it("answers none at once when no canvas is mounted", async () => {
    await expect(waitForReadySnapshotter({ timeoutMs: WAIT_MS })).resolves.toBe(
      null,
    );
  });

  it("answers the canvas at once when it is ready", async () => {
    mount();
    markDocumentCaptureReady();

    await expect(waitForReadySnapshotter({ timeoutMs: WAIT_MS })).resolves.toBe(
      SNAPSHOTTER,
    );
  });

  it("waits for a settling canvas and answers it when it is ready", async () => {
    mount();
    const answer = waitForReadySnapshotter({ timeoutMs: WAIT_MS });
    await vi.advanceTimersByTimeAsync(WAIT_MS - 1);

    markDocumentCaptureReady();

    await expect(answer).resolves.toBe(SNAPSHOTTER);
  });

  it("answers none when the canvas has not settled by the timeout", async () => {
    mount();
    const answer = waitForReadySnapshotter({ timeoutMs: WAIT_MS });

    await vi.advanceTimersByTimeAsync(WAIT_MS);

    await expect(answer).resolves.toBe(null);
  });

  it("answers none, without waiting out the timeout, when the canvas unmounts", async () => {
    mount();
    const answer = waitForReadySnapshotter({ timeoutMs: WAIT_MS });

    withdraw?.();

    await expect(answer).resolves.toBe(null);
  });

  it("answers none when the caller aborts, and at once for a signal already aborted", async () => {
    mount();
    const controller = new AbortController();
    const answer = waitForReadySnapshotter({
      timeoutMs: WAIT_MS,
      signal: controller.signal,
    });

    controller.abort();
    await expect(answer).resolves.toBe(null);
    await expect(
      waitForReadySnapshotter({
        timeoutMs: WAIT_MS,
        signal: controller.signal,
      }),
    ).resolves.toBe(null);
  });

  it("leaves no timer and no subscriber behind once answered", async () => {
    mount();
    markDocumentCaptureReady();

    await waitForReadySnapshotter({ timeoutMs: WAIT_MS });

    expect(vi.getTimerCount()).toBe(0);
  });
});
