// @vitest-environment happy-dom
//
// The presets screen as a person reads it. Every state in Romanian and in Russian with no key shown
// raw and no leaf missing; the line under the title where the plan puts it and nowhere else (A3-3); a typed name drawn as
// text and only text, for fixed hostile names and for arbitrary ones; the `#n` of a line is the preset's own place on the
// wire; a library at the server's ceiling.
import { isShowablePresetName } from "@lemnaria/configurator-domain";
import { fc } from "@fast-check/vitest";
import { createTranslator } from "next-intl";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import { resolvePresetName } from "@/i18n/content";
import {
  StaffPresetsScreen,
  StaffPresetsUnavailableScreen,
} from "@/staff/staff-presets-screen";
import { resetStaffSessionExpiryForTests } from "@/staff/staff-session-expiry";
import type { StaffShellContext } from "@/staff/staff-shell";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { PRESET_CARD, presetLineOf } from "../support/staff-presets-wire";
import { flushPromises } from "../support/render-hook";
import {
  allIn,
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
  bodyOf,
  idOf,
  library,
  preset,
  type Wire,
} from "./qa-m13-w3-harness.adversarial";

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;
const LOCALES: readonly TestLocale[] = ["ro", "ru"];
const CONTEXT: StaffShellContext = {
  role: "administrator",
  email: "elena.munteanu@lemnaria.md",
  navigation: ["kitchens", "audit", "presets"],
};
const SUBTITLE = '[data-testid="staff-presets-subtitle"]';
const FAILED_NOTICE = '[role="alert"]';
const ANY_RAW_KEY =
  /\b(?:staffPresets|staffShell|staffKitchens|priceDashboard|accountForm|accountForbidden|sessionExpiredSheet|presetSave|room\.shapes)\.[A-Za-z]|MISSING_MESSAGE|\[object Object\]|\bundefined\b|\bNaN\b/u;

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

