// @vitest-environment happy-dom
//
// M21 W7 adversarial QA, C-8, C-12, C-13, C-15 and the lifecycle of one press: the REAL consumer review screen, button,
// hook and store, with only the scene, the 3D probe, the locale menu's router and the build itself (a promise the test
// settles by hand) stubbed. The wave's own suites stub the hook under the button and the build under the hook, so
// nothing else ties "the review refuses" to "no route to a file".
import {
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  KITCHEN_L_DESIGN,
  type Design,
} from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, StrictMode, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface PendingBuild {
  readonly input: import("@/document/build-kitchen-pdf").BuildKitchenPdfInput;
  readonly succeed: (isMissingPictures?: boolean) => void;
  readonly fail: () => void;
}

const world = vi.hoisted(() => ({
  builds: [] as PendingBuild[],
  support: "unsupported" as "probing" | "supported" | "unsupported",
}));

vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => world.support,
}));
vi.mock("@/review/review-scene", () => ({
  ReviewScene: () => null,
}));
vi.mock("@/app/configurator/configure/locale-menu", () => ({
  LocaleMenu: () => null,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children?: ReactNode;
    [key: string]: unknown;
  }) =>
    createElement(
      "a",
      { href: typeof href === "string" ? href : "#", ...rest },
      children,
    ),
}));
vi.mock("@/document/build-kitchen-pdf", () => ({
  buildKitchenPdf: (
    input: import("@/document/build-kitchen-pdf").BuildKitchenPdfInput,
  ) =>
    new Promise((resolve, reject) => {
      world.builds.push({
        input,
        succeed: (isMissingPictures = false) => {
          resolve({
            blob: new Blob(["%PDF-1.3"]),
            fileName: `bucatarie-from-${input.locale}.pdf`,
            isMissingPictures,
          });
        },
        fail: () => {
          reject(new Error("the build failed"));
        },
      });
    }),
}));

import { DocumentReviewScreen } from "@/app/d/[id]/review/document-review-screen";
import { PriceBookProvider } from "@/price/price-book-provider";
import { NO_PRICE_BOOK } from "@/price/price-book-root";
import {
  markDocumentCaptureReady,
  registerDocumentSnapshotter,
} from "@/scene/document-capture-registry";
import { useConfiguratorStore } from "@/store/configurator-store";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { createFakeProbeFactory } from "../support/fake-body-probe";
import { flushPromises } from "../support/render-hook";
import { emptied, pastTheWall } from "../support/review-edits";

const FIRST_BODY_ID = KITCHEN_L_DESIGN.placements[0]?.id ?? "";
const OVERFLOWING: Design = pastTheWall(
  KITCHEN_L_DESIGN,
  new Set([FIRST_BODY_ID]),
);
const ANOTHER_FITTING_DESIGN: Design = {
  ...KITCHEN_L_DESIGN,
  placements: KITCHEN_L_DESIGN.placements.slice(1),
};
const MESSAGES = { ro: roMessages, ru: ruMessages as typeof roMessages };
type Locale = keyof typeof MESSAGES;

const anchorClicks = vi.spyOn(HTMLAnchorElement.prototype, "click");
const createdUrls: string[] = [];
const revokedUrls: string[] = [];

let container: HTMLDivElement;
let root: Root;
let hydrations = 0;
let withdrawCanvas: (() => void) | undefined;

function hydrate(design: Design): void {
  const store = useConfiguratorStore.getState();
  store.attachBodyProbe(createFakeProbeFactory());
  store.hydrate({
    design,
    designId: `qa-w7-lifecycle-${String((hydrations += 1))}`,
    revision: "1",
    canWrite: true,
  });
}

/** An edit as the editor makes it: the same room, another list of bodies, a new design object. */
function edit(design: Design): void {
  act(() => {
    hydrate(design);
  });
}

function consumerPage(book: typeof NO_PRICE_BOOK, locale: Locale): ReactNode {
  return createElement(PriceBookProvider, {
    root: book,
    display: "hidden",
    reviewMode: "pdf",
    catalogue: CONSUMER_WHOLE_KITCHEN_CATALOGUE,
    children: createElement(NextIntlClientProvider, {
      locale,
      messages: MESSAGES[locale],
      timeZone: "Europe/Chisinau",
      children: createElement(DocumentReviewScreen, {
        designId: "design-under-review",
      }),
    }),
  });
}

function page(locale: Locale, withStrictMode: boolean): ReactNode {
  const screen = consumerPage(NO_PRICE_BOOK, locale);
  return withStrictMode ? createElement(StrictMode, null, screen) : screen;
}

