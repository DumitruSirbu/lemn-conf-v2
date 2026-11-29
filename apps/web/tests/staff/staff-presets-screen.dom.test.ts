// @vitest-environment happy-dom
//
// The presets page as a person meets it (M13 frames S5A and S5C and the states the frames do not draw): every state in
// Romanian and in Russian. The server is a stand-in for `fetch`; the catalogue is the shipped one, and the words are
// compared with its keys.
import { createTranslator } from "next-intl";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import { resolvePresetName } from "@/i18n/content";
import { staffPathOf } from "@/staff/staff-paths";
import { staffPresetImagePath } from "@/staff/staff-preset-wire";
import {
  StaffPresetsScreen,
  StaffPresetsUnavailableScreen,
} from "@/staff/staff-presets-screen";
import {
  resetStaffSessionExpiryForTests,
  resolveStaffSessionExpired,
} from "@/staff/staff-session-expiry";
import type { StaffShellContext } from "@/staff/staff-shell";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { flushPromises } from "../support/render-hook";
import {
  allIn,
  byWords,
  click,
  mountInCatalogue,
  requireIn,
  type MountedScreen,
  type TestLocale,
} from "../support/render-with-intl";
import {
  FORBIDDEN_ANSWER,
  RATE_LIMITED_ANSWER,
  UNAUTHENTICATED_ANSWER,
  UNAVAILABLE_ANSWER,
  installStaffKitchensServer,
  type ServerAnswer,
  type StaffKitchensServer,
} from "../support/staff-kitchens-wire";
import {
  PRESET_CARD,
  presetLineOf,
  staffPresetIdOf,
  wirePreset,
  wirePresetList,
} from "../support/staff-presets-wire";

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const LOCALES = ["ro", "ru"] as const;
const ADMINISTRATOR_ADDRESS = "elena.munteanu@lemnaria.md";
const CONTEXT: StaffShellContext = {
  role: "administrator",
  email: ADMINISTRATOR_ADDRESS,
  navigation: ["kitchens", "audit", "presets"],
};
const SUBTITLE = '[data-testid="staff-presets-subtitle"]';
const SKELETON = '[data-testid="staff-presets-skeleton"]';
const EMPTY = '[data-testid="staff-presets-empty"]';

let screen: MountedScreen | undefined;
let server: StaffKitchensServer;

beforeEach(() => {
  vi.useFakeTimers();
  resetAccountSessionForTests();
  resetStaffSessionExpiryForTests();
  vi.stubGlobal("location", {
    assign: () => undefined,
    reload: () => undefined,
  });
  server = installStaffKitchensServer();
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function presetRequests() {
  return server.requests.filter(
    ({ url }) => url.pathname === "/api/staff/presets",
  );
}

/** What the presets route answers; every other address is the account area's session read. */
function presetsAnswer(answer: ServerAnswer | "hold" | "offline"): void {
  server.script((request) =>
    request.url.pathname === "/api/staff/presets"
      ? answer
      : {
          body: {
            state: "signed-in",
            email: ADMINISTRATOR_ADDRESS,
            capabilities: ["preset.manage", "account.manage.own"],
          },
        },
  );
}

async function settle(): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }
  await flushPromises(2);
}

async function mount(locale: TestLocale): Promise<void> {
  screen = mountInCatalogue(
    createElement(StaffPresetsScreen, { locale, context: CONTEXT }),
    locale,
  );
  await settle();
}

function container(): HTMLElement {
  if (screen === undefined) throw new Error("nothing is mounted");
  return screen.container;
}

function translatorFor(locale: TestLocale) {
  return createTranslator({
    locale,
    messages: CATALOGUES[locale] as typeof roMessages,
  });
}

