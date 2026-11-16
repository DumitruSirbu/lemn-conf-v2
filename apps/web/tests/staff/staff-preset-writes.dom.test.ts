// @vitest-environment happy-dom
//
// Hide, show and move on the staff preset cards (M13 frames S5D to S5F) in Romanian and in Russian: what each press sends,
// what the page draws while the request is out and after each kind of answer, one write at a time, where focus is, what a
// screen reader is told and that nothing offers an undo. The server is a stand-in for `fetch`; the words are the
// catalogue's own.
import { afterEach, describe, expect, it } from "vitest";

import { getStaffSessionExpiry } from "@/staff/staff-session-expiry";
import { TOAST_VISIBLE_MS } from "@/staff/use-staff-presets";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { allIn, requireIn, type TestLocale } from "../support/render-with-intl";
import {
  FORBIDDEN_ANSWER,
  RATE_LIMITED_ANSWER,
  UNAUTHENTICATED_ANSWER,
  UNAVAILABLE_ANSWER,
  type ServerAnswer,
} from "../support/staff-kitchens-wire";
import {
  NOTICE_REGION,
  SKELETON,
  TOAST,
  TOAST_REGION,
  answerHeld,
  bodyOfWrite,
  cardNamed,
  cards,
  controlOf,
  heldRequest,
  libraryOf,
  liveTexts,
  lines,
  listInOrder,
  listReads,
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
import { staffPresetIdOf } from "../support/staff-presets-wire";

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const LOCALES = ["ro", "ru"] as const;
const FIRST_ORDER = ["#1Alfa", "#2Beta", "#3Gamma"];
const CONTROLS = "button, a, [role='button']";
const ID = staffPresetIdOf;

afterEach(unmountWritesScreen);

function wordsOf(locale: TestLocale) {
  return CATALOGUES[locale].staffPresets;
}

function told(sentence: string, name: string): string {
  return sentence.replace("{name}", name);
}

function hiddenAnswer(serial: number, status = "hidden"): ServerAnswer {
  return { body: { id: ID(serial), status } };
}

describe.each(LOCALES)("hide and show in %s", (locale) => {
  const words = wordsOf(locale);

  it("hides a card with one request, keeps its #n and its toggle, and tells the toast of frame S5F", async () => {
    const screen = await mountWritesScreen(locale);
    screen.writeAnswer = hiddenAnswer(2);
    const toggle = controlOf("Beta", "toggle");

    pressWithFocus(toggle);
    await settle();

    expect(writes()).toHaveLength(1);
    expect(writes()[0]?.url.pathname).toBe(
      `/api/staff/presets/${ID(2)}/visibility`,
    );
    expect(bodyOfWrite()).toEqual({ status: "hidden" });
    expect(lines()).toEqual(FIRST_ORDER);
    expect(cardNamed("Beta").getAttribute("data-status")).toBe("hidden");
    expect(textOf(TOAST)).toBe(told(words.hiddenToast, "Beta"));
    expect(controlOf("Beta", "toggle").getAttribute("aria-label")).toBe(
      told(words.showNamed, "Beta"),
    );
  });

  it("leaves focus on the toggle it was pressed on, the same element", async () => {
    const screen = await mountWritesScreen(locale);
    screen.writeAnswer = hiddenAnswer(2);
    const toggle = controlOf("Beta", "toggle");

    pressWithFocus(toggle);
    await settle();

    expect(controlOf("Beta", "toggle")).toBe(toggle);
    expect(document.activeElement).toBe(toggle);
  });

  it("shows a hidden card with the opposite status and tells it in the toast", async () => {
    const screen = await mountWritesScreen(
      locale,
      libraryOf(3, { 2: "hidden" }),
    );
    screen.writeAnswer = hiddenAnswer(2, "published");

    pressWithFocus(controlOf("Beta", "toggle"));
    await settle();

    expect(bodyOfWrite()).toEqual({ status: "published" });
    expect(cardNamed("Beta").getAttribute("data-status")).toBe("published");
    expect(textOf(TOAST)).toBe(told(words.shownToast, "Beta"));
  });

  it("takes the toast off the page after its time, and leaves the region it is announced from", async () => {
    const screen = await mountWritesScreen(locale);
    screen.writeAnswer = hiddenAnswer(1);
    const region = requireIn(page(), TOAST_REGION);

    pressWithFocus(controlOf("Alfa", "toggle"));
    await settle();
    await pass(TOAST_VISIBLE_MS - 1);
    expect(page().querySelector(TOAST)).not.toBeNull();
    await pass(1);

    expect(page().querySelector(TOAST)).toBeNull();
    expect(requireIn(page(), TOAST_REGION)).toBe(region);
  });

  it.each<[string, ScriptedAnswer]>([
    ["the outage", UNAVAILABLE_ANSWER],
    ["a limit", RATE_LIMITED_ANSWER(30)],
    ["no answer", "offline"],
    ["an answer for the other status", hiddenAnswer(2, "published")],
    ["an answer for another preset", hiddenAnswer(1)],
  ])(
    "changes nothing and says so when the write is not stored: %s",
    async (_name, answer) => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = answer;

      pressWithFocus(controlOf("Beta", "toggle"));
      await settle();

      expect(cardNamed("Beta").getAttribute("data-status")).toBe("published");
      expect(page().querySelector(TOAST)).toBeNull();
      expect(textOf(NOTICE_REGION)).toBe(
        `${words.visibilityFailedTitle}${words.visibilityFailedBody}`,
      );
    },
  );

  it("holds a second press for the whole wait of a limit, and takes it again after", async () => {
    const screen = await mountWritesScreen(locale);
    screen.writeAnswer = RATE_LIMITED_ANSWER(30);
    pressWithFocus(controlOf("Beta", "toggle"));
    await settle();
    screen.writeAnswer = hiddenAnswer(1);

    pressWithFocus(controlOf("Alfa", "toggle"));
    await pass(29_000);
    pressWithFocus(controlOf("Alfa", "toggle"));
    expect(writes()).toHaveLength(1);
    await pass(1_001);
    pressWithFocus(controlOf("Alfa", "toggle"));
    await settle();

    expect(writes()).toHaveLength(2);
    expect(cardNamed("Alfa").getAttribute("data-status")).toBe("hidden");
  });

  it("raises the staff session sheet for a refused session, with no line of its own", async () => {
    const screen = await mountWritesScreen(locale);
    screen.writeAnswer = UNAUTHENTICATED_ANSWER;

    pressWithFocus(controlOf("Beta", "toggle"));
    await settle();

    expect(getStaffSessionExpiry()).toEqual({ keepsTypedText: false });
    expect(cardNamed("Beta").getAttribute("data-status")).toBe("published");
    expect(liveTexts()).toEqual([]);
  });

  describe("a preset that is gone (404)", () => {
    const PRESET_GONE: ServerAnswer = {
      status: 404,
      body: { status: "not-found" },
    };

    it("reads the list again behind the page and tells that the preset is gone, not that the write failed", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = PRESET_GONE;
      screen.listAnswer = listInOrder([1, 3]);

      pressWithFocus(controlOf("Alfa", "toggle"));
      await settle();

      expect(listReads()).toHaveLength(2);
      expect(page().querySelector(SKELETON)).toBeNull();
      expect(lines()).toEqual(["#1Alfa", "#2Gamma"]);
      expect(page().querySelector(TOAST)).toBeNull();
      expect(textOf(NOTICE_REGION)).toBe(words.visibilityGone);
    });

    it("holds the turn until the list is read again", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = PRESET_GONE;
      screen.listAnswer = "hold";
      pressWithFocus(controlOf("Beta", "toggle"));
      await settle();

      pressWithFocus(controlOf("Alfa", "toggle"));
      await settle();

      expect(writes()).toHaveLength(1);
    });

    it("raises the sheet alone, with no line, when the list read again is a refused session", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = PRESET_GONE;
      screen.listAnswer = UNAUTHENTICATED_ANSWER;

      pressWithFocus(controlOf("Beta", "toggle"));
      await settle();

      expect(getStaffSessionExpiry()).toEqual({ keepsTypedText: false });
      expect(lines()).toEqual(FIRST_ORDER);
      expect(textOf(NOTICE_REGION)).toBe("");
    });

    it("tells the failure, not that the list was reloaded, when the list cannot be read again", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = PRESET_GONE;
      screen.listAnswer = UNAVAILABLE_ANSWER;

      pressWithFocus(controlOf("Beta", "toggle"));
      await settle();

      expect(lines()).toEqual(FIRST_ORDER);
      expect(textOf(NOTICE_REGION)).toBe(
        `${words.visibilityFailedTitle}${words.visibilityFailedBody}`,
      );
    });
  });
});

