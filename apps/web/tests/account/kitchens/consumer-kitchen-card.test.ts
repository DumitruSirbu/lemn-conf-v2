// @vitest-environment happy-dom
//
// M21 W5 S1 (W5-3, the account's kitchen cards): under a hidden display, with an ACTIVE book, no kitchen of the list shows
// a price, a "from" prefix or a zero; the same list under "shown" prices every card, so a list that failed to draw cannot
// pass. Hiding changes nothing else on the card: the kitchens are listed and opened as before.
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SignedInOutcome } from "@/account/account-answer";
import type { SignedInRequest } from "@/account/send-account-request";
import type { PriceDisplay } from "@/price/price-book-provider";

import roMessages from "../../../src/messages/ro.json";
import { A_ZERO_WITH_A_UNIT, AN_AMOUNT } from "../../support/figures-in-text";
import { wireKitchen, wirePage } from "../../support/account-kitchens-wire";
import { flushPromises } from "../../support/render-hook";
import {
  allIn,
  mountInCatalogue,
  type MountedScreen,
} from "../../support/render-with-intl";
import { SAMPLE_PRICE_ROOT } from "../../support/sample-price-root";

const sendSignedInRequest = vi.hoisted(() => vi.fn());

vi.mock("@/account/send-account-request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/account/send-account-request")>()),
  sendSignedInRequest,
}));

const { KitchensScreen } = await import("@/account/kitchens/kitchens-screen");

const KITCHEN_COUNT = 3;

let screen: MountedScreen | undefined;

beforeEach(() => {
  sendSignedInRequest.mockImplementation(
    (request: SignedInRequest): Promise<SignedInOutcome> =>
      Promise.resolve(
        request.flow === "kitchens"
          ? {
              kind: "received",
              body: wirePage(
                [1, 2, 3].map((serial) =>
                  wireKitchen(serial, { name: `Casa ${String(serial)}` }),
                ),
                { total: KITCHEN_COUNT },
              ),
            }
          : { kind: "succeeded" },
      ),
  );
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  document.body.replaceChildren();
});

async function openListUnder(display: PriceDisplay): Promise<MountedScreen> {
  screen = mountInCatalogue(
    createElement(KitchensScreen, { locale: "ro" }),
    "ro",
    SAMPLE_PRICE_ROOT,
    display,
  );
  await flushPromises(5);
  return screen;
}

describe("the account's kitchens, under the display of the page", () => {
  it("shows a price on every card when prices are shown, which is what the next case lacks", async () => {
    const page = await openListUnder("shown");

    const priced = allIn(page.container, "article").filter((card) =>
      AN_AMOUNT.test(card.textContent),
    );
    expect(priced).toHaveLength(KITCHEN_COUNT);
  });

  it("lists every kitchen and shows no price on any card when prices are hidden", async () => {
    const page = await openListUnder("hidden");

    expect(allIn(page.container, "article")).toHaveLength(KITCHEN_COUNT);
    expect(page.container.textContent).not.toContain(
      roMessages.price.startingPrefix,
    );
    expect(page.container.textContent).not.toMatch(AN_AMOUNT);
    expect(page.container.textContent).not.toMatch(A_ZERO_WITH_A_UNIT);
  });

  it("still opens every kitchen when prices are hidden", async () => {
    const page = await openListUnder("hidden");

    const opened = allIn<HTMLAnchorElement>(page.container, "article a").filter(
      (link) => (link.getAttribute("href") ?? "").includes("/ro/d/"),
    );
    expect(opened).toHaveLength(KITCHEN_COUNT);
  });
});
