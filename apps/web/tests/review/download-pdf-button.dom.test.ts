// @vitest-environment happy-dom
//
// The consumer review's download button: off with its reasons, off while the picture it draws from is being prepared (but
// never longer than the capture's own limit, and never on a device with no 3D), a polite "preparing" while it works, a
// failure sentence with the button still there to try again, and, once the file is made, a visible link that takes focus
// and is offered once on its own. The hook that builds is a stub whose state the test sets.
import { act, createElement, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hook = vi.hoisted(() => ({
  state: {
    kind: "idle",
  } as import("@/document/use-kitchen-pdf").KitchenPdfState,
  build: vi.fn(),
  support: "supported" as "probing" | "supported" | "unsupported",
}));

vi.mock("@/i18n/use-content", async () => {
  const { ro } = await import("../support/romanian-content");
  return { useContent: () => ro };
});
vi.mock("@/document/use-kitchen-pdf", () => ({
  useKitchenPdf: () => ({ state: hook.state, build: hook.build }),
}));
vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => hook.support,
}));

import { DOCUMENT_CAPTURE_TIMEOUT_MS } from "@/document/capture-document-images";
import { SCENE_WAIT_BEFORE_IT_APPEARS_MS } from "@/review/download-pdf-button";
import { DownloadPdfButton } from "@/review/download-pdf-button";
import {
  markDocumentCaptureReady,
  registerDocumentSnapshotter,
} from "@/scene/document-capture-registry";

import roMessages from "../../src/messages/ro.json";

const clicks = vi.spyOn(HTMLAnchorElement.prototype, "click");
const DOCUMENT_WORDS = roMessages.review.document;
const SNAPSHOTTER = { draw: vi.fn(), isContextLost: () => false };

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let withdrawCanvas: (() => void) | undefined;

function render(reasonIds: readonly string[] = []): void {
  act(() => {
    root.render(
      createElement(
        StrictMode,
        null,
        createElement(DownloadPdfButton, {
          reasonIds,
        }),
      ),
    );
  });
}

function button(): HTMLElement {
  const found = container.querySelector<HTMLElement>(
    '[data-testid="review-download-pdf"]',
  );
  if (found === null) throw new Error("no button is drawn");
  return found;
}

function statusText(): string {
  return container.querySelector('[role="status"]')?.textContent ?? "";
}

function mountCanvas(): void {
  act(() => {
    withdrawCanvas = registerDocumentSnapshotter(SNAPSHOTTER);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  hook.state = { kind: "idle" };
  hook.support = "supported";
  hook.build.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  withdrawCanvas?.();
  withdrawCanvas = undefined;
  container.remove();
  vi.useRealTimers();
});

describe("the download button, before it is pressed", () => {
  it("is off, announced with the sentences that say why, when the review refuses the document", () => {
    hook.support = "unsupported";
    render(["why-one", "why-two"]);

    expect(button().getAttribute("aria-disabled")).toBe("true");
    expect(button().getAttribute("aria-describedby")).toBe("why-one why-two");
    expect(button().textContent).toBe(DOCUMENT_WORDS.download);
    act(() => {
      button().click();
    });
    expect(hook.build).not.toHaveBeenCalled();
  });

  it("is on at once on a device with no 3D, since there is no picture to wait for", () => {
    hook.support = "unsupported";
    render();

    expect(button().getAttribute("aria-disabled")).toBe("false");
    act(() => {
      button().click();
    });
    expect(hook.build).toHaveBeenCalledTimes(1);
  });

  it.each(["supported", "probing"] as const)(
    "says it is preparing, politely, and cannot be pressed while the picture is not ready (WebGL %s)",
    (support) => {
      hook.support = support;
      render();

      expect(button().getAttribute("aria-disabled")).toBe("true");
      expect(button().textContent).toBe(DOCUMENT_WORDS.preparing);
      expect(statusText()).toBe(DOCUMENT_WORDS.preparing);
      act(() => {
        button().click();
      });
      expect(hook.build).not.toHaveBeenCalled();
    },
  );

  it("stays off while the canvas is settling and goes on when its frames can be read", () => {
    render();
    mountCanvas();
    expect(button().getAttribute("aria-disabled")).toBe("true");

    act(() => {
      markDocumentCaptureReady();
    });

    expect(button().getAttribute("aria-disabled")).toBe("false");
    expect(button().textContent).toBe(DOCUMENT_WORDS.download);
    expect(statusText()).toBe("");
  });

  it("goes on after the capture's own limit even if the picture never settles, to make the PDF without pictures", () => {
    render();
    mountCanvas();

    act(() => {
      vi.advanceTimersByTime(DOCUMENT_CAPTURE_TIMEOUT_MS - 1);
    });
    expect(button().getAttribute("aria-disabled")).toBe("true");
    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(button().getAttribute("aria-disabled")).toBe("false");
  });

  it("waits up to twenty seconds from the mount for a canvas that has not appeared, as a slow phone loading the 3D needs", () => {
    render();

    act(() => {
      vi.advanceTimersByTime(SCENE_WAIT_BEFORE_IT_APPEARS_MS - 1);
    });
    expect(button().getAttribute("aria-disabled")).toBe("true");
    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(SCENE_WAIT_BEFORE_IT_APPEARS_MS).toBe(20_000);
    expect(button().getAttribute("aria-disabled")).toBe("false");
  });

  it("counts the capture's own limit from the moment the canvas appears and starts settling, not from the mount", () => {
    render();
    act(() => {
      vi.advanceTimersByTime(12_000);
    });
    mountCanvas();

    act(() => {
      vi.advanceTimersByTime(DOCUMENT_CAPTURE_TIMEOUT_MS - 1);
    });
    expect(button().getAttribute("aria-disabled")).toBe("true");
    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(button().getAttribute("aria-disabled")).toBe("false");
  });

  it("waits again for a canvas that appears after the twenty seconds, so the pictures it has not drawn yet are in the file", () => {
    render();
    act(() => {
      vi.advanceTimersByTime(SCENE_WAIT_BEFORE_IT_APPEARS_MS);
    });
    expect(button().getAttribute("aria-disabled")).toBe("false");

    mountCanvas();
    expect(button().getAttribute("aria-disabled")).toBe("true");
    act(() => {
      vi.advanceTimersByTime(DOCUMENT_CAPTURE_TIMEOUT_MS);
    });

    expect(button().getAttribute("aria-disabled")).toBe("false");
  });

  it("says why, not that it is preparing, when the document is refused while the picture is still being made", () => {
    render(["why"]);

    expect(button().textContent).toBe(DOCUMENT_WORDS.download);
    expect(statusText()).toBe("");
  });
});

describe("the download button, after the press", () => {
  beforeEach(() => {
    hook.support = "unsupported";
  });

  it("is off and says it is preparing, politely, while the file is built", () => {
    hook.state = { kind: "preparing" };
    render();

    expect(button().getAttribute("aria-disabled")).toBe("true");
    expect(button().textContent).toBe(DOCUMENT_WORDS.preparing);
    expect(statusText()).toBe(DOCUMENT_WORDS.preparing);
  });

  it("says in an alert that it failed and keeps the button there, on, to try again", () => {
    hook.state = { kind: "failed" };
    render();

    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      DOCUMENT_WORDS.failed,
    );
    expect(button().getAttribute("aria-disabled")).toBe("false");
    act(() => {
      button().click();
    });
    expect(hook.build).toHaveBeenCalledTimes(1);
  });
});

