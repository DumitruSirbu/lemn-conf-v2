// @vitest-environment happy-dom
//
// Adversarial QA of M13 W6e: the card's "Șterge" and its confirm dialog, in Romanian and in Russian. It attacks what the
// implementer's own suite (`staff-preset-delete.dom.test.ts`) leaves open: that the dialog and the card leave in one commit
// (the focus the dialog gives back depends on it), what the page does with a `200` whose order is not the order shown
// without the preset, where focus goes for every position of the deleted card (neighbours hidden, renumbered or gone
// by a move or a reload that landed while the dialog was open), that the dialog names the preset as its card does at the
// moment it is answered, that nothing ever offers an undo, and what a page that has gone does with an answer.
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { getStaffSessionExpiry } from "@/staff/staff-session-expiry";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import type { HeldRequest } from "../support/staff-kitchens-wire";
import {
  FORBIDDEN_ANSWER,
  UNAUTHENTICATED_ANSWER,
  UNAVAILABLE_ANSWER,
  type ServerAnswer,
} from "../support/staff-kitchens-wire";
import { allIn, requireIn } from "../support/render-with-intl";
import {
  NOTICE_REGION,
  TOAST,
  answerHeld,
  cardNamed,
  cards,
  controlOf,
  heldRequest,
  leavePage,
  libraryOf,
  lines,
  listInOrder,
  listReads,
  mountWritesScreen,
  orderAnswer,
  page,
  pressWithFocus,
  settle,
  textOf,
  unmountWritesScreen,
  writes,
} from "../support/staff-preset-writes-screen";
import { staffPresetIdOf } from "../support/staff-presets-wire";

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const LOCALES = ["ro", "ru"] as const;
const ID = staffPresetIdOf;
const DIALOG = '[role="alertdialog"]';
const HEADING = '[data-testid="staff-presets-heading"]';
const SUMMARY = '[data-testid="staff-preset-delete-summary"]';
const NAMES_IN_ORDER = ["Alfa", "Beta", "Gamma", "Delta"] as const;
const CHANGED: ServerAnswer = {
  status: 409,
  body: { status: "order-changed" },
};
const GONE: ServerAnswer = { status: 404, body: { status: "not-found" } };

afterEach(unmountWritesScreen);

function dialog(): HTMLElement {
  return requireIn(document.body, DIALOG);
}

function isDialogOpen(): boolean {
  return document.querySelector(DIALOG) !== null;
}

