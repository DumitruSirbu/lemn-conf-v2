// @vitest-environment happy-dom
//
// The getting-started panel of the staff kitchens page (M20 W3 S3a and S3b), mounted in the real screen: which steps it
// draws for the server's facts and the list's own answers, where its links go, what its copy button does, and that it
// asks for nothing and keeps nothing. The server is a stand-in for `fetch`; the words are the shipped catalogue's.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  STAFF_KITCHEN_SEGMENTS,
  type GettingStartedFacts,
} from "@lemnaria/configurator-domain";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import { StaffKitchensScreen } from "@/staff/staff-kitchens-list";
import { resetStaffSessionExpiryForTests } from "@/staff/staff-session-expiry";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { valuesFor } from "../support/css-declarations";
import { flushPromises } from "../support/render-hook";
import {
  allIn,
  click,
  mountInCatalogue,
  requireIn,
  typeInto,
  type MountedScreen,
  type TestLocale,
} from "../support/render-with-intl";
import {
  installStaffKitchensServer,
  UNAVAILABLE_ANSWER,
  wireList,
  wireRow,
  type ServerAnswer,
  type StaffKitchensServer,
} from "../support/staff-kitchens-wire";

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const SHARE_LINK = "https://atelier-nord.example.md/ro";
const FIRST_RUN: GettingStartedFacts = {
  activePriceSequence: 1,
  hasPublishedPreset: false,
  shareLink: SHARE_LINK,
};
const ALL_STEPS = ["prices", "preset", "share"];
const SETTLE_MS = 600;
const PANEL = '[data-testid="getting-started-panel"]';
const LINK = '[data-testid="getting-started-share-link"]';

const NONE_SENT: ServerAnswer = { body: wireList([]) };
const TWO_SENT: ServerAnswer = { body: wireList([wireRow(1), wireRow(2)]) };

let screen: MountedScreen | undefined;
let server: StaffKitchensServer;

beforeEach(() => {
  vi.useFakeTimers();
  resetAccountSessionForTests();
  resetStaffSessionExpiryForTests();
  vi.stubGlobal("location", { assign: () => undefined });
  server = installStaffKitchensServer();
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  Reflect.deleteProperty(navigator, "clipboard");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function settle(milliseconds = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
    await vi.advanceTimersByTimeAsync(0);
  });
  await flushPromises(2);
}

function answerWith(answer: ServerAnswer | "hold"): void {
  server.script(() => answer);
}

async function mount(
  facts: GettingStartedFacts | undefined,
  locale: TestLocale = "ro",
): Promise<HTMLElement> {
  screen = mountInCatalogue(
    createElement(StaffKitchensScreen, {
      locale,
      context: {
        role: "administrator",
        email: "admin@example.test",
        navigation: ["kitchens"],
      },
      segments: STAFF_KITCHEN_SEGMENTS,
      gettingStartedFacts: facts,
    }),
    locale,
  );
  await settle();
  return screen.container;
}

function drawnSteps(page: HTMLElement): string[] {
  return allIn(page, `${PANEL} li`).map((step) =>
    String(step.dataset.testid).replace("getting-started-", ""),
  );
}

function hrefsIn(page: HTMLElement): (string | null)[] {
  return allIn<HTMLAnchorElement>(page, `${PANEL} a`).map((anchor) =>
    anchor.getAttribute("href"),
  );
}

function listAddresses(): string[] {
  return server.requests
    .filter(({ url }) => url.pathname === "/api/staff/kitchens")
    .map(({ url }) => url.search);
}

function copyButton(page: HTMLElement): HTMLButtonElement {
  return requireIn<HTMLButtonElement>(page, `${PANEL} button`);
}

function copyFeedback(page: HTMLElement): string {
  return requireIn(page, `${PANEL} [role="status"]`).textContent;
}

function stubClipboard(writeText: (text: string) => Promise<void>): void {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
}