describe("the link to the made file", () => {
  beforeEach(() => {
    clicks.mockReset();
    clicks.mockImplementation(() => undefined);
    hook.support = "unsupported";
    hook.state = {
      kind: "ready",
      url: "blob:made-1",
      fileName: "bucatarie-2026-12-27.pdf",
      isMissingPictures: false,
    };
  });

  it("is a visible link that downloads under the file name, and the button is gone", () => {
    render();

    const link = container.querySelector<HTMLAnchorElement>(
      '[data-testid="review-open-pdf"]',
    );
    expect(link?.getAttribute("href")).toBe("blob:made-1");
    expect(link?.getAttribute("download")).toBe("bucatarie-2026-12-27.pdf");
    expect(link?.textContent).toBe(DOCUMENT_WORDS.open);
    expect(
      container.querySelector('[data-testid="review-download-pdf"]'),
    ).toBeNull();
  });

  it("takes focus, since the button that was pressed is gone", () => {
    render();

    expect(document.activeElement).toBe(
      container.querySelector('[data-testid="review-open-pdf"]'),
    );
  });

  it("offers the file once on its own, though a strict-mode mount runs the effect twice, and once more for a new file", () => {
    render();
    render();
    expect(clicks).toHaveBeenCalledTimes(1);

    hook.state = {
      kind: "ready",
      url: "blob:made-2",
      fileName: "bucatarie-2026-12-27.pdf",
      isMissingPictures: false,
    };
    render();
    expect(clicks).toHaveBeenCalledTimes(2);
  });
});

describe("a made file that lacks a picture", () => {
  function missingAPicture(): void {
    hook.state = {
      kind: "ready",
      url: "blob:made-1",
      fileName: "bucatarie-2026-12-27.pdf",
      isMissingPictures: true,
    };
  }

  beforeEach(() => {
    clicks.mockReset();
    clicks.mockImplementation(() => undefined);
  });

  it("keeps the download button beside the link on a device with 3D, and a second press builds again", () => {
    hook.support = "supported";
    missingAPicture();
    render();
    mountCanvas();
    act(() => {
      markDocumentCaptureReady();
    });

    expect(
      container.querySelector('[data-testid="review-open-pdf"]'),
    ).not.toBeNull();
    expect(button().textContent).toBe(DOCUMENT_WORDS.download);
    act(() => {
      button().click();
    });
    expect(hook.build).toHaveBeenCalledTimes(1);
  });

  it("offers no second button on a device with no 3D, where a second build would lack them again", () => {
    hook.support = "unsupported";
    missingAPicture();
    render();

    expect(
      container.querySelector('[data-testid="review-open-pdf"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="review-download-pdf"]'),
    ).toBeNull();
  });

  it("offers no second button for a file that has every picture", () => {
    hook.support = "supported";
    hook.state = {
      kind: "ready",
      url: "blob:made-1",
      fileName: "bucatarie-2026-12-27.pdf",
      isMissingPictures: false,
    };
    render();

    expect(
      container.querySelector('[data-testid="review-download-pdf"]'),
    ).toBeNull();
  });
});
