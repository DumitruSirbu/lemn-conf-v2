// @vitest-environment happy-dom
//
// Dragging a staff preset card by its handle (M13 W4c, P-8): a drop is the same move the "Mută" buttons make, so it stores
// the same order, is refused, answered and told in the same words, and waits behind the same one write at a time. The server
// is a stand-in for `fetch` that stores a move the way `orderAfterMove` in `staff-preset-store.ts` does, so a drop that asks
// for the wrong place stores the wrong order. The DOM has no layout: `layOutCardsInAColumn` gives each card a place.
import { afterEach, describe, expect, it } from "vitest";

import { getStaffSessionExpiry } from "@/staff/staff-session-expiry";

import roMessages from "../../src/messages/ro.json";
import {
  inGapAfterCard,
  insideCard,
  layOutCardsInAColumn,
  sendPointer,
  dragHandle,
} from "../support/preset-drag-pointer";
import { allIn, requireIn } from "../support/render-with-intl";
import {
  FORBIDDEN_ANSWER,
  RATE_LIMITED_ANSWER,
  UNAUTHENTICATED_ANSWER,
  UNAVAILABLE_ANSWER,
  type RecordedRequest,
  type ServerAnswer,
} from "../support/staff-kitchens-wire";
import {
  NAMES,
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
  page,
  pass,
  pressWithFocus,
  settle,
  textOf,
  unmountWritesScreen,
  writes,
  type ScriptedAnswer,
  type WritesScreen,
} from "../support/staff-preset-writes-screen";
import { staffPresetIdOf } from "../support/staff-presets-wire";

const ID = staffPresetIdOf;
const WORDS = roMessages.staffPresets;
const PAGE = '[data-testid="staff-presets-page"]';
const HANDLE = '[data-testid="staff-preset-handle"]';
const LIBRARY_SIZE = 4;
const FIRST_ORDER = ["#1Alfa", "#2Beta", "#3Gamma", "#4Delta"];
const ORDER_CHANGED: ServerAnswer = {
  status: 409,
  body: { status: "order-changed" },
};

afterEach(unmountWritesScreen);

function handleOf(name: string): HTMLElement {
  return requireIn(cardNamed(name), HANDLE);
}

/** Mounts four cards, laid out in a column, and a server that stores each move it is asked for. */
async function mountStoringServer(): Promise<{
  readonly screen: WritesScreen;
  readonly stored: () => readonly string[];
}> {
  const screen = await mountWritesScreen("ro", libraryOf(LIBRARY_SIZE, {}));
  layOutCardsInAColumn();
  let order: readonly string[] = NAMES.map((_, index) => ID(index + 1));
  screen.writeResponder = (request) => {
    const { toPosition, expectedOrder } = JSON.parse(
      request.init.body as string,
    ) as { toPosition: number; expectedOrder: string[] };
    if (expectedOrder.join() !== order.join()) return ORDER_CHANGED;
    order = afterMove(order, idOfPath(request), toPosition);
    return { body: { order } };
  };
  return { screen, stored: () => order };
}

function idOfPath(request: RecordedRequest): string {
  return request.url.pathname.split("/").at(-2) ?? "";
}

/** `orderAfterMove` of the persistence package: the preset taken out and put at `toPosition`, from 1. */
function afterMove(
  order: readonly string[],
  presetId: string,
  toPosition: number,
): readonly string[] {
  const others = order.filter((id) => id !== presetId);
  return [
    ...others.slice(0, toPosition - 1),
    presetId,
    ...others.slice(toPosition - 1),
  ];
}

function hasDragMarks(): boolean {
  return cards().some((card) => card.hasAttribute("data-drag"));
}

function dragCardOver(name: string, toIndex: number): void {
  dragHandle(handleOf(name), {
    via: [insideCard(toIndex)],
    releaseY: insideCard(toIndex),
  });
}

const PLACES = Array.from({ length: LIBRARY_SIZE }, (_, index) => index);
const MOVES = PLACES.flatMap((from) =>
  PLACES.filter((to) => to !== from).map((to) => [from, to] as const),
);

