// @vitest-environment happy-dom
//
// The review under a consumer organization's page: the kitchen as words, with no price, no quote and no way to the
// contact form, with or without a book, and with or without WebGL. The scene, the locale menu and the editor's exit are
// stubs: this is about what the screen draws, not about WebGL. A manufacturer's page, drawn from the same state, is the
// control that keeps "nothing there" from passing for "nothing drawn".
import {
  CONSUMER_WHOLE_KITCHEN_CATALOGUE,
  KITCHEN_L_DESIGN,
  type Design,
} from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const webgl = vi.hoisted(() => ({
  state: "supported" as "probing" | "supported" | "unsupported",
}));
const pricing = vi.hoisted(() => ({ runs: 0 }));

vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => webgl.state,
}));
vi.mock("@/review/review-scene", () => ({
  ReviewScene: ({ support }: { support: string }) =>
    createElement("div", {
      "data-testid": "scene-stub",
      "data-support": support,
    }),
}));
vi.mock("@/app/configurator/configure/locale-menu", () => ({
  LocaleMenu: () => createElement("div", { "data-testid": "locale-menu" }),
}));
vi.mock("@/components/webgl-unavailable", () => ({
  WebGLUnavailable: () =>
    createElement("main", { "data-testid": "webgl-unavailable" }),
}));
vi.mock("@/price/price-book-root", async (importActual) => {
  const actual = await importActual<typeof import("@/price/price-book-root")>();
  return {
    ...actual,
    priceAgainstBook: (...args: Parameters<typeof actual.priceAgainstBook>) => {
      pricing.runs += 1;
      return actual.priceAgainstBook(...args);
    },
  };
});

import { ReviewScreen } from "@/app/d/[id]/review/review-screen";
import { DocumentBottomRegion } from "@/app/d/[id]/review/document-review-screen";
import {
  PriceBookProvider,
  type PriceDisplay,
} from "@/price/price-book-provider";
import { NO_PRICE_BOOK, type PriceBookRoot } from "@/price/price-book-root";
import type { ReviewMode } from "@/price/review-mode";
import { ConfiguratorSnapshotProvider } from "@/store/configurator-snapshot";
import { useConfiguratorStore } from "@/store/configurator-store";

import roMessages from "../../../../src/messages/ro.json";
import ruMessages from "../../../../src/messages/ru.json";
import { contentIn } from "../../../support/content-in-locale";
import { everythingSaidIn } from "../../../support/figures-in-text";
import { specificationOf } from "../../../support/kitchen-document-of";
import { mountInCatalogue } from "../../../support/render-with-intl";
import { priceWordsIn } from "../../../support/price-words";
import { emptied, pastTheWall } from "../../../support/review-edits";
import { SAMPLE_PRICE_ROOT } from "../../../support/sample-price-root";

const DESIGN_ID = "design-under-review";
const MESSAGES = { ro: roMessages, ru: ruMessages } as const;
type Locale = keyof typeof MESSAGES;

const FIRST_BODY_ID = KITCHEN_L_DESIGN.placements[0]?.id ?? "";
const A_WORD_OF_AN_OFFER = /(^|[^\p{L}])(ofert|предложени|коммерческ)/iu;

interface Page {
  readonly mode: ReviewMode;
  readonly display: PriceDisplay;
  readonly book: PriceBookRoot;
}

const CONSUMER_PAGE: Page = {
  mode: "pdf",
  display: "hidden",
  book: NO_PRICE_BOOK,
};
const MANUFACTURER_PAGE: Page = {
  mode: "quote",
  display: "shown",
  book: SAMPLE_PRICE_ROOT,
};

function render(
  design: Design,
  page: Page,
  locale: Locale = "ro",
): HTMLElement {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(
    createElement(PriceBookProvider, {
      root: page.book,
      display: page.display,
      reviewMode: page.mode,
      catalogue:
        page.mode === "pdf" ? CONSUMER_WHOLE_KITCHEN_CATALOGUE : undefined,
      children: createElement(NextIntlClientProvider, {
        locale,
        messages: MESSAGES[locale] as typeof roMessages,
        timeZone: "Europe/Chisinau",
        children: createElement(ConfiguratorSnapshotProvider, {
          loaded: {
            design,
            designId: DESIGN_ID,
            revision: "1",
            canWrite: false,
          },
          children: createElement(ReviewScreen, { designId: DESIGN_ID }),
        }),
      }),
    }),
  );
  return container;
}

