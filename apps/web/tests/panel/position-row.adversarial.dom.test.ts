// @vitest-environment happy-dom
//
// Counterexamples against the *Poziție* row as the screen mounts it (ADR 0191; DEVELOPMENT-SPEC §9; mockup
// `Configurare actiuni dulap.dc.html` lines 31, 68, 101, 107): the real `usePanelView` feeding the real `EditorPanel`
// over the real store.
//
// Three guards here are easy to write so that they cannot fail, and each is built to be able to:
//  - a key that "does nothing" proves nothing unless the same key from a row button does move, in the same test;
//  - a confirmation that "went away" proves nothing unless the same sequence without the intervening step keeps it;
//  - a sentence "in the accessible name" is checked against literals, not against the function that built the name.
import {
  KITCHEN_L_DESIGN,
  type Design,
  type RejectionDetail,
} from "@lemnaria/configurator-domain";
import { createTranslator } from "next-intl";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/use-content", async () => {
  const { ro } = await import("../support/romanian-content");
  return { useContent: () => ro };
});

import { resolveContent } from "@/i18n/content";
import { describePanel, type PositionSection } from "@/panel/panel-model";
import { EditorPanel } from "@/panel/editor-panel";
import { usePanelView } from "@/panel/use-panel-view";
import { useConfiguratorStore } from "@/store/configurator-store";

import ruMessages from "../../src/messages/ru.json";
import { createFakeProbeFactory } from "../support/fake-body-probe";
import { PAL_KITCHEN } from "../support/panel-material";
import { ro } from "../support/romanian-content";
import { occupiedMeta, offers } from "../support/selection-meta";

const ru = resolveContent(
  createTranslator({ locale: "ru", messages: ruMessages }),
);

/** Wall B of the seeded left-hand L, whose fridge strip (`p7`) and the hanging cabinet over it (`p24`) are removed
 *  first so that `p6` has a neighbour on both sides and a gap to extend into. */
const SELECTED_ID = "p6";
const OTHER_BODY_ID = "p5";
const DELETED_FIRST = ["p7", "p24"] as const;

let openings = 0;
let container: HTMLDivElement;
let root: Root;

function PanelAsTheScreenMountsIt() {
  return createElement(EditorPanel, { view: usePanelView() });
}

function openTheRow(
  options: { readonly canWrite?: boolean; readonly design?: Design } = {},
): void {
  act(() => {
    useConfiguratorStore.getState().hydrate({
      design: options.design ?? KITCHEN_L_DESIGN,
      designId: `position-row-adversarial-${String(openings++)}`,
      revision: "1",
      canWrite: options.canWrite ?? true,
    });
    useConfiguratorStore.getState().attachBodyProbe(createFakeProbeFactory());
    for (const id of DELETED_FIRST) {
      useConfiguratorStore.getState().select({ kind: "placement", id });
      useConfiguratorStore.getState().remove();
    }
    useConfiguratorStore
      .getState()
      .select({ kind: "placement", id: SELECTED_ID });
  });
  act(() => {
    root.render(createElement(PanelAsTheScreenMountsIt));
  });
}

function select(id: string): void {
  act(() => {
    useConfiguratorStore.getState().select({ kind: "placement", id });
  });
}

function elementAt(testId: string): HTMLElement {
  const element = maybeElementAt(testId);
  if (element === null) throw new Error(`the panel draws no ${testId}`);
  return element;
}

function maybeElementAt(testId: string): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

function press(element: HTMLElement): void {
  act(() => {
    element.click();
  });
}

interface KeyOptions {
  readonly altKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly shiftKey?: boolean;
}

/** A key as the browser delivers it: to the element that has the focus, which bubbles. */
function pressKeyOn(
  target: HTMLElement,
  key: string,
  options: KeyOptions = {},
): void {
  act(() => {
    target.focus();
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...options,
      }),
    );
  });
}

function placementsNow(): string {
  return JSON.stringify(useConfiguratorStore.getState().design.placements);
}

/** The move lines end in a full stop and a corner variant continues after the same words, so a line is recognised by
 *  its opening words, taken from the catalogue. */
function startsWithTheSentence(text: string, sentence: string): boolean {
  return text.startsWith(sentence.replace(/\.$/, ""));
}

function noticeText(): string {
  return maybeElementAt("panel-notice")?.textContent ?? "";
}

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

