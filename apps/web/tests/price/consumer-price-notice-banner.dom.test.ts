// @vitest-environment happy-dom
//
// M21 W5 S2 (W5-3, the price notice): the calm notice a saved kitchen's owner is shown after prices moved or an accessory
// was taken out. Under a consumer organization's hidden price display its prices sentence is never said, its accessory
// line is, and a notice whose only news was the prices is not drawn at all. Each state is first mounted under "shown",
// so a notice that never arrived cannot pass.
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => "/ro/d/abcdefghijklmnopqrstu",
}));
vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "supported",
}));
vi.mock("@/scene/kitchen-canvas", () => ({ default: () => null }));

import type { PriceDisplay } from "@/price/price-display";

import roMessages from "../../src/messages/ro.json";
import {
  accessoryName,
  beginTest,
  byTestId,
  endTest,
  hydrate,
  mountEditor,
  notice,
  serveWorld,
  type Editor,
} from "../support/replacement-sheet-world";

const PRICES_SENTENCE = roMessages.customerPriceNotice.body;
const DISH_RACK_LINE = roMessages.replacementSheet.accessoryRemoved.replace(
  "{name}",
  accessoryName("dishDryingRack"),
);

beforeEach(() => {
  beginTest();
});

afterEach(async () => {
  await endTest();
});

async function openWith(
  answer: Record<string, unknown>,
  display: PriceDisplay,
): Promise<Editor> {
  hydrate(KITCHEN_L_DESIGN);
  serveWorld({ notices: [notice(answer)] });
  return mountEditor({ display });
}

function lines(editor: Editor): readonly string[] {
  return [
    ...editor.container.querySelectorAll(
      '[data-testid="price-notice"] p[data-testid^="price-notice-"]',
    ),
  ].map((line) => line.textContent);
}

describe("prices moved and an accessory was taken out", () => {
  const ANSWER = {
    pricesChanged: true,
    removedAccessories: [{ accessoryId: "dishDryingRack" }],
  };

  it("says both when prices are shown, which is what the next case lacks", async () => {
    const editor = await openWith(ANSWER, "shown");

    expect(lines(editor)).toEqual([PRICES_SENTENCE, DISH_RACK_LINE]);
  });

  it("says the accessory line and not the prices sentence when prices are hidden", async () => {
    const editor = await openWith(ANSWER, "hidden");

    expect(byTestId(editor, "price-notice")).not.toBeNull();
    expect(byTestId(editor, "price-notice-prices")).toBeNull();
    expect(lines(editor)).toEqual([DISH_RACK_LINE]);
    expect(byTestId(editor, "price-notice-acknowledge")).not.toBeNull();
  });
});

describe("prices moved and nothing else", () => {
  const ANSWER = { pricesChanged: true, removedAccessories: [] };

  it("draws the notice when prices are shown", async () => {
    const editor = await openWith(ANSWER, "shown");

    expect(lines(editor)).toEqual([PRICES_SENTENCE]);
  });

  it("draws no notice when prices are hidden, since it would have nothing left to say", async () => {
    const editor = await openWith(ANSWER, "hidden");

    expect(byTestId(editor, "price-notice")).toBeNull();
    expect(byTestId(editor, "price-notice-acknowledge")).toBeNull();
    expect(editor.container.textContent).not.toContain(PRICES_SENTENCE);
  });

  it("keeps the region mounted, so a later notice is announced", async () => {
    const editor = await openWith(ANSWER, "hidden");

    expect(byTestId(editor, "price-notice-region")?.getAttribute("role")).toBe(
      "status",
    );
  });
});

describe("an accessory taken out and the prices unmoved", () => {
  it("is said the same under either display", async () => {
    const ANSWER = {
      pricesChanged: false,
      removedAccessories: [{ accessoryId: "dishDryingRack" }],
    };
    const shown = lines(await openWith(ANSWER, "shown"));
    await endTest();
    beginTest();
    const hidden = lines(await openWith(ANSWER, "hidden"));

    expect(shown).toEqual([DISH_RACK_LINE]);
    expect(hidden).toEqual(shown);
  });
});
