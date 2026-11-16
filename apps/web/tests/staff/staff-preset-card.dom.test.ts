// @vitest-environment happy-dom
//
// The grid of preset cards (frame S5B) in Romanian and in Russian: each card's name, meta line, badge and
// controls, with the grid given the wire's own rows. happy-dom lays nothing out, so "nothing is cut with an ellipsis"
// is held here by what the DOM carries (the whole text) and by the stylesheet that would cut it; the picture of it is the
// visual pass.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { Finish, PresetShape } from "@lemnaria/configurator-domain";
import type { PresetWalls } from "@lemnaria/persistence";
import { createTranslator } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";

import { resolvePresetName } from "@/i18n/content";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { accessibleNameOf } from "../support/read-aloud";
import { allIn, requireIn, type TestLocale } from "../support/render-with-intl";
import {
  drawGrid,
  isMarkedDisabled,
  part,
  presetAt,
  unmountGrid,
} from "../support/staff-preset-cards";

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const LOCALES = ["ro", "ru"] as const;
// Without its comments, which say in words what the rules must not do.
const STYLESHEET = readFileSync(
  resolve(import.meta.dirname, "../../src/staff/staff-presets.module.css"),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//gu, "");
const L_WALLS: PresetWalls = { aMm: 3200, bMm: 2400 };
const U_WALLS: PresetWalls = { aMm: 4100, bMm: 2800, cMm: 2000 };
const LINEAR_WALLS: PresetWalls = { aMm: 2800 };

afterEach(unmountGrid);

function translatorFor(locale: TestLocale) {
  return createTranslator({
    locale,
    messages: CATALOGUES[locale] as typeof roMessages,
  });
}

describe.each(LOCALES)("the preset cards in %s", (locale) => {
  const words = CATALOGUES[locale].staffPresets;

  describe("the names (A4a-1)", () => {
    it("shows the typed name as it was typed, and calls every control by it", () => {
      const [card] = drawGrid(locale, [
        presetAt(1, { typedName: "Garsoniera compact" }),
      ]);

      expect(part(card, "name").textContent).toBe("Garsoniera compact");
      const namesOfButtons = allIn(card, "button").map(accessibleNameOf);
      expect(namesOfButtons).toEqual([
        words.dragNamed.replace("{name}", "Garsoniera compact"),
        words.editNamed.replace("{name}", "Garsoniera compact"),
        words.moveUpNamed.replace("{name}", "Garsoniera compact"),
        words.moveDownNamed.replace("{name}", "Garsoniera compact"),
        words.hideNamed.replace("{name}", "Garsoniera compact"),
        words.previewNamed.replace("{name}", "Garsoniera compact"),
        words.deleteNamed.replace("{name}", "Garsoniera compact"),
      ]);
    });

    it("draws a typed name as text: it adds no element and no picture beyond the preset's own", () => {
      const [card] = drawGrid(locale, [
        presetAt(1, { typedName: "<img src=x onerror=alert(1)>" }),
      ]);

      expect(part(card, "name").textContent).toBe(
        "<img src=x onerror=alert(1)>",
      );
      expect(allIn(card, "img")).toHaveLength(1);
      expect(card.querySelector("[onerror]")).toBeNull();
    });

    it("names an unnamed preset from its facts as Step 1 does, with the finish when it has one", () => {
      const finish: Finish = { kind: "free-colour", value: "#b8c4a1" };
      const [withFinish, withoutFinish] = drawGrid(locale, [
        presetAt(1, { finish }),
        presetAt(2),
      ]);

      const translate = translatorFor(locale);
      const nameOf = (finishOfName: Finish | undefined) =>
        resolvePresetName(translate, {
          shape: "L",
          wallsMm: [3200, 2400],
          finish: finishOfName,
        });
      expect(part(withFinish, "name").textContent).toBe(nameOf(finish));
      expect(part(withoutFinish, "name").textContent).toBe(nameOf(undefined));
      expect(nameOf(finish)).not.toBe(nameOf(undefined));
    });

    it("numbers every card by its own place, the hidden one's too", () => {
      const cards = drawGrid(locale, [
        presetAt(1),
        presetAt(2),
        presetAt(3, { status: "hidden" }),
      ]);

      expect(cards.map((card) => part(card, "position").textContent)).toEqual([
        "#1",
        "#2",
        "#3",
      ]);
    });

    it("names the toggle by what it does: hide a visible preset, show a hidden one", () => {
      const [visible, hidden] = drawGrid(locale, [
        presetAt(1, { typedName: "Alfa" }),
        presetAt(2, { status: "hidden", typedName: "Beta" }),
      ]);

      const toggleOf = (card: HTMLElement) =>
        requireIn(card, 'button[data-tone="accent"]');
      expect(toggleOf(visible).textContent).toBe(words.hide);
      expect(toggleOf(visible).getAttribute("aria-label")).toBe(
        words.hideNamed.replace("{name}", "Alfa"),
      );
      expect(toggleOf(hidden).textContent).toBe(words.show);
      expect(toggleOf(hidden).getAttribute("aria-label")).toBe(
        words.showNamed.replace("{name}", "Beta"),
      );
    });
  });

  describe("the move controls at the ends (A4a-2)", () => {
    it("disables 'up' on the first card and 'down' on the last, and nothing in between", () => {
      const cards = drawGrid(locale, [presetAt(1), presetAt(2), presetAt(3)]);

      const disabled = cards.map((card) => [
        isMarkedDisabled(part(card, "move-up")),
        isMarkedDisabled(part(card, "move-down")),
      ]);
      expect(disabled).toEqual([
        [true, false],
        [false, false],
        [false, true],
      ]);
    });

    it("disables both on a library of one", () => {
      const [only] = drawGrid(locale, [presetAt(1)]);

      expect(isMarkedDisabled(part(only, "move-up"))).toBe(true);
      expect(isMarkedDisabled(part(only, "move-down"))).toBe(true);
    });

    it("leaves them reachable and says the words of the move, not only a mark", () => {
      const [card] = drawGrid(locale, [presetAt(1)]);

      expect(part(card, "move-up").tagName).toBe("BUTTON");
      expect(part(card, "move-up").hasAttribute("disabled")).toBe(false);
      expect(part(card, "move-up").textContent).toContain(words.moveUp);
      expect(part(card, "move-down").textContent).toContain(words.moveDown);
    });

    it("marks no other control as disabled", () => {
      const cards = drawGrid(locale, [presetAt(1), presetAt(2)]);

      for (const card of cards) {
        const marked = allIn(card, '[aria-disabled="true"]');
        expect(
          marked.every((control) =>
            ["staff-preset-move-up", "staff-preset-move-down"].includes(
              control.dataset.testid ?? "",
            ),
          ),
        ).toBe(true);
      }
    });
  });

  describe("the badge (A4a-3)", () => {
    it("says visible or hidden in words, so the colour and the dashes are not the only sign", () => {
      const [visible, hidden] = drawGrid(locale, [
        presetAt(1),
        presetAt(2, { status: "hidden" }),
      ]);

      expect(part(visible, "badge").textContent).toBe(words.badgeVisible);
      expect(part(hidden, "badge").textContent).toBe(words.badgeHidden);
      expect(words.badgeVisible).not.toBe(words.badgeHidden);
    });
  });

  describe("the meta line (A4a-4, P-17)", () => {
    // The shape's name is the catalogue's own short name; what is checked here is the walls, their joiner and the unit.
    const MILLIMETRES: Readonly<Record<TestLocale, string>> = {
      ro: "mm",
      ru: "мм",
    };
    const CASES: readonly (readonly [PresetShape, PresetWalls, string])[] = [
      ["linear", LINEAR_WALLS, "2800"],
      ["L", L_WALLS, "3200 × 2400"],
      ["U", U_WALLS, "4100 × 2800 × 2000"],
    ];

    it.each(CASES)(
      "names the %s shape and every wall it has",
      (shape, walls, wallsText) => {
        const [card] = drawGrid(locale, [presetAt(1, { shape, walls })]);

        const shapeName = CATALOGUES[locale].room.shapes[shape].short;
        expect(part(card, "meta").textContent).toBe(
          `${shapeName} · ${wallsText} ${MILLIMETRES[locale]}`,
        );
      },
    );

    it("shows a U's three walls, one more than an L's", () => {
      const [lCard, uCard] = drawGrid(locale, [
        presetAt(1, { shape: "L", walls: L_WALLS }),
        presetAt(2, { shape: "U", walls: U_WALLS }),
      ]);

      const wallsIn = (card: HTMLElement) =>
        part(card, "meta").textContent.match(/\d+/gu);
      expect(wallsIn(lCard)).toEqual(["3200", "2400"]);
      expect(wallsIn(uCard)).toEqual(["4100", "2800", "2000"]);
    });
  });

  describe("nothing is cut (A4a-5)", () => {
    const LONG_NAME = `${"A family kitchen with a long name ".repeat(4)}end`;

    it("carries a long typed name and every label whole", () => {
      const [card] = drawGrid(locale, [presetAt(1, { typedName: LONG_NAME })]);

      expect(part(card, "name").textContent).toBe(LONG_NAME);
      const texts = allIn(card, "button").map((control) => control.textContent);
      for (const label of [
        words.edit,
        words.moveUp,
        words.moveDown,
        words.hide,
        words.preview,
      ]) {
        expect(texts.some((text) => text.includes(label))).toBe(true);
      }
    });

    it("has no rule in the stylesheet that cuts text with an ellipsis, a clamp or a hidden overflow of the name", () => {
      expect(STYLESHEET).not.toMatch(/text-overflow|ellipsis|line-clamp/u);
      expect(STYLESHEET).not.toMatch(/white-space:\s*nowrap/u);
      expect(nameRuleOf(STYLESHEET)).toMatch(/overflow-wrap:\s*anywhere/u);
      expect(nameRuleOf(STYLESHEET)).not.toMatch(
        /(?:^|[\s;{])overflow(?:-x|-y)?\s*:\s*hidden/u,
      );
    });
  });

  describe("the list", () => {
    it("is named a list, so `list-style: none` does not take its list semantics away in Safari", () => {
      drawGrid(locale, [presetAt(1)]);

      expect(
        requireIn(
          document.body,
          '[data-testid="staff-presets-list"]',
        ).getAttribute("role"),
      ).toBe("list");
    });
  });

  describe("the picture", () => {
    it("is a plain image at the wire's own address, with nothing the optimiser could rewrite", () => {
      const preset = presetAt(1);
      const [card] = drawGrid(locale, [preset]);

      const image = requireIn<HTMLImageElement>(
        card,
        '[data-testid="staff-preset-image"]',
      );
      expect(image.tagName).toBe("IMG");
      expect(image.getAttribute("src")).toBe(preset.imageUrl);
      expect(image.getAttribute("src")).toBe(
        `/api/staff/presets/${preset.id}/image`,
      );
      expect(image.hasAttribute("srcset")).toBe(false);
      expect(image.getAttribute("alt")).toBe("");
    });

    it("is each card's own, hidden ones too", () => {
      const presets = [presetAt(1), presetAt(2, { status: "hidden" })];
      const cards = drawGrid(locale, presets);

      expect(
        cards.map((card) => part(card, "image").getAttribute("src")),
      ).toEqual(presets.map((preset) => preset.imageUrl));
    });
  });
});

function nameRuleOf(stylesheet: string): string {
  const rule = /\.name\s*\{[^}]*\}/u.exec(stylesheet);
  if (rule === null) throw new Error("the stylesheet has no .name rule");
  return rule[0];
}
