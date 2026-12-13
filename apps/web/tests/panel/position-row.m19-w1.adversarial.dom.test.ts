// @vitest-environment happy-dom
//
// M19 W1 adversarial QA (plan §6 AC-P3, AC-P4's names, AC-P6's markup, AC-P7's one copy, AC-D1, AC-D2's presence; §7
// rows 2, 5, 7). The real `EditorPanel` is mounted over a view read from the real store, with its *Poziție* section or
// its sheet sections replaced by generated ones, so the row and the dock are driven through states the seeded kitchen
// never reaches: two different refusals, an extension refused for the read-only reason, no dock (N = 0) and three
// sections (N = 3). Every probed placement of the seeded L gives N ∈ {1, 2, 4}, so N = 0 and N = 3 exist only here.
//
// What `position-row.dom.test.ts` and `phone-sheet.dom.test.ts` already cover is not restated: they check one real
// cabinet's order, the read-only line and the p0 refusal. This file adds the generated sweep over the whole input
// space and the N = 0 … 4 dock. happy-dom has no layout engine, so nothing here asserts geometry (plan §6, R5).
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/use-content", async () => {
  const { ro } = await import("../support/romanian-content");
  return { useContent: () => ro };
});

import { EditorPanel } from "@/panel/editor-panel";
import {
  isSheetSection,
  type OpenPanel,
  type PanelSection,
  type PanelView,
  type PositionExtendButton,
  type PositionMoveButton,
  type PositionSection,
  type ScreenSide,
  type SheetSection,
} from "@/panel/panel-model";
import { usePanelView } from "@/panel/use-panel-view";
import { useConfiguratorStore } from "@/store/configurator-store";

import { createFakeProbeFactory } from "../support/fake-body-probe";
import { ro } from "../support/romanian-content";

/** The sink cabinet: all four sheet sections, so every subset of them can be offered. */
const FOUR_SECTION_CABINET_ID = "p0";
const SEED = 1912;
const RUNS = 150;
/** The glyph both moves draw, mirrored by CSS for the right one, and the reason line's prefix. */
const ARROW = "‹";

let container: HTMLDivElement;
let root: Root;
let openings = 0;

beforeEach(() => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  useConfiguratorStore.getState().detachBodyProbe();
  useConfiguratorStore.getState().deselect();
});

/** The view the screen would build for the sink cabinet, read once through the real hook. */
function realViewOfTheSinkCabinet(): OpenPanel {
  let captured: PanelView | undefined;
  function Capture() {
    captured = usePanelView();
    return null;
  }
  act(() => {
    const store = useConfiguratorStore.getState();
    store.hydrate({
      design: KITCHEN_L_DESIGN,
      designId: `m19-w1-adversarial-${String(openings++)}`,
      revision: "1",
      canWrite: true,
    });
    store.attachBodyProbe(createFakeProbeFactory());
    store.select({ kind: "placement", id: FOUR_SECTION_CABINET_ID });
  });
  act(() => {
    root.render(createElement(Capture));
  });
  if (captured?.kind !== "open")
    throw new Error("the sink cabinet opened no panel");
  return captured;
}

function mount(view: OpenPanel): void {
  act(() => {
    root.render(createElement(EditorPanel, { view }));
  });
}

function withSections(
  view: OpenPanel,
  sections: readonly PanelSection[],
): OpenPanel {
  return { ...view, sections };
}

function withPosition(view: OpenPanel, position: PositionSection): OpenPanel {
  return withSections(
    view,
    view.sections.map((section) =>
      section.kind === "position" ? position : section,
    ),
  );
}

function elementAt(testId: string): HTMLElement {
  const element = container.querySelector<HTMLElement>(
    `[data-testid="${testId}"]`,
  );
  if (element === null) throw new Error(`the panel draws no ${testId}`);
  return element;
}

