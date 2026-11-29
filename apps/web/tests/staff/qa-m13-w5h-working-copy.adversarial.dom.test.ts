// @vitest-environment happy-dom
//
// Adversarial QA of "Editează în 3D" on the staff preset cards (M13 W5h: A5h-1 to A5h-4, P-11, ADR 0114 H6), written
// against the plan rather than the implementation. What it adds to the implementer's `staff-preset-working-copy.dom.test.ts`:
// two presses in ONE tick (before React has drawn anything), a copy and a hide or move sharing one turn in both
// directions, a lock that gives up waiting (a peer holding it past the timeout), a press that leaves the page before the
// lock is granted, an answer that arrives after the page has gone, answers whose body is no design (swept), what is told
// when a gone preset's list cannot be read again, and the sources: nothing sends the copy outside the lock or by the client
// router. The stand-in for `navigator.locks` here honours the abort signal, as the real one does.
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

import { fc } from "@fast-check/vitest";
import { act, createElement, StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { flushPromises, renderHook } from "../support/render-hook";
import { allIn, type TestLocale } from "../support/render-with-intl";
import {
  FORBIDDEN_ANSWER,
  UNAUTHENTICATED_ANSWER,
  UNAVAILABLE_ANSWER,
  RATE_LIMITED_ANSWER,
  type ServerAnswer,
} from "../support/staff-kitchens-wire";
import {
  NOTICE_REGION,
  answerHeld,
  cardNamed,
  controlOf,
  heldRequest,
  leavePage,
  listReads,
  mountWritesScreen,
  navigations,
  pass,
  pressWithFocus,
  settle,
  textOf,
  unmountWritesScreen,
  writes,
  type CardControl,
} from "../support/staff-preset-writes-screen";
import { sendPresetWorkingCopy } from "@/staff/staff-preset-write";
import { usePresetWorkingCopy } from "@/staff/use-preset-working-copy";
import type { StaffPresetsReading } from "@/staff/use-staff-presets";
import { useOneWriteAtATime } from "@/staff/use-one-write-at-a-time";
import { staffPresetIdOf } from "../support/staff-presets-wire";

const ID = staffPresetIdOf;
const MINTED_DESIGN_ID = ID(9);
const MINTED: ServerAnswer = { body: { id: MINTED_DESIGN_ID } };
const CREATE_DESIGN_LOCK_NAME = "lemnaria:create-design";
const LOCK_ACQUIRE_TIMEOUT_MS = 10_000;
const SWEEP_RUNS = 12;
const DESIGN_ID_ALPHABET = Array.from(
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-",
);
const DESIGN_ID_SHAPE = /^[A-Za-z0-9_-]{21}$/;
const SRC_ROOT = resolve(__dirname, "../../src");
const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const LOCALES = ["ro", "ru"] as const;

function unavailableLineOf(locale: TestLocale): string {
  const words = CATALOGUES[locale].accountForm;
  return `${words.unavailableTitle}${words.unavailableBody}`;
}

/** A `navigator.locks` that grants in order and, like the real one, gives up a request whose signal aborts while it waits. */
class AbortAwareLocks {
  isHeld = false;
  readonly requestedNames: string[] = [];
  private tail: Promise<unknown> = Promise.resolve();

  request<T>(
    name: string,
    options: { readonly signal: AbortSignal },
    callback: () => Promise<T>,
  ): Promise<T> {
    this.requestedNames.push(name);
    return new Promise<T>((resolveRequest, rejectRequest) => {
      let hasGivenUp = false;
      options.signal.addEventListener("abort", () => {
        hasGivenUp = true;
        rejectRequest(new DOMException("aborted", "AbortError"));
      });
      const granted = this.tail.then(async () => {
        if (hasGivenUp) return;
        this.isHeld = true;
        try {
          resolveRequest(await callback());
        } catch (error) {
          rejectRequest(
            error instanceof Error ? error : new Error(String(error)),
          );
        } finally {
          this.isHeld = false;
        }
      });
      this.tail = granted.catch(() => undefined);
    });
  }

  /** Another tab takes the lock and keeps it until the returned function is called. */
  holdAsPeerTab(): () => void {
    let release = (): void => undefined;
    const keeps = new Promise<void>((resolveKeeps) => {
      release = resolveKeeps;
    });
    void this.request(
      CREATE_DESIGN_LOCK_NAME,
      { signal: new AbortController().signal },
      () => keeps,
    );
    return release;
  }
}

let locks: AbortAwareLocks;

function installLocks(): AbortAwareLocks {
  locks = new AbortAwareLocks();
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

function clickEvent(): MouseEvent {
  return new MouseEvent("click", { bubbles: true, cancelable: true });
}

function press(name: string, control: CardControl = "edit"): void {
  pressWithFocus(controlOf(name, control));
}

function isMarkedOff(name: string): boolean {
  const button = controlOf(name, "edit") as HTMLButtonElement;
  expect(button.disabled).toBe(false);
  return button.getAttribute("aria-disabled") === "true";
}

function addressOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.pathname : input.url;
}

function copyRequests() {
  return writes().filter((request) =>
    request.url.pathname.endsWith("/working-copy"),
  );
}

/** Makes the next working-copy answer a response of this very text, as a proxy or a broken server could send it. */
function answerCopyWithRawResponse(make: () => Response): void {
  const answerOthers = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      if (addressOf(input).endsWith("/working-copy")) {
        const sent = answerOthers(input, init);
        return sent.then(() => make());
      }
      return answerOthers(input, init);
    },
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// A5h-1: one press makes one copy, however it arrives.

describe("one press is one copy, at the speed of a hand (A5h-1)", () => {
  it("sends one request for two clicks inside one tick, before anything has been drawn", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = "hold";
    const button = controlOf("Beta", "edit");

    act(() => {
      button.focus();
      button.dispatchEvent(clickEvent());
      button.dispatchEvent(clickEvent());
    });
    await settle();

    expect(copyRequests()).toHaveLength(1);
  });

  it("sends one request for an Enter and the click it makes, and for a click that follows at once", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = "hold";
    const button = controlOf("Beta", "edit");

    act(() => {
      button.focus();
      button.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
      button.dispatchEvent(clickEvent());
      button.dispatchEvent(clickEvent());
    });
    await settle();

    expect(copyRequests()).toHaveLength(1);
  });

  it("sends one request for presses on two cards inside one tick", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = "hold";

    act(() => {
      controlOf("Alfa", "edit").dispatchEvent(clickEvent());
      controlOf("Beta", "edit").dispatchEvent(clickEvent());
      controlOf("Gamma", "edit").dispatchEvent(clickEvent());
    });
    await settle();

    expect(copyRequests()).toHaveLength(1);
    expect(isMarkedOff("Alfa")).toBe(true);
    expect(isMarkedOff("Beta")).toBe(false);
    expect(isMarkedOff("Gamma")).toBe(false);
  });

  it("sends one request for two clicks inside one tick where the browser has no lock to queue the second behind the first", async () => {
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = "hold";
    const button = controlOf("Beta", "edit");

    act(() => {
      button.focus();
      button.dispatchEvent(clickEvent());
      button.dispatchEvent(clickEvent());
    });
    await settle();

    expect(copyRequests()).toHaveLength(1);
  });

  it("keeps the label of the button while it is marked off, so a screen reader hears the same control", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = "hold";
    const before = controlOf("Beta", "edit").getAttribute("aria-label");

    press("Beta");
    await settle();

    expect(controlOf("Beta", "edit").getAttribute("aria-label")).toBe(before);
    expect(controlOf("Beta", "edit").getAttribute("aria-label")).not.toBe("");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The copy shares the screen's one write at a time with hide, show and move.

describe("a copy and the screen's other writes share one turn (A5h-1, P-7)", () => {
  it.each<CardControl>(["toggle", "move-down", "move-up"])(
    "sends no copy while a %s is out",
    async (control) => {
      installLocks();
      const screen = await mountWritesScreen("ro");
      screen.writeAnswer = "hold";

      press("Beta", control);
      await settle();
      expect(writes()).toHaveLength(1);
      press("Alfa", "edit");
      await settle();

      expect(copyRequests()).toHaveLength(0);
      expect(writes()).toHaveLength(1);
      expect(isMarkedOff("Alfa")).toBe(false);
    },
  );

  it.each<CardControl>(["toggle", "move-down", "move-up"])(
    "sends no %s while a copy is out",
    async (control) => {
      installLocks();
      const screen = await mountWritesScreen("ro");
      screen.writeAnswer = "hold";

      press("Beta", "edit");
      await settle();
      press("Gamma", control);
      await settle();

      expect(writes()).toHaveLength(1);
      expect(copyRequests()).toHaveLength(1);
    },
  );

  it("takes a hide again once a copy that did not open has been answered", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = "hold";
    press("Beta", "edit");
    await settle();

    await answerHeld(heldRequest("POST"), UNAVAILABLE_ANSWER);
    screen.writeAnswer = "hold";
    press("Gamma", "toggle");
    await settle();

    expect(writes()).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A5h-4: the lock, from the first press to the last byte of the answer.

describe("the browser-wide create-design lock (A5h-4, ADR 0114 H6)", () => {
  it("keeps a peer tab's mint waiting until the answer to the copy has been read", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = "hold";
    let hasPeerRun = false;

    press("Beta");
    await settle();
    void locks.request(
      CREATE_DESIGN_LOCK_NAME,
      { signal: new AbortController().signal },
      () => {
        hasPeerRun = true;
        return Promise.resolve();
      },
    );
    await settle();
    expect(hasPeerRun).toBe(false);
    await answerHeld(heldRequest("POST"), MINTED);

    expect(hasPeerRun).toBe(true);
  });

  it("proceeds once, unlocked, when a peer keeps the lock past the wait, and sends nothing more when the peer lets go", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = MINTED;
    const lockWasHeldAtSend: boolean[] = [];
    screen.writeResponder = () => {
      lockWasHeldAtSend.push(locks.isHeld);
      return MINTED;
    };
    const releasePeer = locks.holdAsPeerTab();

    press("Beta");
    await pass(LOCK_ACQUIRE_TIMEOUT_MS - 1);
    expect(copyRequests()).toHaveLength(0);
    await pass(2);

    expect(copyRequests()).toHaveLength(1);
    expect(lockWasHeldAtSend).toHaveLength(1);
    expect(navigations).toEqual([`/ro/d/${MINTED_DESIGN_ID}`]);
    releasePeer();
    await pass(LOCK_ACQUIRE_TIMEOUT_MS);
    expect(copyRequests()).toHaveLength(1);
    expect(navigations).toHaveLength(1);
  });

  it("leaves no timer running behind an answer", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = UNAVAILABLE_ANSWER;
    const timersBefore = vi.getTimerCount();

    press("Beta");
    await settle();

    expect(vi.getTimerCount()).toBe(timersBefore);
  });

  it("sends the copy from inside the lock for any answer, a failure too", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    const lockWasHeld: boolean[] = [];
    screen.writeResponder = () => {
      lockWasHeld.push(locks.isHeld);
      return UNAVAILABLE_ANSWER;
    };

    press("Beta");
    await settle();
    press("Beta");
    await settle();

    expect(lockWasHeld).toEqual([true, true]);
  });
});

