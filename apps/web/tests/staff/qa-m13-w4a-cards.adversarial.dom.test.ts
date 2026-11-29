// @vitest-environment happy-dom
//
// Adversarial QA of the read-only preset cards (frame S5B, A4a-1 to A4a-5), written against the plan and the
// mockup (`ContBlocks2.dc.html:175-187`) rather than against the implementation. What it adds to the implementer's
// `staff-preset-card.dom.test.ts`: every leaf of both catalogues; the edge controls swept over library sizes and over a
// list that changes; the meta line swept over shapes and wall sizes; typed names swept as arbitrary showable text; the
// controls' own accessible names; the focus order; a plain image; the stylesheet's hooks and every rule that could cut
// a word; a library of 250.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { fc } from "@fast-check/vitest";
import {
  isShowablePresetName,
  type PresetShape,
} from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StaffPresetsGrid } from "@/staff/staff-presets-grid";
import type { StaffPresetWire } from "@/staff/staff-preset-wire";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { declarationsFor } from "../support/css-declarations";
import { accessibleNameOf } from "../support/read-aloud";
import { allIn, requireIn, type TestLocale } from "../support/render-with-intl";
import { codeOf, importClosureOf } from "../support/source-import-closure";
import {
  drawGrid,
  drawnGrid,
  INERT_CONTROLS,
  isMarkedDisabled,
  part,
  presetAt,
  unmountGrid,
  wallsOfShape,
} from "../support/staff-preset-cards";
import { PRESET_CARD } from "../support/staff-presets-wire";