function byTestId(page: HTMLElement, testId: string): Element[] {
  return [...page.querySelectorAll(`[data-testid="${testId}"]`)];
}

beforeEach(() => {
  webgl.state = "supported";
  pricing.runs = 0;
});

afterEach(() => {
  document.body.replaceChildren();
});

describe.each(["ro", "ru"] as const)(
  "a consumer organization's review in %s",
  (locale) => {
    it.each([
      ["no book", NO_PRICE_BOOK],
      ["an active book", SAMPLE_PRICE_ROOT],
    ] as const)(
      "lists every cabinet once and the settings, and draws no figure, amount, offer or contact link, under %s",
      (_name, book) => {
        const page = render(
          KITCHEN_L_DESIGN,
          { ...CONSUMER_PAGE, book },
          locale,
        );

        expect(byTestId(page, "review-row")).toHaveLength(
          KITCHEN_L_DESIGN.placements.length,
        );
        expect(byTestId(page, "review-settings")).toHaveLength(1);
        expect(page.querySelectorAll("[data-setting]")).toHaveLength(5);
        expect(byTestId(page, "review-cta")).toHaveLength(0);
        expect(page.querySelector('[data-section="figure"]')).toBeNull();
        expect(byTestId(page, "review-row-amount")).toHaveLength(0);
        expect(page.querySelectorAll('a[href*="/contact"]')).toHaveLength(0);
        expect(page.textContent).not.toContain(
          MESSAGES[locale].reviewScreen.callToAction,
        );
        expect(everythingSaidIn(page)).not.toMatch(A_WORD_OF_AN_OFFER);
        expect(priceWordsIn(everythingSaidIn(page), locale)).toEqual([]);
      },
    );

    it("counts the hardware the kitchen carries, one line per mechanism under its heading, as the document does", () => {
      const content = contentIn(locale);
      const expectedLines = content.hardwareCountLines(
        specificationOf(KITCHEN_L_DESIGN, locale).hardware,
      );

      const page = render(KITCHEN_L_DESIGN, CONSUMER_PAGE, locale);

      const block = byTestId(page, "review-hardware")[0];
      expect(expectedLines.length).toBeGreaterThan(0);
      expect(block?.firstElementChild?.textContent).toBe(
        content.review.hardwareCountHeading,
      );
      expect(
        [...(block?.querySelectorAll("li") ?? [])].map(
          (line) => line.textContent,
        ),
      ).toEqual(expectedLines);
    });

    it("never prices the design, even with a book on the page", () => {
      render(
        KITCHEN_L_DESIGN,
        { ...CONSUMER_PAGE, book: SAMPLE_PRICE_ROOT },
        locale,
      );

      expect(pricing.runs).toBe(0);
    });

    it("is the same page with a book as without one", () => {
      const without = render(KITCHEN_L_DESIGN, CONSUMER_PAGE, locale);
      const withABook = render(
        KITCHEN_L_DESIGN,
        { ...CONSUMER_PAGE, book: SAMPLE_PRICE_ROOT },
        locale,
      );

      expect(withABook.innerHTML).toBe(without.innerHTML);
    });

    it("opens the summary without the scene on a device that cannot show 3D, and not the editor's exit", () => {
      webgl.state = "unsupported";

      const page = render(KITCHEN_L_DESIGN, CONSUMER_PAGE, locale);

      expect(byTestId(page, "webgl-unavailable")).toHaveLength(0);
      expect(byTestId(page, "review-row")).toHaveLength(
        KITCHEN_L_DESIGN.placements.length,
      );
      expect(
        byTestId(page, "scene-stub")[0]?.getAttribute("data-support"),
      ).toBe("unsupported");
    });

    it("opens the summary at once while WebGL is still being asked", () => {
      webgl.state = "probing";

      const page = render(KITCHEN_L_DESIGN, CONSUMER_PAGE, locale);

      expect(byTestId(page, "review-row")).toHaveLength(
        KITCHEN_L_DESIGN.placements.length,
      );
    });

    it("names the bodies past the wall, marks their rows and says why in the bottom region", () => {
      const design = pastTheWall(KITCHEN_L_DESIGN, new Set([FIRST_BODY_ID]));

      const page = render(design, CONSUMER_PAGE, locale);

      expect(byTestId(page, "review-named-bodies")).toHaveLength(1);
      expect(page.querySelectorAll('[data-marked="true"]')).toHaveLength(1);
      expect(byTestId(page, "review-bottom")[0]?.textContent).toContain(
        MESSAGES[locale].review.documentRefusalReasons.BODIES_PAST_WALL,
      );
    });

    it("lists no row for a kitchen with no body and says why, with the way back", () => {
      const page = render(emptied(KITCHEN_L_DESIGN), CONSUMER_PAGE, locale);

      expect(byTestId(page, "review-row")).toHaveLength(0);
      expect(byTestId(page, "review-unavailable-back")).toHaveLength(1);
      expect(byTestId(page, "review-bottom")[0]?.textContent).toContain(
        MESSAGES[locale].review.documentRefusalReasons.NO_CABINET,
      );
    });

    it("draws the download button, enabled, in the bottom region of a kitchen that may be downloaded", () => {
      webgl.state = "unsupported";

      const page = render(KITCHEN_L_DESIGN, CONSUMER_PAGE, locale);

      const button = byTestId(page, "review-download-pdf")[0];
      expect(byTestId(page, "review-bottom")).toHaveLength(1);
      expect(button?.textContent).toBe(
        MESSAGES[locale].review.document.download,
      );
      expect(button?.getAttribute("aria-disabled")).toBe("false");
    });
  },
);

