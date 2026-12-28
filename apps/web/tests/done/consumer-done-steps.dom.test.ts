// @vitest-environment happy-dom
//
// The done page's next steps for a customer who is shown no price: the step that promises the final price is left out, the
// others are numbered again from one, and nothing on the page is told in a price word. The manufacturer's customer, with the
// same page, still reads the three steps.
import type { DesignId } from "@lemnaria/configurator-domain";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "supported",
}));
vi.mock("@/scene/kitchen-canvas", () => ({
  default: () => null,
  ViewOnlyKitchenCanvas: () => createElement("canvas"),
}));
vi.mock("@/app/configurator/configure/locale-menu", () => ({
  LocaleMenu: () => createElement("div"),
}));

import { DoneScreen } from "@/done/done-screen";
import {
  forgetSentRequest,
  rememberSentRequest,
} from "@/done/sent-request-memory";
import { NO_PRICE_BOOK } from "@/price/price-book-root";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { everythingSaidIn } from "../support/figures-in-text";
import { priceWordsIn } from "../support/price-words";
import {
  mountInCatalogue,
  type MountedScreen,
  type TestLocale,
} from "../support/render-with-intl";

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const DESIGN_ID = "design0123456789abcde" as DesignId;

let screen: MountedScreen | undefined;

beforeEach(() => {
  forgetSentRequest();
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  forgetSentRequest();
});

function mountDone(locale: TestLocale, display: "shown" | "hidden"): void {
  rememberSentRequest({
    designId: DESIGN_ID,
    revision: "4",
    reference: "LM-2614",
    channel: "phone",
    contactValue: "079 123 456",
  });
  screen = mountInCatalogue(
    createElement(DoneScreen, {
      designId: DESIGN_ID,
      revision: "4",
      sentReference: { kind: "none" },
    }),
    locale,
    NO_PRICE_BOOK,
    display,
  );
}

function stepSentences(): string[] {
  return [
    ...(screen?.container.querySelectorAll("[data-testid='done-steps'] li") ??
      []),
  ].map((step) => step.textContent);
}

describe.each(["ro", "ru"] as const)("the next steps in %s", (locale) => {
  const text = CATALOGUES[locale].submissionResult;

  it("keeps the three steps, the final price among them, for a customer who is shown a price", () => {
    mountDone(locale, "shown");

    expect(stepSentences()).toEqual([
      `1${text.nextStepVerify}`,
      `2${text.nextStepFinalPrice}`,
      `3${text.nextStepMeasure}`,
    ]);
  });

  it("leaves the final price out for a customer who is shown none, and numbers the two that remain 1 and 2", () => {
    mountDone(locale, "hidden");

    expect(stepSentences()).toEqual([
      `1${text.nextStepVerify}`,
      `2${text.nextStepMeasure}`,
    ]);
  });

  it("says nothing in a price word anywhere on the page for a customer who is shown none", () => {
    mountDone(locale, "hidden");

    const said = everythingSaidIn(screen?.container ?? document.body);

    expect(said.length).toBeGreaterThan(0);
    expect(priceWordsIn(said, locale)).toEqual([]);
  });
});