describe.each(LOCALES)("moving a card in %s", (locale) => {
  const words = wordsOf(locale);

  it("draws the new order at once and sends the target place with the order that was shown (frame S5D)", async () => {
    const screen = await mountWritesScreen(locale);
    screen.writeAnswer = "hold";

    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();

    expect(lines()).toEqual(["#1Beta", "#2Alfa", "#3Gamma"]);
    expect(writes()).toHaveLength(1);
    expect(writes()[0]?.url.pathname).toBe(
      `/api/staff/presets/${ID(1)}/position`,
    );
    expect(bodyOfWrite()).toEqual({
      toPosition: 2,
      expectedOrder: [ID(1), ID(2), ID(3)],
    });
  });

  it("sends a move up as the place above", async () => {
    const screen = await mountWritesScreen(locale);
    screen.writeAnswer = "hold";

    pressWithFocus(controlOf("Gamma", "move-up"));
    await settle();

    expect(lines()).toEqual(["#1Alfa", "#2Gamma", "#3Beta"]);
    expect(bodyOfWrite()).toEqual({
      toPosition: 2,
      expectedOrder: [ID(1), ID(2), ID(3)],
    });
  });

  it("says 'moving' on the moving card only, between its meta line and its main action, as a status that is not marked busy", async () => {
    const screen = await mountWritesScreen(locale);
    screen.writeAnswer = "hold";

    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();

    const busy = allIn(page(), '[data-testid="staff-preset-busy"]');
    expect(busy).toHaveLength(1);
    expect(busy[0]?.textContent).toBe(words.moving);
    expect(busy[0]?.getAttribute("role")).toBe("status");
    expect(busy[0]?.hasAttribute("aria-busy")).toBe(false);
    const moving = cardNamed("Alfa");
    expect(
      cards().map((card) => card.getAttribute("data-moving") === "true"),
    ).toEqual([false, true, false]);
    const order = Array.from(moving.children);
    const meta = requireIn(moving, '[data-testid="staff-preset-meta"]');
    expect(order.indexOf(busy[0] as Element)).toBe(order.indexOf(meta) + 1);
    expect(order[order.indexOf(busy[0] as Element) + 1]?.tagName).toBe(
      "BUTTON",
    );
    expect(textOf('[data-testid="staff-presets-page"]')).toContain(
      words.orderSaving,
    );
  });

  it("draws the order the server answered, with the notice 'saved' and the busy line gone", async () => {
    const screen = await mountWritesScreen(locale);
    screen.writeAnswer = "hold";
    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();

    await answerHeld(heldRequest("POST"), orderAnswer([2, 1, 3]));

    expect(lines()).toEqual(["#1Beta", "#2Alfa", "#3Gamma"]);
    expect(
      page().querySelector('[data-testid="staff-preset-busy"]'),
    ).toBeNull();
    expect(textOf(NOTICE_REGION)).toBe(words.orderSaved);
    expect(textOf('[data-testid="staff-presets-page"]')).not.toContain(
      words.orderSaving,
    );
  });

  it.each<["move-up" | "move-down", string]>([
    ["move-up", "Alfa"],
    ["move-down", "Gamma"],
  ])("sends nothing for %s on the card at that edge", async (control, name) => {
    await mountWritesScreen(locale);

    pressWithFocus(controlOf(name, control));
    await settle();

    expect(controlOf(name, control).getAttribute("aria-disabled")).toBe("true");
    expect(writes()).toHaveLength(0);
    expect(lines()).toEqual(FIRST_ORDER);
  });
});