describe("a drag and the buttons store the same order (A4c-1)", () => {
  async function pressUntilThere(
    from: number,
    to: number,
  ): Promise<{ stored: readonly string[]; shown: string[] }> {
    const { stored } = await mountStoringServer();
    const control = to > from ? "move-down" : "move-up";
    for (let step = 0; step < Math.abs(to - from); step += 1) {
      pressWithFocus(controlOf(NAMES[from] ?? "", control));
      await settle();
    }
    const result = { stored: stored(), shown: lines() };
    unmountWritesScreen();
    return result;
  }

  it.each(MOVES)(
    "dragging card %i onto card %i stores what pressing its button until it is there stores",
    async (from, to) => {
      const byButtons = await pressUntilThere(from, to);
      const { stored } = await mountStoringServer();

      dragCardOver(NAMES[from] ?? "", to);
      await settle();

      expect(stored()).toEqual(byButtons.stored);
      expect(lines()).toEqual(byButtons.shown);
      expect(writes()).toHaveLength(1);
      expect(bodyOfWrite()).toEqual({
        toPosition: to + 1,
        expectedOrder: [ID(1), ID(2), ID(3), ID(4)],
      });
    },
  );

  it("sends the very body a button sends for a step of one place", async () => {
    await mountStoringServer();
    pressWithFocus(controlOf("Beta", "move-down"));
    await settle();
    const [pressed] = writes();
    unmountWritesScreen();
    await mountStoringServer();

    dragCardOver("Beta", 2);
    await settle();

    expect(writes()[0]?.url.pathname).toBe(pressed?.url.pathname);
    expect(writes()[0]?.init.body).toBe(pressed?.init.body);
  });
});

describe("a drop that is no move", () => {
  it("sends nothing when a card is dropped on its own place", async () => {
    await mountStoringServer();

    dragCardOver("Beta", 1);
    await settle();

    expect(writes()).toEqual([]);
    expect(lines()).toEqual(FIRST_ORDER);
  });

  it("sends nothing when the pointer is released between two cards", async () => {
    await mountStoringServer();

    dragHandle(handleOf("Alfa"), { releaseY: inGapAfterCard(1) });
    await settle();

    expect(writes()).toEqual([]);
    expect(lines()).toEqual(FIRST_ORDER);
  });

  it("sends nothing, and moves nothing, when the pointer is cancelled mid-drag", async () => {
    await mountStoringServer();
    const handle = handleOf("Alfa");

    sendPointer(handle, { type: "pointerdown", y: insideCard(0) });
    sendPointer(handle, { type: "pointermove", y: insideCard(2) });
    sendPointer(handle, { type: "pointercancel", y: insideCard(2) });
    await settle();

    expect(writes()).toEqual([]);
    expect(lines()).toEqual(FIRST_ORDER);
    expect(hasDragMarks()).toBe(false);
  });

  it("ends the drag, and sends nothing, when the browser takes the pointer from the handle", async () => {
    await mountStoringServer();
    const handle = handleOf("Alfa");

    sendPointer(handle, { type: "pointerdown", y: insideCard(0) });
    sendPointer(handle, { type: "pointermove", y: insideCard(2) });
    sendPointer(handle, { type: "lostpointercapture", y: insideCard(2) });
    sendPointer(handle, { type: "pointerup", y: insideCard(2) });
    await settle();

    expect(hasDragMarks()).toBe(false);
    expect(writes()).toEqual([]);
  });

  it("sends nothing for a release that no press began", async () => {
    await mountStoringServer();

    sendPointer(handleOf("Alfa"), { type: "pointerup", y: insideCard(2) });
    await settle();

    expect(writes()).toEqual([]);
  });
});

