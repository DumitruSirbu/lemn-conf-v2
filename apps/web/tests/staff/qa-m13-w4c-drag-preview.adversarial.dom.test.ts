// @vitest-environment happy-dom
//
// Adversarial QA of M13 W4c (drag by the handle, close-only preview), written apart from the implementer's tests. It plays
// what those do not: a drag whose card leaves the list, a second pointer, focus after a failed drop, a list that changes under
// an open preview, the preview's keys, and the words that must never appear in a close-only pop-up.
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import {
  insideCard,
  layOutCardsInAColumn,
  sendPointer,
} from "../support/preset-drag-pointer";
import { allIn, requireIn } from "../support/render-with-intl";
import {
  RATE_LIMITED_ANSWER,
  UNAVAILABLE_ANSWER,
  type ServerAnswer,
} from "../support/staff-kitchens-wire";
import {
  answerHeld,
  cardNamed,
  cards,
  controlOf,
  heldRequest,
  libraryOf,
  lines,
  listInOrder,
  mountWritesScreen,
  page,
  pressWithFocus,
  settle,
  unmountWritesScreen,
  writes,
} from "../support/staff-preset-writes-screen";
import { staffPresetIdOf } from "../support/staff-presets-wire";

const ID = staffPresetIdOf;
const HANDLE = '[data-testid="staff-preset-handle"]';
const DIALOG = '[data-testid="preset-carousel-dialog"]';
const TITLE = '[data-testid="preset-carousel-name"]';
const POSITION = '[data-testid="preset-carousel-position"]';
const CLOSE_ACTION = '[data-testid="preset-carousel-close-action"]';
const CLOSE_CROSS = '[data-testid="preset-carousel-close"]';
const PREVIOUS = '[data-testid="preset-carousel-previous"]';
const NEXT = '[data-testid="preset-carousel-next"]';
const PREVIEW_BUTTON = '[data-testid="staff-preset-preview"]';
const ORDER_CHANGED: ServerAnswer = {
  status: 409,
  body: { status: "order-changed" },
};

afterEach(unmountWritesScreen);

function handleOf(name: string): HTMLElement {
  return requireIn(cardNamed(name), HANDLE);
}

function previewButtonOf(name: string): HTMLElement {
  return requireIn(cardNamed(name), PREVIEW_BUTTON);
}

function hasDragMarks(): boolean {
  return cards().some((card) => card.hasAttribute("data-drag"));
}

function press(control: Element): void {
  act(() => {
    (control as HTMLElement).focus();
    control.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
  });
}

function pressKey(target: Element, key: string, shiftKey = false): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        shiftKey,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
}

function titleText(): string {
  return requireIn(page(), TITLE).textContent;
}

describe("a drag whose card leaves the list before the release", () => {
  it("leaves no drag mark on any card once the list is read again without it", async () => {
    const screen = await mountWritesScreen("ro", libraryOf(3));
    layOutCardsInAColumn();
    sendPointer(handleOf("Beta"), { type: "pointerdown", y: insideCard(1) });
    sendPointer(handleOf("Beta"), { type: "pointermove", y: insideCard(1) });
    screen.writeAnswer = ORDER_CHANGED;
    screen.listAnswer = listInOrder([1, 3]);

    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();

    expect(lines()).toEqual(["#1Alfa", "#2Gamma"]);
    expect(hasDragMarks()).toBe(false);
  });
});

