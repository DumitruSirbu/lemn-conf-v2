// @vitest-environment happy-dom
//
// "Editează în 3D" on the staff preset cards (M13 W5h, P-11, A5h-1, A5h-3, A5h-4): one press asks the server for one working
// copy, inside the browser-wide create-design lock; a `200` with a design id is the only answer that leaves the page, by a
// full navigation to that id's editor; anything else tells the person and stays. The server is a stand-in for `fetch`, the
// lock a stand-in for `navigator.locks`; the words are the catalogue's own.
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { getStaffSessionExpiry } from "@/staff/staff-session-expiry";

import roMessages from "../../src/messages/ro.json";
import { allIn, type TestLocale } from "../support/render-with-intl";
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
  answerHeld,
  cardNamed,
  controlOf,
  heldRequest,
  leavePage,
  reloads,
  libraryOf,
  lines,
  listInOrder,
  listReads,
  liveTexts,
  mountWritesScreen,
  navigations,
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

const ID = staffPresetIdOf;
const MINTED_DESIGN_ID = ID(9);
const MINTED: ServerAnswer = { body: { id: MINTED_DESIGN_ID } };
const CREATE_DESIGN_LOCK_NAME = "lemnaria:create-design";

/** A `navigator.locks` that grants in order, and says whether its holder is running now. */
class FakeLocks {
  isHeld = false;
  readonly requestedNames: string[] = [];
  private tail: Promise<unknown> = Promise.resolve();

  request<T>(
    name: string,
    _options: unknown,
    callback: () => Promise<T>,
  ): Promise<T> {
    this.requestedNames.push(name);
    const granted = this.tail.then(async () => {
      this.isHeld = true;
      try {
        return await callback();
      } finally {
        this.isHeld = false;
      }
    });
    this.tail = granted.catch(() => undefined);
    return granted;
  }

  /** Another tab takes the lock and keeps it until `release` is called. */
  holdAsPeerTab(): () => void {
    let release = (): void => undefined;
    const keeps = new Promise<void>((resolve) => {
      release = resolve;
    });
    void this.request(CREATE_DESIGN_LOCK_NAME, undefined, () => keeps);
    return release;
  }
}

let locks: FakeLocks;

function installLocks(): FakeLocks {
  locks = new FakeLocks();
  Object.defineProperty(navigator, "locks", {
    value: locks,
    configurable: true,
  });
  return locks;
}

afterEach(() => {
  Object.defineProperty(navigator, "locks", {
    value: undefined,
    configurable: true,
  });
  unmountWritesScreen();
});

function press(name: string): void {
  pressWithFocus(controlOf(name, "edit"));
}

function isOff(name: string): boolean {
  const button = controlOf(name, "edit") as HTMLButtonElement;
  expect(button.disabled).toBe(false);
  return button.getAttribute("aria-disabled") === "true";
}

function busyLinesOf(name: string): string[] {
  return allIn(cardNamed(name), '[data-testid="staff-preset-busy"]').map(
    (line) => line.textContent.trim(),
  );
}

/** What the lock held at the moment each request reached `fetch`. */
function recordLockAtEachSend(
  screen: Awaited<ReturnType<typeof mountWritesScreen>>,
  answer: ScriptedAnswer,
): boolean[] {
  const lockWasHeld: boolean[] = [];
  screen.writeResponder = () => {
    lockWasHeld.push(locks.isHeld);
    return answer;
  };
  return lockWasHeld;
}

describe.each<TestLocale>(["ro", "ru"])("one press in %s", (locale) => {
  it("sends one body-less request inside the create-design lock, then goes to the copy's editor by a full navigation", async () => {
    installLocks();
    const screen = await mountWritesScreen(locale);
    const lockWasHeld = recordLockAtEachSend(screen, MINTED);

    press("Beta");
    await settle();

    expect(writes()).toHaveLength(1);
    expect(writes()[0]?.url.pathname).toBe(
      `/api/staff/presets/${ID(2)}/working-copy`,
    );
    expect(writes()[0]?.init.body).toBeUndefined();
    expect(lockWasHeld).toEqual([true]);
    expect(locks.requestedNames).toEqual([CREATE_DESIGN_LOCK_NAME]);
    expect(navigations).toEqual([`/${locale}/d/${MINTED_DESIGN_ID}`]);
  });
});