describe("no drag starts while a write is out or held (P-8)", () => {
  it("starts none while a move is out, and sends no second write", async () => {
    const { screen } = await mountStoringServer();
    screen.writeResponder = undefined;
    screen.writeAnswer = "hold";
    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();

    sendPointer(handleOf("Gamma"), { type: "pointerdown", y: insideCard(2) });
    expect(hasDragMarks()).toBe(false);
    expect(handleOf("Gamma").hasPointerCapture(1)).toBe(false);
    sendPointer(handleOf("Gamma"), { type: "pointerup", y: insideCard(0) });
    await settle();

    expect(writes()).toHaveLength(1);
    expect(lines()).toEqual(["#1Beta", "#2Alfa", "#3Gamma", "#4Delta"]);
  });

  it("starts none while a hide is out", async () => {
    const { screen } = await mountStoringServer();
    screen.writeResponder = undefined;
    screen.writeAnswer = "hold";
    pressWithFocus(controlOf("Alfa", "toggle"));
    await settle();

    dragCardOver("Gamma", 0);
    await settle();

    expect(writes()).toHaveLength(1);
    expect(lines()).toEqual(FIRST_ORDER);
  });

  it("sends nothing for a drop that arrives after another write has begun", async () => {
    const { screen } = await mountStoringServer();
    sendPointer(handleOf("Gamma"), { type: "pointerdown", y: insideCard(2) });
    screen.writeResponder = undefined;
    screen.writeAnswer = "hold";
    pressWithFocus(controlOf("Alfa", "toggle"));
    await settle();

    sendPointer(handleOf("Gamma"), { type: "pointerup", y: insideCard(0) });
    await settle();

    expect(writes()).toHaveLength(1);
    expect(writes()[0]?.url.pathname).toBe(
      `/api/staff/presets/${ID(1)}/visibility`,
    );
    expect(lines()).toEqual(FIRST_ORDER);
  });

  it("takes a drag again once the held write has been answered", async () => {
    const { screen } = await mountStoringServer();
    screen.writeResponder = undefined;
    screen.writeAnswer = "hold";
    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();
    await answerHeld(heldRequest("POST"), {
      body: { order: [ID(2), ID(1), ID(3), ID(4)] },
    });

    dragCardOver("Delta", 0);
    await settle();

    expect(writes()).toHaveLength(2);
  });

  it("starts none for the whole wait of a limit, and one after it", async () => {
    const { screen } = await mountStoringServer();
    screen.writeResponder = undefined;
    screen.writeAnswer = RATE_LIMITED_ANSWER(30);
    pressWithFocus(controlOf("Alfa", "move-down"));
    await settle();
    screen.writeAnswer = { body: { order: [ID(4), ID(2), ID(3), ID(1)] } };

    await pass(29_000);
    sendPointer(handleOf("Delta"), { type: "pointerdown", y: insideCard(3) });
    expect(hasDragMarks()).toBe(false);
    sendPointer(handleOf("Delta"), { type: "pointerup", y: insideCard(0) });
    expect(writes()).toHaveLength(1);
    await pass(1_001);
    dragCardOver("Delta", 0);
    await settle();

    expect(writes()).toHaveLength(2);
  });
});

describe("the same answers, told the same way", () => {
  type Scenario = readonly [
    name: string,
    answer: ScriptedAnswer,
    list: ServerAnswer,
  ];

  const ANSWERS: readonly Scenario[] = [
    ["a changed order", ORDER_CHANGED, listInOrder([2, 1, 3, 4])],
    ["the outage", UNAVAILABLE_ANSWER, libraryOf(LIBRARY_SIZE)],
    ["a limit", RATE_LIMITED_ANSWER(30), libraryOf(LIBRARY_SIZE)],
    ["no answer", "offline", libraryOf(LIBRARY_SIZE)],
    ["a refused session", UNAUTHENTICATED_ANSWER, libraryOf(LIBRARY_SIZE)],
    ["a refused right", FORBIDDEN_ANSWER, libraryOf(LIBRARY_SIZE)],
  ];

  async function whatThePageShowsAfter(
    gesture: () => void,
    [, answer, list]: Scenario,
  ): Promise<unknown> {
    const screen = await mountWritesScreen("ro", libraryOf(LIBRARY_SIZE));
    layOutCardsInAColumn();
    screen.writeAnswer = answer;
    screen.listAnswer = list;
    gesture();
    await settle();
    const shown = {
      lines: lines(),
      announced: liveTexts(),
      listReads: listReads().length,
      expiry: getStaffSessionExpiry(),
      body: bodyOfWrite(),
    };
    unmountWritesScreen();
    return shown;
  }

  it.each(ANSWERS)(
    "a drop answered by %s leaves the page as the button's press does",
    async (...scenario) => {
      const byButton = await whatThePageShowsAfter(() => {
        pressWithFocus(controlOf("Alfa", "move-down"));
      }, scenario);

      const byDrag = await whatThePageShowsAfter(() => {
        dragCardOver("Alfa", 1);
      }, scenario);

      expect(byDrag).toEqual(byButton);
    },
  );

  it("says 'saving' and then 'saved', as a button does, and shows the card moving while the write is out", async () => {
    const { screen } = await mountStoringServer();
    screen.writeResponder = undefined;
    screen.writeAnswer = "hold";

    dragCardOver("Alfa", 1);
    await settle();

    expect(cardNamed("Alfa").getAttribute("data-moving")).toBe("true");
    expect(
      allIn(document.body, '[data-testid="staff-preset-busy"]'),
    ).toHaveLength(1);
    expect(liveTexts()).toContain(WORDS.moving);
    expect(textOf(PAGE)).toContain(WORDS.orderSaving);
    await answerHeld(heldRequest("POST"), {
      body: { order: [ID(2), ID(1), ID(3), ID(4)] },
    });
    expect(liveTexts()).toContain(WORDS.orderSaved);
  });
});