function presetsAnswer(answer: ServerAnswer | "hold" | "offline"): void {
  server.script((request) =>
    request.url.pathname === "/api/staff/presets"
      ? answer
      : {
          body: {
            state: "signed-in",
            email: CONTEXT.email,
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

async function mount(locale: TestLocale): Promise<HTMLElement> {
  screen?.unmount();
  screen = mountInCatalogue(
    createElement(StaffPresetsScreen, { locale, context: CONTEXT }),
    locale,
  );
  await settle();
  return screen.container;
}

function translatorFor(locale: TestLocale) {
  return createTranslator({
    locale,
    messages: CATALOGUES[locale] as typeof roMessages,
  });
}

function occurrences(text: string, part: string): number {
  return text.split(part).length - 1;
}

interface StateCase {
  readonly name: string;
  readonly answer: ServerAnswer | "hold" | "offline";
  /** How many times the line that says where a new preset comes from is on the page. */
  readonly hintCount: number;
}

const STATES: readonly StateCase[] = [
  { name: "loading", answer: "hold", hintCount: 1 },
  {
    name: "a list",
    answer: {
      body: bodyOf([
        preset(1),
        preset(2, { shape: "linear", walls: { aMm: 2800 }, status: "hidden" }),
        preset(3, { shape: "U", walls: { aMm: 4100, bMm: 2800, cMm: 2000 } }),
      ]),
    },
    hintCount: 1,
  },
  { name: "an empty library", answer: { body: bodyOf([]) }, hintCount: 1 },
  { name: "a 503", answer: UNAVAILABLE_ANSWER, hintCount: 0 },
  { name: "a 429", answer: RATE_LIMITED_ANSWER(90), hintCount: 0 },
  { name: "no connection", answer: "offline", hintCount: 0 },
  {
    name: "a body it cannot read",
    answer: { body: { presets: [{}] } },
    hintCount: 0,
  },
  { name: "a refused session", answer: UNAUTHENTICATED_ANSWER, hintCount: 1 },
  { name: "a refused page", answer: FORBIDDEN_ANSWER, hintCount: 0 },
];

describe.each(LOCALES)("every state of the screen in %s", (locale) => {
  const words = CATALOGUES[locale].staffPresets;

  it.each(STATES)(
    "shows no raw key, no missing message and no placeholder in $name",
    async ({ answer }) => {
      presetsAnswer(answer);

      const container = await mount(locale);

      expect(container.textContent).not.toMatch(ANY_RAW_KEY);
      expect(container.textContent).not.toMatch(/\{[a-z]+\}/u);
      expect(container.textContent.trim()).not.toBe("");
    },
  );

  it.each(STATES)(
    "says where a new preset comes from $hintCount time(s) in $name",
    async ({ answer, hintCount }) => {
      presetsAnswer(answer);

      const container = await mount(locale);

      expect(occurrences(container.textContent, words.createHint)).toBe(
        hintCount,
      );
    },
  );

  it("draws the line under the title in the loading state and a list, and in no other state (A3-3)", async () => {
    const drawsSubtitle: Record<string, boolean> = {};
    for (const { name, answer } of STATES) {
      presetsAnswer(answer);
      const container = await mount(locale);
      drawsSubtitle[name] = container.querySelector(SUBTITLE) !== null;
    }

    expect(drawsSubtitle).toEqual({
      loading: true,
      "a list": true,
      "an empty library": false,
      "a 503": false,
      "a 429": false,
      "no connection": false,
      "a body it cannot read": false,
      "a refused session": true,
      "a refused page": false,
    });
  });

  it("is in the language of the page: a list's generated names are in it", async () => {
    presetsAnswer({ body: bodyOf([preset(1)]) });

    const container = await mount(locale);

    const name = resolvePresetName(translatorFor(locale), {
      shape: "L",
      wallsMm: [3200, 2400],
      finish: undefined,
    });
    expect(presetLineOf(requireIn(container, PRESET_CARD))).toBe(`#1${name}`);
    expect(container.textContent).toContain(words.title);
  });

  it("draws the unavailable page with the title, one notice and one button, no frame", async () => {
    screen = mountInCatalogue(
      createElement(StaffPresetsUnavailableScreen, { locale }),
      locale,
    );
    await settle();

    expect(requireIn(screen.container, "h1").textContent).toBe(words.title);
    expect(screen.container.textContent).not.toMatch(ANY_RAW_KEY);
    expect(allIn(screen.container, "button")).toHaveLength(1);
    expect(
      screen.container.querySelector('[data-testid="staff-nav"]'),
    ).toBeNull();
    expect(server.requests).toEqual([]);
  });
});

describe("the words of the screen in the two catalogues", () => {
  const roLeaves = Object.entries(roMessages.staffPresets);
  const ruLeaves = Object.entries(ruMessages.staffPresets);
  const CYRILLIC = /[А-Яа-яЁё]/u;

  it("has the same leaves in Romanian and in Russian", () => {
    expect(ruLeaves.map(([key]) => key).sort()).toEqual(
      roLeaves.map(([key]) => key).sort(),
    );
  });

  it.each(roLeaves)(
    "has a Russian %s that is Russian, not the Romanian copied over",
    (key, roWords) => {
      const ruWords = (ruMessages.staffPresets as Record<string, string>)[key];

      expect(ruWords).not.toBe(roWords);
      expect(ruWords).toMatch(CYRILLIC);
      expect(ruWords?.trim()).not.toBe("");
    },
  );

  it("names the menu entry in Russian, and not as the Romanian one", () => {
    expect(ruMessages.staffShell.navPresets).not.toBe(
      roMessages.staffShell.navPresets,
    );
    expect(ruMessages.staffShell.navPresets).toMatch(CYRILLIC);
  });
});

describe.each(LOCALES)(
  "a typed name in %s is drawn as text and only text",
  (locale) => {
    const PAYLOADS: readonly (readonly [string, string])[] = [
      ["a script element", "<script>globalThis.pwned=1</script>"],
      ["an image with a handler", '<img src=x onerror="globalThis.pwned=1">'],
      [
        "an anchor to a script",
        '<a href="javascript:globalThis.pwned=1">go</a>',
      ],
      ["an svg with a handler", "<svg onload=globalThis.pwned=1></svg>"],
      ["an entity", "&lt;b&gt; &amp; &#60;"],
      ["message syntax", "{count, plural, one {# kitchen} other {# kitchens}}"],
      ["a message argument", "{name} {walls} {shape}"],
      ["an unbalanced brace", "{"],
      ["quotes that message syntax reads", "it's '{x}' ''"],
      ["a placeholder of another syntax", "%s %1$s ${x} {{x}} <%= x %>"],
      ["a telephone address", "tel:+37378900555"],
      ["a mail address", "mailto:someone@else.md?subject=x"],
      ["eighty characters of markup", `<b>${"x".repeat(77)}`],
    ];

    async function lineFor(
      typedName: string,
    ): Promise<{ container: HTMLElement; line: HTMLElement }> {
      presetsAnswer({ body: bodyOf([preset(1, { typedName })]) });
      const container = await mount(locale);
      return { container, line: requireIn(container, PRESET_CARD) };
    }

    async function shapeOfPlainPage(): Promise<number> {
      const { container } = await lineFor("Plain text");
      return container.querySelectorAll("*").length;
    }

    beforeEach(() => {
      Reflect.deleteProperty(globalThis, "pwned");
    });

    it.each(PAYLOADS)(
      "prints %s as typed, and adds no element, attribute or address",
      async (_label, payload) => {
        const plainShape = await shapeOfPlainPage();

        const { container, line } = await lineFor(payload);

        expect(presetLineOf(line)).toBe(`#1${payload}`);
        expect(container.querySelectorAll("*").length).toBe(plainShape);
        expect(
          allIn(
            container,
            "img:not([data-testid='staff-preset-image']), script, svg, iframe, a[href^='javascript'], [onerror], [onload]",
          ),
        ).toEqual([]);
        expect(Reflect.get(globalThis, "pwned")).toBeUndefined();
      },
    );

    it.each([
      ["a line break", "line one\nline two"],
      ["a NUL and a tab", "a\u0000b\tc"],
      ["a right-to-left override", "‮evil⁦"],
      ["a name past 80 characters", "N".repeat(81)],
      ["a stray space", " padded "],
    ])(
      "draws the generated name instead of %s, and never the text",
      async (_label, payload) => {
        const { line } = await lineFor(payload);

        const generated = resolvePresetName(translatorFor(locale), {
          shape: "L",
          wallsMm: [3200, 2400],
          finish: undefined,
        });
        expect(presetLineOf(line)).toBe(`#1${generated}`);
      },
    );

    it("draws any typed name as the name Step 1 would show: as typed when showable, else the generated one, never more elements", async () => {
      const plainShape = await shapeOfPlainPage();
      const generated = resolvePresetName(translatorFor(locale), {
        shape: "L",
        wallsMm: [3200, 2400],
        finish: undefined,
      });

      await fc.assert(
        fc.asyncProperty(
          fc.oneof(
            fc.string({ maxLength: 90 }),
            fc.string({ unit: "binary", maxLength: 90 }),
          ),
          async (typedName) => {
            const { container, line } = await lineFor(typedName);

            expect(presetLineOf(line)).toBe(
              isShowablePresetName(typedName)
                ? `#1${typedName}`
                : `#1${generated}`,
            );
            expect(container.querySelectorAll("*").length).toBe(plainShape);
          },
        ),
        { numRuns: 60 },
      );
    });
  },
);

describe("the #n of a line", () => {
  it("is the preset's own place on the wire, for a library past the server's ceiling", async () => {
    presetsAnswer({ body: bodyOf(library(251)) });

    const container = await mount("ro");

    const lines = allIn(container, PRESET_CARD);
    expect(lines).toHaveLength(251);
    lines.forEach((line, index) => {
      expect(
        line.querySelector('[data-testid="staff-preset-position"]')
          ?.textContent,
      ).toBe(`#${String(index + 1)}`);
    });
  });

  it("names each preset by its own typed name, in the order sent, whichever place it stands at", async () => {
    const names = ["Alfa", "Beta", "Gama", "Delta", "Epsilon"];
    presetsAnswer({
      body: bodyOf(
        names.map((name, index) => preset(index + 1, { typedName: name })),
      ),
    });

    const container = await mount("ro");

    expect(allIn(container, PRESET_CARD).map(presetLineOf)).toEqual(
      names.map((name, index) => `#${String(index + 1)}${name}`),
    );
  });

  it("is never an index the screen made up: positions that do not run 1..n draw no list, only the failed notice", async () => {
    const odd: Wire[] = [
      preset(7, { typedName: "Seven" }),
      preset(9, { typedName: "Nine" }),
    ];
    presetsAnswer({ body: bodyOf(odd) });

    const container = await mount("ro");

    expect(allIn(container, PRESET_CARD)).toHaveLength(0);
    expect(container.querySelector(FAILED_NOTICE)).not.toBeNull();
  });

  it("is drawn in an ordered list that has one item for each preset", async () => {
    presetsAnswer({ body: bodyOf(library(3)) });

    const container = await mount("ru");

    expect(
      allIn(container, `ol[data-testid="staff-presets-list"] > li`),
    ).toHaveLength(3);
  });

  describe("for one preset named twice in a list", () => {
    const NAMED_TWICE = bodyOf([
      preset(1, { typedName: "First" }),
      preset(2, { id: idOf(1), typedName: "Second" }),
    ]);

    it("is not drawn at all: the list is unreadable, as for any malformed member (coordinator, provisional)", async () => {
      presetsAnswer({ body: NAMED_TWICE });

      const container = await mount("ro");

      expect(allIn(container, PRESET_CARD)).toHaveLength(0);
      expect(container.querySelector(FAILED_NOTICE)).not.toBeNull();
    });

    it("makes React complain of no duplicate key", async () => {
      const complaint = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      presetsAnswer({ body: NAMED_TWICE });

      await mount("ro");

      expect(complaint).not.toHaveBeenCalled();
    });
  });
});
