// @vitest-environment happy-dom
//
// The preview of a staff preset card (M13 P-9, frame S5G): Step 1's Preview pop-up with nothing to choose. It opens on the
// card that was pressed, walks the whole list, has one button that closes it, writes nothing and gives focus back to the card.
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { allIn, requireIn, type TestLocale } from "../support/render-with-intl";
import {
  answerHeld,
  cardNamed,
  heldRequest,
  libraryOf,
  lines,
  listInOrder,
  mountWritesScreen,
  page,
  pressWithFocus,
  controlOf,
  settle,
  unmountWritesScreen,
  writes,
} from "../support/staff-preset-writes-screen";

const LOCALES = ["ro", "ru"] as const;
const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const DIALOG = '[data-testid="preset-carousel-dialog"]';
const TITLE = '[data-testid="preset-carousel-name"]';
const POSITION = '[data-testid="preset-carousel-position"]';
const CLOSE_ACTION = '[data-testid="preset-carousel-close-action"]';
const SELECT = '[data-testid="preset-carousel-select"]';
const NEXT = '[data-testid="preset-carousel-next"]';
const CLOSE_CROSS = '[data-testid="preset-carousel-close"]';
const PREVIEW_BUTTON = '[data-testid="staff-preset-preview"]';

afterEach(unmountWritesScreen);

function previewButtonOf(name: string): HTMLElement {
  return requireIn(cardNamed(name), PREVIEW_BUTTON);
}

function press(control: Element): void {
  act(() => {
    (control as HTMLElement).focus();
    control.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
  });
}

function pressKey(target: Element, key: string): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  });
}

function titleOf(locale: TestLocale, name: string): string {
  return CATALOGUES[locale].staffPresets.previewTitle.replace("{name}", name);
}