describe("a second pointer during a drag", () => {
  it("hands the drag to a primary pointer of another kind that presses mid-drag, so the first pointer's release moves nothing", async () => {
    await mountWritesScreen("ro", libraryOf(4));
    layOutCardsInAColumn();
    sendPointer(handleOf("Alfa"), { type: "pointerdown", y: insideCard(0) });

    sendPointer(handleOf("Gamma"), {
      type: "pointerdown",
      y: insideCard(2),
      kind: "touch",
      pointerId: 7,
    });
    sendPointer(handleOf("Alfa"), { type: "pointerup", y: insideCard(3) });
    await settle();

    expect(writes()).toEqual([]);
  });

  it("sends one write for two drops released in one tick", async () => {
    const screen = await mountWritesScreen("ro", libraryOf(4));
    layOutCardsInAColumn();
    screen.writeAnswer = "hold";

    sendPointer(handleOf("Alfa"), { type: "pointerdown", y: insideCard(0) });
    sendPointer(handleOf("Alfa"), { type: "pointerup", y: insideCard(2) });
    sendPointer(handleOf("Delta"), { type: "pointerdown", y: insideCard(3) });
    sendPointer(handleOf("Delta"), { type: "pointerup", y: insideCard(0) });
    await settle();

    expect(writes()).toHaveLength(1);
  });

  it("ignores moves of a pointer that did not press", async () => {
    await mountWritesScreen("ro", libraryOf(4));
    layOutCardsInAColumn();
    sendPointer(handleOf("Alfa"), { type: "pointerdown", y: insideCard(0) });

    sendPointer(handleOf("Alfa"), {
      type: "pointermove",
      y: insideCard(3),
      pointerId: 9,
    });

    expect(cards().map((card) => card.getAttribute("data-drag"))).toEqual([
      "dragged",
      null,
      null,
      null,
    ]);
  });
});

describe("a drag released outside the list", () => {
  it.each([
    ["left of the cards", -5],
    ["right of the cards", 305],
  ])("sends nothing when released %s", async (_name, clientX) => {
    await mountWritesScreen("ro", libraryOf(4));
    layOutCardsInAColumn();
    const handle = handleOf("Alfa");
    sendPointer(handle, { type: "pointerdown", y: insideCard(0) });

    act(() => {
      handle.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          pointerId: 1,
          isPrimary: true,
          pointerType: "mouse",
          button: 0,
          clientX,
          clientY: insideCard(2),
        }),
      );
    });
    await settle();

    expect(writes()).toEqual([]);
    expect(hasDragMarks()).toBe(false);
  });

  it("sends nothing when released above the first card or below the last", async () => {
    await mountWritesScreen("ro", libraryOf(4));
    layOutCardsInAColumn();

    for (const releaseY of [-20, insideCard(3) + 400]) {
      sendPointer(handleOf("Beta"), { type: "pointerdown", y: insideCard(1) });
      sendPointer(handleOf("Beta"), { type: "pointerup", y: releaseY });
    }
    await settle();

    expect(writes()).toEqual([]);
  });
});

describe("focus after a drop", () => {
  const FAILURES: readonly [string, ServerAnswer][] = [
    ["the outage", UNAVAILABLE_ANSWER],
    ["a limit", RATE_LIMITED_ANSWER(30)],
    ["a changed order", ORDER_CHANGED],
  ];

  it.each(FAILURES)(
    "puts focus back on the dragged card's own handle after %s, with the order as it was",
    async (_name, answer) => {
      const screen = await mountWritesScreen("ro", libraryOf(3));
      layOutCardsInAColumn();
      screen.writeAnswer = answer;
      screen.listAnswer = libraryOf(3);

      sendPointer(handleOf("Alfa"), { type: "pointerdown", y: insideCard(0) });
      sendPointer(handleOf("Alfa"), { type: "pointerup", y: insideCard(2) });
      await settle();

      expect(lines()).toEqual(["#1Alfa", "#2Beta", "#3Gamma"]);
      expect(document.activeElement).toBe(handleOf("Alfa"));
    },
  );

  it("keeps focus on a control the person moved to meanwhile, as a button move does", async () => {
    const screen = await mountWritesScreen("ro", libraryOf(3));
    layOutCardsInAColumn();
    screen.writeAnswer = "hold";
    sendPointer(handleOf("Alfa"), { type: "pointerdown", y: insideCard(0) });
    sendPointer(handleOf("Alfa"), { type: "pointerup", y: insideCard(2) });
    await settle();
    const elsewhere = controlOf("Beta", "toggle");
    act(() => {
      elsewhere.focus();
    });

    await answerHeld(heldRequest("POST"), {
      body: { order: [ID(2), ID(3), ID(1)] },
    });

    expect(document.activeElement).toBe(elsewhere);
  });
});