function rowTestIds(): string[] {
  return [...elementAt("position-row").querySelectorAll("button")].map(
    (button) => button.getAttribute("data-testid") ?? "",
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Generated *Poziție* sections

/* eslint-disable no-restricted-syntax -- generated inputs of the lengths the row meets, not asserted wording: the property compares each with itself. */
/** Sentences of every length the row meets, the M17 corner sentence with five-digit widths among them (AC-P1). */
const SENTENCES = [
  "„Dulap” nu se poate muta în această parte: nu are un vecin cu care să schimbe locul.",
  "„Dulap” nu se poate muta: coloanele vecine nu sunt aliniate.",
  "„Dulap pentru chiuvetă” poate trece peste colț doar în locul unei coloane de aceeași lățime: aici sunt 12000 mm, dincolo de colț 10000 mm.",
  "Această legătură este doar pentru vizualizare.",
] as const;
/* eslint-enable no-restricted-syntax */

const sentenceArbitrary = fc.constantFrom(...SENTENCES);
/** Names with characters a careless join, trim or entity escape would change. */
const nameArbitrary = fc.string({
  unit: "grapheme",
  minLength: 1,
  maxLength: 40,
});

function moveArbitrary(
  screenSide: ScreenSide,
): fc.Arbitrary<PositionMoveButton> {
  return fc
    .record({
      label: fc.constantFrom(
        ro.panel.position.moveLeft,
        ro.panel.position.moveRight,
        "Переместить влево",
        "Переместить вправо",
      ),
      accessibleName: nameArbitrary,
      reason: fc.option(sentenceArbitrary, { nil: undefined }),
      isBesideCorner: fc.boolean(),
    })
    .map(({ reason, ...rest }) => ({
      ...rest,
      screenSide,
      domainSide: screenSide === "left" ? "lower" : "higher",
      isDisabled: reason !== undefined,
      ...(reason === undefined ? {} : { reason }),
    }));
}

function extendArbitrary(
  screenSide: ScreenSide,
): fc.Arbitrary<PositionExtendButton> {
  return fc
    .record({
      label: fc.constantFrom(
        "+50 mm",
        "+200 din 700",
        "+800 din 800",
        "+50 мм",
      ),
      accessibleName: nameArbitrary,
      reason: fc.option(sentenceArbitrary, { nil: undefined }),
    })
    .map(({ reason, ...rest }) => ({
      ...rest,
      screenSide,
      domainSide: screenSide === "left" ? "lower" : "higher",
      widthMm: 800,
      gapMm: 800,
      isDisabled: reason !== undefined,
      ...(reason === undefined ? {} : { reason }),
    }));
}

const extensionsArbitrary: fc.Arbitrary<readonly PositionExtendButton[]> =
  fc.oneof(
    fc.constant([]),
    extendArbitrary("left").map((button) => [button]),
    extendArbitrary("right").map((button) => [button]),
    fc.tuple(extendArbitrary("left"), extendArbitrary("right")),
  );

const positionArbitrary: fc.Arbitrary<PositionSection> = fc
  .record({
    title: fc.constantFrom(ro.panel.position.title, "Позиция"),
    left: moveArbitrary("left"),
    right: moveArbitrary("right"),
    extendWord: fc.constantFrom(ro.panel.position.extendWord, "Расширить"),
    extensions: extensionsArbitrary,
  })
  .map(({ left, right, ...rest }) => ({
    kind: "position",
    moves: [left, right],
    ...rest,
  }));

/** The distinct sentences a section carries, in the order its controls are drawn. */
function distinctReasons(section: PositionSection): string[] {
  const reasons = [...section.moves, ...section.extensions].flatMap((button) =>
    button.reason === undefined ? [] : [button.reason],
  );
  return [...new Set(reasons)];
}

function reasonLineTexts(): string[] {
  const reasons = container.querySelector('[data-testid="position-reasons"]');
  return reasons === null
    ? []
    : [...reasons.querySelectorAll("p")].map((line) => line.textContent);
}

describe("the position row over generated sections (fast-check)", () => {
  it("draws the two moves first, left then right, and every extension after them, screen-left first, in two groups", () => {
    const base = realViewOfTheSinkCabinet();
    fc.assert(
      fc.property(positionArbitrary, (section) => {
        mount(withPosition(base, section));

        expect(rowTestIds()).toEqual([
          "position-move-left",
          "position-move-right",
          ...section.extensions.map(
            (button) => `position-extend-${button.screenSide}`,
          ),
        ]);
        const groups = [...elementAt("position-row").children];
        expect(groups).toHaveLength(section.extensions.length === 0 ? 1 : 2);
        expect(groups[0]?.querySelectorAll("button")).toHaveLength(2);
      }),
      { seed: SEED, numRuns: RUNS },
    );
  });

  it("gives every control exactly the model's accessible name, and nothing inside a control a name of its own", () => {
    const base = realViewOfTheSinkCabinet();
    fc.assert(
      fc.property(positionArbitrary, (section) => {
        mount(withPosition(base, section));

        const buttons = [
          ...elementAt("position-row").querySelectorAll("button"),
        ];
        const expected = [...section.moves, ...section.extensions].map(
          (button) => button.accessibleName,
        );
        expect(
          buttons.map((button) => button.getAttribute("aria-label")),
        ).toEqual(expected);
        for (const button of buttons) {
          expect(
            button.querySelector(
              "[aria-label], [aria-labelledby], [role], [aria-live]",
            ),
          ).toBeNull();
          expect(button.hasAttribute("disabled")).toBe(false);
        }
      }),
      { seed: SEED + 1, numRuns: RUNS },
    );
  });

  it("draws one aria-hidden line per distinct sentence, arrowed only when exactly one move carries it, and none without a sentence", () => {
    const base = realViewOfTheSinkCabinet();
    fc.assert(
      fc.property(positionArbitrary, (section) => {
        mount(withPosition(base, section));

        const sentences = distinctReasons(section);
        const reasons = container.querySelector<HTMLElement>(
          '[data-testid="position-reasons"]',
        );
        if (sentences.length === 0) {
          expect(reasons).toBeNull();
          return;
        }
        expect(reasons?.getAttribute("aria-hidden")).toBe("true");
        expect(
          reasons?.querySelector("[role], [aria-live], button, a, [tabindex]"),
        ).toBeNull();
        const expectedLines = sentences.map((sentence) => {
          const carriers = section.moves.filter(
            (move) => move.reason === sentence,
          );
          return carriers.length === 1 ? `${ARROW}${sentence}` : sentence;
        });
        expect(reasonLineTexts()).toEqual(expectedLines);
        for (const arrow of reasons?.querySelectorAll("span") ?? []) {
          const line = arrow.closest("p")?.textContent ?? "";
          const carrier = section.moves.find(
            (move) => `${ARROW}${move.reason ?? ""}` === line,
          );
          expect(arrow.getAttribute("data-side")).toBe(carrier?.screenSide);
        }
      }),
      { seed: SEED + 2, numRuns: RUNS },
    );
  });

  it("draws no sentence inside any pill, on either shell: the line under the row is the one drawn copy and the name the one read copy (QA F1, owner 2026-12-13)", () => {
    const base = realViewOfTheSinkCabinet();
    fc.assert(
      fc.property(positionArbitrary, (section) => {
        mount(withPosition(base, section));

        for (const button of [...section.moves, ...section.extensions]) {
          const testId = `${"widthMm" in button ? "position-extend" : "position-move"}-${button.screenSide}`;
          const pill = elementAt(testId);
          for (const sentence of SENTENCES) {
            expect(pill.textContent).not.toContain(sentence);
          }
        }
      }),
      { seed: SEED + 3, numRuns: RUNS },
    );
  });
});

describe("the position row's title on the mounted panel (AC-P6, §7 row 7)", () => {
  it("is kept in the markup, and both the section and the group take their name from it", () => {
    const view = realViewOfTheSinkCabinet();
    mount(view);

    const section = elementAt("section-position");
    const group = elementAt("position-row");
    const titleId = section.getAttribute("aria-labelledby") ?? "";

    expect(titleId).not.toBe("");
    expect(group.getAttribute("aria-labelledby")).toBe(titleId);
    expect(group.getAttribute("role")).toBe("group");
    const title = container.querySelector(`[id="${titleId}"]`);
    expect(title?.textContent).toBe(ro.panel.position.title);
    expect(section.contains(title)).toBe(true);
    expect(title?.closest("[aria-hidden='true'], [hidden]")).toBeNull();
  });
});

describe("the extension pill's markup (AC-P5, owner ruling 2026-12-12)", () => {
  it("holds the word, then the amount stacked over the double arrow, as separate pieces, and keeps the model's name", () => {
    const base = realViewOfTheSinkCabinet();
    const extension: PositionExtendButton = {
      screenSide: "right",
      domainSide: "higher",
      label: "+50 mm",
      accessibleName: "Extinde la dreapta cu 50 mm",
      widthMm: 650,
      gapMm: 50,
      isDisabled: false,
    };
    const position = base.sections.find(
      (section) => section.kind === "position",
    );
    if (position?.kind !== "position")
      throw new Error("the sink cabinet has no position row");
    mount(withPosition(base, { ...position, extensions: [extension] }));

    const pill = elementAt("position-extend-right");
    const icon = pill.querySelector("svg");
    const stack = icon?.parentElement;
    const pieces = [...(stack?.parentElement?.children ?? [])];

    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(icon?.getAttribute("focusable")).toBe("false");
    expect(icon?.querySelector("title")).toBeNull();
    expect(pieces).toHaveLength(2);
    expect(pieces[0]?.textContent).toBe(ro.panel.position.extendWord);
    expect(pieces[1]).toBe(stack);
    expect(
      [...(stack?.children ?? [])].map((piece) => piece.tagName.toLowerCase()),
    ).toEqual(["span", "svg"]);
    expect(stack?.firstElementChild?.textContent).toBe("+50 mm");
    expect(pill.getAttribute("aria-label")).toBe("Extinde la dreapta cu 50 mm");
  });
});

describe("the segmented move control's markup (owner ruling 2026-12-12)", () => {
  it("puts the centre word between the two moves, drawn from the catalogue, hidden from readers and never focusable", () => {
    mount(realViewOfTheSinkCabinet());

    const control = elementAt("position-row").firstElementChild;
    const [left, word, right] = [...(control?.children ?? [])];

    expect(control?.children).toHaveLength(3);
    expect(left?.getAttribute("data-testid")).toBe("position-move-left");
    expect(right?.getAttribute("data-testid")).toBe("position-move-right");
    expect(word?.tagName.toLowerCase()).toBe("span");
    expect(word?.textContent).toBe(ro.panel.position.moveWord);
    expect(word?.getAttribute("aria-hidden")).toBe("true");
    expect(word?.hasAttribute("tabindex")).toBe(false);
    expect(word?.querySelector("button, a, [tabindex]")).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The dock over every subset of the four sheet sections

function sheetSectionsOf(view: OpenPanel): SheetSection[] {
  return view.sections.filter(isSheetSection);
}

/** Every subset of `items`, order kept. */
function subsetsOf<T>(items: readonly T[]): T[][] {
  return items.reduce<T[][]>(
    (subsets, item) => [
      ...subsets,
      ...subsets.map((subset) => [...subset, item]),
    ],
    [[]],
  );
}

describe("the dock for N = 0 … 4 offered sections (AC-D1, AC-D2's presence, §7 rows 5 and 6)", () => {
  it("has one button per offered section in §9's order, is the sheet's last child after the body, and is absent at N = 0", () => {
    const base = realViewOfTheSinkCabinet();
    const sheetSections = sheetSectionsOf(base);
    const rest = base.sections.filter((section) => !isSheetSection(section));
    expect(sheetSections.map((section) => section.kind)).toEqual([
      "replace",
      "finish",
      "handle",
      "width",
    ]);

    for (const offered of subsetsOf(sheetSections)) {
      mount(withSections(base, [...rest, ...offered]));
      const label = offered.map((section) => section.kind).join(",") || "none";

      const nav = container.querySelector('[data-testid="section-nav"]');
      if (offered.length === 0) {
        expect(nav, label).toBeNull();
        expect(
          container.querySelector('[data-testid^="section-nav-"]'),
          label,
        ).toBeNull();
        continue;
      }
      expect(elementAt("editor-panel").lastElementChild, label).toBe(nav);
      expect(elementAt("panel-body").contains(nav), label).toBe(false);
      expect(
        [...(nav?.querySelectorAll("button") ?? [])].map((button) =>
          button.getAttribute("data-testid"),
        ),
        label,
      ).toEqual(offered.map((section) => `section-nav-${section.kind}`));
    }
  });

  it("draws the count badge on the replace button only, and not at all when the replace list is empty", () => {
    const base = realViewOfTheSinkCabinet();
    const sheetSections = sheetSectionsOf(base);
    const rest = base.sections.filter((section) => !isSheetSection(section));
    const emptied = sheetSections.map((section) =>
      section.kind === "replace" ? { ...section, rows: [] } : section,
    );

    mount(withSections(base, [...rest, ...sheetSections]));
    const counted = [
      ...elementAt("section-nav").querySelectorAll("button"),
    ].filter((button) => button.querySelectorAll("span").length > 1);
    expect(counted.map((button) => button.getAttribute("data-testid"))).toEqual(
      ["section-nav-replace"],
    );

    mount(withSections(base, [...rest, ...emptied]));
    for (const button of elementAt("section-nav").querySelectorAll("button")) {
      expect(
        button.querySelectorAll("span"),
        button.getAttribute("data-testid") ?? "",
      ).toHaveLength(1);
      expect(button.textContent).not.toMatch(/\d/);
    }
  });
});