function mount(locale: Locale = "ro", withStrictMode = false): void {
  act(() => {
    root.render(page(locale, withStrictMode));
  });
}

function switchLanguage(locale: Locale, withStrictMode = false): void {
  act(() => {
    root.render(page(locale, withStrictMode));
  });
}

function button(): HTMLElement {
  const found = container.querySelector<HTMLElement>(
    '[data-testid="review-download-pdf"]',
  );
  if (found === null) throw new Error("no download button is drawn");
  return found;
}

function link(): HTMLAnchorElement | null {
  return container.querySelector<HTMLAnchorElement>(
    '[data-testid="review-open-pdf"]',
  );
}

function press(): void {
  act(() => {
    button().click();
  });
}

async function finish(index: number, isMissingPictures = false) {
  await act(async () => {
    world.builds[index]?.succeed(isMissingPictures);
    await Promise.resolve();
  });
  await flushPromises();
}

function liveUrls(): string[] {
  return createdUrls.filter((url) => !revokedUrls.includes(url));
}

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  world.builds.length = 0;
  world.support = "unsupported";
  createdUrls.length = 0;
  revokedUrls.length = 0;
  anchorClicks.mockReset();
  let counter = 0;
  vi.stubGlobal("URL", {
    createObjectURL: () => {
      const url = `blob:qa-${String((counter += 1))}`;
      createdUrls.push(url);
      return url;
    },
    revokeObjectURL: (url: string) => revokedUrls.push(url),
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  hydrate(KITCHEN_L_DESIGN);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  withdrawCanvas?.();
  withdrawCanvas = undefined;
  container.remove();
  vi.unstubAllGlobals();
});

describe("no route to a PDF of a refused kitchen (C-8, C-12)", () => {
  it("an empty kitchen has the button off, with its reason described, and every way of pressing it does nothing", () => {
    hydrate(emptied(KITCHEN_L_DESIGN));
    mount();

    expect(button().getAttribute("aria-disabled")).toBe("true");
    expect(button().hasAttribute("disabled")).toBe(false);
    const reasonIds = (button().getAttribute("aria-describedby") ?? "")
      .split(" ")
      .filter((id) => id !== "");
    expect(reasonIds.length).toBeGreaterThan(0);
    for (const id of reasonIds) {
      expect(container.querySelector(`[id="${id}"]`)?.textContent).not.toBe("");
    }
    act(() => {
      button().dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
      button().dispatchEvent(
        new KeyboardEvent("keyup", { key: " ", bubbles: true }),
      );
      button().click();
      button().click();
    });
    expect(world.builds).toHaveLength(0);
  });

  it("a body past its wall has the button off and no press, by pointer or by the click a key makes, starts a build", () => {
    hydrate(OVERFLOWING);
    mount();

    expect(button().getAttribute("aria-disabled")).toBe("true");
    act(() => {
      button().focus();
      button().click();
    });
    expect(world.builds).toHaveLength(0);
    expect(link()).toBeNull();
  });

  it("the same kitchen mended turns the button on again, so 'off' above is the refusal and not a broken button", () => {
    hydrate(OVERFLOWING);
    mount();
    expect(button().getAttribute("aria-disabled")).toBe("true");

    edit(KITCHEN_L_DESIGN);

    expect(button().getAttribute("aria-disabled")).toBe("false");
    press();
    expect(world.builds).toHaveLength(1);
  });

  it("a kitchen that grows a body past its wall WHILE a build runs is not handed over", async () => {
    mount();
    press();
    expect(world.builds).toHaveLength(1);

    edit(OVERFLOWING);
    await finish(0);

    expect(link()).toBeNull();
    expect(anchorClicks).not.toHaveBeenCalled();
    expect(liveUrls()).toEqual([]);
    expect(button().getAttribute("aria-disabled")).toBe("true");
  });

  it("a kitchen emptied WHILE a build runs is not handed over", async () => {
    mount();
    press();

    edit(emptied(KITCHEN_L_DESIGN));
    await finish(0);

    expect(link()).toBeNull();
    expect(anchorClicks).not.toHaveBeenCalled();
  });

  it("a premium-locked status arriving WHILE a build runs does not end in an offered, auto-clicked file (plan 3.6)", async () => {
    mount();
    press();

    act(() => {
      useConfiguratorStore.getState().setSaveStatus("premium-locked");
    });
    await finish(0);

    expect(
      container.querySelector('[data-testid="review-save-refusal"]'),
    ).not.toBeNull();
    expect(link()).toBeNull();
    expect(anchorClicks).not.toHaveBeenCalled();
  });

  it("a premium-locked status arriving AFTER the file is ready withdraws the link and its address", async () => {
    mount();
    press();
    await finish(0);
    expect(link()).not.toBeNull();

    act(() => {
      useConfiguratorStore.getState().setSaveStatus("premium-locked");
    });

    expect(link()).toBeNull();
    expect(liveUrls()).toEqual([]);
  });

  it("a premium-locked status before the press has the button off and a press builds nothing", () => {
    act(() => {
      useConfiguratorStore.getState().setSaveStatus("premium-locked");
    });
    mount();

    expect(button().getAttribute("aria-disabled")).toBe("true");
    press();
    expect(world.builds).toHaveLength(0);
  });

  it.each([
    "idle",
    "saving",
    "error",
    "stopped",
    "unauthorized",
    "conflict",
  ] as const)(
    "the save status %s leaves the button on (C-13), so the off above is the premium refusal alone",
    (status) => {
      act(() => {
        useConfiguratorStore.getState().setSaveStatus(status);
      });
      mount();

      expect(button().getAttribute("aria-disabled")).toBe("false");
      press();
      expect(world.builds).toHaveLength(1);
    },
  );
});

