// @vitest-environment happy-dom
//
// M21 W5 S8, the list: a preset whose ADAPTED design holds a cabinet type the visitor may not add shows a padlock and one
// line on its card. A preset whose adaptation dropped that body is not locked. The order of the presets never changes, and
// a visitor who locks nothing sees the cards as they always were.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("@/i18n/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/navigation")>()),
  useRouter: () => router,
}));

import roMessages from "../../src/messages/ro.json";
import {
  markupWithoutIds,
  mountChooser,
  mountOn,
  offerHoldingPremium,
  offerThatDroppedPremium,
  plainOffer,
  type Mounted,
} from "../support/locked-preset-harness";
import { PREMIUM_TYPE_ID } from "../support/premium-candidates";

const OFFERS = [
  plainOffer("first", "Primul"),
  offerHoldingPremium("second", "Al doilea"),
  offerThatDroppedPremium("third", "Al treilea"),
  offerHoldingPremium("fourth", "Al patrulea"),
];

let mounted: Mounted;

beforeEach(() => {
  mounted = mountOn();
  router.push.mockReset();
});

afterEach(() => {
  act(() => {
    mounted.root.unmount();
  });
  mounted.container.remove();
  vi.unstubAllGlobals();
});

function card(presetId: string): HTMLElement {
  const found = mounted.container.querySelector<HTMLElement>(
    `[data-testid="room-preset-card"][data-preset-id="${presetId}"]`,
  );
  if (found === null) throw new Error(`no card for ${presetId}`);
  return found;
}

function cardOrder(): string[] {
  return [
    ...mounted.container.querySelectorAll<HTMLElement>(
      '[data-testid="room-preset-card"]',
    ),
  ].map((element) => element.dataset.presetId ?? "");
}

describe("the preset cards of a visitor who may not add a type", () => {
  it("lock a card whose adapted design holds it, with the catalogue's line and an aria-hidden padlock", () => {
    mountChooser(mounted, OFFERS, [PREMIUM_TYPE_ID]);

    for (const id of ["second", "fourth"]) {
      const line = card(id).querySelector('[data-testid="room-preset-locked"]');
      expect(line?.textContent).toBe(roMessages.presetChooser.lockedCard);
      expect(line?.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
        "true",
      );
    }
  });

  it("leave a card alone whose preset holds the type but whose adaptation dropped it, and a card that never held it", () => {
    mountChooser(mounted, OFFERS, [PREMIUM_TYPE_ID]);

    expect(
      card("first").querySelector('[data-testid="room-preset-locked"]'),
    ).toBeNull();
    expect(
      card("third").querySelector('[data-testid="room-preset-locked"]'),
    ).toBeNull();
  });

  it("keep the presets in the order they were listed", () => {
    mountChooser(mounted, OFFERS, [PREMIUM_TYPE_ID]);

    expect(cardOrder()).toEqual(["first", "second", "third", "fourth"]);
  });

  it("still open the preview on a locked card, which is only a look", () => {
    mountChooser(mounted, OFFERS, [PREMIUM_TYPE_ID]);
    const preview = card("second").querySelector<HTMLButtonElement>(
      '[data-testid="room-preset-preview"]',
    );

    act(() => {
      preview?.click();
    });

    expect(
      mounted.container.querySelector('[data-testid="preset-carousel-dialog"]'),
    ).not.toBeNull();
  });
});

describe("the preset cards of a visitor who locks nothing", () => {
  it.each([
    ["no list", undefined],
    ["an empty list", []],
    ["a list of a type no preset holds", ["tall-fridge-housing"]],
  ])("are drawn exactly as they always were, with %s", (_name, list) => {
    mountChooser(mounted, OFFERS, undefined);
    const plain = markupWithoutIds(mounted.container);
    act(() => {
      mounted.root.unmount();
    });
    mounted = mountOn();

    mountChooser(mounted, OFFERS, list);

    expect(markupWithoutIds(mounted.container)).toBe(plain);
    expect(plain).not.toContain("room-preset-locked");
    expect(plain).not.toContain("<svg");
  });
});