describe.each(LOCALES)(
  "a move that was not stored, in %s (A4b-1)",
  (locale) => {
    const words = wordsOf(locale);
    const REFUSALS: readonly (readonly [string, ScriptedAnswer])[] = [
      ["503", UNAVAILABLE_ANSWER],
      ["429", RATE_LIMITED_ANSWER(30)],
      ["no answer", "offline"],
      ["500", { status: 500, body: { status: "error" } }],
      ["400", { status: 400, body: { status: "invalid-request" } }],
      ["404", { status: 404, body: { status: "not-found" } }],
      ["415", { status: 415, body: { status: "invalid-request" } }],
    ];

    it.each(REFUSALS)(
      "puts the order back and tells the order's failure for a %s, as frame S5E does",
      async (_name, answer) => {
        const screen = await mountWritesScreen(locale);
        screen.writeAnswer = answer;

        pressWithFocus(controlOf("Beta", "move-up"));
        await settle();

        expect(lines()).toEqual(FIRST_ORDER);
        expect(
          page().querySelector('[data-testid="staff-preset-busy"]'),
        ).toBeNull();
        expect(textOf(NOTICE_REGION)).toBe(
          `${words.orderFailedTitle}${words.orderFailedBody}`,
        );
      },
    );

    it("puts the order back for a refused session, raises the sheet and tells no line", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = UNAUTHENTICATED_ANSWER;

      pressWithFocus(controlOf("Beta", "move-up"));
      await settle();

      expect(lines()).toEqual(FIRST_ORDER);
      expect(getStaffSessionExpiry()).toEqual({ keepsTypedText: false });
      expect(textOf(NOTICE_REGION)).toBe("");
    });

    it("clears the line and raises the sheet alone when the list asked again after a refused right is a refused session", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = FORBIDDEN_ANSWER;
      screen.listAnswer = UNAUTHENTICATED_ANSWER;

      pressWithFocus(controlOf("Beta", "move-up"));
      await settle();

      expect(listReads()).toHaveLength(2);
      expect(getStaffSessionExpiry()).toEqual({ keepsTypedText: false });
      expect(lines()).toEqual(FIRST_ORDER);
      expect(textOf(NOTICE_REGION)).toBe("");
    });

    it("puts the order back for a refused right and asks the list again, which draws the page's own frame", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = FORBIDDEN_ANSWER;
      screen.listAnswer = FORBIDDEN_ANSWER;

      pressWithFocus(controlOf("Beta", "move-up"));
      await settle();

      expect(listReads()).toHaveLength(2);
      expect(cards()).toHaveLength(0);
    });

    it("puts the order back for an answer that is no order and reads the list again", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = { body: { order: [ID(1), "unknown", ID(3)] } };

      pressWithFocus(controlOf("Beta", "move-up"));
      await settle();

      expect(lines()).toEqual(FIRST_ORDER);
      expect(listReads()).toHaveLength(2);
      expect(textOf(NOTICE_REGION)).toBe(words.orderChanged);
    });

    it("puts the order back for a failure in every position of a longer library", async () => {
      const screen = await mountWritesScreen(locale, libraryOf(4));
      screen.writeAnswer = UNAVAILABLE_ANSWER;
      const before = lines();

      for (const name of ["Beta", "Gamma", "Delta"]) {
        pressWithFocus(controlOf(name, "move-up"));
        await settle();
        expect(lines()).toEqual(before);
      }
      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();

      expect(lines()).toEqual(before);
    });
  },
);