describe("the address navigated to", () => {
  it("is built from the id the server answered and nothing else it said", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = {
      body: {
        id: MINTED_DESIGN_ID,
        presetId: ID(2),
        redirect: "https://elsewhere.example/d/x",
        path: "/ro/staff",
      },
    };

    press("Beta");
    await settle();

    expect(navigations).toEqual([`/ro/d/${MINTED_DESIGN_ID}`]);
  });
});

describe("while the copy is being made", () => {
  it("marks that card's button aria-disabled with focus kept on it, sends nothing for a second press or for a press on another card, and stays off once it leaves", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = "hold";

    press("Beta");
    await settle();
    expect(isOff("Beta")).toBe(true);
    expect(document.activeElement).toBe(controlOf("Beta", "edit"));
    expect(isOff("Alfa")).toBe(false);
    press("Beta");
    press("Alfa");
    await settle();
    expect(writes()).toHaveLength(1);

    await answerHeld(heldRequest("POST"), MINTED);

    expect(writes()).toHaveLength(1);
    expect(navigations).toHaveLength(1);
    expect(isOff("Beta")).toBe(true);
    press("Alfa");
    await settle();
    expect(writes()).toHaveLength(1);
  });

  it("says on that card alone that the copy is being made, and takes the line away when it did not open", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = "hold";

    press("Beta");
    await settle();

    expect(busyLinesOf("Beta")).toEqual([roMessages.accountKitchens.copying]);
    expect(busyLinesOf("Alfa")).toEqual([]);
    await answerHeld(heldRequest("POST"), UNAVAILABLE_ANSWER);
    expect(busyLinesOf("Beta")).toEqual([]);
  });

  it("sends nothing while another tab holds the lock, then sends once, when it lets go", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = MINTED;
    const releasePeer = locks.holdAsPeerTab();

    press("Alfa");
    await settle();
    expect(writes()).toHaveLength(0);
    expect(isOff("Alfa")).toBe(true);
    press("Alfa");
    await settle();
    expect(writes()).toHaveLength(0);
    releasePeer();
    await settle();

    expect(writes()).toHaveLength(1);
    expect(navigations).toEqual([`/ro/d/${MINTED_DESIGN_ID}`]);
  });
});

describe("an answer that is not a design", () => {
  const NOT_A_DESIGN: [string, ScriptedAnswer][] = [
    ["404", { status: 404, body: { status: "not-found" } }],
    ["401", UNAUTHENTICATED_ANSWER],
    ["403", FORBIDDEN_ANSWER],
    ["429", RATE_LIMITED_ANSWER(30)],
    ["503", UNAVAILABLE_ANSWER],
    ["no answer", "offline"],
    ["a 200 with no body", { status: 200 }],
    ["a 200 that names no id", { body: { status: "bound" } }],
    ["a 200 whose id is not a design id", { body: { id: "../staff" } }],
    ["a 200 whose id is not text", { body: { id: 7 } }],
    ["a 201", { status: 201, body: { id: MINTED_DESIGN_ID } }],
  ];

  it.each(NOT_A_DESIGN)(
    "does not leave the page, and turns the button back on: %s",
    async (_name, answer) => {
      installLocks();
      const screen = await mountWritesScreen("ro");
      screen.writeAnswer = answer;
      screen.listAnswer = libraryOf(3);

      press("Beta");
      await settle();

      expect(writes()).toHaveLength(1);
      expect(navigations).toEqual([]);
      expect(isOff("Beta")).toBe(false);
      // The staff session sheet takes focus by design, so a refused session is the one answer that moves it.
      if (answer !== UNAUTHENTICATED_ANSWER) {
        expect(document.activeElement).toBe(controlOf("Beta", "edit"));
      }
    },
  );
});

