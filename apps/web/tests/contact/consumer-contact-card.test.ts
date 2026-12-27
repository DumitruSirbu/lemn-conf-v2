// @vitest-environment happy-dom
//
// M21 W5 S3 (W5-3, the contact page): under a consumer organization's hidden price display and an ACTIVE book, the card
// that says what is being sent carries the room and no figure, and nothing on the page states a currency, a tier delta or
// a depth percentage. The form, the refusal and the review link are the same. Each case is first drawn under "shown", where
// the card carries its figure, so a card that drew nothing cannot pass. What a person could read is swept in both locales.
import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const webgl = vi.hoisted(() => ({
  state: "supported" as "probing" | "supported" | "unsupported",
}));

vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => webgl.state,
}));
vi.mock("@/app/configurator/configure/locale-menu", () => ({
  LocaleMenu: () => createElement("div", { "data-testid": "locale-menu" }),
}));
vi.mock("@/components/webgl-unavailable", () => ({
  WebGLUnavailable: () =>
    createElement("main", { "data-testid": "webgl-unavailable" }),
}));

import { ContactDesignCard } from "@/contact/contact-design-card";
import type { PriceDisplay } from "@/price/price-book-provider";
import { describeReview } from "@/review/review-model";

import {
  elementIn,
  MESSAGES,
  mountContactScreen,
  recordTraffic,
  type MountedScreen,
  type ScreenLocale,
} from "./contact-screen-harness";
import { AN_AMOUNT, everythingSaidIn } from "../support/figures-in-text";
import { currencySuffixOf } from "../support/currency-suffix";
import { priceAndProject } from "../support/generated-kitchens";
import { pastTheWall } from "../support/review-edits";
import { ro } from "../support/romanian-content";

let screen: MountedScreen | undefined;

beforeEach(() => {
  webgl.state = "supported";
  recordTraffic();
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  vi.unstubAllGlobals();
});

function cardMarkup(display: PriceDisplay): string {
  const { pricing, groups } = priceAndProject(KITCHEN_L_DESIGN);
  const review = describeReview({
    content: ro,
    design: KITCHEN_L_DESIGN,
    pricing,
    groups,
    display,
  });
  if (review.kind === "unavailable") throw new Error("expected a review");
  return renderToStaticMarkup(createElement(ContactDesignCard, { review }));
}

describe("the card that says what is being sent", () => {
  it("carries the room line and the figure when prices are shown, which is what the next case lacks", () => {
    const markup = cardMarkup("shown");

    expect(markup).toContain('data-section="roomLine"');
    expect(markup).toContain('data-section="figure"');
    expect(markup).toMatch(AN_AMOUNT);
  });

  it("carries the room line and no figure when prices are hidden", () => {
    const markup = cardMarkup("hidden");

    expect(markup).toContain('data-section="roomLine"');
    expect(markup).not.toContain('data-section="figure"');
    expect(markup).not.toMatch(AN_AMOUNT);
  });
});

function mount(
  display: PriceDisplay,
  locale: ScreenLocale,
  design: Design = KITCHEN_L_DESIGN,
): HTMLElement {
  screen = mountContactScreen({ design, locale, display });
  return screen.container;
}

describe.each(["ro", "ru"] as const)("the contact page in %s", (locale) => {
  it("draws the card with its figure and a form when prices are shown", () => {
    const page = mount("shown", locale);

    expect(
      elementIn(page, '[data-testid="contact-design-card"]').textContent,
    ).toMatch(AN_AMOUNT);
    expect(page.querySelector("form")).not.toBeNull();
  });

  it("states no currency, no tier delta and no depth percentage, and keeps the card and the form, when prices are hidden", () => {
    const page = mount("hidden", locale);

    expect(elementIn(page, '[data-testid="contact-design-card"]')).toBeTruthy();
    expect(page.querySelector('[data-section="figure"]')).toBeNull();
    expect(page.querySelector("form")).not.toBeNull();
    expect(everythingSaidIn(page)).not.toMatch(AN_AMOUNT);
    expect(everythingSaidIn(page)).not.toContain(currencySuffixOf(locale));
    expect(everythingSaidIn(page)).not.toMatch(/\d\s*%/u);
  });

  it("still refuses a kitchen the review refuses, with the same sentence, when prices are hidden", () => {
    const first = KITCHEN_L_DESIGN.placements[0];
    if (first === undefined) throw new Error("the seeded kitchen has bodies");
    const design = pastTheWall(KITCHEN_L_DESIGN, new Set([first.id]));
    const sentence = MESSAGES[locale].review.refusalReasons.BODIES_PAST_WALL;

    const shown = mount("shown", locale, design);
    expect(shown.querySelector("form")).toBeNull();
    expect(shown.textContent).toContain(sentence);
    screen?.unmount();
    const hidden = mount("hidden", locale, design);

    expect(hidden.querySelector("form")).toBeNull();
    expect(hidden.textContent).toContain(sentence);
    expect(everythingSaidIn(hidden)).not.toMatch(AN_AMOUNT);
  });
});
