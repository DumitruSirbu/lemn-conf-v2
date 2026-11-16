// @vitest-environment happy-dom
//
// Adversarial QA of hide, show and the move buttons on the staff preset cards (A4b-1 to A4b-5, P-2, P-3, P-7), written
// against the plan and the mockup (`Presete administrare.dc.html` frames S5D, S5D2, S5E, S5F) rather than the
// implementation. What it adds to the implementer's `staff-preset-writes.dom.test.ts`: a failed move swept over library
// sizes, positions, directions and every kind of answer that is no stored move; the optimistic order held equal to the
// order a faithful server answers; what is done after the page has gone; what a limit holds across hide and move and for
// how long; edge focus; two toasts; hostile names; what is told when the list read after a conflict is empty, refused or
// another size; and the live regions as a screen reader meets them.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { fc } from "@fast-check/vitest";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getStaffSessionExpiry } from "@/staff/staff-session-expiry";
import { TOAST_VISIBLE_MS } from "@/staff/use-staff-presets";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { requireIn, type TestLocale } from "../support/render-with-intl";
import {
  FORBIDDEN_ANSWER,
  RATE_LIMITED_ANSWER,
  UNAUTHENTICATED_ANSWER,
  UNAVAILABLE_ANSWER,
  type ServerAnswer,
} from "../support/staff-kitchens-wire";
import { wirePreset, wirePresetList } from "../support/staff-presets-wire";
import {
  ID,
  LIST_PATH,
  faithfulAnswer,
  listReadsOf,
  liveTextsOf,
  mountQaScreen,
  nameOf,
  noticeTextOf,
  numberedLibrary,
  orderAfterMove,
  orderOnScreen,
  partOf,
  passQa,
  press,
  releaseQaScreen,
  settleQa,
  writesTo,
  cardsOf,
  type QaScreen,
  type WriteAnswer,
} from "./qa-m13-w4b-harness.adversarial";

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const LOCALES = ["ro", "ru"] as const;
const ORDER_CHANGED: ServerAnswer = {
  status: 409,
  body: { status: "order-changed" },
};
const SWEEP_RUNS = 12;

let qa: QaScreen | undefined;

afterEach(() => {
  releaseQaScreen(qa);
  qa = undefined;
});

async function mount(
  locale: TestLocale,
  list?: WriteAnswer,
): Promise<QaScreen> {
  qa = await mountQaScreen(locale, list);
  return qa;
}

function wordsOf(locale: TestLocale) {
  return CATALOGUES[locale].staffPresets;
}

/** What a card's line reads for serial `serial` at `place`. */
function line(place: number, serial: number): string {
  return `#${String(place)}${nameOf(serial)}`;
}

/** The closing sentence of a failure line: the one P-7 says a limit tells like the outage, in both writes' words. */
function lastSentenceOf(text: string): string {
  return text.slice(text.lastIndexOf(". ") + 2);
}

function startingOrder(count: number): string[] {
  return Array.from({ length: count }, (_, index) =>
    line(index + 1, index + 1),
  );
}

/** Answers the latest write still held; `"faithful"` is the server's own answer to the request that was sent. */
async function answerHeldWrite(
  screen: QaScreen,
  answer: ServerAnswer | "faithful",
): Promise<void> {
  const held = screen.server.held.filter(
    (request) => request.init.method === "POST",
  );
  const last = held.at(-1);
  if (last === undefined) throw new Error("no write is held");
  const scripted = answer === "faithful" ? faithfulAnswer(last) : answer;
  if (scripted === "hold" || scripted === "offline") {
    throw new Error("a held write is answered with a response");
  }
  await act(async () => {
    last.answer(scripted);
    await Promise.resolve();
  });
  await settleQa();
}

// ---------------------------------------------------------------------------------------------------------------------
// A4b-1, swept: whatever the answer to a move is, the order on screen is the order before, and the turn is free again.

type AnswerOf = (ids: readonly string[]) => WriteAnswer;