describe("what the page says of an answer that is not a design", () => {
  const words = roMessages.staffPresets;
  const kit = roMessages.accountForm;

  it.each<[string, ScriptedAnswer]>([
    ["the outage", UNAVAILABLE_ANSWER],
    ["a limit (P-7: the same line as the outage)", RATE_LIMITED_ANSWER(30)],
    ["no answer", "offline"],
  ])(
    "tells the service is not available, and that nothing changed: %s",
    async (_name, answer) => {
      installLocks();
      const screen = await mountWritesScreen("ro");
      screen.writeAnswer = answer;

      press("Beta");
      await settle();

      expect(textOf(NOTICE_REGION)).toBe(
        `${kit.unavailableTitle}${kit.unavailableBody}`,
      );
      expect(lines()).toEqual(["#1Alfa", "#2Beta", "#3Gamma"]);
    },
  );

  it("holds every press for the whole wait of a limit, and takes one again after", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = RATE_LIMITED_ANSWER(30);

    press("Beta");
    await settle();
    screen.writeAnswer = MINTED;
    press("Alfa");
    await pass(29_000);
    press("Alfa");
    expect(writes()).toHaveLength(1);
    await pass(1_001);
    press("Alfa");
    await settle();

    expect(writes()).toHaveLength(2);
    expect(navigations).toEqual([`/ro/d/${MINTED_DESIGN_ID}`]);
  });

  it("raises the staff session sheet for a refused session, with no line of its own", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = UNAUTHENTICATED_ANSWER;

    press("Beta");
    await settle();

    expect(getStaffSessionExpiry()).toEqual({ keepsTypedText: false });
    expect(liveTexts()).toEqual([]);
    expect(navigations).toEqual([]);
  });

  it("reads the list again for a preset that is gone, and tells that it is gone", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = { status: 404, body: { status: "not-found" } };
    screen.listAnswer = listInOrder([1, 3]);

    press("Beta");
    await settle();

    expect(listReads()).toHaveLength(2);
    expect(page().querySelector(SKELETON)).toBeNull();
    expect(lines()).toEqual(["#1Alfa", "#2Gamma"]);
    expect(textOf(NOTICE_REGION)).toBe(words.visibilityGone);
    expect(navigations).toEqual([]);
  });

  it("holds the turn through the list read again for a preset that is gone", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = { status: 404, body: { status: "not-found" } };
    screen.listAnswer = "hold";

    press("Beta");
    await settle();
    press("Alfa");
    await settle();

    expect(writes()).toHaveLength(1);
  });

  it("clears the last line when a new press starts", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = UNAVAILABLE_ANSWER;
    press("Beta");
    await settle();
    expect(textOf(NOTICE_REGION)).not.toBe("");
    screen.writeAnswer = "hold";

    press("Beta");
    await settle();

    expect(textOf(NOTICE_REGION)).toBe("");
  });
});

describe("when the page is left while a press is out", () => {
  it("abandons a press still waiting for the lock: nothing is sent when the lock comes", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = MINTED;
    const releasePeer = locks.holdAsPeerTab();
    press("Beta");
    await settle();

    leavePage();
    releasePeer();
    await settle();

    expect(writes()).toHaveLength(0);
    expect(navigations).toEqual([]);
  });

  it("does not navigate for a design that was answered after the page went, and leaves the copy as it is", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = "hold";
    press("Beta");
    await settle();
    const held = heldRequest("POST");

    leavePage();
    await answerHeld(held, MINTED);

    expect(writes()).toHaveLength(1);
    expect(navigations).toEqual([]);
  });
});

describe("a page restored from the back-forward cache after the editor was opened", () => {
  function restoreFromCache(isPersisted: boolean): void {
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event("pageshow"), { persisted: isPersisted }),
      );
    });
  }

  it("is loaded again, so the screen is never seen holding a turn that no answer will release", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = MINTED;
    press("Beta");
    await settle();
    expect(navigations).toHaveLength(1);

    restoreFromCache(false);
    expect(reloads).toHaveLength(0);
    restoreFromCache(true);

    expect(reloads).toHaveLength(1);
  });
});

describe("an answer that arrives after the page has gone", () => {
  it("is not told at all: a refused session raises no sheet", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = "hold";
    press("Beta");
    await settle();
    const held = heldRequest("POST");

    leavePage();
    await answerHeld(held, UNAUTHENTICATED_ANSWER);

    expect(getStaffSessionExpiry()).toBeUndefined();
  });
});

describe("where the lock is absent", () => {
  it("still sends one request and opens the editor", async () => {
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = MINTED;

    press("Beta");
    await settle();

    expect(writes()).toHaveLength(1);
    expect(navigations).toEqual([`/ro/d/${MINTED_DESIGN_ID}`]);
  });
});
