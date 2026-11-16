// @vitest-environment happy-dom
//
// The card's "delete button" and its confirm dialog (M13 W6e, P-19, P-7; frames S5I, S5I2, S3E) in Romanian and in Russian: what
// the dialog opens on, what a confirmation sends, what the page does with each kind of answer, where focus goes, and that
// nothing offers an undo. The server is a stand-in for `fetch`; the words are the catalogue's own.
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { getStaffSessionExpiry } from "@/staff/staff-session-expiry";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { allIn, requireIn } from "../support/render-with-intl";
import {
  FORBIDDEN_ANSWER,
  RATE_LIMITED_ANSWER,
  UNAUTHENTICATED_ANSWER,
  UNAVAILABLE_ANSWER,
  type ServerAnswer,
} from "../support/staff-kitchens-wire";
import {
  NOTICE_REGION,
  TOAST,
  answerHeld,
  bodyOfWrite,
  cardNamed,
  cards,
  controlOf,
  heldRequest,
  libraryOf,
  lines,
  listInOrder,
  listReads,
  liveTexts,
  mountWritesScreen,
  orderAnswer,
  page,
  pass,
  pressWithFocus,
  settle,
  textOf,
  unmountWritesScreen,
  writes,
  type ScriptedAnswer,
} from "../support/staff-preset-writes-screen";
import {
  staffPresetIdOf,
  wirePreset,
  wirePresetList,
} from "../support/staff-presets-wire";

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const LOCALES = ["ro", "ru"] as const;
const ID = staffPresetIdOf;
const DIALOG = '[role="alertdialog"]';
const HEADING = '[data-testid="staff-presets-heading"]';
const EMPTY = '[data-testid="staff-presets-empty"]';
const FIRST_ORDER = ["#1Alfa", "#2Beta", "#3Gamma"];
const CHANGED: ServerAnswer = {
  status: 409,
  body: { status: "order-changed" },
};
const GONE: ServerAnswer = { status: 404, body: { status: "not-found" } };

afterEach(unmountWritesScreen);

function told(sentence: string, name: string): string {
  return sentence.replace("{name}", name);
}

function dialog(): HTMLElement {
  return requireIn(document.body, DIALOG);
}

function isDialogOpen(): boolean {
  return document.querySelector(DIALOG) !== null;
}

