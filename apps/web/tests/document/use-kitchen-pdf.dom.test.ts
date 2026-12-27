// @vitest-environment happy-dom
//
// One press of the button, as a hook: one build at a time, one read of the design, a link that stands for that design
// alone, an address that is revoked when the link is withdrawn, rebuilt over or left behind, and a failure that can be
// tried again. The build itself (font, pictures, writer) is a stub the test finishes by hand; it has its own tests.
import {
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  KITCHEN_L_DESIGN,
  type Design,
} from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface Pending {
  readonly input: import("@/document/build-kitchen-pdf").BuildKitchenPdfInput;
  readonly succeed: (isMissingPictures?: boolean) => void;
  readonly fail: () => void;
}

const builds = vi.hoisted(() => ({ pending: [] as Pending[] }));

vi.mock("@/i18n/use-content", async () => {
  const { ro } = await import("../support/romanian-content");
  return { useContent: () => ro };
});
vi.mock("@/document/build-kitchen-pdf", () => ({
  buildKitchenPdf: (
    input: import("@/document/build-kitchen-pdf").BuildKitchenPdfInput,
  ) =>
    new Promise((resolve, reject) => {
      builds.pending.push({
        input,
        succeed: (isMissingPictures = false) => {
          resolve({
            blob: new Blob(["%PDF"]),
            fileName: "bucatarie-2026-12-27.pdf",
            isMissingPictures,
          });
        },
        fail: () => {
          reject(new Error("the build failed"));
        },
      });
    }),
}));

import { useKitchenPdf } from "@/document/use-kitchen-pdf";
import { MissingConsumerCatalogueError } from "@/review/use-document-review";
import { useConfiguratorStore } from "@/store/configurator-store";

import { createFakeProbeFactory } from "../support/fake-body-probe";
import { flushPromises, renderHook } from "../support/render-hook";
import roMessages from "../../src/messages/ro.json";

let hydrations = 0;
let addresses = 0;
const created = vi.fn<(blob: Blob) => string>();
const revoked = vi.fn<(url: string) => void>();

function hydrate(design: Design): void {
  const store = useConfiguratorStore.getState();
  store.attachBodyProbe(createFakeProbeFactory());
  store.hydrate({
    design,
    designId: `kitchen-pdf-${String((hydrations += 1))}`,
    revision: "1",
    canWrite: true,
  });
}

const ANOTHER_DESIGN: Design = {
  ...KITCHEN_L_DESIGN,
  placements: KITCHEN_L_DESIGN.placements.slice(1),
};

function inIntl(children: ReactNode): ReactNode {
  return createElement(NextIntlClientProvider, {
    locale: "ro",
    messages: roMessages,
    children,
  });
}

function mount(catalogue = CONSUMER_WHOLE_KITCHEN_CATALOGUE) {
  return renderHook(() => useKitchenPdf(), inIntl, undefined, catalogue);
}

function press(rendered: ReturnType<typeof mount>): void {
  act(() => {
    rendered.result.current.build();
  });
}

async function finish(
  index: number,
  how: "succeed" | "fail" = "succeed",
  isMissingPictures = false,
) {
  await act(async () => {
    if (how === "succeed") builds.pending[index]?.succeed(isMissingPictures);
    else builds.pending[index]?.fail();
    await Promise.resolve();
  });
  await flushPromises();
}