describe.each(LOCALES)("the presets page in %s", (locale) => {
  const words = CATALOGUES[locale].staffPresets;
  const account = CATALOGUES[locale].accountForm;

  describe("loading (frame S5A)", () => {
    it("draws the title, the line under it, four skeleton cards and a live region that says it is loading", async () => {
      presetsAnswer("hold");
      await mount(locale);

      expect(requireIn(container(), "h1").textContent).toBe(words.title);
      expect(requireIn(container(), SUBTITLE).textContent).toBe(
        words.createHint,
      );
      expect(allIn(container(), `${SKELETON} > li`)).toHaveLength(4);
      expect(requireIn(container(), '[role="status"]').textContent).toBe(
        words.loading,
      );
      expect(container().querySelector(PRESET_CARD)).toBeNull();
    });

    it("names the skeleton a list, so `list-style: none` does not take its list semantics away in Safari", async () => {
      presetsAnswer("hold");
      await mount(locale);

      expect(requireIn(container(), SKELETON).getAttribute("role")).toBe(
        "list",
      );
    });

    it("hides the skeleton from a screen reader, which hears the live region only", async () => {
      presetsAnswer("hold");
      await mount(locale);

      expect(requireIn(container(), SKELETON).getAttribute("aria-hidden")).toBe(
        "true",
      );
    });
  });

  describe("the presets (frame S5B)", () => {
    it("lists every preset, hidden ones too, by #n and name, under the line that says where a new one comes from", async () => {
      presetsAnswer({
        body: wirePresetList([
          wirePreset(1, { typedName: "Garsoniera compact" }),
          wirePreset(2, { shape: "linear", walls: { aMm: 2800 } }),
          wirePreset(3, {
            status: "hidden",
            shape: "U",
            walls: { aMm: 4100, bMm: 2800, cMm: 2000 },
          }),
        ]),
      });
      await mount(locale);

      const translate = translatorFor(locale);
      expect(allIn(container(), PRESET_CARD).map(presetLineOf)).toEqual([
        "#1Garsoniera compact",
        `#2${resolvePresetName(translate, { shape: "linear", wallsMm: [2800], finish: undefined })}`,
        `#3${resolvePresetName(translate, { shape: "U", wallsMm: [4100, 2800, 2000], finish: undefined })}`,
      ]);
      expect(requireIn(container(), SUBTITLE).textContent).toBe(
        words.createHint,
      );
      expect(container().querySelector(SKELETON)).toBeNull();
    });

    it("names an unnamed preset with its finish when the wire carries one", async () => {
      const finish = { kind: "free-colour", value: "#b8c4a1" } as const;
      presetsAnswer({ body: wirePresetList([wirePreset(1, { finish })]) });
      await mount(locale);

      const withFinish = resolvePresetName(translatorFor(locale), {
        shape: "L",
        wallsMm: [3200, 2400],
        finish,
      });
      const withoutFinish = resolvePresetName(translatorFor(locale), {
        shape: "L",
        wallsMm: [3200, 2400],
        finish: undefined,
      });
      expect(withFinish).not.toBe(withoutFinish);
      expect(presetLineOf(requireIn(container(), PRESET_CARD))).toBe(
        `#1${withFinish}`,
      );
    });

    it("draws a name as text, never as markup", async () => {
      presetsAnswer({
        body: wirePresetList([
          wirePreset(1, { typedName: "<img src=x onerror=alert(1)>" }),
        ]),
      });
      await mount(locale);

      expect(allIn(container(), "img")).toHaveLength(1);
      expect(container().querySelector("[onerror]")).toBeNull();
      expect(presetLineOf(requireIn(container(), PRESET_CARD))).toBe(
        "#1<img src=x onerror=alert(1)>",
      );
    });

    it("draws each card's picture as a plain image at the address the list named, hidden presets too", async () => {
      presetsAnswer({
        body: wirePresetList([
          wirePreset(1),
          wirePreset(2, { status: "hidden" }),
        ]),
      });
      await mount(locale);

      const sources = allIn(container(), `${PRESET_CARD} img`).map((image) =>
        image.getAttribute("src"),
      );
      expect(sources).toEqual([
        staffPresetImagePath(staffPresetIdOf(1)),
        staffPresetImagePath(staffPresetIdOf(2)),
      ]);
    });

    it("asks the list route once and never again on its own", async () => {
      presetsAnswer({ body: wirePresetList([wirePreset(1)]) });
      await mount(locale);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
      });

      expect(presetRequests()).toHaveLength(1);
    });
  });

  describe("an empty library (frame S5C)", () => {
    it("draws the hero and no line under the title (A3-3)", async () => {
      presetsAnswer({ body: wirePresetList([]) });
      await mount(locale);

      expect(container().querySelector(SUBTITLE)).toBeNull();
      expect(
        requireIn(container(), EMPTY).querySelector("h2")?.textContent,
      ).toBe(words.emptyTitle);
      expect(
        requireIn(container(), EMPTY).querySelector("p")?.textContent,
      ).toBe(words.createHint);
      expect(container().querySelector(PRESET_CARD)).toBeNull();
      expect(container().querySelector(SKELETON)).toBeNull();
    });

    it("says where a new preset comes from once", async () => {
      presetsAnswer({ body: wirePresetList([]) });
      await mount(locale);

      expect(container().textContent.split(words.createHint).length - 1).toBe(
        1,
      );
    });
  });

  describe("a list that cannot be had", () => {
    it("tells a 503 in the account's words, draws no subtitle, and asks again only when the button is pressed", async () => {
      presetsAnswer(UNAVAILABLE_ANSWER);
      await mount(locale);

      expect(requireIn(container(), '[role="alert"]').textContent).toContain(
        account.unavailableTitle,
      );
      expect(container().querySelector(SUBTITLE)).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
      });
      expect(presetRequests()).toHaveLength(1);

      click(byWords(container(), "button", account.retry));
      await settle();

      expect(presetRequests()).toHaveLength(2);
    });

    it("tells a 429 with its countdown and keeps the button inert while it runs", async () => {
      presetsAnswer(RATE_LIMITED_ANSWER(90));
      await mount(locale);

      const retry = byWords(container(), "button", account.retry);
      expect(retry.getAttribute("aria-disabled")).toBe("true");
      click(retry);
      await settle();

      expect(presetRequests()).toHaveLength(1);
    });

    it("tells an answer with no connection as the account's offline notice", async () => {
      presetsAnswer("offline");
      await mount(locale);

      expect(requireIn(container(), '[role="alert"]').textContent).toContain(
        account.offlineTitle,
      );
    });

    it("tells a body it cannot read as a failed request, with no preset", async () => {
      presetsAnswer({
        body: wirePresetList([wirePreset(1, { shape: "round" })]),
      });
      await mount(locale);

      expect(requireIn(container(), '[role="alert"]').textContent).toContain(
        account.requestFailedTitle,
      );
      expect(container().querySelector(PRESET_CARD)).toBeNull();
    });
  });

  describe("a refused session (frame S1C) and a refused page (frame S1D)", () => {
    it("draws the session sheet over the page on a 401, leaves nowhere, and asks again once the person is back", async () => {
      let isSignedIn = false;
      server.script((request) =>
        request.url.pathname === "/api/staff/presets"
          ? isSignedIn
            ? { body: wirePresetList([wirePreset(1)]) }
            : UNAUTHENTICATED_ANSWER
          : {
              body: {
                state: "signed-in",
                email: ADMINISTRATOR_ADDRESS,
                capabilities: [],
              },
            },
      );

      await mount(locale);

      expect(
        container().querySelector('[data-testid="staff-session-sheet"]'),
      ).not.toBeNull();
      expect(container().querySelector(PRESET_CARD)).toBeNull();

      isSignedIn = true;
      act(() => {
        resolveStaffSessionExpired();
      });
      await settle();

      expect(presetRequests()).toHaveLength(2);
      expect(allIn(container(), PRESET_CARD)).toHaveLength(1);
    });

    it("draws the forbidden screen inside the staff frame on a 403, never an expired session", async () => {
      presetsAnswer(FORBIDDEN_ANSWER);
      await mount(locale);

      expect(container().textContent).toContain(
        CATALOGUES[locale].accountForbidden.title,
      );
      expect(container().textContent).not.toContain(
        CATALOGUES[locale].sessionExpiredSheet.title,
      );
      expect(
        container().querySelector('[data-testid="staff-role-chip"]'),
      ).not.toBeNull();
      expect(container().querySelector(PRESET_CARD)).toBeNull();
    });
  });

  describe("the frame", () => {
    it("marks the presets page as the current one in the menu, under its own address", async () => {
      presetsAnswer({ body: wirePresetList([]) });
      await mount(locale);

      const current = allIn<HTMLAnchorElement>(
        container(),
        '[data-testid="staff-nav"] a[aria-current="page"]',
      );

      expect(current.map((link) => link.getAttribute("href"))).toEqual([
        staffPathOf(locale, "presets"),
      ]);
      expect(current.map((link) => link.textContent)).toEqual([
        CATALOGUES[locale].staffShell.navPresets,
      ]);
    });
  });

  describe("the page when the session store could not be read", () => {
    it("draws the title and the account's unavailable notice, and reloads on the one button", async () => {
      const reload = vi.fn();
      vi.stubGlobal("location", { assign: () => undefined, reload });
      screen = mountInCatalogue(
        createElement(StaffPresetsUnavailableScreen, { locale }),
        locale,
      );
      await settle();

      expect(requireIn(container(), "h1").textContent).toBe(words.title);
      expect(requireIn(container(), '[role="alert"]').textContent).toContain(
        account.unavailableTitle,
      );
      click(byWords(container(), "button", account.retry));
      expect(reload).toHaveBeenCalledTimes(1);
      expect(server.requests).toEqual([]);
    });
  });
});