describe("one press, its link and its address (C-15)", () => {
  it("a double press in one task starts one build", () => {
    mount();

    act(() => {
      button().click();
      button().click();
      button().click();
    });

    expect(world.builds).toHaveLength(1);
  });

  it("a press reads the store's design at the press: a later edit changes neither the rows nor the file's design", async () => {
    mount();
    const pressedDesign = useConfiguratorStore.getState().design;
    press();

    edit(ANOTHER_FITTING_DESIGN);

    expect(world.builds[0]?.input.design).toBe(pressedDesign);
    await finish(0);
    expect(link()).toBeNull();
    expect(liveUrls()).toEqual([]);
  });

  it("a failure shows its sentence with the button still there, and the next press is a fresh build that can end well", async () => {
    mount();
    press();
    await act(async () => {
      world.builds[0]?.fail();
      await Promise.resolve();
    });
    await flushPromises();

    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(button().getAttribute("aria-disabled")).toBe("false");
    press();
    expect(world.builds).toHaveLength(2);
    await finish(1);
    expect(link()?.getAttribute("href")).toBe("blob:qa-1");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("leaving the page mid-build aborts it, and its late finish makes no address and no offer", async () => {
    mount();
    press();
    const signal = world.builds[0]?.input.signal;

    act(() => {
      root.unmount();
    });
    root = createRoot(container);
    await finish(0);

    expect(signal?.aborted).toBe(true);
    expect(createdUrls).toEqual([]);
    expect(anchorClicks).not.toHaveBeenCalled();
  });

  it("every address made over a ready link, a rebuild and the page's departure is revoked, and never two are live at once", async () => {
    world.support = "supported";
    withdrawCanvas = registerDocumentSnapshotter({
      draw: vi.fn(),
      isContextLost: () => false,
    });
    act(() => {
      markDocumentCaptureReady();
    });
    mount();
    press();
    await finish(0, true);
    expect(liveUrls()).toHaveLength(1);

    press();
    expect(liveUrls()).toHaveLength(0);
    await finish(1, true);
    expect(liveUrls()).toHaveLength(1);

    act(() => {
      root.unmount();
    });
    root = createRoot(container);

    expect(createdUrls).toHaveLength(2);
    expect(liveUrls()).toEqual([]);
  });

  it("under StrictMode a press is one build, one address, one offer", async () => {
    mount("ro", true);

    press();
    expect(world.builds).toHaveLength(1);
    await finish(0);

    expect(createdUrls).toHaveLength(1);
    expect(link()).not.toBeNull();
    expect(anchorClicks).toHaveBeenCalledTimes(1);
  });

  it("a language switch while a build runs does not offer, or auto-download, the file built in the old language", async () => {
    mount("ro");
    press();
    expect(world.builds[0]?.input.locale).toBe("ro");

    switchLanguage("ru");
    await finish(0);

    expect(anchorClicks).not.toHaveBeenCalled();
    expect(link()).toBeNull();
    expect(liveUrls()).toEqual([]);
  });

  it("a language switch after the file is ready withdraws it and its address", async () => {
    mount("ro");
    press();
    await finish(0);
    expect(link()).not.toBeNull();

    switchLanguage("ru");

    expect(link()).toBeNull();
    expect(liveUrls()).toEqual([]);
    expect(button().getAttribute("aria-disabled")).toBe("false");
  });
});