describe("the preview's keys", () => {
  it("steps with the arrow keys, stops at both ends, and never wraps", async () => {
    await mountWritesScreen("ro", libraryOf(3));
    press(previewButtonOf("Alfa"));
    await settle();
    const dialog = requireIn(page(), DIALOG);

    pressKey(dialog, "ArrowLeft");
    expect(requireIn(page(), POSITION).textContent).toBe("1 / 3");
    pressKey(dialog, "ArrowRight");
    pressKey(dialog, "ArrowRight");
    pressKey(dialog, "ArrowRight");
    expect(requireIn(page(), POSITION).textContent).toBe("3 / 3");
    pressKey(dialog, "ArrowLeft");
    expect(requireIn(page(), POSITION).textContent).toBe("2 / 3");
  });

  it("hands focus to the close button when Next reaches the last slide", async () => {
    await mountWritesScreen("ro", libraryOf(2));
    press(previewButtonOf("Alfa"));
    await settle();

    press(requireIn(page(), NEXT));
    await settle();

    expect(document.activeElement).toBe(requireIn(page(), CLOSE_ACTION));
  });

  it("holds Tab inside the pop-up in both directions", async () => {
    await mountWritesScreen("ro", libraryOf(3));
    press(previewButtonOf("Beta"));
    await settle();
    const dialog = requireIn(page(), DIALOG);
    const ring = [CLOSE_CROSS, PREVIOUS, NEXT, CLOSE_ACTION].map((selector) =>
      requireIn(dialog, selector),
    );

    const [firstStop, lastStop] = [ring[0], ring[3]] as [
      HTMLElement,
      HTMLElement,
    ];
    act(() => {
      lastStop.focus();
    });
    pressKey(lastStop, "Tab");
    expect(document.activeElement).toBe(firstStop);
    pressKey(firstStop, "Tab", true);
    expect(document.activeElement).toBe(lastStop);
  });

  it("closes a one-preset pop-up with Escape, which has no Previous or Next", async () => {
    await mountWritesScreen("ro", libraryOf(1));
    const opener = previewButtonOf("Alfa");
    press(opener);
    await settle();
    const dialog = requireIn(page(), DIALOG);

    expect(dialog.querySelector(PREVIOUS)).toBeNull();
    expect(dialog.querySelector(POSITION)).toBeNull();
    pressKey(dialog, "Escape");
    await settle();

    expect(page().querySelector(DIALOG)).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(page().querySelector("[inert]")).toBeNull();
  });
});

describe("rapid open and close", () => {
  it("returns focus to the card of the latest opening, and leaves the page live", async () => {
    await mountWritesScreen("ro", libraryOf(3));

    for (const name of ["Alfa", "Gamma", "Beta"]) {
      const opener = previewButtonOf(name);
      press(opener);
      await settle();
      pressKey(requireIn(page(), DIALOG), "Escape");
      await settle();
      expect(document.activeElement).toBe(opener);
    }

    expect(page().querySelector(DIALOG)).toBeNull();
    expect(page().querySelector("[inert]")).toBeNull();
  });

  it("draws one pop-up for a press that arrives twice before the page redraws", async () => {
    await mountWritesScreen("ro", libraryOf(3));

    act(() => {
      previewButtonOf("Beta").click();
      previewButtonOf("Beta").click();
    });
    await settle();

    expect(allIn(page(), DIALOG)).toHaveLength(1);
    press(requireIn(page(), CLOSE_ACTION));
    await settle();
    expect(allIn(page(), DIALOG)).toHaveLength(0);
  });

  it("opens again on the card pressed after being closed on the last slide", async () => {
    await mountWritesScreen("ro", libraryOf(3));
    press(previewButtonOf("Alfa"));
    await settle();
    press(requireIn(page(), NEXT));
    press(requireIn(page(), NEXT));
    press(requireIn(page(), CLOSE_ACTION));
    await settle();

    press(previewButtonOf("Beta"));
    await settle();

    expect(requireIn(page(), POSITION).textContent).toBe("2 / 3");
  });
});

