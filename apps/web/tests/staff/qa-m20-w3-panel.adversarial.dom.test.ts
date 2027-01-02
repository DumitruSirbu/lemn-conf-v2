// @vitest-environment happy-dom
//
// Adversarial QA of M20 W3 S3a and S3b: the panel's words against the plan's §4 themselves, the share step over every
// walk through the filters, pages and failures of the list, and the copy button under overlapping presses.
import {
  STAFF_KITCHEN_SEGMENTS,
  type GettingStartedFacts,
  type StaffKitchenSegment,
} from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAccountSessionForTests } from "@/account/session/use-account-session";
import { StaffKitchensScreen } from "@/staff/staff-kitchens-list";
import { resetStaffSessionExpiryForTests } from "@/staff/staff-session-expiry";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { flushPromises } from "../support/render-hook";
import {
  allIn,
  click,
  mountInCatalogue,
  requireIn,
  typeInto,
  type MountedScreen,
} from "../support/render-with-intl";
import {
  installStaffKitchensServer,
  rowsOfPage,
  UNAVAILABLE_ANSWER,
  wireList,
  type RecordedRequest,
  type ServerAnswer,
  type StaffKitchensServer,
} from "../support/staff-kitchens-wire";

/** The plan's §4 table, typed here rather than read from the catalogue the screen reads. */
/* eslint-disable no-restricted-syntax -- the claim is that the catalogue holds these approved words; a key would compare
 * the catalogue with itself. */
const APPROVED_COPY = {
  ro: {
    title: "Primii pași",
    intro:
      "Câțiva pași înainte de primii clienți. Fiecare dispare când e gata.",
    pricesTitle: "Revizuiește și publică prețurile",
    pricesBody:
      "Prețurile de acum sunt cele de exemplu. Pasul dispare după prima publicare.",
    pricesLink: "Deschide prețurile",
    presetTitle: "Creează primul preset",
    presetBody:
      "Clienții pornesc mai repede de la un preset. Desenează o bucătărie și apasă „Salvează ca preset”. Pasul dispare când ai un preset publicat.",
    presetLink: "Desenează o bucătărie",
    shareTitle: "Trimite linkul clienților",
    shareBody:
      "Clienții își desenează bucătăria la această adresă. Pasul dispare când primești prima bucătărie.",
    shareCopy: "Copiază linkul",
    shareCopied: "Linkul a fost copiat.",
    shareCopyFailed: "Nu s-a putut copia. Selectează linkul și copiază-l.",
  },
  ru: {
    title: "Первые шаги",
    intro:
      "Несколько шагов перед первыми клиентами. Каждый исчезает, когда выполнен.",
    pricesTitle: "Проверь и опубликуй цены",
    pricesBody:
      "Сейчас действуют цены-образцы. Шаг исчезнет после первой публикации.",
    pricesLink: "Открыть цены",
    presetTitle: "Создай первый пресет",
    presetBody:
      "Клиентам проще начать с пресета. Нарисуй кухню и нажми «Сохранить как пресет». Шаг исчезнет, когда у тебя будет опубликованный пресет.",
    presetLink: "Нарисовать кухню",
    shareTitle: "Отправь ссылку клиентам",
    shareBody:
      "Клиенты проектируют кухню по этому адресу. Шаг исчезнет, когда придёт первая кухня.",
    shareCopy: "Скопировать ссылку",
    shareCopied: "Ссылка скопирована.",
    shareCopyFailed: "Не удалось скопировать. Выдели ссылку и скопируй её.",
  },
} as const;
/* eslint-enable no-restricted-syntax */

const FIRST_RUN: GettingStartedFacts = {
  activePriceSequence: 1,
  hasPublishedPreset: false,
  shareLink: "https://atelier-nord.example.md/ro",
};
const SETTLE_MS = 600;
const PANEL = '[data-testid="getting-started-panel"]';
const SHARE_STEP = '[data-testid="getting-started-share"]';
const PAGE_ROWS = 20;
const LONG_LIST_TOTAL = 25;

let screen: MountedScreen | undefined;
let server: StaffKitchensServer;

function arrive(): void {
  resetAccountSessionForTests();
  resetStaffSessionExpiryForTests();
  server = installStaffKitchensServer();
}

function leave(): void {
  screen?.unmount();
  screen = undefined;
  document.body.replaceChildren();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("location", { assign: () => undefined });
  arrive();
});

afterEach(() => {
  leave();
  Reflect.deleteProperty(navigator, "clipboard");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function settle(milliseconds = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
    await vi.advanceTimersByTimeAsync(0);
  });
  await flushPromises(2);
}

