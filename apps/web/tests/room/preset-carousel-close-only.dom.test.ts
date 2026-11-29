// @vitest-environment happy-dom
// The Preview pop-up in its close-only mode (M13 P-9): the carousel with no Select and no copy status. The mode it has
// when no mode is named, Step 1's, is the M8D files' to pin; this file pins only what the new mode changes.
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PresetCarouselDialog,
  type PresetSlide,
} from "@/room/preset-carousel-dialog";

import roMessages from "../../src/messages/ro.json";

const SLIDES: readonly PresetSlide[] = ["One", "Two", "Three"].map((name) => ({
  id: `slide-${name}`,
  name,
  imageUrl: `/image/${name}`,
  isAdjusted: false,
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

function mountCloseOnly(
  slides: readonly PresetSlide[],
  onClose: () => void = () => undefined,
  onShownChange: (presetId: string) => void = () => undefined,
): void {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "ro",
        messages: roMessages,
        timeZone: "Europe/Chisinau",
        children: createElement("main", null, [
          createElement(PresetCarouselDialog, {
            key: "dialog",
            mode: "close-only",
            slides,
            startIndex: 0,
            closeLabel: "Close it",
            titleOf: (name: string) => `Preview: ${name}`,
            onShownChange,
            onClose,
          }),
        ]),
      }),
    );
  });
}

function byTestId(testId: string): HTMLElement | null {
  return container.querySelector(`[data-testid="${testId}"]`);
}

describe("the Preview pop-up in close-only mode", () => {
  it("draws the caller's closing button in the place of Select, and no Select", () => {
    mountCloseOnly(SLIDES);

    expect(byTestId("preset-carousel-select")).toBeNull();
    expect(byTestId("preset-carousel-close-action")?.textContent).toBe(
      "Close it",
    );
  });

  it("titles the slide with the caller's words and keeps the carousel's counter and arrows", () => {
    mountCloseOnly(SLIDES);

    expect(byTestId("preset-carousel-name")?.textContent).toBe("Preview: One");
    expect(byTestId("preset-carousel-position")?.textContent).toBe("1 / 3");
    expect(byTestId("preset-carousel-next")).not.toBeNull();
  });

  it("focuses the closing button on open and closes when it is pressed", () => {
    const onClose = vi.fn();
    mountCloseOnly(SLIDES, onClose);

    expect(document.activeElement).toBe(
      byTestId("preset-carousel-close-action"),
    );
    act(() => {
      byTestId("preset-carousel-close-action")?.click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps focus on the closing button when the last slide is reached with the arrow that had it", () => {
    mountCloseOnly(SLIDES.slice(0, 2));
    const next = byTestId("preset-carousel-next");

    act(() => {
      next?.focus();
      next?.click();
    });

    expect(byTestId("preset-carousel-name")?.textContent).toBe("Preview: Two");
    expect(document.activeElement).toBe(
      byTestId("preset-carousel-close-action"),
    );
  });

  it("closes itself, rather than draw nothing over an inert page, when the list is emptied under it", () => {
    const onClose = vi.fn();
    mountCloseOnly(SLIDES, onClose);

    mountCloseOnly([], onClose);

    expect(onClose).toHaveBeenCalled();
  });

  it("leaves Step 1's pop-up to its own way out when its slides are emptied: nothing closes it mid-copy", () => {
    const onClose = vi.fn();

    act(() => {
      root.render(
        createElement(NextIntlClientProvider, {
          locale: "ro",
          messages: roMessages,
          timeZone: "Europe/Chisinau",
          children: createElement(PresetCarouselDialog, {
            slides: [],
            startIndex: 0,
            copyStatus: "saving",
            onSelect: () => undefined,
            onSlideChange: () => undefined,
            onClose,
          }),
        }),
      );
    });

    expect(onClose).not.toHaveBeenCalled();
  });

  it("stays on the slide it shows when the slides are reordered under it", () => {
    mountCloseOnly(SLIDES);
    act(() => {
      byTestId("preset-carousel-next")?.click();
    });

    mountCloseOnly([...SLIDES].reverse());

    expect(byTestId("preset-carousel-name")?.textContent).toBe("Preview: Two");
  });

  it("tells the caller the id of the slide a person steps to", () => {
    const onShownChange = vi.fn();
    mountCloseOnly(SLIDES, undefined, onShownChange);

    act(() => {
      byTestId("preset-carousel-next")?.click();
    });

    expect(onShownChange).toHaveBeenCalledExactlyOnceWith("slide-Two");
  });

  it("stays at the same place when the slide on screen is dropped from the list", () => {
    mountCloseOnly(SLIDES);
    act(() => {
      byTestId("preset-carousel-next")?.click();
    });

    mountCloseOnly(
      [SLIDES[0], SLIDES[2]].filter((slide) => slide !== undefined),
    );

    expect(byTestId("preset-carousel-name")?.textContent).toBe(
      "Preview: Three",
    );
    expect(byTestId("preset-carousel-position")?.textContent).toBe("2 / 2");
  });

  it("falls back to the last slide when the list is now shorter than the place it was at", () => {
    mountCloseOnly(SLIDES);
    act(() => {
      byTestId("preset-carousel-next")?.click();
      byTestId("preset-carousel-next")?.click();
    });

    mountCloseOnly(SLIDES.slice(0, 2));

    expect(byTestId("preset-carousel-name")?.textContent).toBe("Preview: Two");
  });

  it("shows no status line sentence, since nothing is ever written", () => {
    mountCloseOnly(SLIDES);

    expect(byTestId("preset-carousel-status")?.textContent).toBe("");
  });
});