describe.each(LOCALES)(
  "a move against an order that changed, in %s",
  (locale) => {
    const words = wordsOf(locale);
    const ORDER_CHANGED: ServerAnswer = {
      status: 409,
      body: { status: "order-changed" },
    };

    it("puts the order back, reads the list again behind the page with no loading frame, and then tells the 409 line", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = ORDER_CHANGED;
      screen.listAnswer = "hold";

      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();

      expect(listReads()).toHaveLength(2);
      expect(lines()).toEqual(FIRST_ORDER);
      expect(page().querySelector(SKELETON)).toBeNull();
      expect(textOf(NOTICE_REGION)).toBe("");

      await answerHeld(heldRequest("GET"), listInOrder([2, 1, 3]));

      expect(lines()).toEqual(["#1Beta", "#2Alfa", "#3Gamma"]);
      expect(page().querySelector(SKELETON)).toBeNull();
      expect(textOf(NOTICE_REGION)).toBe(words.orderChanged);
      expect(
        page().querySelector('[data-testid="staff-preset-busy"]'),
      ).toBeNull();
    });

    it("keeps the order it put back and does not say it loaded the current one when the list cannot be read", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = ORDER_CHANGED;
      screen.listAnswer = UNAVAILABLE_ANSWER;

      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();

      expect(lines()).toEqual(FIRST_ORDER);
      expect(textOf(NOTICE_REGION)).toBe(
        `${words.orderFailedTitle}${words.orderFailedBody}`,
      );
      expect(page().querySelector(SKELETON)).toBeNull();
    });

    it("raises the sheet alone, with the order put back and no line, when the list read again is a refused session", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = ORDER_CHANGED;
      screen.listAnswer = UNAUTHENTICATED_ANSWER;

      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();

      expect(listReads()).toHaveLength(2);
      expect(getStaffSessionExpiry()).toEqual({ keepsTypedText: false });
      expect(lines()).toEqual(FIRST_ORDER);
      expect(textOf(NOTICE_REGION)).toBe("");
      expect(liveTexts()).toEqual([]);
    });

    it("announces the conflict in the region that was already on the page when the list read again is empty", async () => {
      const screen = await mountWritesScreen(locale);
      const regionBefore = page().querySelector(NOTICE_REGION);
      screen.writeAnswer = ORDER_CHANGED;
      screen.listAnswer = listInOrder([]);

      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();

      expect(cards()).toHaveLength(0);
      expect(
        page().querySelector('[data-testid="staff-presets-empty"]'),
      ).not.toBeNull();
      expect(regionBefore).not.toBeNull();
      expect(page().querySelector(NOTICE_REGION)).toBe(regionBefore);
      expect(textOf(NOTICE_REGION)).toBe(words.orderChanged);
    });
  },
);