describe("the line that confirms an action does not outlive what it describes", () => {
  it("keeps the line while nothing else happens, so the cases below can lose it for a reason", () => {
    openTheRow();

    press(elementAt("position-move-left"));

    expect(noticeText()).toBe(ro.panel.position.confirmMovedLeft);
  });

  it("does not come back when the moved cabinet is selected again after another one, with nothing edited in between", () => {
    openTheRow();
    press(elementAt("position-move-left"));
    expect(noticeText()).toBe(ro.panel.position.confirmMovedLeft);

    select(OTHER_BODY_ID);
    expect(noticeText()).toBe("");
    select(SELECTED_ID);

    expect(noticeText()).toBe("");
  });

  it("does not come back when the panel is closed and the same cabinet is opened again", () => {
    openTheRow();
    press(elementAt("position-move-left"));
    expect(noticeText()).toBe(ro.panel.position.confirmMovedLeft);

    act(() => {
      useConfiguratorStore.getState().deselect();
    });
    expect(maybeElementAt("editor-panel")).toBeNull();
    select(SELECTED_ID);

    expect(noticeText()).toBe("");
  });

  it("is replaced, not stacked, by the next action's own line", () => {
    openTheRow();
    press(elementAt("position-move-left"));

    press(elementAt("position-move-right"));

    expect(
      startsWithTheSentence(noticeText(), ro.panel.position.confirmMovedRight),
    ).toBe(true);
  });

  it("survives a press on a control that is disabled, since nothing changed", () => {
    openTheRow();
    press(elementAt("position-move-left"));
    const refused = [
      ...container.querySelectorAll<HTMLElement>(
        '[data-testid^="position-"][aria-disabled="true"]',
      ),
    ];
    expect(refused.length, "the move must have used up a side").toBeGreaterThan(
      0,
    );

    for (const control of refused) press(control);

    expect(noticeText()).toBe(ro.panel.position.confirmMovedLeft);
  });

  it("says the width an extension ended at, and a move after it says the move", () => {
    openTheRow();
    press(elementAt("position-extend-left"));
    const widthNow = useConfiguratorStore
      .getState()
      .records.find(({ id }) => id === SELECTED_ID)?.widthMm;
    expect(widthNow).toBe(800);
    expect(noticeText()).toBe(ro.panel.position.confirmExtended(800));
    expect(useConfiguratorStore.getState().selection).toEqual({
      kind: "placement",
      id: SELECTED_ID,
    });
    expect(maybeElementAt("editor-panel")).not.toBeNull();

    press(elementAt("position-move-left"));

    expect(
      startsWithTheSentence(noticeText(), ro.panel.position.confirmMovedLeft),
    ).toBe(true);
  });

  it("goes when the width is changed by the stepper afterwards", () => {
    openTheRow();
    press(elementAt("position-move-left"));
    expect(noticeText()).not.toBe("");

    act(() => {
      useConfiguratorStore.getState().setWidth(400);
    });

    expect(noticeText()).toBe("");
  });

  it("never sits beside a refusal the store raised for a tap on a side the engine refuses", () => {
    openTheRow();
    while (
      elementAt("position-move-left").getAttribute("aria-disabled") !== "true"
    ) {
      press(elementAt("position-move-left"));
    }
    expect(
      startsWithTheSentence(noticeText(), ro.panel.position.confirmMovedLeft),
    ).toBe(true);

    // Wall B of a left-hand room: the screen's left is the wall's higher side, which is now spent.
    act(() => {
      useConfiguratorStore.getState().moveSelected("higher");
    });

    expect(useConfiguratorStore.getState().lastRejection).not.toBeNull();
    const rejectionShown = maybeElementAt("panel-rejection") !== null;
    const confirmationShown = startsWithTheSentence(
      noticeText(),
      ro.panel.position.confirmMovedLeft,
    );
    expect(rejectionShown, "the refusal must reach the panel").toBe(true);
    expect(confirmationShown).toBe(false);
  });
});