describe.each([
  ["ro", roMessages],
  ["ru", ruMessages],
] as const)(
  "a close-only preview in %s offers nothing to choose",
  (locale, messages) => {
    it("shows no Select, no copy wording and no status on any slide, and sends nothing", async () => {
      await mountWritesScreen(locale, libraryOf(4, { 2: "hidden" }));
      press(previewButtonOf("Alfa"));
      await settle();

      for (let slide = 0; slide < 4; slide += 1) {
        const dialog = requireIn(page(), DIALOG);
        const spoken = dialog.textContent;
        expect(
          dialog.querySelector('[data-testid="preset-carousel-select"]'),
        ).toBe(null);
        expect(dialog.querySelector("[aria-busy]")).toBeNull();
        expect(
          requireIn(dialog, '[data-testid="preset-carousel-status"]')
            .textContent,
        ).toBe("");
        for (const chooserWord of [
          messages.presetChooser.select,
          messages.presetChooser.selecting,
          messages.presetChooser.selectFailed,
          messages.presetChooser.selectLimitReached,
        ]) {
          expect(spoken).not.toContain(chooserWord);
        }
        if (slide < 3) press(requireIn(page(), NEXT));
      }
      await settle();

      expect(writes()).toEqual([]);
    });

    it("titles each slide with its own name and no left-over placeholder, even for a name made of braces", async () => {
      const braces = "{name} 'x' <b>";
      await mountWritesScreen(locale, {
        body: {
          presets: [
            {
              ...(libraryOf(1).body as { presets: Record<string, unknown>[] })
                .presets[0],
              typedName: braces,
            },
          ],
        },
      });
      press(previewButtonOf(braces));
      await settle();

      expect(titleText()).toBe(
        messages.staffPresets.previewTitle.replace("{name}", braces),
      );
      expect(requireIn(page(), DIALOG).querySelector("b")).toBeNull();
    });
  },
);

describe("a list that changes under an open preview", () => {
  it("keeps the preset it was opened on when the order is put back after a failed move", async () => {
    const screen = await mountWritesScreen("ro", libraryOf(3));
    screen.writeAnswer = "hold";
    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();
    expect(lines()).toEqual(["#1Beta", "#2Alfa", "#3Gamma"]);
    press(previewButtonOf("Beta"));
    await settle();
    expect(titleText()).toContain("Beta");

    await answerHeld(heldRequest("POST"), UNAVAILABLE_ANSWER);

    expect(lines()).toEqual(["#1Alfa", "#2Beta", "#3Gamma"]);
    expect(titleText()).toContain("Beta");
  });

  it("still shows a pop-up, or lets go of the page, when the list shrinks past the slide on screen", async () => {
    const screen = await mountWritesScreen("ro", libraryOf(4));
    screen.writeAnswer = "hold";
    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();
    press(previewButtonOf("Gamma"));
    await settle();
    expect(requireIn(page(), POSITION).textContent).toBe("3 / 4");

    screen.listAnswer = listInOrder([1, 3]);
    await answerHeld(heldRequest("POST"), ORDER_CHANGED);

    expect(lines()).toEqual(["#1Alfa", "#2Gamma"]);
    expect(titleText()).toContain("Gamma");
    expect(requireIn(page(), POSITION).textContent).toBe("2 / 2");
  });
});