describe.each(LOCALES)("one write at a time, in %s (A4b-2)", (locale) => {
  it("sends one request for a move and takes no other write until it is answered", async () => {
    const screen = await mountWritesScreen(locale);
    screen.writeAnswer = "hold";

    pressWithFocus(controlOf("Alfa", "move-down"));
    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();
    pressWithFocus(controlOf("Gamma", "move-up"));
    pressWithFocus(controlOf("Gamma", "toggle"));
    await settle();

    expect(writes()).toHaveLength(1);

    await answerHeld(heldRequest("POST"), orderAnswer([2, 1, 3]));
    screen.writeAnswer = hiddenAnswer(3);
    pressWithFocus(controlOf("Gamma", "toggle"));
    await settle();

    expect(writes()).toHaveLength(2);
  });

  it("takes no move while a hide is out", async () => {
    const screen = await mountWritesScreen(locale);
    screen.writeAnswer = "hold";

    pressWithFocus(controlOf("Beta", "toggle"));
    pressWithFocus(controlOf("Beta", "move-up"));
    await settle();

    expect(writes()).toHaveLength(1);
    expect(lines()).toEqual(FIRST_ORDER);
  });

  it("takes no write while a refused move's list is being read again", async () => {
    const screen = await mountWritesScreen(locale);
    screen.writeAnswer = { status: 409, body: { status: "order-changed" } };
    screen.listAnswer = "hold";
    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();

    pressWithFocus(controlOf("Beta", "move-up"));
    pressWithFocus(controlOf("Beta", "toggle"));
    await settle();

    expect(writes()).toHaveLength(1);
  });

  it("holds a move for the whole wait of a limit", async () => {
    const screen = await mountWritesScreen(locale);
    screen.writeAnswer = RATE_LIMITED_ANSWER(30);
    pressWithFocus(controlOf("Beta", "move-up"));
    await settle();
    screen.writeAnswer = orderAnswer([2, 1, 3]);

    pressWithFocus(controlOf("Beta", "move-up"));
    await pass(29_000);
    pressWithFocus(controlOf("Beta", "move-up"));
    expect(writes()).toHaveLength(1);
    await pass(1_001);
    pressWithFocus(controlOf("Beta", "move-up"));
    await settle();

    expect(writes()).toHaveLength(2);
    expect(lines()).toEqual(["#1Beta", "#2Alfa", "#3Gamma"]);
  });
});