describe.each(["ro", "ru"] as const)("the panel in %s", (locale) => {
  const words = CATALOGUES[locale].staffKitchens.gettingStarted;

  it("draws the three steps of a new organization in order, in the catalogue's words", async () => {
    answerWith(NONE_SENT);

    const page = await mount(FIRST_RUN, locale);

    const panel = requireIn(page, PANEL);
    expect(drawnSteps(page)).toEqual(ALL_STEPS);
    expect(allIn(panel, "h2, h3").map((h) => h.textContent)).toEqual([
      words.title,
      words.pricesTitle,
      words.presetTitle,
      words.shareTitle,
    ]);
    for (const sentence of [
      words.intro,
      words.pricesBody,
      words.presetBody,
      words.shareBody,
    ]) {
      expect(panel.textContent).toContain(sentence);
    }
    expect(copyButton(page).textContent).toBe(words.shareCopy);
  });

  it("names the save button as the editor itself names it", () => {
    expect(words.presetBody).toContain(CATALOGUES[locale].presetSave.open);
  });

  it("links the prices and the preset on this host, and shows the shop's link whole", async () => {
    answerWith(NONE_SENT);

    const page = await mount(FIRST_RUN, locale);

    expect(hrefsIn(page)).toEqual([
      `/${locale}/staff/catalog/cabinets`,
      `/${locale}/configurator/room`,
    ]);
    expect(requireIn(page, LINK).textContent).toBe(SHARE_LINK);
    expect(
      allIn<HTMLAnchorElement>(page, "a").filter((anchor) =>
        /\/(settings|team)$/.test(anchor.getAttribute("href") ?? ""),
      ),
    ).toEqual([]);
  });

  it("says the link was copied, and writes exactly the link", async () => {
    const written: string[] = [];
    stubClipboard((text) => {
      written.push(text);
      return Promise.resolve();
    });
    answerWith(NONE_SENT);
    const page = await mount(FIRST_RUN, locale);
    expect(copyFeedback(page)).toBe("");

    click(copyButton(page));
    await settle();

    expect(written).toEqual([SHARE_LINK]);
    expect(copyFeedback(page)).toBe(words.shareCopied);
  });

  it.each([
    ["refuses", () => Promise.reject(new Error("denied"))],
    ["is missing", undefined],
  ])(
    "says it could not copy and selects the link when the clipboard %s",
    async (_how, writeText) => {
      if (writeText !== undefined) stubClipboard(writeText);
      else {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: undefined,
        });
      }
      answerWith(NONE_SENT);
      const page = await mount(FIRST_RUN, locale);
      const selection = document.getSelection();
      if (selection === null) throw new Error("no selection to watch");
      const selected = vi.spyOn(selection, "selectAllChildren");

      click(copyButton(page));
      await settle();

      expect(copyFeedback(page)).toBe(words.shareCopyFailed);
      expect(selected).toHaveBeenCalledWith(requireIn(page, LINK));
    },
  );
});

describe("the copy feedback across presses", () => {
  const words = roMessages.staffKitchens.gettingStarted;

  it("drops the failure once a later press is accepted", async () => {
    let isAccepting = false;
    stubClipboard(() =>
      isAccepting ? Promise.resolve() : Promise.reject(new Error("denied")),
    );
    answerWith(NONE_SENT);
    const page = await mount(FIRST_RUN);
    click(copyButton(page));
    await settle();
    expect(copyFeedback(page)).toBe(words.shareCopyFailed);

    isAccepting = true;
    click(copyButton(page));
    await settle();

    expect(copyFeedback(page)).toBe(words.shareCopied);
  });
});