async function mount(): Promise<HTMLElement> {
  screen = mountInCatalogue(
    createElement(StaffKitchensScreen, {
      locale: "ro",
      context: {
        role: "administrator",
        email: "admin@example.test",
        navigation: ["kitchens"],
      },
      segments: STAFF_KITCHEN_SEGMENTS,
      gettingStartedFacts: FIRST_RUN,
    }),
    "ro",
  );
  await settle();
  return screen.container;
}

/** The answer a kitchen count gives, on whichever page was asked for. */
function listOf(total: number, request: RecordedRequest): ServerAnswer {
  const page = Number(request.url.searchParams.get("page"));
  const rows = Math.max(0, Math.min(PAGE_ROWS, total - (page - 1) * PAGE_ROWS));
  return {
    body: wireList(rowsOfPage(page, rows), { total, page }),
  };
}

function choose(page: HTMLElement, segment: StaffKitchenSegment): void {
  click(requireIn<HTMLInputElement>(page, `input[value="${segment}"]`));
}

describe("the panel's words", () => {
  it.each([
    ["ro", roMessages],
    ["ru", ruMessages],
  ] as const)(
    "are the approved ones in %s, key for key",
    (locale, messages) => {
      expect(messages.staffKitchens.gettingStarted).toEqual(
        APPROVED_COPY[locale],
      );
    },
  );
});

describe("the share step under the All segment", () => {
  it.each([
    ["stays hidden when All answers nothing while kitchens were sent", 2, 0],
    [
      "stays when All holds drafts while nothing was sent: a draft is not a kitchen received",
      0,
      2,
    ],
  ])("%s", async (_name, sent, all) => {
    server.script((request) =>
      listOf(
        request.url.searchParams.get("segment") === "sent" ? sent : all,
        request,
      ),
    );
    const page = await mount();
    const isShareDrawn = page.querySelector(SHARE_STEP) !== null;

    choose(page, "all");
    await settle();

    expect(server.requests.at(-1)?.url.searchParams.get("segment")).toBe("all");
    expect(isShareDrawn).toBe(sent === 0);
    expect(page.querySelector(SHARE_STEP) !== null).toBe(sent === 0);
  });
});

describe("a later page of the unfiltered list", () => {
  it("counts too: the share step comes back when page 2 answers that nothing is sent any more", async () => {
    server.script((request) => listOf(LONG_LIST_TOTAL, request));
    const page = await mount();
    expect(page.querySelector(SHARE_STEP)).toBeNull();
    server.script((request) => listOf(0, request));

    click(
      requireIn<HTMLButtonElement>(
        page,
        '[data-testid="staff-kitchens-foot"] button:not([disabled]):not([aria-current])',
      ),
    );
    await settle();

    expect(server.requests.at(-1)?.url.searchParams.get("page")).toBe("2");
    expect(page.querySelector(SHARE_STEP)).not.toBeNull();
  });
});

describe("a first request the person overtakes", () => {
  it("draws no panel from the filtered answer, and draws it once the filter is cleared", async () => {
    server.script(() => "hold");
    const page = await mount();
    server.script((request) => listOf(0, request));

    typeInto(requireIn<HTMLInputElement>(page, 'input[type="search"]'), "ana");
    await settle(SETTLE_MS);

    const lists = server.requests.filter(
      ({ url }) => url.pathname === "/api/staff/kitchens",
    );
    expect(lists.map(isUnfilteredSent)).toEqual([true, false]);
    expect(page.querySelector(PANEL)).toBeNull();

    typeInto(requireIn<HTMLInputElement>(page, 'input[type="search"]'), "");
    await settle(SETTLE_MS);

    expect(page.querySelector(SHARE_STEP)).not.toBeNull();
  });
});

type Outcome = number | "unavailable";

type Action =
  | { readonly control: "segment"; readonly segment: StaffKitchenSegment }
  | { readonly control: "status"; readonly index: number }
  | { readonly control: "search"; readonly text: string }
  | { readonly control: "changed" }
  | { readonly control: "page"; readonly index: number }
  | { readonly control: "retry" };

interface Move {
  readonly action: Action;
  readonly outcome: Outcome;
}