describe("repeated arrow presses", () => {
  it("walk the cabinet to the end of its run and stop there: the press that cannot move changes nothing, shows no refusal and keeps the last line", () => {
    openTheRow();
    let applied = 0;

    for (let pressNumber = 0; pressNumber < 12; pressNumber++) {
      const before = placementsNow();
      pressKeyOn(elementAt("position-move-left"), "ArrowLeft");
      if (placementsNow() === before) break;
      applied++;
    }

    const stillSelected = useConfiguratorStore.getState().selection;
    expect(applied, "the first presses must have moved it").toBeGreaterThan(0);
    expect(applied, "the run is finite").toBeLessThan(12);
    expect(stillSelected).toEqual({ kind: "placement", id: SELECTED_ID });
    expect(elementAt("position-move-left").getAttribute("aria-disabled")).toBe(
      "true",
    );
    expect(maybeElementAt("section-rejection")).toBeNull();
    expect(
      startsWithTheSentence(noticeText(), ro.panel.position.confirmMovedLeft),
    ).toBe(true);
    expect(useConfiguratorStore.getState().lastRejection).toBeNull();
  });

  it("move back as many times as they moved forward, and land where the cabinet began", () => {
    openTheRow();
    const start = placementsNow();
    let forward = 0;
    while (forward < 12) {
      const before = placementsNow();
      pressKeyOn(elementAt("position-move-left"), "ArrowLeft");
      if (placementsNow() === before) break;
      forward++;
    }
    expect(forward).toBeGreaterThan(0);
    expect(placementsNow()).not.toBe(start);

    for (let back = 0; back < forward; back++) {
      pressKeyOn(elementAt("position-move-right"), "ArrowRight");
    }

    const movedPlacements = JSON.parse(placementsNow()) as { id: string }[];
    const startPlacements = JSON.parse(start) as { id: string }[];
    const byId = (list: { id: string }[]) =>
      Object.fromEntries(list.map((entry) => [entry.id, entry]));
    expect(byId(movedPlacements)).toEqual(byId(startPlacements));
  });
});

describe("where the arrow keys are heard", () => {
  function everythingFocusableOutsideTheRow(): HTMLElement[] {
    const row = elementAt("position-row");
    return [
      ...container.querySelectorAll<HTMLElement>(
        'button, input, select, textarea, a[href], [tabindex], [role="listbox"], [role="option"]',
      ),
    ].filter((element) => !row.contains(element));
  }

  it("move nothing from any other control of the open panel, while the same keys from the row do", () => {
    openTheRow();
    const outside = everythingFocusableOutsideTheRow();
    expect(
      outside.map((element) => element.getAttribute("data-testid")),
      "the sweep must include the width stepper, or it proves nothing about it",
    ).toContain("width-step-wider");
    expect(outside.length).toBeGreaterThan(4);
    const before = placementsNow();

    for (const control of outside) {
      pressKeyOn(control, "ArrowLeft");
      pressKeyOn(control, "ArrowRight");
    }

    expect(placementsNow()).toBe(before);
    pressKeyOn(elementAt("position-move-left"), "ArrowLeft");
    expect(placementsNow()).not.toBe(before);
  });

  it("move nothing from a text field mounted inside the panel's body, while the same key from the row does", () => {
    openTheRow();
    const field = document.createElement("input");
    field.type = "text";
    elementAt("editor-panel").append(field);
    const before = placementsNow();

    pressKeyOn(field, "ArrowLeft");
    pressKeyOn(field, "ArrowRight");

    expect(placementsNow()).toBe(before);
    pressKeyOn(elementAt("position-move-left"), "ArrowLeft");
    expect(placementsNow()).not.toBe(before);
  });

  it.each([
    { name: "alt", options: { altKey: true } },
    { name: "ctrl", options: { ctrlKey: true } },
    { name: "meta", options: { metaKey: true } },
    { name: "shift", options: { shiftKey: true } },
  ])("ignore ←/→ held with $name, and still act without it", ({ options }) => {
    openTheRow();
    const before = placementsNow();

    pressKeyOn(elementAt("position-move-left"), "ArrowLeft", options);
    pressKeyOn(elementAt("position-move-right"), "ArrowRight", options);

    expect(placementsNow()).toBe(before);
    pressKeyOn(elementAt("position-move-left"), "ArrowLeft");
    expect(placementsNow()).not.toBe(before);
  });

  it("move the cabinet from an Extinde button too, and do not extend it", () => {
    openTheRow();
    const widthBefore = useConfiguratorStore
      .getState()
      .records.find(({ id }) => id === SELECTED_ID)?.widthMm;

    pressKeyOn(elementAt("position-extend-left"), "ArrowRight");

    expect(
      useConfiguratorStore
        .getState()
        .records.find(({ id }) => id === SELECTED_ID)?.widthMm,
    ).toBe(widthBefore);
    expect(
      startsWithTheSentence(noticeText(), ro.panel.position.confirmMovedRight),
    ).toBe(true);
  });

  it("never act on Enter or Space through the row's own handler, which the button's click owns", () => {
    openTheRow();
    const before = placementsNow();

    pressKeyOn(elementAt("position-move-left"), "Enter");
    pressKeyOn(elementAt("position-move-left"), " ");

    expect(placementsNow()).toBe(before);
  });

  it("keep the focus on the control that was pressed, so a second press lands on it", () => {
    openTheRow();

    pressKeyOn(elementAt("position-move-left"), "ArrowLeft");

    expect(document.activeElement).toBe(elementAt("position-move-left"));
  });
});