describe("what a person sees while dragging", () => {
  it("marks the card in hand and the card a release would drop on, and nothing after the release", async () => {
    await mountStoringServer();
    const handle = handleOf("Alfa");

    sendPointer(handle, { type: "pointerdown", y: insideCard(0) });
    sendPointer(handle, { type: "pointermove", y: insideCard(2) });

    expect(cards().map((card) => card.getAttribute("data-drag"))).toEqual([
      "dragged",
      null,
      "drop-target",
      null,
    ]);
    sendPointer(handle, { type: "pointerup", y: insideCard(2) });
    await settle();
    expect(hasDragMarks()).toBe(false);
  });

  it("gives the focus to the dragged card's own handle after the drop", async () => {
    await mountStoringServer();

    dragCardOver("Alfa", 2);
    await settle();

    expect(document.activeElement).toBe(handleOf("Alfa"));
  });

  it("keeps every handle out of the tab order, since a key does nothing on it", async () => {
    await mountStoringServer();

    const handles = allIn(page(), HANDLE);

    expect(handles).toHaveLength(LIBRARY_SIZE);
    expect(handles.map((handle) => handle.getAttribute("tabindex"))).toEqual(
      handles.map(() => "-1"),
    );
  });

  it("keeps the handle named for a screen reader, as before", async () => {
    await mountStoringServer();

    expect(handleOf("Beta").getAttribute("aria-label")).toBe(
      WORDS.dragNamed.replace("{name}", "Beta"),
    );
  });
});

describe("a finger on a phone (touch)", () => {
  it("drags a card with a touch pointer as it does with a mouse", async () => {
    const { stored } = await mountStoringServer();

    dragHandle(handleOf("Alfa"), {
      kind: "touch",
      via: [insideCard(1), insideCard(3)],
      releaseY: insideCard(3),
    });
    await settle();

    expect(writes()).toHaveLength(1);
    expect(stored()).toEqual([ID(2), ID(3), ID(4), ID(1)]);
    expect(lines()).toEqual(["#1Beta", "#2Gamma", "#3Delta", "#4Alfa"]);
  });

  it("holds the pointer on the handle, so a finger that leaves it keeps dragging", async () => {
    await mountStoringServer();
    const handle = handleOf("Alfa");

    sendPointer(handle, {
      type: "pointerdown",
      y: insideCard(0),
      kind: "touch",
    });

    expect(handle.hasPointerCapture(1)).toBe(true);
  });

  it("starts no drag for a second finger, whose pointer is not the primary one, and drops what the first finger holds", async () => {
    await mountStoringServer();
    const touch = { kind: "touch" } as const;

    sendPointer(handleOf("Alfa"), {
      type: "pointerdown",
      y: insideCard(0),
      ...touch,
    });
    sendPointer(handleOf("Beta"), {
      type: "pointerdown",
      y: insideCard(1),
      isPrimary: false,
      pointerId: 2,
      ...touch,
    });
    sendPointer(handleOf("Beta"), {
      type: "pointerup",
      y: insideCard(3),
      isPrimary: false,
      pointerId: 2,
      ...touch,
    });
    sendPointer(handleOf("Alfa"), {
      type: "pointerup",
      y: insideCard(2),
      ...touch,
    });
    await settle();

    expect(writes()).toHaveLength(1);
    expect(writes()[0]?.url.pathname).toBe(
      `/api/staff/presets/${ID(1)}/position`,
    );
    expect(bodyOfWrite()).toMatchObject({ toPosition: 3 });
  });

  it("ignores a release of another pointer than the one that pressed", async () => {
    await mountStoringServer();
    const handle = handleOf("Alfa");

    sendPointer(handle, {
      type: "pointerdown",
      y: insideCard(0),
      kind: "touch",
    });
    sendPointer(handle, {
      type: "pointerup",
      y: insideCard(2),
      kind: "touch",
      pointerId: 2,
    });
    await settle();

    expect(writes()).toEqual([]);
  });

  it("starts no drag for a press of a secondary mouse button", async () => {
    await mountStoringServer();
    const handle = handleOf("Alfa");

    sendPointer(handle, { type: "pointerdown", y: insideCard(0), button: 2 });
    sendPointer(handle, { type: "pointerup", y: insideCard(2) });
    await settle();

    expect(writes()).toEqual([]);
    expect(handle.hasPointerCapture(1)).toBe(false);
  });
});