beforeEach(() => {
  builds.pending.length = 0;
  created.mockReset();
  revoked.mockReset();
  created.mockImplementation(() => `blob:kitchen-${String((addresses += 1))}`);
  vi.stubGlobal("URL", {
    createObjectURL: created,
    revokeObjectURL: revoked,
  });
  hydrate(KITCHEN_L_DESIGN);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("useKitchenPdf", () => {
  it("starts idle, prepares on the press and is ready with the link and the file name when the build ends", async () => {
    const rendered = mount();
    expect(rendered.result.current.state).toEqual({ kind: "idle" });

    press(rendered);
    expect(rendered.result.current.state).toEqual({ kind: "preparing" });
    await finish(0);

    expect(rendered.result.current.state).toMatchObject({
      kind: "ready",
      fileName: "bucatarie-2026-12-27.pdf",
    });
    expect(created).toHaveBeenCalledTimes(1);
    rendered.unmount();
  });

  it("says whether the file lacks a picture, as the build reported it", async () => {
    const rendered = mount();
    press(rendered);
    await finish(0, "succeed", true);

    expect(rendered.result.current.state).toMatchObject({
      kind: "ready",
      isMissingPictures: true,
    });
    rendered.unmount();
  });

  it("starts one build at a time: a second press while preparing does nothing", () => {
    const rendered = mount();

    press(rendered);
    press(rendered);

    expect(builds.pending).toHaveLength(1);
    rendered.unmount();
  });

  it("builds from the design the store held at the press, however the store changes while it works", async () => {
    const rendered = mount();
    const pressed = useConfiguratorStore.getState().design;

    press(rendered);
    act(() => {
      hydrate(ANOTHER_DESIGN);
    });
    await finish(0);

    expect(builds.pending[0]?.input.design).toBe(pressed);
    rendered.unmount();
  });

  it("makes no link for a kitchen that changed while it was being built, and offers the button again", async () => {
    const rendered = mount();

    press(rendered);
    act(() => {
      hydrate(ANOTHER_DESIGN);
    });
    await finish(0);

    expect(rendered.result.current.state).toEqual({ kind: "idle" });
    expect(created).not.toHaveBeenCalled();
    rendered.unmount();
  });

  it("withdraws the link, and revokes its address, when the design changes after it is ready", async () => {
    const rendered = mount();
    press(rendered);
    await finish(0);
    const state = rendered.result.current.state;
    if (state.kind !== "ready") throw new Error("the build should have ended");

    act(() => {
      hydrate(ANOTHER_DESIGN);
    });

    expect(rendered.result.current.state).toEqual({ kind: "idle" });
    expect(revoked).toHaveBeenCalledWith(state.url);
    rendered.unmount();
  });

  it("revokes the address when the page is left, and not a second time", async () => {
    const rendered = mount();
    press(rendered);
    await finish(0);
    const state = rendered.result.current.state;
    if (state.kind !== "ready") throw new Error("the build should have ended");

    rendered.unmount();

    expect(revoked).toHaveBeenCalledTimes(1);
    expect(revoked).toHaveBeenCalledWith(state.url);
  });

  it("aborts the build's signal when the page is left, and makes no address for a build that ends after", async () => {
    const rendered = mount();
    press(rendered);
    const signal = builds.pending[0]?.input.signal;

    rendered.unmount();
    await finish(0);

    expect(signal?.aborted).toBe(true);
    expect(created).not.toHaveBeenCalled();
  });

  it("says it failed, and a later press builds again", async () => {
    const rendered = mount();
    press(rendered);
    await finish(0, "fail");
    expect(rendered.result.current.state).toEqual({ kind: "failed" });

    press(rendered);
    expect(rendered.result.current.state).toEqual({ kind: "preparing" });
    await finish(1);

    expect(builds.pending).toHaveLength(2);
    expect(rendered.result.current.state.kind).toBe("ready");
    rendered.unmount();
  });

  it("revokes the address of a link that still stands when a new build starts over it", async () => {
    const rendered = mount();
    press(rendered);
    await finish(0);
    const first = rendered.result.current.state;
    if (first.kind !== "ready") throw new Error("the build should have ended");

    press(rendered);

    expect(revoked).toHaveBeenCalledWith(first.url);
    expect(rendered.result.current.state).toEqual({ kind: "preparing" });
    await finish(1);
    expect(rendered.result.current.state).toMatchObject({ kind: "ready" });
    rendered.unmount();
  });

  it("refuses loudly where the page gave it no catalogue", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {
      // React reports the error it rethrows; the expectation below is what is under test.
    });
    const rendered = renderHook(() => useKitchenPdf(), inIntl);

    expect(() => {
      act(() => {
        rendered.result.current.build();
      });
    }).toThrow(MissingConsumerCatalogueError);
    expect(builds.pending).toHaveLength(0);
    logged.mockRestore();
  });
});
