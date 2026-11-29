// @vitest-environment happy-dom
import { KITCHEN_L_DESIGN, type DesignId } from "@lemnaria/configurator-domain";
import { act, createElement } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/configurator/configure/configure-screen", () =>
  import("../support/design-page-first-frame").then((world) =>
    world.configureScreenProbeModule(),
  ),
);

import { HydrateAndConfigure } from "@/app/d/[id]/hydrate-and-configure";
import { usePresetAuthoring } from "@/preset/preset-authoring-store";
import { useConfiguratorStore } from "@/store/configurator-store";

import { presetTargetFor } from "../support/design-page-first-frame";

const DESIGN_A = "design-a" as DesignId;
const DESIGN_B = "design-b" as DesignId;
const TARGET_A = presetTargetFor("preset-a", 4);
const TARGET_B = presetTargetFor("preset-b", 9);

let container: HTMLDivElement;
let root: Root | undefined;
let consoleError: ReturnType<typeof vi.spyOn>;
let recoverableErrors: unknown[];

interface Answer {
  readonly canWrite: boolean;
  readonly presetToUpdate: unknown;
}

function responseFor(designId: DesignId, answer: Answer): Response {
  return Response.json({
    id: designId,
    design: KITCHEN_L_DESIGN,
    revision: "1",
    canWrite: answer.canWrite,
    canAuthorPresets: true,
    presetToUpdate: answer.presetToUpdate,
  });
}

/** Every request to `GET /api/designs/{id}`, each answered by the test when it chooses. */
function holdEveryRead() {
  const reads: {
    readonly designId: DesignId;
    readonly answer: (answer: Answer) => void;
  }[] = [];
  vi.stubGlobal("fetch", (url: string) => {
    const designId = url.includes(DESIGN_B) ? DESIGN_B : DESIGN_A;
    return new Promise<Response>((resolve) => {
      reads.push({
        designId,
        answer: (answer) => {
          resolve(responseFor(designId, answer));
        },
      });
    });
  });
  return reads;
}