describe("where the panel is drawn", () => {
  it("waits for the list's first answer, and then stands between the filters and the results", async () => {
    answerWith("hold");
    const page = await mount(FIRST_RUN);
    expect(page.querySelector(PANEL)).toBeNull();

    await act(async () => {
      server.held
        .find(({ url }) => url.pathname === "/api/staff/kitchens")
        ?.answer(NONE_SENT);
      await vi.advanceTimersByTimeAsync(0);
    });
    await settle();

    const panel = requireIn(page, PANEL);
    const filters = requireIn(page, 'input[type="search"]');
    const empty = requireIn(page, '[data-testid="staff-kitchens-empty"]');
    expect(
      filters.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      panel.compareDocumentPosition(empty) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("is absent for a viewer the server read no facts for", async () => {
    answerWith(NONE_SENT);

    const page = await mount(undefined);

    expect(page.querySelector(PANEL)).toBeNull();
  });

  it("is absent once every step is done", async () => {
    answerWith(TWO_SENT);

    const page = await mount({
      activePriceSequence: 2,
      hasPublishedPreset: true,
      shareLink: SHARE_LINK,
    });

    expect(page.querySelector(PANEL)).toBeNull();
  });

  it("is absent after a failed first answer, and a successful retry draws it", async () => {
    answerWith(UNAVAILABLE_ANSWER);
    const page = await mount(FIRST_RUN);
    expect(page.querySelector(PANEL)).toBeNull();

    answerWith(NONE_SENT);
    click(requireIn<HTMLButtonElement>(page, 'button[data-tone="primary"]'));
    await settle();

    expect(drawnSteps(page)).toEqual(ALL_STEPS);
  });
});

/** Every way the filters narrow the list. */
const NARROWINGS: readonly (readonly [string, (page: HTMLElement) => void])[] =
  [
    [
      "a status",
      (page) => {
        const select = requireIn<HTMLSelectElement>(page, "select");
        act(() => {
          select.selectedIndex = 1;
          select.dispatchEvent(new Event("change", { bubbles: true }));
        });
      },
    ],
    [
      "a search",
      (page) => {
        typeInto(
          requireIn<HTMLInputElement>(page, 'input[type="search"]'),
          "ana",
        );
      },
    ],
    [
      "changed only",
      (page) => {
        click(requireIn<HTMLInputElement>(page, 'input[type="checkbox"]'));
      },
    ],
    [
      "the drafts segment",
      (page) => {
        click(requireIn<HTMLInputElement>(page, 'input[value="drafts"]'));
      },
    ],
  ];

describe.each(NARROWINGS)("the share step under %s", (_name, narrow) => {
  it("does not come up for an empty filtered answer while kitchens were sent", async () => {
    answerWith(TWO_SENT);
    const page = await mount(FIRST_RUN);
    expect(drawnSteps(page)).toEqual(["prices", "preset"]);

    answerWith(NONE_SENT);
    narrow(page);
    await settle(SETTLE_MS);

    expect(listAddresses()).toHaveLength(2);
    expect(drawnSteps(page)).toEqual(["prices", "preset"]);
  });

  it("stays for a filtered answer with rows while nothing was sent", async () => {
    answerWith(NONE_SENT);
    const page = await mount(FIRST_RUN);

    answerWith(TWO_SENT);
    narrow(page);
    await settle(SETTLE_MS);

    expect(listAddresses()).toHaveLength(2);
    expect(drawnSteps(page)).toEqual(ALL_STEPS);
  });
});

describe("what drawing and using the panel costs", () => {
  it("sends the requests the page without it sends, and touches no storage", async () => {
    stubClipboard(() => Promise.resolve());
    answerWith(NONE_SENT);
    await mount(undefined);
    const withoutPanel = server.requests.map(({ url }) => url.pathname);
    screen?.unmount();
    resetAccountSessionForTests();
    server = installStaffKitchensServer();
    const stored = vi.spyOn(Storage.prototype, "setItem");
    const cookieBefore = document.cookie;

    const page = await mount(FIRST_RUN);
    click(copyButton(page));
    await settle(SETTLE_MS);

    expect(server.requests.map(({ url }) => url.pathname)).toEqual(
      withoutPanel,
    );
    expect(stored).not.toHaveBeenCalled();
    expect(localStorage.length + sessionStorage.length).toBe(0);
    expect(document.cookie).toBe(cookieBefore);
  });
});

/** happy-dom lays nothing out: what a narrow screen and a finger need is read from the stylesheet. */
describe("the panel's stylesheet", () => {
  const css = readFileSync(
    join(
      import.meta.dirname,
      "../../src/staff/getting-started-panel.module.css",
    ),
    "utf8",
  );

  it("makes each control at least a touch target, with a ring for the keyboard", () => {
    expect(valuesFor(css, "action", "min-height")).toEqual([
      "var(--touch-target)",
    ]);
    expect(valuesFor(css, "action", "min-width")).toEqual([
      "var(--touch-target)",
    ]);
    expect(valuesFor(css, "action", "display")).toEqual(["inline-flex"]);
    expect(css).toMatch(/\.action:focus-visible\s*\{[^}]*outline:\s*2px solid/);
  });

  it("lets a long host break, inside boxes that may shrink", () => {
    expect(valuesFor(css, "link", "overflow-wrap")).toEqual(["anywhere"]);
    expect(valuesFor(css, "panel", "min-width")).toEqual(["0"]);
    expect(valuesFor(css, "step", "min-width")).toEqual(["0"]);
  });

  it("gives the open steps equal columns from 900 px, however many they are", () => {
    expect(css).toMatch(
      /@media \(min-width: 900px\)\s*\{\s*\.steps\s*\{[^}]*grid-auto-columns:\s*minmax\(0, 1fr\);\s*grid-auto-flow:\s*column;/,
    );
  });
});