describe(`${ro.panel.position.extendWord} is absent, not disabled, while ${ro.panel.widthTitle} keeps its own state`, () => {
  it("draws no extension at all on a cabinet with no gap beside it, and the width stepper stays", () => {
    openTheRow();
    select("p4");

    expect(
      container.querySelectorAll('[data-testid^="position-extend-"]').length,
    ).toBe(0);
    expect(maybeElementAt("position-move-left")).not.toBeNull();
    expect(maybeElementAt("width-step-wider")).not.toBeNull();
  });

  it("draws the extension disabled, not absent, where the browser may not write", () => {
    openTheRow({ canWrite: false });

    const extend = elementAt("position-extend-left");

    expect(extend.getAttribute("aria-disabled")).toBe("true");
    expect(extend.getAttribute("aria-label")).toContain(
      ro.panel.readOnlyReason,
    );
  });

  it("shows the words the mockup shows for a gap wider than the cabinet can take", () => {
    openTheRow();

    const extend = elementAt("position-extend-left");

    expect(extend.textContent).toBe("Extinde+200 din 700");
    expect(extend.getAttribute("aria-label")).toBe(
      ro.panel.position.extendName(200, 800),
    );
  });
});

describe("the same sentence is on screen and in the name", () => {
  const CODES_WITH_A_LABEL = [
    "MOVE_NO_NEIGHBOUR",
    "MOVE_TOWARD_CORNER",
    "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
    "MOVE_CORNER_IS_STRUCTURAL",
    "MOVE_COLUMNS_NOT_ALIGNED",
    "MOVE_HOOD_OVERLAPS",
    "MOVE_KEY_COLLISION",
  ] as const;
  const LABEL = { kind: "bodyKind", bodyKind: "base_cabinet" } as const;

  function reasonFor(
    code: (typeof CODES_WITH_A_LABEL)[number],
  ): RejectionDetail {
    if (code === "MOVE_ACROSS_CORNER_WIDTH_DIFFERS") {
      const params = {
        label: LABEL,
        widthMm: 600,
        partnerWidthMm: 800,
        isPartnerEmpty: false,
      };
      return { code, params };
    }
    return { code, params: { label: LABEL } };
  }

  function refusedBothWays(code: (typeof CODES_WITH_A_LABEL)[number]) {
    const reason = reasonFor(code);
    return {
      move: {
        lower: { status: "refused", reason, towardCorner: false },
        higher: { status: "refused", reason, towardCorner: false },
      },
    } as const;
  }

  function positionSectionIn(
    content: typeof ro,
    code: (typeof CODES_WITH_A_LABEL)[number],
  ): PositionSection {
    const panel = describePanel({
      content,
      material: PAL_KITCHEN,
      meta: occupiedMeta({ wall: "A" }),
      offers: offers(3),
      rejection: null,
      widthOptions: [],
      buildableWidthSpanMm: undefined,
      positionActions: refusedBothWays(code),
      isBodyProbeAttached: true,
      canWrite: true,
      saveStatus: "idle",
    });
    if (panel.kind !== "open") throw new Error("expected an open panel");
    const section = panel.sections.find(({ kind }) => kind === "position");
    if (section?.kind !== "position") throw new Error("expected the row");
    return section;
  }

  describe.each([
    { language: "ro", content: ro },
    { language: "ru", content: ru },
  ])("in $language", ({ content }) => {
    it.each(CODES_WITH_A_LABEL)(
      "a move refused with %s is named with a real sentence, not a code or a placeholder",
      (code) => {
        const [left, right] = positionSectionIn(content, code).moves;

        for (const button of [left, right]) {
          expect(button.isDisabled).toBe(true);
          expect(button.reason).toBeDefined();
          const sentence = button.reason ?? "";
          expect(sentence.length).toBeGreaterThan(10);
          expect(sentence).not.toMatch(/MOVE_|rejection\.|\{|\}/);
          expect(button.accessibleName).toContain(sentence);
          expect(button.accessibleName).toContain(button.label);
          expect(button.accessibleName).not.toBe(button.label);
        }
      },
    );
  });

  it("the two languages give each refusal its own sentence, so one is not the other's fallback", () => {
    for (const code of CODES_WITH_A_LABEL) {
      const inRomanian = positionSectionIn(ro, code).moves[0].reason;
      const inRussian = positionSectionIn(ru, code).moves[0].reason;

      expect(inRussian, code).not.toBe(inRomanian);
    }
  });
});