function elementFor(designId: DesignId, presetUpdateCandidate: boolean) {
  return createElement(HydrateAndConfigure, {
    design: KITCHEN_L_DESIGN,
    designId,
    revision: "1",
    presetUpdateCandidate,
  });
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

function holdTheDesignAsWritable(designId: DesignId): void {
  useConfiguratorStore.getState().hydrate({
    design: KITCHEN_L_DESIGN,
    designId,
    revision: "1",
    canWrite: true,
  });
}

beforeEach(() => {
  useConfiguratorStore.setState(useConfiguratorStore.getInitialState());
  usePresetAuthoring.setState(usePresetAuthoring.getInitialState());
  container = document.createElement("div");
  document.body.append(container);
  consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  recoverableErrors = [];
});

afterEach(() => {
  if (root !== undefined) {
    const mounted = root;
    act(() => {
      mounted.unmount();
    });
  }
  root = undefined;
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The server's render: `window` is undefined, as in Node, so the hydrator writes no store (ADR 0133 decision 4). */
function serverFrameOf(
  designId: DesignId,
  presetUpdateCandidate: boolean,
): string {
  const browserWindow: unknown = globalThis.window;
  vi.stubGlobal("window", undefined);
  try {
    return renderToString(elementFor(designId, presetUpdateCandidate));
  } finally {
    vi.stubGlobal("window", browserWindow);
  }
}

async function hydrateServerFrameOf(
  serverCandidate: boolean,
  clientCandidate: boolean,
): Promise<void> {
  container.innerHTML = serverFrameOf(DESIGN_A, serverCandidate);
  expect(useConfiguratorStore.getState().designId).not.toBe(DESIGN_A);
  await act(async () => {
    root = hydrateRoot(container, elementFor(DESIGN_A, clientCandidate), {
      onRecoverableError: (error) => recoverableErrors.push(error),
    });
    await Promise.resolve();
  });
  await settle();
}

describe("hydrating the server's first frame", () => {
  it("draws update mode on the server and keeps it through hydration with no mismatch", async () => {
    holdEveryRead();
    await hydrateServerFrameOf(true, true);
    const serverHtml = '<span data-update-candidate="true"></span>';

    expect(container.innerHTML).toBe(serverHtml);
    expect(recoverableErrors).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("keeps it when the browser's session store already holds the design as writable", async () => {
    holdEveryRead();
    container.innerHTML = serverFrameOf(DESIGN_A, true);
    expect(useConfiguratorStore.getState().designId).not.toBe(DESIGN_A);
    holdTheDesignAsWritable(DESIGN_A);

    await act(async () => {
      root = hydrateRoot(container, elementFor(DESIGN_A, true), {
        onRecoverableError: (error) => recoverableErrors.push(error),
      });
      await Promise.resolve();
    });
    await settle();

    expect(container.innerHTML).toBe(
      '<span data-update-candidate="true"></span>',
    );
    expect(recoverableErrors).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("keeps the plain frame a visitor was served, with no mismatch", async () => {
    holdEveryRead();

    await hydrateServerFrameOf(false, false);

    expect(container.innerHTML).toBe(
      '<span data-update-candidate="false"></span>',
    );
    expect(recoverableErrors).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("keeps the first frame when the probe then answers that there is no target (the hint is not undone by the answer)", async () => {
    const reads = holdEveryRead();
    await hydrateServerFrameOf(true, true);

    await act(async () => {
      for (const read of reads) {
        read.answer({ canWrite: true, presetToUpdate: null });
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(container.innerHTML).toBe(
      '<span data-update-candidate="true"></span>',
    );
    expect(usePresetAuthoring.getState().presetToUpdate).toBeNull();
  });

  it("reports a server frame and a client first render that disagree, so the checks above can fail", async () => {
    holdEveryRead();

    await hydrateServerFrameOf(false, true);

    const noticedTheMismatch =
      recoverableErrors.length > 0 || consoleError.mock.calls.length > 0;
    expect(noticedTheMismatch).toBe(true);
  });
});

describe("the two probes and the store", () => {
  it("asks once for a design the page loads in full, and keeps the answer", async () => {
    const reads = holdEveryRead();
    root = createRoot(container);
    act(() => {
      root?.render(elementFor(DESIGN_A, true));
    });

    await act(async () => {
      reads[0]?.answer({ canWrite: true, presetToUpdate: TARGET_A });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(reads).toHaveLength(1);
    expect(usePresetAuthoring.getState()).toMatchObject({
      designId: DESIGN_A,
      presetToUpdate: TARGET_A,
    });
  });

  it("asks once for a design the session already holds as writable, and keeps the answer", async () => {
    holdTheDesignAsWritable(DESIGN_A);
    const reads = holdEveryRead();
    root = createRoot(container);
    act(() => {
      root?.render(elementFor(DESIGN_A, true));
    });

    await act(async () => {
      reads[0]?.answer({ canWrite: true, presetToUpdate: TARGET_A });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(reads).toHaveLength(1);
    expect(usePresetAuthoring.getState()).toMatchObject({
      designId: DESIGN_A,
      presetToUpdate: TARGET_A,
    });
  });

  it("does not let a late answer for the design left behind replace the design now shown", async () => {
    holdTheDesignAsWritable(DESIGN_A);
    const reads = holdEveryRead();
    root = createRoot(container);
    act(() => {
      root?.render(elementFor(DESIGN_A, true));
    });
    act(() => {
      root?.render(elementFor(DESIGN_B, false));
    });
    const readForA = reads.find((read) => read.designId === DESIGN_A);
    const readForB = reads.find((read) => read.designId === DESIGN_B);

    await act(async () => {
      readForB?.answer({ canWrite: true, presetToUpdate: TARGET_B });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => {
      readForA?.answer({ canWrite: true, presetToUpdate: TARGET_A });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(usePresetAuthoring.getState()).toMatchObject({
      designId: DESIGN_B,
      presetToUpdate: TARGET_B,
    });
  });

  it("does not let a late write-access answer for a design left behind replace the design now shown", async () => {
    const reads = holdEveryRead();
    root = createRoot(container);
    act(() => {
      root?.render(elementFor(DESIGN_A, true));
    });
    act(() => {
      root?.render(elementFor(DESIGN_B, false));
    });
    const readForA = reads.find((read) => read.designId === DESIGN_A);
    const readForB = reads.find((read) => read.designId === DESIGN_B);

    await act(async () => {
      readForB?.answer({ canWrite: true, presetToUpdate: TARGET_B });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => {
      readForA?.answer({ canWrite: true, presetToUpdate: TARGET_A });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(usePresetAuthoring.getState()).toMatchObject({
      designId: DESIGN_B,
      presetToUpdate: TARGET_B,
    });
  });

  it("never reports the previous design's target as the next design's when the next design's read fails", async () => {
    root = createRoot(container);
    holdTheDesignAsWritable(DESIGN_A);
    usePresetAuthoring.getState().record({
      designId: DESIGN_A,
      canAuthorPresets: true,
      presetToUpdate: TARGET_A,
    });
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));

    act(() => {
      root?.render(elementFor(DESIGN_B, false));
    });
    await settle();

    const held = usePresetAuthoring.getState();
    const targetHeldForB =
      held.designId === DESIGN_B ? held.presetToUpdate : null;
    expect(targetHeldForB).toBeNull();
  });
});