function perform(page: HTMLElement, action: Action): void {
  switch (action.control) {
    case "segment":
      choose(page, action.segment);
      return;
    case "status": {
      const select = page.querySelector("select");
      if (select === null || select.disabled) return;
      act(() => {
        select.selectedIndex = action.index % select.options.length;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      return;
    }
    case "search":
      typeInto(
        requireIn<HTMLInputElement>(page, 'input[type="search"]'),
        action.text,
      );
      return;
    case "changed":
      clickIfDrawn(page, 'input[type="checkbox"]', 0);
      return;
    case "page":
      clickIfDrawn(
        page,
        '[data-testid="staff-kitchens-foot"] button:not([disabled])',
        action.index,
      );
      return;
    case "retry":
      clickIfDrawn(page, 'button[data-tone="primary"]', 0);
      return;
  }
}

function clickIfDrawn(
  page: HTMLElement,
  selector: string,
  index: number,
): void {
  const drawn = allIn(page, selector);
  const control = drawn[index % Math.max(1, drawn.length)];
  if (control !== undefined) click(control);
}

function isUnfilteredSent({ url }: RecordedRequest): boolean {
  const asked = url.searchParams;
  return (
    asked.get("segment") === "sent" &&
    !asked.has("status") &&
    !asked.has("q") &&
    !asked.has("onlyChanged")
  );
}

const outcomes = fc.constantFrom<Outcome>(0, 2, LONG_LIST_TOTAL, "unavailable");

const actions: fc.Arbitrary<Action> = fc.oneof(
  fc.record({
    control: fc.constant("segment" as const),
    segment: fc.constantFrom(...STAFF_KITCHEN_SEGMENTS),
  }),
  fc.record({
    control: fc.constant("status" as const),
    index: fc.nat({ max: 4 }),
  }),
  fc.record({
    control: fc.constant("search" as const),
    text: fc.constantFrom("", "ana"),
  }),
  fc.constant<Action>({ control: "changed" }),
  fc.record({
    control: fc.constant("page" as const),
    index: fc.nat({ max: 3 }),
  }),
  fc.constant<Action>({ control: "retry" }),
);

describe("the share step over every walk through the list", () => {
  it("follows the last unfiltered sent answer alone, and there is no panel before one", async () => {
    const seen = { absent: 0, shared: 0, withoutShare: 0, laterPages: 0 };
    await fc.assert(
      fc.asyncProperty(
        outcomes,
        fc.array(fc.record({ action: actions, outcome: outcomes }), {
          maxLength: 8,
          size: "max",
        }),
        async (first, moves: readonly Move[]) => {
          leave();
          arrive();
          let outcome = first;
          let sent: number | undefined;
          server.script((request) => {
            if (outcome === "unavailable") return UNAVAILABLE_ANSWER;
            if (isUnfilteredSent(request)) sent = outcome;
            return listOf(outcome, request);
          });
          const page = await mount();
          const expectDrawnAsTheModelSays = (): void => {
            const panel = page.querySelector(PANEL);
            const share = page.querySelector(SHARE_STEP);
            expect(panel !== null).toBe(sent !== undefined);
            expect(share !== null).toBe(sent === 0);
            if (panel === null) seen.absent += 1;
            else if (share === null) seen.withoutShare += 1;
            else seen.shared += 1;
          };
          expectDrawnAsTheModelSays();

          for (const move of moves) {
            outcome = move.outcome;
            perform(page, move.action);
            await settle(SETTLE_MS);
            expectDrawnAsTheModelSays();
          }
          seen.laterPages += server.requests.filter(
            ({ url }) => url.searchParams.get("page") === "2",
          ).length;
        },
      ),
      { numRuns: 80 },
    );
    expect(seen.absent).toBeGreaterThan(0);
    expect(seen.shared).toBeGreaterThan(0);
    expect(seen.withoutShare).toBeGreaterThan(0);
    expect(seen.laterPages).toBeGreaterThan(0);
  });
});

describe("the copy button pressed twice before the first write has answered", () => {
  it("reports the last press, which was accepted, when the earlier one is refused after it", async () => {
    const writes: {
      accept: () => void;
      refuse: () => void;
    }[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: () =>
          new Promise<void>((resolve, reject) => {
            writes.push({
              accept: () => {
                resolve();
              },
              refuse: () => {
                reject(new Error("denied"));
              },
            });
          }),
      },
    });
    server.script((request) => listOf(0, request));
    const page = await mount();
    const button = requireIn<HTMLButtonElement>(page, `${SHARE_STEP} button`);

    click(button);
    click(button);
    writes[1]?.accept();
    await settle();
    writes[0]?.refuse();
    await settle();

    expect(writes).toHaveLength(2);
    expect(requireIn(page, `${SHARE_STEP} [role="status"]`).textContent).toBe(
      APPROVED_COPY.ro.shareCopied,
    );
  });
});