/** The dialog's two buttons, in the order the page holds them: the confirmation, then the cancel. */
function buttonsOfDialog(): { confirm: HTMLElement; cancel: HTMLElement } {
  const [confirm, cancel, ...others] = allIn(dialog(), "button");
  if (confirm === undefined || cancel === undefined || others.length > 0) {
    throw new Error("the dialog does not hold exactly two buttons");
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

/** A press that leaves focus where it was, as Safari and Firefox do on a button. */
function pressWithoutFocus(control: Element): void {
  act(() => {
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

async function openDeleteOf(name: string): Promise<void> {
  pressWithFocus(controlOf(name, "delete"));
  await settle();
}

async function confirmDeletion(): Promise<void> {
  press(buttonsOfDialog().confirm);
  await settle();
}

describe.each(LOCALES)("the delete dialog in %s", (locale) => {
  const words = CATALOGUES[locale].staffPresets;

  it("is offered on a visible and on a hidden card, after the preview button, named for the preset", async () => {
    await mountWritesScreen(locale, libraryOf(2));
    for (const name of ["Alfa", "Beta"]) {
      const labels = allIn(cardNamed(name), "button").map((button) =>
        button.getAttribute("aria-label"),
      );
      expect(labels.at(-1)).toBe(told(words.deleteNamed, name));
      expect(labels.at(-2)).toBe(told(words.previewNamed, name));
      expect(controlOf(name, "delete").textContent).toBe(words.delete);
    }
    unmountWritesScreen();
    await mountWritesScreen(locale, libraryOf(2, { 1: "hidden" }));
    expect(controlOf("Alfa", "delete").textContent).toBe(words.delete);
  });

  describe("A6e-1: focus and keys", () => {
    it("opens on the cancel button, with the confirmation and the cancel button as its only two stops", async () => {
      await mountWritesScreen(locale);

      await openDeleteOf("Beta");

      const { confirm, cancel } = buttonsOfDialog();
      expect(confirm.textContent).toBe(words.deleteConfirm);
      expect(cancel.textContent).toBe(words.deleteCancel);
      expect(document.activeElement).toBe(cancel);
      expect(dialog().getAttribute("aria-modal")).toBe("true");
      expect(dialog().textContent).toContain(words.deleteTitle);
      expect(dialog().textContent).toContain(words.deleteBody);
    });

    it("traps Tab: from the cancel button it goes to the confirmation, and Shift+Tab from there goes back to the cancel button", async () => {
      await mountWritesScreen(locale);
      await openDeleteOf("Beta");
      const { confirm, cancel } = buttonsOfDialog();

      pressKey(cancel, "Tab");
      expect(document.activeElement).toBe(confirm);
      pressKey(confirm, "Tab", true);
      expect(document.activeElement).toBe(cancel);
    });

    it("leaves the page behind it inert while it is open", async () => {
      await mountWritesScreen(locale);

      await openDeleteOf("Beta");

      expect(
        document.querySelector('[data-testid="staff-presets-page"]'),
      ).not.toBeNull();
      expect(
        requireIn(document.body, '[data-testid="staff-presets-page"]').closest(
          "[inert]",
        ),
      ).not.toBeNull();
    });

    it.each([
      [
        "Escape",
        () => {
          pressKey(document.body, "Escape");
        },
      ],
      [
        "the cancel button",
        () => {
          press(buttonsOfDialog().cancel);
        },
      ],
    ])(
      "%s closes it without a request and gives focus back to the card's delete button",
      async (_how, leave) => {
        await mountWritesScreen(locale);
        await openDeleteOf("Beta");

        leave();
        await settle();

        expect(isDialogOpen()).toBe(false);
        expect(writes()).toHaveLength(0);
        expect(document.activeElement).toBe(controlOf("Beta", "delete"));
        expect(lines()).toEqual(FIRST_ORDER);
      },
    );

    it("gives focus back to the card's delete button when the press did not focus it", async () => {
      await mountWritesScreen(locale);
      pressWithoutFocus(controlOf("Beta", "delete"));
      await settle();

      pressKey(document.body, "Escape");
      await settle();

      expect(document.activeElement).toBe(controlOf("Beta", "delete"));
    });
  });

  describe("A6e-6: it names the preset the card names", () => {
    it.each([
      ["a typed name", libraryOf(3), "Beta"],
      [
        "a generated name",
        {
          body: wirePresetList([
            wirePreset(1, { typedName: "Alfa" }),
            wirePreset(2, {
              shape: "U",
              walls: { aMm: 3000, bMm: 2000, cMm: 3100 },
            }),
          ]),
        },
        undefined,
      ],
    ] as const)(
      "shows #n, name and picture of %s, with no ellipsis",
      async (_kind, list, typedName) => {
        await mountWritesScreen(locale, list);
        const [first, second] = cards();
        const card = typedName === undefined ? second : cardNamed(typedName);
        if (first === undefined || card === undefined) {
          throw new Error("the list did not draw its cards");
        }
        const position = requireIn(
          card,
          '[data-testid="staff-preset-position"]',
        );
        const name = requireIn(card, '[data-testid="staff-preset-name"]');
        const image = requireIn(card, '[data-testid="staff-preset-image"]');

        pressWithFocus(requireIn(card, '[data-testid="staff-preset-delete"]'));
        await settle();

        const summary = requireIn(
          dialog(),
          '[data-testid="staff-preset-delete-summary"]',
        );
        expect(summary.textContent).toBe(
          `${position.textContent}${name.textContent}`,
        );
        expect(requireIn(summary, "img").getAttribute("src")).toBe(
          image.getAttribute("src"),
        );
        expect(summary.textContent).not.toMatch(/…|\.\.\./u);
        expect(dialog().textContent).not.toContain("…");
      },
    );
  });

  describe("A6e-2: nothing offers an undo", () => {
    it("says the deletion is final and points to the hide button, with no control but the two buttons", async () => {
      await mountWritesScreen(locale);

      await openDeleteOf("Beta");

      expect(dialog().textContent).toContain(words.deleteBody);
      expect(words.deleteBody).toContain(words.hide);
      expect(allIn(dialog(), "button, a, [role='button']")).toHaveLength(2);
    });

    it("leaves after a 200 only the line that says what was deleted, with no control in it", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = orderAnswer([1, 3]);
      await openDeleteOf("Beta");

      await confirmDeletion();

      expect(textOf(NOTICE_REGION)).toBe(told(words.deleted, "Beta"));
      expect(
        allIn(requireIn(page(), NOTICE_REGION), "button, a, [role='button']"),
      ).toHaveLength(0);
      expect(page().querySelector(TOAST)).toBeNull();
    });
  });

  describe("the send", () => {
    it("sends one request to the preset's delete route with the whole order shown, and draws nothing before the answer", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = "hold";
      await openDeleteOf("Beta");

      await confirmDeletion();

      expect(writes()).toHaveLength(1);
      expect(writes()[0]?.url.pathname).toBe(
        `/api/staff/presets/${ID(2)}/delete`,
      );
      expect(bodyOfWrite()).toEqual({ expectedOrder: [ID(1), ID(2), ID(3)] });
      expect(lines()).toEqual(FIRST_ORDER);
    });

    it("reads the busy label and aria-busy on the button while it is out, keeps the dialog and focus, and ignores Escape", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = "hold";
      await openDeleteOf("Beta");
      const { confirm, cancel } = buttonsOfDialog();

      press(confirm);
      await settle();
      pressKey(document.body, "Escape");
      pressWithoutFocus(cancel);
      await settle();

      expect(confirm.getAttribute("aria-busy")).toBe("true");
      expect(confirm.getAttribute("aria-disabled")).toBe("true");
      expect(confirm.hasAttribute("disabled")).toBe(false);
      expect(confirm.textContent).toBe(words.deleteBusy);
      expect(isDialogOpen()).toBe(true);
      expect(document.activeElement).toBe(confirm);
    });
  });

  describe("A6e-4: after a 200", () => {
    it("removes the card, renumbers the rest, tells the line once and puts focus on the next card's edit button", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = orderAnswer([1, 3]);
      await openDeleteOf("Beta");

      await confirmDeletion();

      expect(isDialogOpen()).toBe(false);
      expect(lines()).toEqual(["#1Alfa", "#2Gamma"]);
      expect(textOf(NOTICE_REGION)).toBe(told(words.deleted, "Beta"));
      expect(
        liveTexts().filter((text) => text === told(words.deleted, "Beta")),
      ).toHaveLength(1);
      expect(document.activeElement).toBe(controlOf("Gamma", "edit"));
    });

    it("puts focus on the previous card's edit button when the last card is deleted", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = orderAnswer([1, 2]);
      await openDeleteOf("Gamma");

      await confirmDeletion();

      expect(lines()).toEqual(["#1Alfa", "#2Beta"]);
      expect(document.activeElement).toBe(controlOf("Beta", "edit"));
    });

    it("puts focus on the heading and shows the empty frame when the only preset is deleted", async () => {
      const screen = await mountWritesScreen(locale, libraryOf(1));
      screen.writeAnswer = orderAnswer([]);
      await openDeleteOf("Alfa");

      await confirmDeletion();

      expect(cards()).toHaveLength(0);
      expect(page().querySelector(EMPTY)).not.toBeNull();
      expect(document.activeElement).toBe(requireIn(page(), HEADING));
      expect(textOf(NOTICE_REGION)).toBe(told(words.deleted, "Alfa"));
    });

    it("renumbers by the order the server says it holds when that is the order shown without the card", async () => {
      const screen = await mountWritesScreen(locale, libraryOf(4));
      screen.writeAnswer = orderAnswer([1, 3, 4]);
      await openDeleteOf("Beta");

      await confirmDeletion();

      expect(lines()).toEqual(["#1Alfa", "#2Gamma", "#3Delta"]);
    });

    it("takes the 200 for a deletion even when its body is no order, and renumbers what was shown", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = { body: { order: "nonsense" } };
      await openDeleteOf("Alfa");

      await confirmDeletion();

      expect(lines()).toEqual(["#1Beta", "#2Gamma"]);
    });

    it("sends nothing for a preset a reload took out of the list while the dialog was open: it closes with the gone line and focus goes to the heading", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = CHANGED;
      screen.listAnswer = "hold";
      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();
      const reload = heldRequest("GET");
      await openDeleteOf("Beta");
      await answerHeld(reload, listInOrder([1, 3]));
      const writesBefore = writes().length;

      await confirmDeletion();

      expect(writes()).toHaveLength(writesBefore);
      expect(isDialogOpen()).toBe(false);
      expect(textOf(NOTICE_REGION)).toBe(words.deleteGone);
      expect(lines()).toEqual(["#1Alfa", "#2Gamma"]);
      expect(document.activeElement).toBe(requireIn(page(), HEADING));
    });

    it("spends no turn on a preset the list no longer holds, so the next write goes", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = CHANGED;
      screen.listAnswer = "hold";
      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();
      const reload = heldRequest("GET");
      await openDeleteOf("Beta");
      await answerHeld(reload, listInOrder([1, 3]));
      await confirmDeletion();
      screen.writeAnswer = { body: { id: ID(1), status: "hidden" } };

      pressWithFocus(controlOf("Alfa", "toggle"));
      await settle();

      expect(writes().at(-1)?.url.pathname).toBe(
        `/api/staff/presets/${ID(1)}/visibility`,
      );
    });

    it("takes a hide's toast off the page when the card it is about has been deleted", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeResponder = (request) =>
        request.url.pathname.endsWith("/delete")
          ? orderAnswer([1, 3])
          : { body: { id: ID(2), status: "hidden" } };
      pressWithFocus(controlOf("Beta", "toggle"));
      await settle();
      expect(page().querySelector(TOAST)).not.toBeNull();

      await openDeleteOf("Beta");
      await confirmDeletion();

      expect(page().querySelector(TOAST)).toBeNull();
    });
  });

  describe("A6e-3: a delete that was not stored", () => {
    const FAILURES: readonly (readonly [string, ScriptedAnswer])[] = [
      ["the outage (503)", UNAVAILABLE_ANSWER],
      ["a limit (429)", RATE_LIMITED_ANSWER(30)],
      ["no answer", "offline"],
      [
        "an answer that is no order (400)",
        { status: 400, body: { status: "bad-request" } },
      ],
    ];

    it.each(FAILURES)(
      "changes nothing and keeps the dialog, its failure line and focus: %s",
      async (_name, answer) => {
        const screen = await mountWritesScreen(locale);
        screen.writeAnswer = answer;
        const imagesBefore = allIn(
          page(),
          '[data-testid="staff-preset-image"]',
        ).map((image) => image.getAttribute("src"));
        await openDeleteOf("Beta");

        await confirmDeletion();

        expect(writes()).toHaveLength(1);
        expect(lines()).toEqual(FIRST_ORDER);
        expect(
          allIn(page(), '[data-testid="staff-preset-image"]').map((image) =>
            image.getAttribute("src"),
          ),
        ).toEqual(imagesBefore);
        expect(listReads()).toHaveLength(1);
        expect(isDialogOpen()).toBe(true);
        expect(dialog().textContent).toContain(words.deleteFailedTitle);
        expect(dialog().textContent).toContain(words.deleteFailedBody);
        const { confirm } = buttonsOfDialog();
        expect(confirm.getAttribute("aria-busy")).toBeNull();
        expect(confirm.textContent).toBe(words.deleteConfirm);
        expect(dialog().contains(document.activeElement)).toBe(true);
        expect(textOf(NOTICE_REGION)).toBe("");
      },
    );

    it("keeps the dialog and shows the staff sheet alone for a refused session (401)", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = UNAUTHENTICATED_ANSWER;
      await openDeleteOf("Beta");

      await confirmDeletion();

      expect(getStaffSessionExpiry()).toEqual({ keepsTypedText: false });
      expect(lines()).toEqual(FIRST_ORDER);
      expect(isDialogOpen()).toBe(true);
      expect(dialog().textContent).not.toContain(words.deleteFailedTitle);
      expect(textOf(NOTICE_REGION)).toBe("");
      const sheet = document.querySelector(
        '[data-testid="staff-session-sheet"]',
      );
      expect(sheet).not.toBeNull();
      expect(sheet?.contains(document.activeElement)).toBe(true);
    });

    it("holds every write of the screen for the whole wait of a 429", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = RATE_LIMITED_ANSWER(30);
      await openDeleteOf("Beta");
      await confirmDeletion();
      screen.writeAnswer = orderAnswer([1, 3]);

      await confirmDeletion();
      pressWithFocus(controlOf("Alfa", "toggle"));
      await pass(29_000);
      await confirmDeletion();
      expect(writes()).toHaveLength(1);
      await pass(1_001);
      await confirmDeletion();

      expect(writes()).toHaveLength(2);
      expect(lines()).toEqual(["#1Alfa", "#2Gamma"]);
    });

    it("closes the dialog, reads the list again and asks again for a right the account lacks (403)", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = FORBIDDEN_ANSWER;
      screen.listAnswer = FORBIDDEN_ANSWER;
      await openDeleteOf("Beta");

      await confirmDeletion();

      expect(listReads()).toHaveLength(2);
      expect(lines()).toEqual([]);
    });

    it("lets the same confirmation be pressed again after a failure, and deletes then", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = UNAVAILABLE_ANSWER;
      await openDeleteOf("Beta");
      await confirmDeletion();
      screen.writeAnswer = orderAnswer([1, 3]);

      await confirmDeletion();

      expect(writes()).toHaveLength(2);
      expect(isDialogOpen()).toBe(false);
      expect(lines()).toEqual(["#1Alfa", "#2Gamma"]);
    });
  });

  describe("A6e-3: a list that moved (409, 404)", () => {
    it.each([
      ["409", CHANGED, words.deleteChanged],
      ["404", GONE, words.deleteGone],
    ] as const)(
      "closes the dialog, reads the list again and tells its line once: %s",
      async (_status, answer, line) => {
        const screen = await mountWritesScreen(locale);
        screen.writeAnswer = answer;
        screen.listAnswer = listInOrder([2, 1, 3]);
        await openDeleteOf("Beta");

        await confirmDeletion();

        expect(isDialogOpen()).toBe(false);
        expect(listReads()).toHaveLength(2);
        expect(lines()).toEqual(["#1Beta", "#2Alfa", "#3Gamma"]);
        expect(textOf(NOTICE_REGION)).toBe(line);
        expect(liveTexts().filter((text) => text === line)).toHaveLength(1);
      },
    );

    it("tells that the preset was not deleted, not that the list was loaded, when it cannot be read again", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = CHANGED;
      screen.listAnswer = UNAVAILABLE_ANSWER;
      await openDeleteOf("Beta");

      await confirmDeletion();

      expect(isDialogOpen()).toBe(false);
      expect(lines()).toEqual(FIRST_ORDER);
      expect(textOf(NOTICE_REGION)).toBe(
        `${words.deleteFailedTitle}${words.deleteFailedBody}`,
      );
    });

    it("shows the staff sheet alone, with no line, when the list read again is a refused session", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = GONE;
      screen.listAnswer = UNAUTHENTICATED_ANSWER;
      await openDeleteOf("Beta");

      await confirmDeletion();

      expect(getStaffSessionExpiry()).toEqual({ keepsTypedText: false });
      expect(textOf(NOTICE_REGION)).toBe("");
      expect(isDialogOpen()).toBe(false);
    });
  });

  describe("A6e-5: one write at a time", () => {
    it("sends one request for two presses of the confirmation", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = "hold";
      await openDeleteOf("Beta");
      const { confirm } = buttonsOfDialog();

      press(confirm);
      press(confirm);
      await settle();

      expect(writes()).toHaveLength(1);
    });

    it("sends nothing while a move is out, and sends when the move is answered and it is pressed again", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = "hold";
      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();
      await openDeleteOf("Gamma");

      await confirmDeletion();
      expect(writes()).toHaveLength(1);
      expect(writes()[0]?.url.pathname).toContain("/position");
      await answerHeld(heldRequest("POST"), orderAnswer([2, 1, 3]));
      screen.writeAnswer = orderAnswer([2, 1]);
      await confirmDeletion();

      expect(writes()).toHaveLength(2);
      expect(writes()[1]?.url.pathname).toBe(
        `/api/staff/presets/${ID(3)}/delete`,
      );
      expect(bodyOfWritesAt(1)).toEqual({
        expectedOrder: [ID(2), ID(1), ID(3)],
      });
    });

    it("turns a move, a hide and a second delete away while a delete is out", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = "hold";
      await openDeleteOf("Beta");
      await confirmDeletion();

      pressWithFocus(controlOf("Alfa", "move-down"));
      pressWithFocus(controlOf("Alfa", "toggle"));
      press(buttonsOfDialog().confirm);
      await settle();

      expect(writes()).toHaveLength(1);
    });

    it("releases the turn after a delete answered, so the next write goes", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = orderAnswer([1, 3]);
      await openDeleteOf("Beta");
      await confirmDeletion();
      screen.writeAnswer = { body: { id: ID(1), status: "hidden" } };

      pressWithFocus(controlOf("Alfa", "toggle"));
      await settle();

      expect(writes()).toHaveLength(2);
    });
  });
});

function bodyOfWritesAt(index: number): unknown {
  const sent = writes()[index];
  if (sent === undefined) throw new Error(`no write ${String(index)}`);
  return JSON.parse(sent.init.body as string);
}