const NOT_A_STORED_MOVE: readonly (readonly [string, AnswerOf])[] = [
  ["503", () => UNAVAILABLE_ANSWER],
  ["500", () => ({ status: 500, body: { status: "error" } })],
  ["400", () => ({ status: 400, body: { status: "invalid-request" } })],
  ["404", () => ({ status: 404, body: { status: "not-found" } })],
  ["401", () => UNAUTHENTICATED_ANSWER],
  ["403", () => FORBIDDEN_ANSWER],
  ["409 of another word", () => ({ status: 409, body: { status: "other" } })],
  ["409 that is no json", () => ({ status: 409 })],
  ["429", () => RATE_LIMITED_ANSWER(30)],
  ["no answer", () => "offline"],
  ["409 order-changed", () => ORDER_CHANGED],
  ["a 200 with no body", () => ({ status: 200 })],
  ["a 200 whose body is a list", (ids) => ({ body: [...ids] })],
  ["a 200 whose order is missing", () => ({ body: { status: "ok" } })],
  ["a 200 whose order is null", () => ({ body: { order: null } })],
  ["a 200 whose order is text", (ids) => ({ body: { order: ids.join(",") } })],
  ["a 200 whose order is empty", () => ({ body: { order: [] } })],
  [
    "a 200 whose order has a duplicate",
    (ids) => ({ body: { order: [ids[0], ...ids.slice(0, -1)] } }),
  ],
  [
    "a 200 whose order misses one id",
    (ids) => ({ body: { order: ids.slice(1) } }),
  ],
  [
    "a 200 whose order has one id too many",
    (ids) => ({ body: { order: [...ids, ID(99)] } }),
  ],
  [
    "a 200 whose order names other ids",
    (ids) => ({ body: { order: ids.map((_, index) => ID(50 + index)) } }),
  ],
  [
    "a 200 whose order swaps one id for a foreign one",
    (ids) => ({ body: { order: [ID(99), ...ids.slice(1)] } }),
  ],
  [
    "a 200 whose order is numbers",
    (ids) => ({ body: { order: ids.map((_, index) => index) } }),
  ],
  [
    "a 200 whose order has a non-text member",
    (ids) => ({ body: { order: [...ids.slice(1), null] } }),
  ],
];

describe("a failed move leaves the order it had (A4b-1), swept", () => {
  it.each(NOT_A_STORED_MOVE)(
    "holds over library sizes, positions and directions when the answer is: %s",
    async (_name, answerFor) => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 2, max: 6 }),
          fc.nat(),
          fc.constantFrom<"up" | "down">("up", "down"),
          async (size, indexSeed, wanted) => {
            const index = indexSeed % size;
            const direction = stepOf(wanted, index, size);
            const screen = await mountQaScreen("ro", numberedLibrary(size));
            try {
              const before = orderOnScreen(screen);
              const ids = before.map((_, at) => ID(at + 1));
              screen.writeAnswer = () => answerFor(ids);

              press(partOf(screen, index, `move-${direction}`));
              await settleQa();

              expect(writesTo(screen)).toHaveLength(1);
              expect(orderOnScreen(screen)).toEqual(before);
              expect(
                screen.container.querySelector(
                  '[data-testid="staff-preset-busy"]',
                ),
              ).toBeNull();
              await passQa(120_000);
              screen.writeAnswer = faithfulAnswer;
              press(partOf(screen, 0, "move-down"));
              await settleQa();
              expect(writesTo(screen)).toHaveLength(2);
            } finally {
              releaseQaScreen(screen);
            }
          },
        ),
        { numRuns: SWEEP_RUNS },
      );
    },
  );
});

/** The direction wanted, or the other one when the card stands at that edge: every run sends a move. */
function stepOf(
  wanted: "up" | "down",
  index: number,
  size: number,
): "up" | "down" {
  if (wanted === "up" && index === 0) return "down";
  if (wanted === "down" && index === size - 1) return "up";
  return wanted;
}