describe.each(LOCALES)("the staff preview in %s", (locale) => {
  const words = CATALOGUES[locale].staffPresets;

  it("opens on the card pressed, titled for it, with one button that closes it and no button that chooses", async () => {
    await mountWritesScreen(locale, libraryOf(3));

    press(previewButtonOf("Beta"));
    await settle();

    const dialog = requireIn(page(), DIALOG);
    expect(requireIn(dialog, TITLE).textContent).toBe(titleOf(locale, "Beta"));
    expect(requireIn(dialog, CLOSE_ACTION).textContent).toBe(
      words.previewClose,
    );
    expect(dialog.querySelector(SELECT)).toBeNull();
    expect(requireIn(dialog, POSITION).textContent).toBe("2 / 3");
  });

  it("puts focus on the button that closes it when it opens", async () => {
    await mountWritesScreen(locale, libraryOf(3));

    press(previewButtonOf("Beta"));
    await settle();

    expect(document.activeElement).toBe(requireIn(page(), CLOSE_ACTION));
  });

  it("stands directly in the frame's <main>, so the rest of the page goes inert", async () => {
    await mountWritesScreen(locale, libraryOf(3));

    press(previewButtonOf("Beta"));
    await settle();

    const host = requireIn(page(), '[data-testid="preset-carousel-host"]');
    expect(host.parentElement?.tagName).toBe("MAIN");
    const behind = [...(host.parentElement?.children ?? [])].filter(
      (band) => band !== host,
    );
    expect(behind.length).toBeGreaterThan(0);
    expect(behind.every((band) => band.hasAttribute("inert"))).toBe(true);
  });

  it("walks the whole list, the hidden presets included", async () => {
    await mountWritesScreen(locale, libraryOf(3, { 3: "hidden" }));
    press(previewButtonOf("Beta"));
    await settle();

    press(requireIn(page(), NEXT));
    await settle();

    expect(requireIn(page(), TITLE).textContent).toBe(titleOf(locale, "Gamma"));
    expect(requireIn(page(), POSITION).textContent).toBe("3 / 3");
  });

  it.each([
    ["the button", CLOSE_ACTION],
    ["the cross", CLOSE_CROSS],
  ])(
    "closes with %s and gives focus back to the card that opened it",
    async (_name, selector) => {
      await mountWritesScreen(locale, libraryOf(3));
      const opener = previewButtonOf("Beta");
      press(opener);
      await settle();

      press(requireIn(page(), selector));
      await settle();

      expect(page().querySelector(DIALOG)).toBeNull();
      expect(document.activeElement).toBe(opener);
    },
  );

  it("closes with Escape, back on the card that opened it, not the one it ended on", async () => {
    await mountWritesScreen(locale, libraryOf(3));
    const opener = previewButtonOf("Alfa");
    press(opener);
    await settle();
    press(requireIn(page(), NEXT));
    await settle();

    pressKey(requireIn(page(), DIALOG), "Escape");
    await settle();

    expect(page().querySelector(DIALOG)).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("sends no request, whatever is pressed in it", async () => {
    await mountWritesScreen(locale, libraryOf(3));
    press(previewButtonOf("Beta"));
    await settle();
    press(requireIn(page(), NEXT));
    press(requireIn(page(), CLOSE_ACTION));
    await settle();

    expect(writes()).toEqual([]);
    expect(allIn(page(), DIALOG)).toEqual([]);
  });
});

describe("a preview whose preset is gone after the list is read again", () => {
  const ORDER_CHANGED = { status: 409, body: { status: "order-changed" } };

  it("closes, and is not opened again by a list that holds the preset once more", async () => {
    const screen = await mountWritesScreen("ro", libraryOf(3));
    screen.writeAnswer = "hold";
    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();
    press(previewButtonOf("Beta"));
    await settle();
    expect(page().querySelector(DIALOG)).not.toBeNull();

    screen.listAnswer = listInOrder([1, 3]);
    await answerHeld(heldRequest("POST"), ORDER_CHANGED);

    expect(lines()).toEqual(["#1Alfa", "#2Gamma"]);
    expect(page().querySelector(DIALOG)).toBeNull();

    screen.writeAnswer = ORDER_CHANGED;
    screen.listAnswer = listInOrder([1, 2, 3]);
    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();

    expect(lines()).toEqual(["#1Alfa", "#2Beta", "#3Gamma"]);
    expect(page().querySelector(DIALOG)).toBeNull();
  });

  describe("after stepping to another slide than the one it opened on", () => {
    const PRESET_GONE = { status: 404, body: { status: "not-found" } };

    async function openOnBetaAndStepToGamma() {
      const screen = await mountWritesScreen("ro", libraryOf(3));
      screen.writeAnswer = "hold";
      pressWithFocus(controlOf("Alfa", "toggle"));
      await settle();
      press(previewButtonOf("Beta"));
      await settle();
      press(requireIn(page(), NEXT));
      await settle();
      expect(requireIn(page(), TITLE).textContent).toContain("Gamma");
      return screen;
    }

    it("stays open, still on the slide on screen, when the list drops the preset it was opened on", async () => {
      const screen = await openOnBetaAndStepToGamma();

      screen.listAnswer = listInOrder([1, 3]);
      await answerHeld(heldRequest("POST"), PRESET_GONE);

      expect(lines()).toEqual(["#1Alfa", "#2Gamma"]);
      expect(requireIn(page(), TITLE).textContent).toContain("Gamma");
      expect(requireIn(page(), POSITION).textContent).toBe("2 / 2");
    });

    it("closes when the list drops the preset on screen, and gives focus to the card that opened it", async () => {
      const screen = await openOnBetaAndStepToGamma();
      const opener = previewButtonOf("Beta");

      screen.listAnswer = listInOrder([1, 2]);
      await answerHeld(heldRequest("POST"), PRESET_GONE);

      expect(lines()).toEqual(["#1Alfa", "#2Beta"]);
      expect(page().querySelector(DIALOG)).toBeNull();
      expect(page().querySelector("[inert]")).toBeNull();
      expect(document.activeElement).toBe(opener);
    });
  });

  it("gives focus to the list's first control, not the page, when the opener card is among the gone", async () => {
    const screen = await mountWritesScreen("ro", libraryOf(3));
    screen.writeAnswer = "hold";
    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();
    press(previewButtonOf("Beta"));
    await settle();

    screen.listAnswer = listInOrder([1, 3]);
    await answerHeld(heldRequest("POST"), ORDER_CHANGED);

    const list = requireIn(page(), '[data-testid="staff-presets-list"]');
    const first = allIn(list, "button").find(
      (button) => button.getAttribute("tabindex") !== "-1",
    );
    expect(first).toBeDefined();
    expect(document.activeElement).toBe(first);
  });

  it("gives focus to the page heading when no card is left", async () => {
    const screen = await mountWritesScreen("ro", libraryOf(2));
    screen.writeAnswer = "hold";
    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();
    press(previewButtonOf("Beta"));
    await settle();

    screen.listAnswer = listInOrder([]);
    await answerHeld(heldRequest("POST"), ORDER_CHANGED);

    expect(page().querySelector(DIALOG)).toBeNull();
    expect(document.activeElement).toBe(
      requireIn(page(), '[data-testid="staff-presets-heading"]'),
    );
  });
});