describe("the row beside the width stepper in every state of the browser's write access", () => {
  const ACCESS_STATES = [
    { canWrite: true, saveStatus: "idle" },
    { canWrite: true, saveStatus: "saving" },
    { canWrite: true, saveStatus: "error" },
    { canWrite: true, saveStatus: "stopped" },
    { canWrite: true, saveStatus: "conflict" },
    { canWrite: true, saveStatus: "unauthorized" },
    { canWrite: false, saveStatus: "idle" },
    { canWrite: "checking", saveStatus: "idle" },
    { canWrite: "check-failed", saveStatus: "idle" },
  ] as const;

  const AVAILABLE = { status: "available" } as const;
  const SIZED = {
    widthOptions: [
      { widthMm: 400, verdict: AVAILABLE },
      { widthMm: 800, verdict: AVAILABLE },
    ],
    buildableWidthSpanMm: undefined,
  } as const;

  function panelIn(
    access: (typeof ACCESS_STATES)[number],
    saveResumesAtMs?: number,
  ) {
    const panel = describePanel({
      content: ro,
      material: PAL_KITCHEN,
      meta: occupiedMeta({ wall: "A" }),
      offers: offers(3),
      rejection: null,
      ...SIZED,
      widthSteps: {
        currentWidthMm: 600,
        narrower: { widthMm: 400, verdict: AVAILABLE },
        wider: { widthMm: 800, verdict: AVAILABLE },
      },
      widthRanges: [{ minMm: 400, maxMm: 800 }],
      positionActions: {
        move: {
          lower: { status: "available", acrossCorner: false },
          higher: { status: "available", acrossCorner: false },
        },
        extend: {
          lower: { fundFrom: "left", fromMm: 600, toMm: 800, gapMm: 200 },
        },
      },
      isBodyProbeAttached: true,
      ...access,
      ...(saveResumesAtMs === undefined ? {} : { saveResumesAtMs }),
    });
    if (panel.kind !== "open") throw new Error("expected an open panel");
    return panel;
  }

  function disabledness(panel: ReturnType<typeof panelIn>) {
    const position = panel.sections.find(({ kind }) => kind === "position");
    const width = panel.sections.find(({ kind }) => kind === "width");
    if (position?.kind !== "position" || width?.kind !== "width")
      throw new Error("the panel must carry both the row and the stepper");
    if (width.control !== "stepper")
      throw new Error("the fixture must give a stepper");
    return {
      row: [...position.moves, ...position.extensions].map(
        ({ isDisabled }) => isDisabled,
      ),
      stepper: width.steps.map(({ isDisabled }) => isDisabled),
    };
  }

  it.each(ACCESS_STATES)(
    "locks the row exactly when it locks the stepper: $canWrite / $saveStatus",
    (access) => {
      const { row, stepper } = disabledness(panelIn(access));

      expect(new Set(stepper).size).toBe(1);
      expect(new Set(row)).toEqual(new Set(stepper));
    },
  );

  it("agrees with the stepper while a save is paused: both stay available, the notice says when the change goes", () => {
    const paused = panelIn(
      { canWrite: true, saveStatus: "error" },
      Date.now() + 60_000,
    );

    const { row, stepper } = disabledness(paused);

    expect(paused.notice?.kind).toBe("save-paused");
    expect(stepper).toEqual([false, false]);
    expect(row).toEqual([false, false, false]);
  });
});