describe.each(LOCALES)(
  "focus follows the moved card, in %s (A4b-3)",
  (locale) => {
    const ACTIVE = () => document.activeElement;

    it("is on the pressed button of the moved card once it has moved, and after the answer", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = "hold";

      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();
      expect(ACTIVE()).toBe(controlOf("Alfa", "move-down"));
      expect(lines()).toEqual(["#1Beta", "#2Alfa", "#3Gamma"]);

      await answerHeld(heldRequest("POST"), orderAnswer([2, 1, 3]));
      expect(ACTIVE()).toBe(controlOf("Alfa", "move-down"));
    });

    it("follows a move up, and a second move of the same card", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = orderAnswer([1, 3, 2]);
      pressWithFocus(controlOf("Gamma", "move-up"));
      await settle();
      expect(ACTIVE()).toBe(controlOf("Gamma", "move-up"));

      screen.writeAnswer = orderAnswer([3, 1, 2]);
      pressWithFocus(controlOf("Gamma", "move-up"));
      await settle();

      expect(lines()).toEqual(["#1Gamma", "#2Alfa", "#3Beta"]);
      expect(ACTIVE()).toBe(controlOf("Gamma", "move-up"));
    });

    it("returns to the card when the browser dropped focus in the move, and does so for a move put back", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = "hold";
      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();

      (ACTIVE() as HTMLElement).blur();
      await answerHeld(heldRequest("POST"), UNAVAILABLE_ANSWER);

      expect(lines()).toEqual(FIRST_ORDER);
      expect(ACTIVE()).toBe(controlOf("Alfa", "move-down"));
    });

    it("stays on the moved card's button after a refused move, and after the list was read again", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = { status: 409, body: { status: "order-changed" } };
      screen.listAnswer = listInOrder([2, 1, 3]);

      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();

      expect(lines()).toEqual(["#1Beta", "#2Alfa", "#3Gamma"]);
      expect(ACTIVE()).toBe(controlOf("Alfa", "move-down"));
    });

    it("does not take focus from a control the person went to while the request was out", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = "hold";
      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();
      const elsewhere = controlOf("Gamma", "toggle");
      elsewhere.focus();

      await answerHeld(heldRequest("POST"), orderAnswer([2, 1, 3]));

      expect(ACTIVE()).toBe(elsewhere);
    });
  },
);