const LOCALES = ["ro", "ru"] as const;
const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const MILLIMETRES: Readonly<Record<TestLocale, string>> = {
  ro: "mm",
  ru: "мм",
};
const NUM_RUNS = 40;
const CARD_LEAVES = [
  "meta",
  "badgeVisible",
  "badgeHidden",
  "dragNamed",
  "edit",
  "editNamed",
  "moveUp",
  "moveUpNamed",
  "moveDown",
  "moveDownNamed",
  "hide",
  "show",
  "hideNamed",
  "showNamed",
  "preview",
  "previewNamed",
  "delete",
  "deleteNamed",
] as const;
const RAW_KEY_OR_PLACEHOLDER =
  /staffPresets|presetSave\.|room\.shapes|\{\w*\}|undefined|NaN|\[object/u;
const STYLESHEET = readFileSync(
  resolve(import.meta.dirname, "../../src/staff/staff-presets.module.css"),
  "utf8",
);
const SHAPES: readonly PresetShape[] = ["linear", "L", "U"];

function librarySized(count: number): StaffPresetWire[] {
  return Array.from({ length: count }, (_, index) => presetAt(index + 1));
}

afterEach(() => {
  unmountGrid();
  vi.restoreAllMocks();
});

/** What every control of a card is called, in the order the DOM holds them. */
function controlsOf(card: HTMLElement): HTMLElement[] {
  return allIn(card, "button, a, input, select, textarea, [tabindex], [role]");
}

function withName(template: string, name: string): string {
  return template.split("{name}").join(name);
}

function placeholdersOf(template: string): string[] {
  return [...template.matchAll(/\{(\w+)\}/gu)]
    .map((match) => match[1] ?? "")
    .sort();
}

describe("the catalogues of the card (A4a-1)", () => {
  it.each(CARD_LEAVES)(
    "has a Russian %s that is not the Romanian one, in Cyrillic, with the same placeholders",
    (leaf) => {
      const ro = roMessages.staffPresets[leaf];
      const ru = ruMessages.staffPresets[leaf];

      expect(ru).not.toBe(ro);
      expect(ru).toMatch(/\p{Script=Cyrillic}/u);
      expect(ro).not.toMatch(/\p{Script=Cyrillic}/u);
      expect(placeholdersOf(ru)).toEqual(placeholdersOf(ro));
    },
  );

  it("names the unit literally: mm in Romanian, мм in Russian", () => {
    expect(roMessages.staffPresets.meta).toBe("{shape} · {walls} mm");
    expect(ruMessages.staffPresets.meta).toBe("{shape} · {walls} мм");
  });

  it("carries every leaf of the card in both catalogues and no leaf in one only", () => {
    expect(Object.keys(ruMessages.staffPresets).sort()).toEqual(
      Object.keys(roMessages.staffPresets).sort(),
    );
    for (const leaf of CARD_LEAVES) {
      expect(roMessages.staffPresets).toHaveProperty(leaf);
    }
  });
});

describe.each(LOCALES)("every element of §2.1 on a card in %s", (locale) => {
  const words = CATALOGUES[locale].staffPresets;
  const CASES = SHAPES.flatMap((shape) =>
    (["published", "hidden"] as const).map((status) => ({ shape, status })),
  );

  it.each(CASES)(
    "draws the picture, #n, badge, handle, name, meta and the five action controls of a $status $shape",
    ({ shape, status }) => {
      const [card] = drawGrid(locale, [
        presetAt(7, { shape, status, typedName: "Nume" }),
      ]);

      expect(allIn(card, "img")).toHaveLength(1);
      expect(part(card, "position").textContent).toBe("#7");
      expect(part(card, "badge").textContent).toBe(
        status === "hidden" ? words.badgeHidden : words.badgeVisible,
      );
      expect(part(card, "name").textContent).toBe("Nume");
      expect(part(card, "meta").textContent).not.toBe("");
      const buttonTexts = allIn(card, "button").map((button) =>
        button.textContent.trim(),
      );
      expect(buttonTexts).toEqual([
        "",
        words.edit,
        words.moveUp,
        words.moveDown,
        status === "hidden" ? words.show : words.hide,
        words.preview,
        words.delete,
      ]);
    },
  );

  it("shows no raw key, no unfilled placeholder and no undefined, in the text or in any name", () => {
    const cards = drawGrid(
      locale,
      SHAPES.flatMap((shape, index) => [
        presetAt(index * 2 + 1, { shape }),
        presetAt(index * 2 + 2, { shape, status: "hidden" }),
      ]),
    );

    for (const card of cards) {
      const names = allIn(card, "[aria-label]").map(
        (control) => control.getAttribute("aria-label") ?? "",
      );
      for (const text of [card.textContent, ...names]) {
        expect(text).not.toMatch(RAW_KEY_OR_PLACEHOLDER);
      }
    }
  });

  it("is in its own language: no word of the other catalogue's card on it", () => {
    const [card] = drawGrid(locale, [presetAt(1, { typedName: "X" })]);
    const otherWords = CATALOGUES[locale === "ro" ? "ru" : "ro"].staffPresets;

    const spoken = [
      card.textContent,
      ...allIn(card, "[aria-label]").map(
        (control) => control.getAttribute("aria-label") ?? "",
      ),
    ].join("\n");
    for (const leaf of [
      "edit",
      "moveUp",
      "moveDown",
      "hide",
      "preview",
      "badgeVisible",
    ] as const) {
      expect(spoken).not.toContain(otherWords[leaf]);
    }
  });
});

describe.each(LOCALES)("the edge controls in %s (A4a-2)", (locale) => {
  it.each([1, 2, 3, 250])(
    "marks exactly the first card's 'up' and the last card's 'down' in a library of %i",
    (count) => {
      const cards = drawGrid(locale, librarySized(count));

      expect(cards).toHaveLength(count);
      const marked = allIn(
        drawnGrid()?.container ?? document.body,
        "[aria-disabled]",
      );
      expect(marked.map((control) => control.dataset.testid)).toEqual([
        "staff-preset-move-up",
        "staff-preset-move-down",
      ]);
      const upCards = cards.filter((card) =>
        isMarkedDisabled(part(card, "move-up")),
      );
      const downCards = cards.filter((card) =>
        isMarkedDisabled(part(card, "move-down")),
      );
      expect(upCards).toEqual([cards[0]]);
      expect(downCards).toEqual([cards[count - 1]]);
    },
  );

  it("sweeps library sizes: no card in the middle carries aria-disabled at all, and no other control does", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 30 }), (count) => {
        const cards = drawGrid(locale, librarySized(count));

        cards.forEach((card, index) => {
          const up = part(card, "move-up");
          const down = part(card, "move-down");
          expect(up.hasAttribute("aria-disabled")).toBe(index === 0);
          expect(down.hasAttribute("aria-disabled")).toBe(index === count - 1);
          const others = allIn(card, "[aria-disabled]").filter(
            (control) => control !== up && control !== down,
          );
          expect(others).toEqual([]);
          expect(up.hasAttribute("disabled")).toBe(false);
          expect(down.hasAttribute("disabled")).toBe(false);
          expect(up.hasAttribute("tabindex")).toBe(false);
        });
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("follows the list: a card put in front takes the first place's mark off the old first card", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const render = (presets: readonly StaffPresetWire[]) => {
      act(() => {
        root.render(
          createElement(NextIntlClientProvider, {
            locale,
            messages: CATALOGUES[locale] as typeof roMessages,
            timeZone: "Europe/Chisinau",
            children: createElement(StaffPresetsGrid, {
              presets,
              controls: INERT_CONTROLS,
            }),
          }),
        );
      });
      return allIn(container, PRESET_CARD);
    };
    const two = librarySized(2);
    const lastOfTwo = render(two)[1];

    const three = [two[0], presetAt(9), two[1]].filter(
      (preset): preset is StaffPresetWire => preset !== undefined,
    );
    const cards = render(three);

    expect(lastOfTwo).toBe(cards[2]);
    expect(
      cards.map((card) => isMarkedDisabled(part(card, "move-up"))),
    ).toEqual([true, false, false]);
    expect(
      cards.map((card) => isMarkedDisabled(part(card, "move-down"))),
    ).toEqual([false, false, true]);
    const [only] = render(two.slice(0, 1));
    if (only === undefined) throw new Error("no card");
    expect(isMarkedDisabled(part(only, "move-up"))).toBe(true);
    expect(isMarkedDisabled(part(only, "move-down"))).toBe(true);
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("draws an empty list as an empty ordered list and does not throw", () => {
    drawGrid(locale, []);

    const list = requireIn(
      drawnGrid()?.container ?? document.body,
      '[data-testid="staff-presets-list"]',
    );
    expect(list.tagName).toBe("OL");
    expect(list.children).toHaveLength(0);
  });
});

describe.each(LOCALES)("the badge in %s (A4a-3)", (locale) => {
  const words = CATALOGUES[locale].staffPresets;

  it.each([
    ["published", words.badgeVisible],
    ["hidden", words.badgeHidden],
  ] as const)(
    "says %s in words and puts the status on the card and on the badge for the stylesheet",
    (status, text) => {
      const [card] = drawGrid(locale, [presetAt(1, { status })]);

      expect(part(card, "badge").textContent).toBe(text);
      expect(part(card, "badge").getAttribute("data-status")).toBe(status);
      expect(card.getAttribute("data-status")).toBe(status);
      expect(part(card, "badge").children).toHaveLength(0);
      expect(card.textContent).not.toMatch(/[✓⊘]/u);
    },
  );

  it("tells a hidden card from a visible one by its words alone, whatever the stylesheet", () => {
    const [visible, hidden] = drawGrid(locale, [
      presetAt(1),
      presetAt(2, { status: "hidden" }),
    ]);

    expect(part(visible, "badge").textContent).not.toBe(
      part(hidden, "badge").textContent,
    );
  });
});

describe("the badge and card styling (A4a-3)", () => {
  const declared = (className: string, property: string) =>
    declarationsFor(STYLESHEET, className, property);

  it("draws a hidden card's whole border dashed, a visible card's solid", () => {
    const borders = declared("card", "border-style");

    expect(borders.map(({ selector, value }) => [selector, value])).toEqual([
      ['.card[data-status="hidden"]', "dashed"],
    ]);
    expect(declared("card", "border").map(({ value }) => value)).toEqual([
      "1px solid var(--line)",
    ]);
  });

  it("draws the badge dashed unless it is the visible one, which is solid", () => {
    const borders = declared("badge", "border");

    expect(borders.map(({ selector, value }) => [selector, value])).toEqual([
      [".badge", "1px dashed var(--ink-muted)"],
      ['.badge[data-status="published"]', "1px solid var(--sent-edge)"],
    ]);
  });

  it("keeps the glyphs of the badge and the marks out of the text a reader hears", () => {
    const contents = ["badge", "handle", "secondary"].flatMap((className) =>
      declared(className, "content"),
    );

    expect(contents.length).toBeGreaterThanOrEqual(5);
    for (const { value } of contents) {
      expect(value).toMatch(/\/ ""$/u);
    }
  });
});

describe.each(LOCALES)("the meta line in %s (A4a-4, P-17)", (locale) => {
  const shortNames = CATALOGUES[locale].room.shapes;
  const unit = MILLIMETRES[locale];
  const wallSize = fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER });

  it("is the shape, the walls the shape has joined by ' × ', and the unit, for any wall sizes", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...SHAPES),
        fc.array(wallSize, { minLength: 3, maxLength: 3 }),
        (shape, sizes) => {
          const walls = wallsOfShape(shape, sizes);
          const [card] = drawGrid(locale, [presetAt(1, { shape, walls })]);

          const wallCount = { linear: 1, L: 2, U: 3 }[shape];
          const expectedWalls = sizes.slice(0, wallCount).join(" × ");
          expect(part(card, "meta").textContent).toBe(
            `${shortNames[shape].short} · ${expectedWalls} ${unit}`,
          );
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it.each([
    [{ aMm: Number.MAX_SAFE_INTEGER, bMm: 1000, cMm: 9007199254740990 }],
    [{ aMm: 4096, bMm: 10_000, cMm: 1_234_567 }],
  ] as const)(
    "writes a huge U's walls whole: no grouping, no exponent, no rounding (%o)",
    (walls) => {
      const [card] = drawGrid(locale, [presetAt(1, { shape: "U", walls })]);

      const text = part(card, "meta").textContent;
      expect(text).toContain(
        `${String(walls.aMm)} × ${String(walls.bMm)} × ${String(walls.cMm)} ${unit}`,
      );
      expect(text).toMatch(/^\D+ · \d+( × \d+)* (mm|мм)$/u);
    },
  );

  it("shows 3200 as 3200 and not as 3 200 or 3.200", () => {
    const [card] = drawGrid(locale, [
      presetAt(1, { shape: "linear", walls: { aMm: 3200 } }),
    ]);

    expect(part(card, "meta").textContent).toBe(
      `${shortNames.linear.short} · 3200 ${unit}`,
    );
  });

  it("is not the card's name: the meta is the short shape and the name is the long one", () => {
    const [card] = drawGrid(locale, [presetAt(1)]);

    expect(part(card, "meta").textContent).not.toBe(
      part(card, "name").textContent,
    );
    expect(part(card, "name").textContent).toContain(shortNames.L.name);
  });
});

describe.each(LOCALES)("the names in %s (A4a-1)", (locale) => {
  const words = CATALOGUES[locale].staffPresets;
  const unit = MILLIMETRES[locale];
  const benignShape = (): Record<string, number> => {
    const [card] = drawGrid(locale, [presetAt(1, { typedName: "Benign" })]);
    return countTags(card);
  };
  const FIXED_NAMES = [
    "<script>alert(1)</script>",
    '<img src="x" onerror="alert(1)">',
    "{name}",
    "{count, plural, one {a} other {b}}",
    "'{x}' ''",
    "$& $1 $$ $`",
    "&amp; &lt;b&gt;",
    'a "quoted" name',
    "שלום עולם مرحبا",
    "Cuisine à côté ñ ø",
    "Кухня «Берёзка»",
    "x".repeat(80),
    "w".repeat(5000),
  ];

  it.each(FIXED_NAMES)(
    "carries the typed name %j whole in the text and in every control's name, and adds nothing to the card",
    (typedName) => {
      const baseline = benignShape();
      const [card] = drawGrid(locale, [presetAt(1, { typedName })]);

      expect(part(card, "name").textContent).toBe(typedName);
      expect(countTags(card)).toEqual(baseline);
      const labels = allIn(card, "[aria-label]").map((control) =>
        control.getAttribute("aria-label"),
      );
      expect(labels).toEqual([
        withName(words.dragNamed, typedName),
        withName(words.editNamed, typedName),
        withName(words.moveUpNamed, typedName),
        withName(words.moveDownNamed, typedName),
        withName(words.hideNamed, typedName),
        withName(words.previewNamed, typedName),
        withName(words.deleteNamed, typedName),
      ]);
    },
  );

  it("shows any name the server may send as exactly that text, in a card of the same shape", () => {
    const baseline = benignShape();
    const showableName = fc
      .string({ unit: "grapheme", minLength: 1, maxLength: 80 })
      .filter(isShowablePresetName);

    fc.assert(
      fc.property(
        showableName,
        fc.constantFrom("published", "hidden"),
        (typedName, status) => {
          const [card] = drawGrid(locale, [presetAt(1, { typedName, status })]);

          expect(part(card, "name").textContent).toBe(typedName);
          expect(countTags(card)).toEqual(baseline);
          const toggle =
            status === "hidden" ? words.showNamed : words.hideNamed;
          expect(
            allIn(card, "[aria-label]").map((c) =>
              c.getAttribute("aria-label"),
            ),
          ).toContain(withName(toggle, typedName));
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("names an unnamed preset by its shape, walls, unit and, when it has one, its finish in lower case", () => {
    const shape = CATALOGUES[locale].room.shapes.L.name;
    const oak = CATALOGUES[locale].finish.pal["stejar-bardolino"].toLowerCase();
    const [none, palette, free, upperFree] = drawGrid(locale, [
      presetAt(1),
      presetAt(2, {
        finish: { kind: "palette-entry", entryId: "pal.stejar-bardolino" },
      }),
      presetAt(3, { finish: { kind: "free-colour", value: "#b8c4a1" } }),
      presetAt(4, { finish: { kind: "free-colour", value: "#B8C4A1" } }),
    ]);
    const nameOf = (card: HTMLElement | undefined) =>
      card === undefined ? "" : part(card, "name").textContent;

    expect(nameOf(none)).toBe(`${shape}, 3200 × 2400 ${unit}`);
    expect(nameOf(palette)).toBe(`${shape}, 3200 × 2400 ${unit}, ${oak}`);
    expect(nameOf(free)).toBe(`${shape}, 3200 × 2400 ${unit}, #b8c4a1`);
    expect(nameOf(upperFree)).toBe(`${shape}, 3200 × 2400 ${unit}, #b8c4a1`);
  });

  it("names a generated U by its three walls, and each control of it by that name", () => {
    const [card] = drawGrid(locale, [
      presetAt(1, { shape: "U", walls: { aMm: 4100, bMm: 2800, cMm: 2000 } }),
    ]);

    const name = `${CATALOGUES[locale].room.shapes.U.name}, 4100 × 2800 × 2000 ${unit}`;
    expect(part(card, "name").textContent).toBe(name);
    expect(
      allIn(card, "[aria-label]").map((control) =>
        control.getAttribute("aria-label"),
      ),
    ).toContain(withName(words.editNamed, name));
  });

  it("shows the typed name and not the generated one, whatever finish the facts carry", () => {
    const [card] = drawGrid(locale, [
      presetAt(1, {
        typedName: "Mea",
        finish: { kind: "free-colour", value: "#b8c4a1" },
      }),
    ]);

    expect(card.textContent).not.toContain("#b8c4a1");
  });
});

describe.each(LOCALES)("the picture in %s", (locale) => {
  it("is a plain <img> at exactly the wire's address, with none of next/image's marks", () => {
    const presets = librarySized(3);
    const cards = drawGrid(locale, presets);

    cards.forEach((card, index) => {
      const image = requireIn(card, "img");
      expect(image.getAttribute("src")).toBe(presets[index]?.imageUrl);
      expect(image.getAttribute("src")).not.toContain("/_next/image");
      for (const attribute of ["srcset", "sizes", "data-nimg", "loading"]) {
        expect(image.hasAttribute(attribute)).toBe(false);
      }
      expect(image.getAttribute("alt")).toBe("");
      expect(image.closest("button, a")).toBeNull();
    });
  });

  it("has the name as text in the same card, and the empty alt adds no utterance", () => {
    const [card] = drawGrid(locale, [presetAt(1, { typedName: "Nordic" })]);

    expect(card.contains(part(card, "name"))).toBe(true);
    expect(part(card, "name").textContent).toBe("Nordic");
    expect(requireIn(card, "img").hasAttribute("alt")).toBe(true);
    expect(requireIn(card, "img").getAttribute("role")).toBeNull();
  });
});

describe("the card's sources", () => {
  const ENTRIES = [
    "staff/staff-preset-card.tsx",
    "staff/staff-presets-grid.tsx",
  ];

  it("never reach next/image, next/link or raw markup, in the card, the grid or anything they import", () => {
    const closure = ENTRIES.flatMap(importClosureOf);

    const imports = closure.map((path) => codeOf(path)).join("\n");
    expect(imports).not.toMatch(/next\/image/u);
    for (const entry of ENTRIES) {
      expect(codeOf(entry)).not.toMatch(
        /next\/link|next\/image|dangerouslySetInnerHTML|href=|innerHTML/u,
      );
    }
  });
});

describe.each(LOCALES)(
  "what a reader of the screen can do with a card in %s",
  (locale) => {
    const words = CATALOGUES[locale].staffPresets;

    it("holds the controls in the order handle, edit, up, down, toggle, preview, delete and no other", () => {
      for (const status of ["published", "hidden"] as const) {
        const [card] = drawGrid(locale, [
          presetAt(1, { status, typedName: "N" }),
        ]);

        const order = controlsOf(card).map((control) => {
          if (control.dataset.testid === "staff-preset-move-up") return "up";
          if (control.dataset.testid === "staff-preset-move-down")
            return "down";
          const label = control.getAttribute("aria-label");
          return (
            {
              [withName(words.dragNamed, "N")]: "handle",
              [withName(words.editNamed, "N")]: "edit",
              [withName(words.hideNamed, "N")]: "toggle",
              [withName(words.showNamed, "N")]: "toggle",
              [withName(words.previewNamed, "N")]: "preview",
              [withName(words.deleteNamed, "N")]: "delete",
            }[label ?? ""] ?? `unknown ${control.outerHTML}`
          );
        });
        expect(order).toEqual([
          "handle",
          "edit",
          "up",
          "down",
          "toggle",
          "preview",
          "delete",
        ]);
      }
    });

    it("has no tabindex but the drag handles' -1, no link and no '#' address anywhere in a list of cards", () => {
      drawGrid(locale, librarySized(5));

      const root = drawnGrid()?.container ?? document.body;
      expect(
        allIn(root, "[tabindex]:not([data-mark='drag'][tabindex='-1'])"),
      ).toEqual([]);
      expect(allIn(root, "a, [href], [role=link]")).toEqual([]);
      expect(root.innerHTML).not.toContain('href="#"');
    });

    it("makes every control a plain button that cannot submit a form", () => {
      const [card] = drawGrid(locale, [presetAt(1)]);

      for (const control of controlsOf(card)) {
        expect(control.tagName).toBe("BUTTON");
        expect(control.getAttribute("type")).toBe("button");
      }
    });

    it("does nothing when any control is pressed: the DOM, the address and the network are as they were", () => {
      const [card] = drawGrid(locale, [presetAt(1), presetAt(2)]);
      const fetchSpy = vi.fn();
      vi.stubGlobal("fetch", fetchSpy);
      const before = drawnGrid()?.container.innerHTML;

      for (const control of allIn(
        drawnGrid()?.container ?? document.body,
        "button",
      )) {
        act(() => {
          control.dispatchEvent(
            new MouseEvent("click", { bubbles: true, cancelable: true }),
          );
          control.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
          );
        });
      }

      expect(card).toBeDefined();
      expect(drawnGrid()?.container.innerHTML).toBe(before);
      expect(fetchSpy).not.toHaveBeenCalled();
      vi.unstubAllGlobals();
    });

    it("names every control by the preset it acts on, so a list of cards is not a list of identical buttons", () => {
      const [card] = drawGrid(locale, [
        presetAt(1, { typedName: "Garsoniera compact" }),
      ]);

      const unnamed = allIn(card, "button")
        .map(accessibleNameOf)
        .filter((name) => !name.includes("Garsoniera compact"));
      expect(unnamed).toEqual([]);
    });

    it("reads each card once: the name appears once as text and the picture says nothing", () => {
      const [card] = drawGrid(locale, [presetAt(1, { typedName: "Unicat" })]);

      expect(
        allIn(card, "*").filter((element) => element.textContent === "Unicat"),
      ).toHaveLength(1);
      expect(requireIn(card, "img").getAttribute("alt")).toBe("");
    });
  },
);

describe.each(LOCALES)("a library of 250 in %s", (locale) => {
  it("draws 250 numbered cards in one ordered list, each with its own picture and without a React warning", () => {
    const errors = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const presets = librarySized(250);
    const cards = drawGrid(locale, presets);

    expect(cards).toHaveLength(250);
    expect(
      allIn(drawnGrid()?.container ?? document.body, "ol > li"),
    ).toHaveLength(250);
    expect(allIn(drawnGrid()?.container ?? document.body, "ol")).toHaveLength(
      1,
    );
    expect(cards.map((card) => part(card, "position").textContent)).toEqual(
      presets.map((preset) => `#${String(preset.position)}`),
    );
    expect(
      new Set(cards.map((card) => part(card, "image").getAttribute("src")))
        .size,
    ).toBe(250);
    expect(errors).not.toHaveBeenCalled();
  });

  it("draws the same markup every time for the same library and leaves it unchanged", () => {
    const presets = librarySized(12).map((preset) => Object.freeze(preset));
    drawGrid(locale, presets);
    const first = drawnGrid()?.container.innerHTML;
    drawGrid(locale, presets);

    expect(drawnGrid()?.container.innerHTML).toBe(first);
    expect(presets.map((preset) => preset.position)).toEqual(
      librarySized(12).map((preset) => preset.position),
    );
  });
});

describe("the stylesheet's grid and its refusal to cut words (A4a-5)", () => {
  const columns = declarationsFor(STYLESHEET, "grid", "grid-template-columns");

  it("is one column on a phone and four from 900px, and never four outside that query", () => {
    expect(columns.map(({ media, value }) => [media, value])).toEqual([
      ["", "minmax(0, 1fr)"],
      ["@media (min-width: 900px)", "repeat(4, minmax(0, 1fr))"],
    ]);
  });

  it("clips nothing a person reads: no overflow rule on the card, name, meta or controls, and no fixed height on them", () => {
    for (const className of [
      "card",
      "head",
      "identity",
      "name",
      "meta",
      "row",
      "handle",
      "primary",
      "secondary",
      "badge",
      "position",
    ]) {
      for (const property of [
        "overflow",
        "overflow-x",
        "overflow-y",
        "height",
        "max-height",
        "max-width",
        "width",
        "text-overflow",
        "white-space",
        "-webkit-line-clamp",
      ]) {
        expect(
          declarationsFor(STYLESHEET, className, property).map(
            ({ selector, value }) => `${selector}: ${value}`,
          ),
          `${className} ${property}`,
        ).toEqual([]);
      }
    }
  });

  it("lets a column shrink below its content so a long unbroken name wraps instead of widening the page", () => {
    expect(
      declarationsFor(STYLESHEET, "card", "min-width").map(
        ({ value }) => value,
      ),
    ).toEqual(["0"]);
    expect(
      declarationsFor(STYLESHEET, "name", "overflow-wrap").map(
        ({ value }) => value,
      ),
    ).toEqual(["anywhere"]);
  });

  it("grows a button's height with its words: a minimum touch target and no fixed height", () => {
    for (const className of ["handle", "primary", "secondary"]) {
      expect(
        declarationsFor(STYLESHEET, className, "min-height").map(
          ({ value }) => value,
        ),
      ).toContain("var(--touch-target)");
    }
  });

  it("has no global rule that cuts a button, list item or list in the app's own sheets", () => {
    const globals = readFileSync(
      resolve(import.meta.dirname, "../../src/app/globals.css"),
      "utf8",
    );

    expect(globals).not.toMatch(
      /(?:^|[\s,}])(?:button|li|ol|ul)\b[^{]*\{[^}]*(?:text-overflow|line-clamp|nowrap)/u,
    );
  });
});

function countTags(card: HTMLElement): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const element of allIn(card, "*")) {
    counts[element.tagName] = (counts[element.tagName] ?? 0) + 1;
  }
  return counts;
}