describe("a manufacturer organization's review, from the same state", () => {
  it("still asks for an offer, with the contact link and the figure", () => {
    const page = render(KITCHEN_L_DESIGN, MANUFACTURER_PAGE);

    expect(byTestId(page, "review-cta")[0]?.getAttribute("href")).toMatch(
      new RegExp(`/d/${DESIGN_ID}/contact$`, "u"),
    );
    expect(page.querySelector('[data-section="figure"]')).not.toBeNull();
    expect(byTestId(page, "review-settings")).toHaveLength(0);
    expect(byTestId(page, "review-hardware")).toHaveLength(0);
  });

  it("still gives the editor's exit, and nothing of the review, on a device that cannot show 3D", () => {
    webgl.state = "unsupported";

    const page = render(KITCHEN_L_DESIGN, MANUFACTURER_PAGE);

    expect(byTestId(page, "webgl-unavailable")).toHaveLength(1);
    expect(byTestId(page, "review-row")).toHaveLength(0);
  });
});

describe("DocumentBottomRegion", () => {
  const ro = roMessages;

  afterEach(() => {
    useConfiguratorStore.setState({ saveStatus: "idle" });
  });

  function mountRegion(children?: (reasonIds: readonly string[]) => ReactNode) {
    return mountInCatalogue(
      createElement(DocumentBottomRegion, {
        refusal: undefined,
        refusalSentenceId: "refusal",
        ...(children === undefined ? {} : { children }),
      }),
      "ro",
      NO_PRICE_BOOK,
      "hidden",
    );
  }

  it("says the premium sentence, and hands the control its id, under a premium-locked save", () => {
    useConfiguratorStore.setState({ saveStatus: "premium-locked" });
    const handed: (readonly string[])[] = [];

    const { container, unmount } = mountRegion((reasonIds) => {
      handed.push(reasonIds);
      return createElement("span", null, "slot");
    });

    expect(container.textContent).toContain(ro.panel.premiumLockedNotice);
    expect(handed.at(-1)).toHaveLength(1);
    unmount();
  });

  it.each([
    "idle",
    "saving",
    "error",
    "stopped",
    "unauthorized",
    "conflict",
  ] as const)(
    "says nothing under the save status %s, and hands the control no reason",
    (saveStatus) => {
      useConfiguratorStore.setState({ saveStatus });
      const handed: (readonly string[])[] = [];

      const { container, unmount } = mountRegion((reasonIds) => {
        handed.push(reasonIds);
        return createElement("span", null, "slot");
      });

      expect(container.textContent).not.toContain(ro.panel.premiumLockedNotice);
      expect(handed.at(-1)).toEqual([]);
      unmount();
    },
  );

  it("draws no region at all with nothing to say and no control", () => {
    const { container, unmount } = mountRegion();

    expect(container.querySelector('[data-testid="review-bottom"]')).toBeNull();
    unmount();
  });
});