describe("the order drawn at once is the order a faithful server answers", () => {
  it("holds over library sizes, positions and directions, with no change when the answer arrives", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 2, max: 8 }),
        fc.nat(),
        fc.constantFrom<"up" | "down">("up", "down"),
        async (size, indexSeed, direction) => {
          const index = indexSeed % size;
          const target = direction === "up" ? index - 1 : index + 1;
          fc.pre(target >= 0 && target < size);
          const screen = await mountQaScreen("ro", numberedLibrary(size));
          try {
            const before = startingOrder(size);
            const ids = before.map((_, at) => ID(at + 1));
            const expectedIds = orderAfterMove(ids, ID(index + 1), target + 1);
            screen.writeAnswer = () => "hold";

            press(partOf(screen, index, `move-${direction}`));
            await settleQa();
            const drawn = orderOnScreen(screen);
            await answerHeldWrite(screen, { body: { order: expectedIds } });

            expect(drawn).toEqual(orderOnScreen(screen));
            expect(orderOnScreen(screen)).toEqual(
              expectedIds.map((id, place) =>
                line(place + 1, ids.indexOf(id) + 1),
              ),
            );
            expect(
              JSON.parse(writesTo(screen)[0]?.init.body as string),
            ).toEqual({ toPosition: target + 1, expectedOrder: ids });
          } finally {
            releaseQaScreen(screen);
          }
        },
      ),
      { numRuns: SWEEP_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The request: only the members the server accepts, with the numbers in its range.

describe("the request a press sends is the one the route accepts (P-2, P-3)", () => {
  it("carries exactly toPosition and expectedOrder for a move, exactly status for a hide, and a JSON media type", async () => {
    const screen = await mount("ro", numberedLibrary(4));

    press(partOf(screen, 2, "move-up"));
    await settleQa();
    await passQa(120_000);
    press(partOf(screen, 0, "toggle"));
    await settleQa();

    const [move, hide] = writesTo(screen);
    const moveBody = JSON.parse(move?.init.body as string) as Record<
      string,
      unknown
    >;
    expect(Object.keys(moveBody).sort()).toEqual([
      "expectedOrder",
      "toPosition",
    ]);
    expect(Number.isInteger(moveBody.toPosition)).toBe(true);
    expect(moveBody.expectedOrder).toEqual([ID(1), ID(2), ID(3), ID(4)]);
    expect(JSON.parse(hide?.init.body as string)).toEqual({ status: "hidden" });
    for (const request of [move, hide]) {
      expect(request?.init.method).toBe("POST");
      expect(request?.init.headers).toEqual({
        "content-type": "application/json",
      });
      expect(request?.init.referrerPolicy).toBe("same-origin");
      expect(request?.init.credentials).toBeUndefined();
      expect(request?.url.origin).toBe("https://lemnaria.test");
    }
  });

  it("names the pressed preset in the path and not the target's", async () => {
    const screen = await mount("ro", numberedLibrary(3));

    press(partOf(screen, 1, "move-down"));
    await settleQa();

    expect(writesTo(screen)[0]?.url.pathname).toBe(
      `${LIST_PATH}/${ID(2)}/position`,
    );
  });

  it("sends the order as the screen shows it, after an earlier move changed it", async () => {
    const screen = await mount("ro", numberedLibrary(3));
    press(partOf(screen, 0, "move-down"));
    await settleQa();
    await passQa(0);

    press(partOf(screen, 2, "move-up"));
    await settleQa();

    const second: unknown = JSON.parse(
      writesTo(screen)[1]?.init.body as string,
    );
    expect(second).toEqual({
      toPosition: 2,
      expectedOrder: [ID(2), ID(1), ID(3)],
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A move or hide answered after the page has gone.

describe("an answer that arrives after the screen has gone", () => {
  it.each<[string, ServerAnswer]>([
    ["a stored move", { body: { order: [ID(2), ID(1), ID(3)] } }],
    ["a failure", UNAVAILABLE_ANSWER],
  ])("does nothing for %s: no error, no timer left", async (_name, answer) => {
    const screen = await mount("ro");
    screen.writeAnswer = () => "hold";
    press(partOf(screen, 0, "move-down"));
    await settleQa();

    screen.unmount();
    await answerHeldWrite(screen, answer);
    await passQa(TOAST_VISIBLE_MS * 2);

    expect(screen.container.isConnected).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reads no list after the screen has gone, when the answer is that the order changed", async () => {
    const screen = await mount("ro");
    screen.writeAnswer = () => "hold";
    press(partOf(screen, 0, "move-down"));
    await settleQa();
    const readsBefore = listReadsOf(screen).length;

    screen.unmount();
    await answerHeldWrite(screen, ORDER_CHANGED);

    expect(listReadsOf(screen)).toHaveLength(readsBefore);
  });

  it("reads no list after the screen has gone, when the answer is a refused right", async () => {
    const screen = await mount("ro");
    screen.writeAnswer = () => "hold";
    press(partOf(screen, 0, "move-down"));
    await settleQa();
    const readsBefore = listReadsOf(screen).length;

    screen.unmount();
    await answerHeldWrite(screen, FORBIDDEN_ANSWER);

    expect(listReadsOf(screen)).toHaveLength(readsBefore);
  });

  it("reads no list after the screen has gone, when a hide's answer is not a stored hide", async () => {
    const screen = await mount("ro");
    screen.writeAnswer = () => "hold";
    press(partOf(screen, 0, "toggle"));
    await settleQa();
    const readsBefore = listReadsOf(screen).length;

    screen.unmount();
    await answerHeldWrite(screen, FORBIDDEN_ANSWER);

    expect(listReadsOf(screen)).toHaveLength(readsBefore);
  });

  it("leaves no toast timer running once the screen has gone", async () => {
    const screen = await mount("ro");
    press(partOf(screen, 0, "toggle"));
    await settleQa();
    expect(
      screen.container.querySelector("[data-testid=staff-presets-toast]"),
    ).not.toBeNull();

    screen.unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// One write at a time, swept: whatever is pressed while a write is out sends nothing, and the turn comes back after.

describe("one write at a time (A4b-2), swept", () => {
  const CONTROLS = ["move-up", "move-down", "toggle"] as const;

  it.each(["move-down", "toggle"] as const)(
    "sends nothing for any press while a %s is out, and takes the next press once it is answered",
    async (first) => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(fc.tuple(fc.nat({ max: 3 }), fc.constantFrom(...CONTROLS)), {
            minLength: 1,
            maxLength: 6,
          }),
          async (presses) => {
            const screen = await mountQaScreen("ro", numberedLibrary(4));
            try {
              screen.writeAnswer = () => "hold";
              press(partOf(screen, 1, first));
              await settleQa();

              for (const [index, control] of presses) {
                press(partOf(screen, index, control));
              }
              await settleQa();
              expect(writesTo(screen)).toHaveLength(1);

              await answerHeldWrite(screen, "faithful");
              screen.writeAnswer = faithfulAnswer;
              press(partOf(screen, 3, "toggle"));
              await settleQa();
              expect(writesTo(screen)).toHaveLength(2);
            } finally {
              releaseQaScreen(screen);
            }
          },
        ),
        { numRuns: SWEEP_RUNS },
      );
    },
  );

  it("sends one request for two presses made in the same tick, on different cards and different controls", async () => {
    const screen = await mount("ro");

    act(() => {
      for (const control of [
        partOf(screen, 0, "move-down"),
        partOf(screen, 2, "toggle"),
        partOf(screen, 1, "move-up"),
      ]) {
        control.dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        );
      }
    });
    await settleQa();

    expect(writesTo(screen)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A 429 holds every write for its wait, across both kinds of write.

describe("a limit holds every write for the whole wait (P-7, A4b-2)", () => {
  it("holds a move after a limited hide, and a hide after a limited move", async () => {
    const screen = await mount("ro");
    screen.writeAnswer = () => RATE_LIMITED_ANSWER(30);
    press(partOf(screen, 0, "toggle"));
    await settleQa();

    screen.writeAnswer = faithfulAnswer;
    press(partOf(screen, 1, "move-down"));
    await passQa(29_000);
    press(partOf(screen, 1, "move-down"));
    expect(writesTo(screen)).toHaveLength(1);
    await passQa(1_001);

    screen.writeAnswer = () => RATE_LIMITED_ANSWER(30);
    press(partOf(screen, 1, "move-down"));
    await settleQa();
    expect(writesTo(screen)).toHaveLength(2);
    screen.writeAnswer = faithfulAnswer;
    press(partOf(screen, 0, "toggle"));
    await passQa(29_000);
    press(partOf(screen, 0, "toggle"));
    expect(writesTo(screen)).toHaveLength(2);
    await passQa(1_001);
    press(partOf(screen, 0, "toggle"));
    await settleQa();
    expect(writesTo(screen)).toHaveLength(3);
  });

  it.each([1, 59, 599, 600, 3_600, 3_601, 7_200, 90_000])(
    "holds a Retry-After of %s seconds until it has run out, and then takes the next write",
    async (seconds) => {
      const screen = await mount("ro");
      screen.writeAnswer = () => RATE_LIMITED_ANSWER(seconds);
      press(partOf(screen, 0, "move-down"));
      await settleQa();
      screen.writeAnswer = faithfulAnswer;

      await passQa(seconds * 1_000 - 1);
      press(partOf(screen, 0, "move-down"));
      expect(writesTo(screen)).toHaveLength(1);
      await passQa(60_001);
      press(partOf(screen, 0, "move-down"));
      await settleQa();

      expect(writesTo(screen)).toHaveLength(2);
    },
  );

  it.each<[string, string | undefined]>([
    ["missing", undefined],
    ["text", "soon"],
    ["a date", "Wed, 21 Oct 2026 07:28:00 GMT"],
    ["negative", "-5"],
    ["nought", "0"],
    ["fractional", "1.5"],
    ["past the window", "999999"],
  ])(
    "does not lock the page for a Retry-After that is %s: the next press is sent",
    async (_name, retryAfter) => {
      const screen = await mount("ro");
      screen.writeAnswer = () => ({
        status: 429,
        body: { status: "rate-limited" },
        ...(retryAfter === undefined
          ? {}
          : { headers: { "retry-after": retryAfter } }),
      });
      press(partOf(screen, 0, "move-down"));
      await settleQa();
      screen.writeAnswer = faithfulAnswer;

      press(partOf(screen, 0, "move-down"));
      await settleQa();

      expect(writesTo(screen)).toHaveLength(2);
      expect(orderOnScreen(screen)).toEqual([
        line(1, 2),
        line(2, 1),
        line(3, 3),
      ]);
    },
  );

  it.each(LOCALES)(
    "tells a limited hide with P-7's wording, in %s, and keeps the card as it was",
    async (locale) => {
      const words = wordsOf(locale);
      const screen = await mount(locale);
      screen.writeAnswer = () => RATE_LIMITED_ANSWER(120);

      press(partOf(screen, 1, "toggle"));
      await settleQa();

      const told = noticeTextOf(screen);
      expect(told).toBe(
        `${words.visibilityFailedTitle}${words.visibilityFailedBody}`,
      );
      expect(told.endsWith(lastSentenceOf(words.orderFailedBody))).toBe(true);
      expect(cardsOf(screen)[1]?.getAttribute("data-status")).toBe("published");
    },
  );
});

// ---------------------------------------------------------------------------------------------------------------------
// A conflict, and what the list read after it can be.

describe("a conflict's reload (carry-forward of the data hook)", () => {
  it.each(LOCALES)(
    "shows the list of another size that the reload returned, with the conflict line and no skeleton, in %s",
    async (locale) => {
      const words = wordsOf(locale);
      const screen = await mount(locale, numberedLibrary(3));
      screen.writeAnswer = () => ORDER_CHANGED;
      screen.listAnswer = numberedLibrary(5);
      // The reload is the second read; the first is already answered.
      press(partOf(screen, 0, "move-down"));
      await settleQa();

      expect(orderOnScreen(screen)).toEqual(startingOrder(5));
      expect(noticeTextOf(screen)).toBe(words.orderChanged);
      expect(
        screen.container.querySelector(
          '[data-testid="staff-presets-skeleton"]',
        ),
      ).toBeNull();
    },
  );

  it("shows the empty frame, with no error line, when the reload finds no preset left", async () => {
    const screen = await mount("ro", numberedLibrary(3));
    screen.writeAnswer = () => ORDER_CHANGED;
    screen.listAnswer = { body: wirePresetList([]) };

    press(partOf(screen, 0, "move-down"));
    await settleQa();

    expect(cardsOf(screen)).toHaveLength(0);
    expect(
      screen.container.querySelector('[data-testid="staff-presets-empty"]'),
    ).not.toBeNull();
    expect(
      screen.container.querySelector('[data-testid="staff-presets-skeleton"]'),
    ).toBeNull();
    expect(screen.container.textContent).not.toContain(
      roMessages.staffPresets.orderFailedTitle,
    );
  });

  it("keeps the order it put back, with the failure line, when the reload is a list that is not one", async () => {
    const screen = await mount("ro", numberedLibrary(3));
    screen.writeAnswer = () => ORDER_CHANGED;
    screen.listAnswer = {
      body: wirePresetList([wirePreset(1), wirePreset(1)]),
    };

    press(partOf(screen, 0, "move-down"));
    await settleQa();

    expect(orderOnScreen(screen)).toEqual(startingOrder(3));
    expect(noticeTextOf(screen)).toBe(
      `${roMessages.staffPresets.orderFailedTitle}${roMessages.staffPresets.orderFailedBody}`,
    );
  });

  it("keeps the order it put back, with the failure line, when the reload gets no answer", async () => {
    const screen = await mount("ro", numberedLibrary(3));
    screen.writeAnswer = () => ORDER_CHANGED;
    screen.listAnswer = "offline";

    press(partOf(screen, 0, "move-down"));
    await settleQa();

    expect(orderOnScreen(screen)).toEqual(startingOrder(3));
    expect(noticeTextOf(screen)).toBe(
      `${roMessages.staffPresets.orderFailedTitle}${roMessages.staffPresets.orderFailedBody}`,
    );
  });

  it("raises the sheet and keeps the order it put back, when the reload is a refused session", async () => {
    const screen = await mount("ro", numberedLibrary(3));
    screen.writeAnswer = () => ORDER_CHANGED;
    screen.listAnswer = UNAUTHENTICATED_ANSWER;

    press(partOf(screen, 0, "move-down"));
    await settleQa();

    expect(getStaffSessionExpiry()).toEqual({ keepsTypedText: false });
    expect(orderOnScreen(screen)).toEqual(startingOrder(3));
  });

  it("tells the conflict once, however long the page then stays", async () => {
    const screen = await mount("ro", numberedLibrary(3));
    screen.writeAnswer = () => ORDER_CHANGED;
    screen.listAnswer = numberedLibrary(3);
    const added: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of Array.from(record.addedNodes)) {
          added.push(node.textContent ?? "");
        }
      }
    });
    observer.observe(screen.container, { childList: true, subtree: true });

    press(partOf(screen, 0, "move-down"));
    await settleQa();
    await passQa(TOAST_VISIBLE_MS * 2);
    observer.disconnect();

    expect(
      added.filter((text) =>
        text.includes(roMessages.staffPresets.orderChanged),
      ),
    ).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A4b-3, at the edges.

describe("focus follows the moved card to an edge (A4b-3)", () => {
  it.each<["up" | "down", number, number]>([
    ["up", 1, 0],
    ["down", 1, 2],
  ])(
    "lands on the %s button of a card that has become the edge: still a button, still in the tab order, and a press sends nothing",
    async (direction, from, to) => {
      const screen = await mount("ro");
      screen.writeAnswer = () => "hold";

      press(partOf(screen, from, `move-${direction}`));
      await settleQa();

      const control = partOf(screen, to, `move-${direction}`);
      expect(document.activeElement).toBe(control);
      expect(control.getAttribute("aria-disabled")).toBe("true");
      expect(control.hasAttribute("disabled")).toBe(false);
      expect(control.tabIndex).toBeGreaterThanOrEqual(0);

      await answerHeldWrite(screen, "faithful");
      expect(document.activeElement).toBe(
        partOf(screen, to, `move-${direction}`),
      );
      press(partOf(screen, to, `move-${direction}`));
      await settleQa();
      expect(writesTo(screen)).toHaveLength(1);
    },
  );

  it("returns to the aria-disabled edge button when the browser dropped focus in the move", async () => {
    const screen = await mount("ro");
    screen.writeAnswer = () => "hold";
    press(partOf(screen, 1, "move-up"));
    await settleQa();

    (document.activeElement as HTMLElement).blur();
    await answerHeldWrite(screen, { body: { order: [ID(2), ID(1), ID(3)] } });

    expect(document.activeElement).toBe(partOf(screen, 0, "move-up"));
  });

  it("does not throw and leaves focus alone when the card is gone from the list read after a conflict", async () => {
    const screen = await mount("ro", numberedLibrary(3));
    screen.writeAnswer = () => "hold";
    screen.listAnswer = {
      body: wirePresetList([
        wirePreset(1, { id: ID(2), typedName: nameOf(2) }),
      ]),
    };
    press(partOf(screen, 0, "move-down"));
    await settleQa();

    (document.activeElement as HTMLElement).blur();
    await answerHeldWrite(screen, ORDER_CHANGED);

    expect(orderOnScreen(screen)).toEqual([line(1, 2)]);
    expect(document.activeElement).toBe(document.body);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The toast (frame S5F).

describe("the toast", () => {
  it("lets a second hide's toast stay its whole time, and shows one toast at a time", async () => {
    const screen = await mount("ro");
    press(partOf(screen, 0, "toggle"));
    await settleQa();
    await passQa(TOAST_VISIBLE_MS - 1_000);

    press(partOf(screen, 1, "toggle"));
    await settleQa();
    await passQa(TOAST_VISIBLE_MS - 1);

    const toasts = screen.container.querySelectorAll(
      "[data-testid=staff-presets-toast]",
    );
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.textContent).toBe(
      roMessages.staffPresets.hiddenToast.replace("{name}", () => nameOf(2)),
    );
    await passQa(1);
    expect(
      screen.container.querySelector("[data-testid=staff-presets-toast]"),
    ).toBeNull();
  });

  it("takes an earlier toast off the page when the next write fails, and draws no toast for the failure", async () => {
    const screen = await mount("ro");
    press(partOf(screen, 0, "toggle"));
    await settleQa();
    await passQa(1_000);
    screen.writeAnswer = () => UNAVAILABLE_ANSWER;

    press(partOf(screen, 1, "toggle"));
    await settleQa();

    expect(
      screen.container.querySelector("[data-testid=staff-presets-toast]"),
    ).toBeNull();
    expect(noticeTextOf(screen)).not.toBe("");
  });

  it("is a status region with no control in it, hide or show", async () => {
    const screen = await mount("ro");
    press(partOf(screen, 0, "toggle"));
    await settleQa();

    const region = requireIn(
      screen.container,
      "[data-testid=staff-presets-toast-region]",
    );
    expect(region.getAttribute("role")).toBe("status");
    expect(region.querySelectorAll("button, a, [role=button]")).toHaveLength(0);
  });

  const HOSTILE_NAMES = [
    "<img src=x onerror=alert(1)>",
    "<script>window.pwned=1</script>",
    "</p><b>x</b>",
    "{name}",
    "{count, plural, one {a} other {b}}",
    "$& $1 $' $`",
    "it's ''quoted''",
    '"><svg onload=alert(1)>',
    "&lt;b&gt; &amp;",
  ];

  it.each(LOCALES)(
    "tells a hostile name as plain text in the toast, in %s, with no element made from it",
    async (locale) => {
      const words = wordsOf(locale);
      const screen = await mount(locale, {
        body: wirePresetList(
          HOSTILE_NAMES.map((typedName, index) =>
            wirePreset(index + 1, { typedName }),
          ),
        ),
      });
      const imagesBefore = screen.container.querySelectorAll("img").length;

      for (let index = 0; index < HOSTILE_NAMES.length; index += 1) {
        screen.writeAnswer = faithfulAnswer;
        const shownName = partOf(screen, index, "name").textContent;
        press(partOf(screen, index, "toggle"));
        await settleQa();

        const toast = screen.container.querySelector(
          "[data-testid=staff-presets-toast]",
        );
        expect(toast?.textContent).toBe(
          words.hiddenToast.replace("{name}", () => shownName),
        );
        expect(toast?.children).toHaveLength(0);
        await passQa(TOAST_VISIBLE_MS);
      }

      expect(screen.container.querySelectorAll("img")).toHaveLength(
        imagesBefore,
      );
      expect(
        screen.container.querySelector("script, svg, b, [onerror]"),
      ).toBeNull();
      expect((globalThis as { pwned?: unknown }).pwned).toBeUndefined();
    },
  );
});

// ---------------------------------------------------------------------------------------------------------------------
// A hide that the server answers in a way that is no stored hide.

describe("a hide answered by something that is no stored change", () => {
  const NOT_STORED: readonly (readonly [string, ServerAnswer])[] = [
    ["no body", { status: 200 }],
    ["a list", { body: [{ id: ID(1), status: "hidden" }] }],
    ["null", { body: null }],
    [
      "an id of another case",
      { body: { id: ID(1).toUpperCase(), status: "hidden" } },
    ],
    ["a status of another case", { body: { id: ID(1), status: "Hidden" } }],
    ["a missing status", { body: { id: ID(1) } }],
    ["a 202", { status: 202, body: { id: ID(1), status: "hidden" } }],
    ["a 409 order-changed", ORDER_CHANGED],
  ];

  it.each(NOT_STORED)(
    "draws no change and no toast, and says the failure once: %s",
    async (_name, answer) => {
      const screen = await mount("ro");
      screen.writeAnswer = () => answer;

      press(partOf(screen, 0, "toggle"));
      await settleQa();

      expect(cardsOf(screen)[0]?.getAttribute("data-status")).toBe("published");
      expect(
        screen.container.querySelector("[data-testid=staff-presets-toast]"),
      ).toBeNull();
      expect(liveTextsOf(screen)).toEqual([
        `${roMessages.staffPresets.visibilityFailedTitle}${roMessages.staffPresets.visibilityFailedBody}`,
      ]);
    },
  );

  it("reads the list again for a 404 and tells that the preset is gone, with no toast and no failure line", async () => {
    const screen = await mount("ro");
    screen.writeAnswer = () => ({
      status: 404,
      body: { status: "not-found" },
    });
    screen.listAnswer = {
      body: wirePresetList([
        wirePreset(2, { position: 1, typedName: nameOf(2) }),
        wirePreset(3, { position: 2, typedName: nameOf(3) }),
      ]),
    };

    press(partOf(screen, 0, "toggle"));
    await settleQa();

    expect(listReadsOf(screen)).toHaveLength(2);
    expect(orderOnScreen(screen)).toEqual([line(1, 2), line(2, 3)]);
    expect(
      screen.container.querySelector("[data-testid=staff-presets-toast]"),
    ).toBeNull();
    expect(liveTextsOf(screen)).toEqual([
      roMessages.staffPresets.visibilityGone,
    ]);
  });

  it("keeps the order, and the cards' #n, through a hide", async () => {
    const screen = await mount("ro", numberedLibrary(4));

    press(partOf(screen, 2, "toggle"));
    await settleQa();

    expect(orderOnScreen(screen)).toEqual(startingOrder(4));
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A4b-4: what a screen reader is told, and when.

describe("each state is announced once, as a screen reader meets it (A4b-4)", () => {
  it("does not mark the region that says 'moving' as busy, since a busy live region may hold its words back", async () => {
    const screen = await mount("ro");
    screen.writeAnswer = () => "hold";

    press(partOf(screen, 0, "move-down"));
    await settleQa();

    const regions = Array.from(
      screen.container.querySelectorAll<HTMLElement>('[role="status"]'),
    ).filter((region) =>
      region.textContent.includes(roMessages.staffPresets.moving),
    );
    expect(regions).toHaveLength(1);
    for (
      let node: HTMLElement | null = regions[0] ?? null;
      node !== null;
      node = node.parentElement
    ) {
      expect(node.getAttribute("aria-busy")).not.toBe("true");
    }
  });

  it("puts 'moving' into the live regions once for each move, and each outcome once, for two moves in a row", async () => {
    const screen = await mount("ro");
    const seen: string[] = [];
    const observer = new MutationObserver(() => {
      const snapshot = liveTextsOf(screen).join("|");
      if (snapshot !== "" && seen.at(-1) !== snapshot) seen.push(snapshot);
    });
    observer.observe(screen.container, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    screen.writeAnswer = () => "hold";
    press(partOf(screen, 0, "move-down"));
    await settleQa();
    await answerHeldWrite(screen, "faithful");
    press(partOf(screen, 1, "move-down"));
    await settleQa();
    await answerHeldWrite(screen, "faithful");
    await passQa(TOAST_VISIBLE_MS * 2);
    observer.disconnect();

    const { moving, orderSaved } = roMessages.staffPresets;
    expect(seen).toEqual([moving, orderSaved, moving, orderSaved]);
  });

  it("says the same failure again, as a new announcement, when a second move fails the same way", async () => {
    const screen = await mount("ro");
    screen.writeAnswer = () => UNAVAILABLE_ANSWER;
    const added: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of Array.from(record.addedNodes)) {
          added.push(node.textContent ?? "");
        }
      }
    });
    observer.observe(screen.container, { childList: true, subtree: true });

    press(partOf(screen, 0, "move-down"));
    await settleQa();
    press(partOf(screen, 0, "move-down"));
    await settleQa();
    observer.disconnect();

    expect(
      added.filter((text) =>
        text.includes(roMessages.staffPresets.orderFailedBody),
      ).length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("draws the saving line and the moving card's line from two different words, so the page does not say one thing twice", () => {
    const { moving, orderSaving } = roMessages.staffPresets;
    expect(moving).not.toBe(orderSaving);
  });

  it("keeps the page's live regions, and never adds one, when the list is read again after a conflict", async () => {
    const screen = await mount("ro");
    const regionsBefore = screen.container.querySelectorAll(
      '[role="status"], [role="alert"], [aria-live]',
    ).length;
    screen.writeAnswer = () => ORDER_CHANGED;

    press(partOf(screen, 0, "move-down"));
    await settleQa();

    expect(
      screen.container.querySelectorAll(
        '[role="status"], [role="alert"], [aria-live]',
      ).length,
    ).toBe(regionsBefore);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Copy: the same placeholders and Cyrillic in the Russian, and no raw key in the page in any state.

type Leaf = readonly [string, string];

function leavesOf(value: unknown, path = ""): Leaf[] {
  if (typeof value === "string") return [[path, value]];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, member]) =>
    leavesOf(member, path === "" ? key : `${path}.${key}`),
  );
}

function placeholdersOf(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/gu)]
    .map((match) => match[1] ?? "")
    .sort();
}

describe("the words of the staff presets screen", () => {
  const RO = leavesOf(roMessages.staffPresets);
  const RU = new Map(leavesOf(ruMessages.staffPresets));

  it("has every leaf of the Romanian in the Russian, with the same placeholders", () => {
    expect([...RU.keys()].sort()).toEqual(RO.map(([key]) => key).sort());
    for (const [key, text] of RO) {
      expect(placeholdersOf(RU.get(key) ?? "")).toEqual(placeholdersOf(text));
    }
  });

  it("has Cyrillic in every Russian sentence of the writes, and none in the Romanian", () => {
    const writeKeys = [
      "moving",
      "orderSaving",
      "orderSaved",
      "orderFailedTitle",
      "orderFailedBody",
      "orderChanged",
      "hiddenToast",
      "shownToast",
      "visibilityFailedTitle",
      "visibilityFailedBody",
    ];
    const romanian = new Map(RO);
    for (const key of writeKeys) {
      expect(romanian.has(key)).toBe(true);
      expect(RU.get(key) ?? "").toMatch(/[А-Яа-яЁё]/u);
      expect(romanian.get(key) ?? "").not.toMatch(/[А-Яа-яЁё]/u);
    }
  });

  it.each(LOCALES)(
    "shows no raw key, brace or unfilled placeholder in any state of a write, in %s",
    async (locale) => {
      const screen = await mount(locale);
      const seen: string[] = [];
      const take = () => {
        seen.push(
          screen.container.textContent,
          ...Array.from(screen.container.querySelectorAll("[aria-label]")).map(
            (element) => element.getAttribute("aria-label") ?? "",
          ),
        );
      };
      screen.writeAnswer = () => "hold";
      press(partOf(screen, 0, "move-down"));
      await settleQa();
      take();
      await answerHeldWrite(screen, { body: { order: [ID(2), ID(1), ID(3)] } });
      take();
      screen.writeAnswer = faithfulAnswer;
      press(partOf(screen, 0, "toggle"));
      await settleQa();
      take();
      await passQa(TOAST_VISIBLE_MS);
      screen.writeAnswer = () => UNAVAILABLE_ANSWER;
      press(partOf(screen, 1, "move-up"));
      await settleQa();
      take();
      screen.writeAnswer = () => ORDER_CHANGED;
      press(partOf(screen, 1, "move-up"));
      await settleQa();
      take();

      for (const text of seen) {
        expect(text).not.toMatch(/staffPresets|\{|\}|undefined|\[object/u);
        if (locale === "ru") expect(text).toMatch(/[А-Яа-яЁё]/u);
      }
    },
  );
});

// ---------------------------------------------------------------------------------------------------------------------
// Nothing is sent before there is a list, and the new modules build no markup from a name.

describe("before the list, and what the modules do with a name", () => {
  it.each<[string, WriteAnswer]>([
    ["while the list is on its way", "hold"],
    ["when the list could not be had", UNAVAILABLE_ANSWER],
  ])("offers no card to press and sends no write %s", async (_name, list) => {
    const screen = await mount("ro", list);

    expect(cardsOf(screen)).toHaveLength(0);
    expect(writesTo(screen)).toHaveLength(0);
    expect(
      screen.container.querySelectorAll('[data-testid^="staff-preset-move"]'),
    ).toHaveLength(0);
  });

  it("builds no markup from a name in the files of the writes", () => {
    const root = resolve(__dirname, "../../src/staff");
    for (const file of [
      "staff-preset-card.tsx",
      "staff-presets-screen.tsx",
      "staff-preset-write.ts",
      "use-staff-preset-order.ts",
      "use-staff-presets.ts",
    ]) {
      const source = readFileSync(resolve(root, file), "utf8");
      expect(source).not.toMatch(
        /dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML/u,
      );
    }
  });
});