describe("the sources: where the copy may be sent from", () => {
  function sourceFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
    });
  }

  function textOfSource(relativePath: string): string {
    return readFileSync(resolve(SRC_ROOT, relativePath), "utf8");
  }

  it("has one caller of the copy's request, and it is the one that runs under the create-design lock", () => {
    const callers = sourceFiles(SRC_ROOT)
      .filter((path) =>
        readFileSync(path, "utf8").includes("sendPresetWorkingCopy"),
      )
      .map((path) => path.slice(SRC_ROOT.length + 1))
      .sort();

    expect(callers).toEqual([
      "staff/staff-preset-write.ts",
      "staff/use-preset-working-copy.ts",
    ]);
    expect(textOfSource("staff/use-preset-working-copy.ts")).toMatch(
      /withCreateDesignLock\(\s*\(\)\s*=>\s*sendPresetWorkingCopy\(/,
    );
  });

  it("builds the working-copy address only where the write is defined", () => {
    const builders = sourceFiles(SRC_ROOT)
      .filter(
        (path) => !path.includes("/app/api/") && !path.includes("/lib/server/"),
      )
      .filter((path) =>
        /\$\{[^}]*\}\/working-copy`/.test(readFileSync(path, "utf8")),
      )
      .map((path) => path.slice(SRC_ROOT.length + 1));

    expect(builders).toEqual(["staff/staff-preset-write.ts"]);
  });

  it("leaves the page by a full navigation, never by the client router (the copy's cookies are read by the editor's first server render)", () => {
    const hook = textOfSource("staff/use-preset-working-copy.ts");

    expect(hook).toContain("window.location.assign(");
    expect(hook).not.toMatch(
      /next\/navigation|@\/i18n\/navigation|useRouter|router\./,
    );
  });

  it("draws the pending button as off, as the edge move controls are, since it is aria-disabled and not disabled", () => {
    const stylesheet = textOfSource("staff/staff-presets.module.css");

    // Any rule that reaches the primary button's `aria-disabled` state passes: its own selector, a group, or a bare one.
    const rulesOfOffState =
      /(^|[\s,}])(\.primary|:is\([^)]*\.primary[^)]*\))?\[aria-disabled="true"\]/m;
    expect(stylesheet).toMatch(rulesOfOffState);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A5h-2: a phone gets the same address, and the editor page chooses its layout.

describe.each(LOCALES)("on a phone in %s (A5h-2)", (locale) => {
  it("goes to the same editor address a desktop does, by a full navigation: the width decides nothing here", async () => {
    installLocks();
    const desktopWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", {
      value: 390,
      configurable: true,
    });
    try {
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = MINTED;

      press("Beta");
      await settle();

      expect(navigations).toEqual([`/${locale}/d/${MINTED_DESIGN_ID}`]);
    } finally {
      Object.defineProperty(window, "innerWidth", {
        value: desktopWidth,
        configurable: true,
      });
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A5h-3, P-7: what is told, and what stays usable.

describe.each(LOCALES)("an answer that is not a design, in %s", (locale) => {
  it.each<[string, ServerAnswer]>([
    ["429", RATE_LIMITED_ANSWER(5)],
    ["503", UNAVAILABLE_ANSWER],
  ])(
    "tells the one failure line for a %s and does not leave",
    async (_name, answer) => {
      installLocks();
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = answer;

      press("Beta");
      await settle();

      expect(textOf(NOTICE_REGION)).toBe(unavailableLineOf(locale));
      expect(navigations).toEqual([]);
      expect(isMarkedOff("Beta")).toBe(false);
      expect(
        allIn(cardNamed("Beta"), '[data-testid="staff-preset-busy"]'),
      ).toHaveLength(0);
    },
  );

  it("says on the card that the copy is being made, in the words of the account area's own copy, in this language", async () => {
    installLocks();
    const screen = await mountWritesScreen(locale);
    screen.writeAnswer = "hold";

    press("Beta");
    await settle();

    const lines = allIn(
      cardNamed("Beta"),
      '[data-testid="staff-preset-busy"]',
    ).map((line) => line.textContent.trim());
    expect(lines).toEqual([CATALOGUES[locale].accountKitchens.copying]);
  });
});

describe("a 503 leaves the button usable: each new press is one new request", () => {
  it("sends a second copy for a second press after a 503, and opens the editor once the third succeeds", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = UNAVAILABLE_ANSWER;

    press("Beta");
    await settle();
    press("Beta");
    await settle();
    expect(copyRequests()).toHaveLength(2);
    screen.writeAnswer = MINTED;
    press("Beta");
    await settle();

    expect(copyRequests()).toHaveLength(3);
    expect(navigations).toEqual([`/ro/d/${MINTED_DESIGN_ID}`]);
  });

  it("takes the next press after a 429 only once its wait has run out, and the line is the one of a 503", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = RATE_LIMITED_ANSWER(5);

    press("Beta");
    await settle();
    expect(textOf(NOTICE_REGION)).toBe(unavailableLineOf("ro"));
    press("Beta");
    await pass(4_000);
    press("Beta");
    expect(copyRequests()).toHaveLength(1);
    await pass(1_001);
    press("Beta");
    await settle();

    expect(copyRequests()).toHaveLength(2);
  });
});

describe("a 401 hands to the session sheet", () => {
  it("raises no line of its own, opens nothing, and leaves the button usable for after the sign-in", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = UNAUTHENTICATED_ANSWER;

    press("Beta");
    await settle();
    screen.writeAnswer = MINTED;
    press("Beta");
    await settle();

    expect(copyRequests()).toHaveLength(2);
    expect(navigations).toEqual([`/ro/d/${MINTED_DESIGN_ID}`]);
  });
});

describe("a 403: an account without the right", () => {
  it("tells the failure and reads the list again; nothing opens and the button is usable", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = FORBIDDEN_ANSWER;

    press("Beta");
    await settle();

    expect(listReads()).toHaveLength(2);
    expect(navigations).toEqual([]);
    expect(isMarkedOff("Beta")).toBe(false);
  });
});

describe("a preset that is gone (404)", () => {
  const PRESET_GONE: ServerAnswer = {
    status: 404,
    body: { status: "not-found" },
  };

  it.each(["ro", "ru"] as const)(
    "tells the failure of the copy, not that the list was reloaded, when the list cannot be read again, in %s",
    async (locale) => {
      installLocks();
      const screen = await mountWritesScreen(locale);
      screen.writeAnswer = PRESET_GONE;
      screen.listAnswer = UNAVAILABLE_ANSWER;

      press("Beta");
      await settle();

      const words = CATALOGUES[locale].staffPresets;
      expect(textOf(NOTICE_REGION)).toBe(unavailableLineOf(locale));
      expect(textOf(NOTICE_REGION)).not.toContain(words.visibilityFailedTitle);
      expect(textOf(NOTICE_REGION)).not.toContain(words.visibilityGone);
      expect(navigations).toEqual([]);
    },
  );

  it("takes a press again once the list has been read again", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = PRESET_GONE;
    screen.listAnswer = UNAVAILABLE_ANSWER;
    press("Beta");
    await settle();

    screen.writeAnswer = MINTED;
    press("Alfa");
    await settle();

    expect(copyRequests()).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// An answer that says 200 and is not a design, swept.

describe("a 200 whose body is no design", () => {
  const RAW_BODIES: [string, string][] = [
    ["an HTML page from a proxy", "<html><body>Bad gateway</body></html>"],
    ["empty text", ""],
    ["null", "null"],
    ["an array", "[]"],
    ["an array holding the design", `[{"id":"${MINTED_DESIGN_ID}"}]`],
    ["a bare string that is a design id", `"${MINTED_DESIGN_ID}"`],
    ["a number", "7"],
    ["an id that is a list", `{"id":["${MINTED_DESIGN_ID}"]}`],
    ["an id that is an object", `{"id":{"id":"${MINTED_DESIGN_ID}"}}`],
    ["an id that is null", '{"id":null}'],
    ["an id one character short", `{"id":"${MINTED_DESIGN_ID.slice(1)}"}`],
    ["an id one character long", `{"id":"${MINTED_DESIGN_ID}x"}`],
    ["an id with a line break at the end", `{"id":"${MINTED_DESIGN_ID}\\n"}`],
    ["an id with a space in it", `{"id":"${MINTED_DESIGN_ID.slice(1)} "}`],
    ["an id that climbs out of the path", '{"id":"..%2f..%2fstaff%2fpresets"}'],
    [
      "an id given only by the prototype",
      `{"__proto__":{"id":"${MINTED_DESIGN_ID}"}}`,
    ],
    ["a design id under another key", `{"designId":"${MINTED_DESIGN_ID}"}`],
  ];

  it.each(RAW_BODIES)(
    "does not leave, tells the failure and turns the button back on: %s",
    async (_name, text) => {
      installLocks();
      const screen = await mountWritesScreen("ro");
      screen.writeAnswer = MINTED;
      answerCopyWithRawResponse(
        () =>
          new Response(text, {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
      );

      press("Beta");
      await settle();

      expect(copyRequests()).toHaveLength(1);
      expect(navigations).toEqual([]);
      expect(isMarkedOff("Beta")).toBe(false);
      expect(textOf(NOTICE_REGION)).toBe(unavailableLineOf("ro"));
      press("Beta");
      await settle();
      expect(copyRequests()).toHaveLength(2);
    },
  );

  it("does not leave for a 204, an answer with no content", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = { status: 204 };

    press("Beta");
    await settle();

    expect(navigations).toEqual([]);
    expect(isMarkedOff("Beta")).toBe(false);
  });

  it("goes to exactly /{locale}/d/{id} for any id of the shape a design has, and nowhere for any other (swept)", async () => {
    const designIds = fc
      .array(fc.constantFrom(...DESIGN_ID_ALPHABET), {
        minLength: 21,
        maxLength: 21,
      })
      .map((characters) => characters.join(""));
    const otherIds = fc
      .string({ maxLength: 40 })
      .filter((text) => !DESIGN_ID_SHAPE.test(text));

    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          designIds.map((id) => ({ id, isDesign: true })),
          otherIds.map((id) => ({ id, isDesign: false })),
        ),
        fc.constantFrom<TestLocale>("ro", "ru"),
        async ({ id, isDesign }, locale) => {
          installLocks();
          const screen = await mountWritesScreen(locale);
          try {
            screen.writeAnswer = { body: { id } };

            press("Beta");
            await settle();

            expect(navigations).toEqual(isDesign ? [`/${locale}/d/${id}`] : []);
          } finally {
            unmountWritesScreen();
          }
        },
      ),
      { numRuns: SWEEP_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The page goes while the copy is out.

describe("an answer that arrives after the page has gone", () => {
  it.each<[string, ServerAnswer]>([
    ["a failure", UNAVAILABLE_ANSWER],
    ["a limit", RATE_LIMITED_ANSWER(5)],
    ["a refused session", UNAUTHENTICATED_ANSWER],
    ["a refused right", FORBIDDEN_ANSWER],
    ["a gone preset", { status: 404, body: { status: "not-found" } }],
    ["a design", MINTED],
  ])(
    "raises no error and starts no list read for %s",
    async (_name, answer) => {
      installLocks();
      const screen = await mountWritesScreen("ro");
      screen.writeAnswer = "hold";
      press("Beta");
      await settle();
      const held = heldRequest("POST");
      const readsBefore = listReads().length;

      leavePage();
      await act(async () => {
        held.answer(answer);
        await Promise.resolve();
      });
      await pass(LOCK_ACQUIRE_TIMEOUT_MS * 2);

      expect(listReads()).toHaveLength(readsBefore);
      expect(navigations).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  // Coordinator ruling 2 (M13 plan, "W5h QA rulings"): leaving the page abandons the press. A press still waiting for the
  // lock sends nothing, and a design answered after the page went does not navigate: the copy stays an orphan (R-10).
  it("sends nothing and navigates nowhere for a press whose page went while it waited for a peer's lock", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = MINTED;
    const releasePeer = locks.holdAsPeerTab();
    press("Beta");
    await settle();

    leavePage();
    releasePeer();
    await settle();
    await pass(LOCK_ACQUIRE_TIMEOUT_MS * 2);

    expect(copyRequests()).toHaveLength(0);
    expect(navigations).toEqual([]);
  });

  it("sends nothing and navigates nowhere for a press whose page went while the wait for the lock ran out", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = MINTED;
    const releasePeer = locks.holdAsPeerTab();
    press("Beta");
    await settle();

    leavePage();
    await pass(LOCK_ACQUIRE_TIMEOUT_MS + 1);
    releasePeer();
    await pass(LOCK_ACQUIRE_TIMEOUT_MS);

    expect(copyRequests()).toHaveLength(0);
    expect(navigations).toEqual([]);
  });

  it("sends nothing for a press whose page went in the same tick, with the lock free", async () => {
    installLocks();
    const screen = await mountWritesScreen("ro");
    screen.writeAnswer = MINTED;

    press("Beta");
    leavePage();
    await settle();

    expect(copyRequests()).toHaveLength(0);
    expect(navigations).toEqual([]);
  });

  it("keeps a press abandoned when the same screen is mounted again before the lock comes", async () => {
    installLocks();
    const first = await mountWritesScreen("ro");
    first.writeAnswer = MINTED;
    const releasePeer = locks.holdAsPeerTab();
    press("Beta");
    await settle();

    leavePage();
    const second = await mountWritesScreen("ro");
    second.writeAnswer = MINTED;
    releasePeer();
    await settle();

    expect(copyRequests()).toHaveLength(0);
    expect(navigations).toEqual([]);
    expect(isMarkedOff("Beta")).toBe(false);
  });

  it("does not navigate for a design answered after the page went, whichever the language", async () => {
    installLocks();
    const screen = await mountWritesScreen("ru");
    screen.writeAnswer = "hold";
    press("Beta");
    await settle();
    const held = heldRequest("POST");

    leavePage();
    await act(async () => {
      held.answer(MINTED);
      await Promise.resolve();
    });
    await settle();

    expect(copyRequests()).toHaveLength(1);
    expect(navigations).toEqual([]);
  });
});

describe("under React's StrictMode, which runs a hook's effects twice on mount", () => {
  // The screen mounts its content after the list has loaded, which StrictMode does not double-run here, so the hook is
  // mounted by itself: the first thing StrictMode does to it is the cleanup that stands for a page that went.
  function mountHookInStrictMode() {
    const announce = vi.fn();
    const reloadInPlace = vi.fn(() => Promise.resolve("loaded" as const));
    return renderHook(
      () =>
        usePresetWorkingCopy(
          {
            writeTurn: useOneWriteAtATime(),
            announce,
            reloadInPlace,
          } as unknown as StaffPresetsReading,
          "ro",
        ),
      (children) => createElement(StrictMode, null, children),
    );
  }

  function stubServerAndLocation() {
    const assign = vi.fn();
    const fetchSpy = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify(MINTED.body))),
    );
    vi.stubGlobal("location", { assign });
    vi.stubGlobal("fetch", fetchSpy);
    return { assign, fetchSpy };
  }

  it("still sends one copy and opens the editor: the page is not taken for one that has gone", async () => {
    const { assign, fetchSpy } = stubServerAndLocation();
    const hook = mountHookInStrictMode();

    act(() => {
      hook.result.current.startWorkingCopy(ID(2));
    });
    await flushPromises(4);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(`/ro/d/${MINTED_DESIGN_ID}`);
    hook.unmount();
  });

  it("still sends nothing and navigates nowhere once the hook is unmounted before the lock comes", async () => {
    const { assign, fetchSpy } = stubServerAndLocation();
    installLocks();
    const releasePeer = locks.holdAsPeerTab();
    const hook = mountHookInStrictMode();
    act(() => {
      hook.result.current.startWorkingCopy(ID(2));
    });

    hook.unmount();
    releasePeer();
    await flushPromises(4);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("the write itself asks whether it is still wanted, at the moment of sending", () => {
  it("sends nothing and answers nothing when it is not wanted, and asks exactly once", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const asked = vi.fn(() => false);

    const outcome = await sendPresetWorkingCopy(ID(2), asked);

    expect(outcome).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("sends one body-less POST to the preset's working-copy address when it is wanted", async () => {
    const fetchSpy = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify(MINTED.body))),
    );
    vi.stubGlobal("fetch", fetchSpy);

    const outcome = await sendPresetWorkingCopy(ID(2), () => true);

    expect(outcome).toEqual({ kind: "succeeded", body: MINTED.body });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [address, init] = fetchSpy.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(address).toBe(`/api/staff/presets/${ID(2)}/working-copy`);
    expect(init.method).toBe("POST");
    expect(init.body).toBeUndefined();
  });
});