function buttonsOfDialog(): { confirm: HTMLElement; cancel: HTMLElement } {
  const [confirm, cancel] = allIn(dialog(), "button");
  if (confirm === undefined || cancel === undefined) {
    throw new Error("the dialog does not hold its two buttons");
  }
  return { confirm, cancel };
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

async function openDeleteOf(name: string): Promise<void> {
  pressWithFocus(controlOf(name, "delete"));
  await settle();
}

async function confirmDeletion(): Promise<void> {
  press(buttonsOfDialog().confirm);
  await settle();
}

/**
 * Answers a held request and lets only promise continuations run, inside one `act`: no timer is allowed to fire. Whatever
 * the page does on the answer by way of a timer, a macrotask or a later commit has not happened when this returns.
 */
async function answerInOneAct(
  held: HeldRequest,
  answer: ServerAnswer,
): Promise<void> {
  await act(async () => {
    held.answer(answer);
    for (let round = 0; round < 12; round += 1) await Promise.resolve();
  });
}

function summaryText(): string {
  return requireIn(dialog(), SUMMARY).textContent;
}

function cardCountNamed(name: string): number {
  return cards().filter((card) => card.textContent.includes(name)).length;
}

describe.each(LOCALES)("W6e adversarial in %s", (locale) => {
  const words = CATALOGUES[locale].staffPresets;

  describe("the dialog and the card leave in one commit", () => {
    it("has the dialog gone, the card gone and focus on the next card's edit button before any timer runs", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = "hold";
      await openDeleteOf("Beta");
      await confirmDeletion();

      await answerInOneAct(heldRequest("POST"), orderAnswer([1, 3]));

      expect(isDialogOpen()).toBe(false);
      expect(lines()).toEqual(["#1Alfa", "#2Gamma"]);
      expect(document.activeElement).toBe(controlOf("Gamma", "edit"));
    });

    it("never shows the dialog gone while the deleted card is still listed, and never rests focus on the deleted card's button", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = "hold";
      await openDeleteOf("Beta");
      await confirmDeletion();
      const betaDelete = controlOf("Beta", "delete");
      const states: string[] = [];
      const watcher = new MutationObserver(() => {
        states.push(
          `${isDialogOpen() ? "dialog" : "no-dialog"}+${String(cardCountNamed("Beta"))}`,
        );
      });
      watcher.observe(document.body, { childList: true, subtree: true });
      const focused: Element[] = [];
      const onFocus = (event: Event): void => {
        focused.push(event.target as Element);
      };
      document.addEventListener("focusin", onFocus);

      await answerInOneAct(heldRequest("POST"), orderAnswer([1, 3]));
      await settle();
      await Promise.resolve();
      watcher.disconnect();
      document.removeEventListener("focusin", onFocus);

      expect(states).not.toContain("no-dialog+1");
      expect(focused).not.toContain(betaDelete);
    });
  });

  describe("a 200 whose order is not the order shown without the preset (A6e-4: the rest read #1..#n-1)", () => {
    const BETA_GONE = ["#1Alfa", "#2Gamma"];
    const MALFORMED: readonly (readonly [string, unknown, string[]])[] = [
      ["drops another preset", [ID(1), ID(2)], BETA_GONE],
      ["adds an unknown id", [ID(1), ID(3), ID(99)], BETA_GONE],
      ["repeats a preset", [ID(1), ID(1)], BETA_GONE],
      ["repeats a preset and keeps the length", [ID(3), ID(3)], BETA_GONE],
      ["still lists the deleted preset", [ID(1), ID(2), ID(3)], BETA_GONE],
      ["is empty", [], BETA_GONE],
      ["holds a number among the ids", [ID(1), 3], BETA_GONE],
      ["holds null among the ids", [ID(1), null], BETA_GONE],
      ["is an object", { 0: ID(1), 1: ID(3), length: 2 }, BETA_GONE],
      ["is a string", `${ID(1)},${ID(3)}`, BETA_GONE],
      ["is null", null, BETA_GONE],
      ["is absent", undefined, BETA_GONE],
      ["is a longer list with the same ids", [ID(1), ID(3), ID(1)], BETA_GONE],
    ];

    it.each(MALFORMED)(
      "renders what was shown without the deleted card when the order %s",
      async (_what, order, expected) => {
        const screen = await mountWritesScreen(locale);
        screen.writeAnswer = { body: { order } };
        await openDeleteOf("Beta");

        await confirmDeletion();

        expect(lines()).toEqual(expected);
        expect(isDialogOpen()).toBe(false);
      },
    );

    it("trusts a server order that is a permutation of what is left, and numbers the cards by it", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = orderAnswer([3, 1]);
      await openDeleteOf("Beta");

      await confirmDeletion();

      expect(lines()).toEqual(["#1Gamma", "#2Alfa"]);
    });

    it("ignores a body that carries other members next to a malformed order", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = { body: { order: [ID(2)], extra: true } };
      await openDeleteOf("Beta");

      await confirmDeletion();

      expect(lines()).toEqual(["#1Alfa", "#2Gamma"]);
    });
  });

  describe("focus after a 200, for every position of the deleted card (A6e-4)", () => {
    const cases = [1, 2, 3, 4].flatMap((count) =>
      Array.from(
        { length: count },
        (_unused, index) => [count, index] as const,
      ),
    );

    it.each(cases)(
      "in a library of %i cards, deleting card %i gives focus to the next card's edit button, else the previous one's, else the heading",
      async (count, index) => {
        const screen = await mountWritesScreen(locale, libraryOf(count));
        const names = NAMES_IN_ORDER.slice(0, count);
        const target = names[index] ?? "";
        const left = names.filter((_name, at) => at !== index);
        screen.writeAnswer = orderAnswer(
          names.flatMap((name, at) => (at === index ? [] : [at + 1])),
        );
        await openDeleteOf(target);

        await confirmDeletion();

        const expectedFocus =
          left.length === 0 ? undefined : (left[index] ?? left[index - 1]);
        expect(document.activeElement).toBe(
          expectedFocus === undefined
            ? requireIn(page(), HEADING)
            : controlOf(expectedFocus, "edit"),
        );
        expect(lines()).toEqual(
          left.map((name, at) => `#${String(at + 1)}${name}`),
        );
      },
    );

    it("goes to a hidden neighbour's edit button as it does to a visible one's", async () => {
      const screen = await mountWritesScreen(
        locale,
        libraryOf(3, { 3: "hidden" }),
      );
      screen.writeAnswer = orderAnswer([1, 3]);
      await openDeleteOf("Beta");

      await confirmDeletion();

      expect(document.activeElement).toBe(controlOf("Gamma", "edit"));
    });

    it("goes to the card now after the deleted one, not the one that was, when a move shown while the dialog opened was then refused", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = "hold";
      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();
      const move = heldRequest("POST");
      await openDeleteOf("Beta");
      await answerHeld(move, UNAVAILABLE_ANSWER);
      expect(lines()).toEqual(["#1Alfa", "#2Beta", "#3Gamma"]);
      screen.writeAnswer = orderAnswer([1, 3]);

      await confirmDeletion();

      expect(lines()).toEqual(["#1Alfa", "#2Gamma"]);
      expect(document.activeElement).toBe(controlOf("Gamma", "edit"));
    });

    it("goes to the card before the deleted one when a reload that landed while the dialog was open took the card after it away", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = CHANGED;
      screen.listAnswer = "hold";
      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();
      const reload = heldRequest("GET");
      await openDeleteOf("Beta");
      await answerHeld(reload, listInOrder([1, 2]));
      expect(lines()).toEqual(["#1Alfa", "#2Beta"]);
      screen.writeAnswer = orderAnswer([1]);

      await confirmDeletion();

      expect(lines()).toEqual(["#1Alfa"]);
      expect(document.activeElement).toBe(controlOf("Alfa", "edit"));
    });
  });

  describe("the dialog names the preset as its card does now (A6e-6)", () => {
    it.each([
      ["refused (503)", UNAVAILABLE_ANSWER, "#2"],
      ["answered with another order", orderAnswer([1, 3, 2]), "#3"],
    ] as const)(
      "reads the #n the card reads after a move shown while the dialog opened was %s",
      async (_how, moveAnswer, expectedPosition) => {
        const screen = await mountWritesScreen(locale);
        screen.writeAnswer = "hold";
        pressWithFocus(controlOf("Alfa", "move-down"));
        await settle();
        const move = heldRequest("POST");
        await openDeleteOf("Beta");
        expect(summaryText()).toContain("#1");

        await answerHeld(move, moveAnswer);

        const betaCard = cardNamed("Beta");
        const position = requireIn(
          betaCard,
          '[data-testid="staff-preset-position"]',
        ).textContent;
        expect(position).toBe(expectedPosition);
        expect(summaryText()).toBe(
          `${position}${requireIn(betaCard, '[data-testid="staff-preset-name"]').textContent}`,
        );
      },
    );
  });

  describe("A6e-5 and the busy dialog", () => {
    function scrim(): Element {
      const first = dialog().parentElement?.firstElementChild;
      if (first === null || first === undefined) {
        throw new Error("the dialog has no scrim");
      }
      expect(first.getAttribute("aria-hidden")).toBe("true");
      return first;
    }

    it("is not left by the scrim, by the cancel button pressed with focus, or by Escape from the confirmation while the request is out", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = "hold";
      await openDeleteOf("Beta");
      await confirmDeletion();
      const { confirm, cancel } = buttonsOfDialog();

      press(scrim());
      press(cancel);
      pressKey(confirm, "Escape");
      pressKey(document.body, "Escape");
      await settle();

      expect(isDialogOpen()).toBe(true);
      expect(writes()).toHaveLength(1);
      expect(confirm.getAttribute("aria-busy")).toBe("true");
    });

    it("can be left with Escape after a failure, sends nothing, gives focus back and leaves no failure line for the next question", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = UNAVAILABLE_ANSWER;
      await openDeleteOf("Beta");
      await confirmDeletion();
      expect(dialog().textContent).toContain(words.deleteFailedBody);

      pressKey(document.body, "Escape");
      await settle();
      expect(isDialogOpen()).toBe(false);
      expect(writes()).toHaveLength(1);
      expect(document.activeElement).toBe(controlOf("Beta", "delete"));
      await openDeleteOf("Alfa");

      expect(dialog().textContent).not.toContain(words.deleteFailedTitle);
      expect(dialog().textContent).not.toContain(words.deleteFailedBody);
      expect(summaryText()).toContain("Alfa");
    });

    it("deletes the preset the dialog was opened on after another was asked about and left", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = orderAnswer([1, 2]);
      await openDeleteOf("Beta");
      pressKey(document.body, "Escape");
      await settle();
      await openDeleteOf("Gamma");

      await confirmDeletion();

      expect(writes()).toHaveLength(1);
      expect(writes()[0]?.url.pathname).toBe(
        `/api/staff/presets/${ID(3)}/delete`,
      );
      expect(lines()).toEqual(["#1Alfa", "#2Beta"]);
    });

    it("lets a hide of another card go once the delete is answered, naming that card, and keeps its toast through the deletion of another", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeResponder = (request) =>
        request.url.pathname.endsWith("/delete")
          ? orderAnswer([1, 3])
          : { body: { id: ID(1), status: "hidden" } };
      pressWithFocus(controlOf("Alfa", "toggle"));
      await settle();
      expect(page().querySelector(TOAST)).not.toBeNull();

      await openDeleteOf("Beta");
      await confirmDeletion();

      expect(page().querySelector(TOAST)).not.toBeNull();
      expect(writes()).toHaveLength(2);
    });

    it("clears the line a failed hide left on the page when the confirmation is pressed, and leaves none after its own failure", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = UNAVAILABLE_ANSWER;
      pressWithFocus(controlOf("Alfa", "toggle"));
      await settle();
      expect(textOf(NOTICE_REGION)).toContain(words.visibilityFailedTitle);
      screen.writeAnswer = "hold";
      await openDeleteOf("Beta");

      await confirmDeletion();
      expect(textOf(NOTICE_REGION)).toBe("");
      await answerHeld(heldRequest("POST"), UNAVAILABLE_ANSWER);

      expect(textOf(NOTICE_REGION)).toBe("");
      expect(dialog().textContent).toContain(words.deleteFailedBody);
    });

    it("closes the question with the line that the preset is gone, and sends no request, when a reload that landed under it took the preset away", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = CHANGED;
      screen.listAnswer = "hold";
      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();
      const reload = heldRequest("GET");
      await openDeleteOf("Beta");
      await answerHeld(reload, listInOrder([1, 3]));
      expect(lines()).toEqual(["#1Alfa", "#2Gamma"]);
      screen.writeAnswer = GONE;
      screen.listAnswer = listInOrder([1, 3]);
      const writesBefore = writes().length;

      await confirmDeletion();

      expect(isDialogOpen()).toBe(false);
      expect(writes()).toHaveLength(writesBefore);
      expect(textOf(NOTICE_REGION)).toBe(words.deleteGone);
      expect(lines()).toEqual(["#1Alfa", "#2Gamma"]);
    });

    it("turns a hide pressed in the very act that carries the delete's answer away, and takes the next one after it", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = "hold";
      await openDeleteOf("Beta");
      await confirmDeletion();
      const held = heldRequest("POST");
      screen.writeAnswer = { body: { id: ID(1), status: "hidden" } };

      await act(async () => {
        pressWithFocus(controlOf("Alfa", "toggle"));
        held.answer(orderAnswer([1, 3]));
        for (let round = 0; round < 12; round += 1) await Promise.resolve();
      });
      await settle();
      expect(writes()).toHaveLength(1);
      pressWithFocus(controlOf("Alfa", "toggle"));
      await settle();

      expect(writes()).toHaveLength(2);
      expect(writes()[1]?.url.pathname).toBe(
        `/api/staff/presets/${ID(1)}/visibility`,
      );
    });
  });

  describe("a failure that keeps the dialog (A6e-3)", () => {
    it.each([
      ["a refused right (403)", FORBIDDEN_ANSWER],
      ["the outage (503)", UNAVAILABLE_ANSWER],
    ])(
      "never takes the card out of the grid before a stored answer: %s",
      async (_name, answer) => {
        const screen = await mountWritesScreen(locale);
        screen.writeAnswer = answer;
        await openDeleteOf("Beta");

        await confirmDeletion();

        expect(cardCountNamed("Beta")).toBe(1);
      },
    );
  });

  describe("a page that has gone (an answer does nothing)", () => {
    it.each([
      ["a 200", orderAnswer([1, 3])],
      ["a 409", CHANGED],
      ["a 404", GONE],
      ["a 401", UNAUTHENTICATED_ANSWER],
      ["a 503", UNAVAILABLE_ANSWER],
    ])(
      "reads no list, raises no sheet and keeps no notice for %s answered after the page went",
      async (_name, answer) => {
        const screen = await mountWritesScreen(locale);
        screen.writeAnswer = "hold";
        await openDeleteOf("Beta");
        await confirmDeletion();
        const held = heldRequest("POST");
        const readsBefore = listReads().length;

        leavePage();
        await answerInOneAct(held, answer);
        await settle();

        expect(listReads()).toHaveLength(readsBefore);
        expect(getStaffSessionExpiry()).toBeUndefined();
        expect(document.body.textContent).not.toContain(
          words.deleted.replace("{name}", "Beta"),
        );
      },
    );

    it("does not announce, close or read again when the page goes during the list read that follows a 409", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = CHANGED;
      await openDeleteOf("Beta");
      screen.listAnswer = "hold";
      await confirmDeletion();
      const reload = heldRequest("GET");

      leavePage();
      await answerInOneAct(reload, listInOrder([2, 1, 3]));
      await settle();

      expect(listReads()).toHaveLength(2);
      expect(writes()).toHaveLength(1);
      expect(document.body.textContent).not.toContain(words.deleteChanged);
    });
  });

  describe("A6e-2: nothing offers an undo or a restore", () => {
    // A negative claim about the wording: no word of restoring in either language (the accented letters are escapes).
    const RESTORE_LEXICON =
      /restaur|recuper|readuc|ref\u0103|refa[c\u021B]|undo|restore|recover|восстанов|вернуть|верни|возврат/iu;
    const CANCEL_WORD = /anul|отмен/giu;

    function wordsOfDelete(): Record<string, string> {
      return Object.fromEntries(
        Object.entries(words).filter(([key]) => key.startsWith("delete")),
      );
    }

    it("has no string of the delete family, in the catalogue, that carries a restore word", () => {
      const strings = Object.entries(wordsOfDelete());
      expect(strings.length).toBeGreaterThanOrEqual(11);
      for (const [key, text] of strings) {
        expect([key, RESTORE_LEXICON.test(text)]).toEqual([key, false]);
      }
    });

    it("uses a word of cancelling only as the cancel button's label and in the sentence that says the deletion is final", () => {
      const rest = Object.entries(wordsOfDelete())
        .filter(([key]) => key !== "deleteCancel")
        .map(([, text]) => text.replace(words.deleteCancel, ""))
        .join(" ");
      const hits = rest.match(CANCEL_WORD) ?? [];
      expect(hits).toHaveLength(1);
      expect(words.deleteBody).toMatch(CANCEL_WORD);
    });

    async function allTextAfter(
      answer: ServerAnswer,
      listAnswer: ServerAnswer | undefined,
    ): Promise<string> {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = answer;
      if (listAnswer !== undefined) screen.listAnswer = listAnswer;
      await openDeleteOf("Beta");
      const opened = dialog().textContent;
      await confirmDeletion();
      const afterwards = isDialogOpen() ? dialog().textContent : "";
      const controls = allIn(document.body, "button, a, [role='button']")
        .map(
          (control) =>
            `${control.textContent} ${control.getAttribute("aria-label") ?? ""}`,
        )
        .join(" ");
      return [opened, afterwards, textOf(NOTICE_REGION), controls].join(" ");
    }

    it.each([
      ["a 200", orderAnswer([1, 3]), undefined],
      ["a 409", CHANGED, listInOrder([2, 1, 3])],
      ["a 404", GONE, listInOrder([1, 3])],
      ["a 409 whose list cannot be read", CHANGED, UNAVAILABLE_ANSWER],
      ["a 503", UNAVAILABLE_ANSWER, undefined],
    ] as const)(
      "shows no restore word, and no control but the card's own, in what a person sees after %s",
      async (_name, answer, listAnswer) => {
        const everything = await allTextAfter(answer, listAnswer);

        expect(RESTORE_LEXICON.test(everything)).toBe(false);
        expect(
          page().querySelector(NOTICE_REGION)?.querySelector("button, a"),
        ).toBeNull();
      },
    );
  });
});
