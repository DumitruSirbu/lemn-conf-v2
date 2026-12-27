// @vitest-environment happy-dom
//
// M21 W5 S1 (W5-3, editor chrome): the whole editor screen, under a consumer organization's hidden price display and an
// ACTIVE book, draws no price row, no price bar, no breakdown and no flagged-total sentence in any state that carries a
// price. Every state is first mounted under "shown" and must draw the price surface; without that control, "no price"
// would pass for a screen that drew nothing at all.
//
// Out of this file's scope (S2): the settings sheet, the price-notice banner and the replacement sheet's own copy.
import {
  declaresASink,
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
  type Design,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => "/ro/d/abcdefghijklmnopqrstu",
}));
vi.mock("@/scene/webgl-support", () => ({
  useWebGLSupport: () => "supported",
}));
vi.mock("@/scene/kitchen-canvas", () => ({ default: () => null }));

import type { ConfigureScreenVariant } from "@/app/configurator/configure/configure-screen";
import type { PriceDisplay } from "@/price/price-book-provider";
import type { PriceBookRoot } from "@/price/price-book-root";

import roMessages from "../../../../src/messages/ro.json";
import { AN_AMOUNT } from "../../../support/figures-in-text";
import {
  beginTest,
  carryingMdf,
  endTest,
  hydrate,
  mountEditor,
  notice,
  ROOT_WITH_MDF_OFF,
  serveWorld,
  type Editor,
} from "../../../support/replacement-sheet-world";
import { ro } from "../../../support/romanian-content";
import { SAMPLE_PRICE_ROOT } from "../../../support/sample-price-root";

const PAST_THE_WALL_END_MM = 500;

/** Every test id a price surface of the editor chrome draws. */
const PRICE_SURFACE_TEST_IDS = [
  "price-row",
  "price-bar",
  "price-bar-total",
  "price-bar-empty",
  "price-bar-overflow",
  "price-breakdown",
  "price-breakdown-trigger",
] as const;

interface PriceState {
  readonly name: string;
  readonly design: Design;
  readonly priceRoot: PriceBookRoot;
  /** The test ids a manufacturer's screen draws in this state, which the control mount must find. */
  readonly drawnWhenShown: readonly (typeof PRICE_SURFACE_TEST_IDS)[number][];
  /** The text a manufacturer's screen says in this state: a figure, or the prompt that stands in for it. */
  readonly sayingWhenShown: RegExp | string;
  /** The screens the state exists on: the share view opens no replacement sheet, so it is never owed one. */
  readonly variants: readonly ConfigureScreenVariant[];
}

function emptyKitchen(): Design {
  return { ...KITCHEN_L_DESIGN, placements: [] };
}

/** A body of wall A moved past the wall's end: the total is flagged (ADR 0065), and its sentence is drawn on the scene. */
function overflowingKitchen(): Design {
  const onWallA = KITCHEN_L_DESIGN.placements.find(
    (placement) =>
      placement.wall === "A" &&
      !declaresASink(KITCHEN_L_BODY_CATALOG.get(placement.body.buildId)),
  );
  if (!onWallA) throw new Error("the seeded design has no wall A placement");
  return {
    ...KITCHEN_L_DESIGN,
    placements: KITCHEN_L_DESIGN.placements.map((placement) =>
      placement.id === onWallA.id
        ? {
            ...placement,
            alongMm: KITCHEN_L_DESIGN.room.widthMm + PAST_THE_WALL_END_MM,
          }
        : placement,
    ),
  };
}

const PRICED_KITCHEN: PriceState = {
  name: "a priced kitchen",
  design: KITCHEN_L_DESIGN,
  priceRoot: SAMPLE_PRICE_ROOT,
  drawnWhenShown: ["price-row", "price-bar", "price-bar-total"],
  sayingWhenShown: AN_AMOUNT,
  variants: ["owner", "shared"],
};

const STATES: readonly PriceState[] = [
  PRICED_KITCHEN,
  {
    name: "an empty kitchen",
    design: emptyKitchen(),
    priceRoot: SAMPLE_PRICE_ROOT,
    drawnWhenShown: ["price-row", "price-bar", "price-bar-empty"],
    sayingWhenShown: ro.price.emptyKitchenPrompt,
    variants: ["owner", "shared"],
  },
  {
    name: "a kitchen with a flagged total",
    design: overflowingKitchen(),
    priceRoot: SAMPLE_PRICE_ROOT,
    drawnWhenShown: ["price-row", "price-bar-total", "price-bar-overflow"],
    sayingWhenShown: ro.price.overflowingTotalWarning,
    variants: ["owner", "shared"],
  },
  {
    name: "a kitchen owed a replacement",
    design: carryingMdf(),
    priceRoot: ROOT_WITH_MDF_OFF,
    drawnWhenShown: ["price-row", "price-bar"],
    sayingWhenShown: roMessages.replacementSheet.priceAfterChoosing,
    variants: ["owner"],
  },
];

beforeEach(() => {
  beginTest();
});

afterEach(async () => {
  await endTest();
});

async function mountState(
  state: PriceState,
  variant: ConfigureScreenVariant,
  display: PriceDisplay,
): Promise<Editor> {
  hydrate(state.design);
  serveWorld({ notices: [notice()] });
  return mountEditor({ variant, priceRoot: state.priceRoot, display });
}

function expectSays(text: string, said: RegExp | string): void {
  if (typeof said === "string") expect(text).toContain(said);
  else expect(text).toMatch(said);
}

function drawn(editor: Editor, testId: string): boolean {
  return editor.container.querySelector(`[data-testid="${testId}"]`) !== null;
}

describe.each(STATES)("$name", (state) => {
  describe.each(state.variants)("on the %s screen", (variant) => {
    it("draws its price surface and says its figure when prices are shown, which is what the next case lacks", async () => {
      const editor = await mountState(state, variant, "shown");

      for (const testId of state.drawnWhenShown) {
        expect(drawn(editor, testId), testId).toBe(true);
      }
      expectSays(editor.container.textContent, state.sayingWhenShown);
    });

    it("draws no price surface and says no figure when prices are hidden", async () => {
      const editor = await mountState(state, variant, "hidden");

      for (const testId of PRICE_SURFACE_TEST_IDS) {
        expect(drawn(editor, testId), testId).toBe(false);
      }
      expect(editor.container.textContent).not.toMatch(AN_AMOUNT);
      expect(editor.container.textContent).not.toContain(
        ro.price.overflowingTotalWarning,
      );
      expect(editor.container.textContent).not.toContain(
        roMessages.replacementSheet.priceAfterChoosing,
      );
    });
  });
});

describe("what hiding the price leaves in place", () => {
  it("keeps the review link, the back link and the settings pill of the owner's screen", async () => {
    const editor = await mountState(PRICED_KITCHEN, "owner", "hidden");

    for (const testId of [
      "review-cta",
      "bottom-bar-back",
      "global-settings-trigger",
    ]) {
      expect(drawn(editor, testId), testId).toBe(true);
    }
  });
});