describe.each(LOCALES)(
  "each state is announced once, in %s (A4b-4)",
  (locale) => {
    const words = wordsOf(locale);

    it("says 'moving' in one live region while saving, then the one outcome in the notice region, which never leaves the page", async () => {
      const screen = await mountWritesScreen(locale);
      const region = requireIn(page(), NOTICE_REGION);
      expect(liveTexts()).toEqual([]);
      screen.writeAnswer = "hold";

      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();
      expect(liveTexts()).toEqual([words.moving]);

      await answerHeld(heldRequest("POST"), orderAnswer([2, 1, 3]));
      expect(liveTexts()).toEqual([words.orderSaved]);
      expect(requireIn(page(), NOTICE_REGION)).toBe(region);
    });

    it("puts the saved sentence into the region once, however the page redraws after it", async () => {
      const screen = await mountWritesScreen(locale);
      const region = requireIn(page(), NOTICE_REGION);
      const added: string[] = [];
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of Array.from(record.addedNodes)) {
            added.push(node.textContent ?? "");
          }
        }
      });
      observer.observe(region, { childList: true, subtree: true });
      screen.writeAnswer = orderAnswer([2, 1, 3]);

      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();
      await pass(TOAST_VISIBLE_MS * 2);
      observer.disconnect();

      expect(
        added.filter((text) => text.includes(words.orderSaved)),
      ).toHaveLength(1);
    });

    it("says the failure once, in the notice region alone", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = UNAVAILABLE_ANSWER;

      pressWithFocus(controlOf("Beta", "move-up"));
      await settle();

      expect(liveTexts()).toEqual([
        `${words.orderFailedTitle}${words.orderFailedBody}`,
      ]);
    });

    it("says the 409 line once, after the list is read", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = { status: 409, body: { status: "order-changed" } };
      screen.listAnswer = listInOrder([2, 1, 3]);

      pressWithFocus(controlOf("Alfa", "move-down"));
      await settle();

      expect(liveTexts()).toEqual([words.orderChanged]);
    });

    it("says a hide once, in the toast region alone", async () => {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = hiddenAnswer(1);

      pressWithFocus(controlOf("Alfa", "toggle"));
      await settle();

      expect(liveTexts()).toEqual([told(words.hiddenToast, "Alfa")]);
    });
  },
);

describe.each(LOCALES)("no undo is offered, in %s (A4b-5)", (locale) => {
  const UNDO_WORDS = { ro: /anul/iu, ru: /отмен/iu } as const;

  async function everyStateOfAWrite(): Promise<string[]> {
    const screen = await mountWritesScreen(locale);
    const controlCount = allIn(page(), CONTROLS).length;
    const seen: string[] = [];
    const take = () => {
      expect(allIn(page(), CONTROLS)).toHaveLength(controlCount);
      for (const region of [NOTICE_REGION, TOAST_REGION]) {
        expect(allIn(requireIn(page(), region), CONTROLS)).toHaveLength(0);
      }
      seen.push(textOf('[data-testid="staff-presets-page"]'), ...liveTexts());
    };
    screen.writeAnswer = "hold";
    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();
    take();
    await answerHeld(heldRequest("POST"), orderAnswer([2, 1, 3]));
    take();
    screen.writeAnswer = hiddenAnswer(1);
    pressWithFocus(controlOf("Alfa", "toggle"));
    await settle();
    take();
    screen.writeAnswer = UNAVAILABLE_ANSWER;
    pressWithFocus(controlOf("Gamma", "move-up"));
    await settle();
    take();
    return seen;
  }

  it("adds no control in any state of a write, and none of the words of an undo, in the notices or the toast", async () => {
    const seen = await everyStateOfAWrite();

    for (const text of seen) expect(text).not.toMatch(UNDO_WORDS[locale]);
  });
});

describe.each(LOCALES)("the cards stay what they were, in %s", (locale) => {
  it("keeps every card's #n equal to its place after any move", async () => {
    const screen = await mountWritesScreen(locale, libraryOf(4));
    screen.writeAnswer = orderAnswer([1, 3, 2, 4]);

    pressWithFocus(controlOf("Gamma", "move-up"));
    await settle();

    expect(lines()).toEqual(["#1Alfa", "#2Gamma", "#3Beta", "#4Delta"]);
    expect(cards().map((card) => card.getAttribute("data-status"))).toEqual([
      "published",
      "published",
      "published",
      "published",
    ]);
  });

  it("keeps the status of a hidden card through a move", async () => {
    const screen = await mountWritesScreen(
      locale,
      libraryOf(3, { 1: "hidden" }),
    );
    screen.writeAnswer = orderAnswer([2, 1, 3]);

    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();

    expect(cardNamed("Alfa").getAttribute("data-status")).toBe("hidden");
    expect(lines()).toEqual(["#1Beta", "#2Alfa", "#3Gamma"]);
  });
});
