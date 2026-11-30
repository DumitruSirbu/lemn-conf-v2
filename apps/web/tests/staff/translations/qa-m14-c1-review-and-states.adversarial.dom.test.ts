// @vitest-environment happy-dom
//
// M14 C1: the frames of „Traduceri” that `translations-page.dom.test.ts` and `translations-panel.dom.test.ts` do not draw:
// the „De revizuit” blocks under a row (both kinds, alone and together, and what each button sends), the loading frame, and
// the three empty frames (an empty filter, an empty „Lipsă” filter, a search with no result). What a person sees is read from
// the catalogue by key; what the page sent is read from the stand-in for the routes.
import { createTranslator } from "next-intl";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import roMessages from "@/messages/ro.json";
import type { PanelKeyWire, PanelReviewWire } from "@/translations/panel-wire";
import { TranslationsPage } from "@/staff/translations/translations-page";

import {
  allIn,
  byWords,
  click,
  mountInCatalogue,
  requireIn,
  typeInto,
  type MountedScreen,
} from "../../support/render-with-intl";
import { flushPromises } from "../../support/render-hook";
import {
  NO_BADGES,
  installPanelWorld,
  keyWire,
  pageWire,
  rowWire,
  type PanelWorld,
} from "../../support/translation-panel-world";

const say = createTranslator({
  locale: "ro",
  messages: roMessages,
  namespace: "staffTranslations",
});
const KEY = "accountLogin.forgot";
const FILE_NOW = roMessages.accountLogin.forgot;
const FILE_BEFORE = "An older file text";
const MY_EDIT = "My edit of the wall text";
const SETTLE_ROUNDS = 8;
const ARRIVAL_NOTE = "An earlier Romanian text";
const SEARCH_SETTLE_MS = 600;

let screen: MountedScreen | undefined;
let world: PanelWorld;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function mountPage(
  page: ReturnType<typeof pageWire>,
  options: { readonly settles: boolean } = { settles: true },
): Promise<HTMLElement> {
  world = installPanelWorld(page);
  screen = mountInCatalogue(
    createElement(
      "main",
      null,
      createElement(TranslationsPage, {
        locale: "ro",
        navigation: ["kitchens"],
      }),
    ),
    "ro",
  );
  if (options.settles) await flushPromises(SETTLE_ROUNDS);
  return screen.container;
}

function byPrefix(
  container: HTMLElement,
  selector: string,
  prefix: string,
): HTMLElement {
  const found = allIn(container, selector).find((candidate) =>
    candidate.textContent.startsWith(prefix),
  );
  if (found === undefined)
    throw new Error(`nothing under ${selector} starts with ${prefix}`);
  return found;
}

const FILE_REVIEW: PanelReviewWire = {
  reasons: ["file"],
  file: { before: FILE_BEFORE, now: FILE_NOW, mine: MY_EDIT },
  other: null,
};

const OTHER_REVIEW: PanelReviewWire = {
  reasons: ["other-language"],
  file: null,
  other: { language: "ro", before: ARRIVAL_NOTE, now: FILE_NOW },
};

function reviewedRow(review: Partial<PanelKeyWire["review"]>) {
  const reasonsOf = (locale: "ro" | "ru") => review[locale]?.reasons ?? [];
  const key = keyWire(KEY, {
    review: { ro: null, ru: null, ...review },
    badges: {
      ro: { ...NO_BADGES, reviewReasons: reasonsOf("ro") },
      ru: { ...NO_BADGES, reviewReasons: reasonsOf("ru") },
    },
  });
  return rowWire([key], {
    badges: {
      ...NO_BADGES,
      reviewReasons: [...new Set([...reasonsOf("ro"), ...reasonsOf("ru")])],
    },
  });
}

describe("„De revizuit” because a developer changed the file under an edit (frame 1, section 4 rule 3)", () => {
  it("shows the file text before and now side by side, the edit, and the two choices, under the row", async () => {
    const container = await mountPage(
      pageWire([reviewedRow({ ro: FILE_REVIEW })]),
    );

    const block = requireIn(container, '[data-testid="translation-review"]');
    expect(block.textContent).toContain(FILE_BEFORE);
    expect(block.textContent).toContain(FILE_NOW);
    expect(block.textContent).toContain(MY_EDIT);
    expect(block.textContent).toContain(say("review.fileWhy"));
    expect(block.textContent).toContain(say("review.before"));
    expect(block.textContent).toContain(say("review.now"));
    expect(allIn(block, "button").map((button) => button.textContent)).toEqual([
      say("review.keepMine"),
      say("review.useFiles"),
    ]);
    expect(container.textContent).toContain(say("badgeReview"));
  });

  it("sends a keep for the keep-mine button and a reset for the use-the-files button, each for the flagged language", async () => {
    const container = await mountPage(
      pageWire([reviewedRow({ ro: FILE_REVIEW })]),
    );

    click(byWords(container, "button", say("review.keepMine")));
    await flushPromises(SETTLE_ROUNDS);
    click(byWords(container, "button", say("review.useFiles")));
    await flushPromises(SETTLE_ROUNDS);

    expect(world.writes().map((write) => write.body)).toMatchObject([
      { kind: "keep", locale: "ro", key: KEY },
      { kind: "reset", locale: "ro", key: KEY },
    ]);
    expect(world.writes().every((write) => write.method === "PUT")).toBe(true);
  });
});

describe("„De revizuit” because the other language changed (section 4 rule 4)", () => {
  it("shows what the other language said and says now, with one button that confirms the flagged language", async () => {
    const container = await mountPage(
      pageWire([reviewedRow({ ru: OTHER_REVIEW })]),
    );

    const block = requireIn(container, '[data-testid="translation-review"]');
    expect(block.textContent).toContain(say("review.otherWhy"));
    expect(block.textContent).toContain(ARRIVAL_NOTE);
    expect(block.textContent).toContain(FILE_NOW);
    expect(block.textContent).toContain(say("review.nowOther"));
    expect(allIn(block, "button").map((button) => button.textContent)).toEqual([
      say("review.stillValid"),
    ]);

    click(byWords(container, "button", say("review.stillValid")));
    await flushPromises(SETTLE_ROUNDS);

    expect(world.writes().map((write) => write.body)).toMatchObject([
      { kind: "confirm", locale: "ru", key: KEY },
    ]);
  });

  it("draws both kinds together when both hold, each with its own buttons", async () => {
    const container = await mountPage(
      pageWire([
        reviewedRow({
          ro: {
            ...FILE_REVIEW,
            reasons: ["file", "other-language"],
            other: OTHER_REVIEW.other,
          },
        }),
      ]),
    );

    const parts = allIn(
      container,
      '[data-testid="translation-review"] section',
    );
    expect(parts.map((part) => part.getAttribute("data-kind"))).toEqual([
      "file",
      "other",
    ]);
  });

  it("draws nothing under a row whose key is not flagged", async () => {
    const container = await mountPage(pageWire([rowWire([keyWire(KEY)])]));

    expect(allIn(container, '[data-testid="translation-review"]')).toEqual([]);
    expect(allIn(container, '[data-kind="review"]')).toEqual([]);
  });
});

describe("the frames of a list with nothing to show", () => {
  it("draws the loading frame, hidden from the eye's tree and announced as words, before the first answer", async () => {
    const container = await mountPage(pageWire([rowWire([keyWire(KEY)])]), {
      settles: false,
    });

    expect(
      requireIn(
        container,
        '[data-testid="translations-skeleton"]',
      ).getAttribute("aria-hidden"),
    ).toBe("true");
    expect(allIn(container, '[data-testid="translation-row"]')).toEqual([]);

    await flushPromises(SETTLE_ROUNDS);

    expect(allIn(container, '[data-testid="translations-skeleton"]')).toEqual(
      [],
    );
    expect(allIn(container, '[data-testid="translation-row"]')).toHaveLength(1);
  });

  it("says no text matches the filters, with no clear-search button, when the list is empty and nothing was typed", async () => {
    const container = await mountPage(
      pageWire([], {
        counts: { all: 40, unpublished: 0, review: 0, missing: 0 },
      }),
    );

    const empty = requireIn(container, '[data-testid="translations-empty"]');
    expect(empty.textContent).toContain(say("states.emptyFilterTitle"));
    expect(empty.textContent).toContain(say("states.emptyFilterBody"));
    expect(allIn(empty, "button")).toEqual([]);
    expect(allIn(container, '[data-testid="translation-row"]')).toEqual([]);
  });

  it("names the typed words and offers to clear the search, when a search finds nothing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const container = await mountPage(pageWire([rowWire([keyWire(KEY)])]));
    world.page = pageWire([]);

    typeInto(
      requireIn<HTMLInputElement>(container, 'input[type="search"]'),
      "zzzz",
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SEARCH_SETTLE_MS);
    });
    await flushPromises(SETTLE_ROUNDS);

    const empty = requireIn(container, '[data-testid="translations-empty"]');
    expect(empty.textContent).toContain(
      say("states.emptySearchTitle", { query: "zzzz" }),
    );
    expect(empty.textContent).toContain(say("states.emptySearchBody"));
    expect(allIn(empty, "button").map((button) => button.textContent)).toEqual([
      say("searchClear"),
    ]);
  });

  it("says no translation is missing, in the chosen group, when the missing filter holds nothing", async () => {
    const container = await mountPage(pageWire([rowWire([keyWire(KEY)])]));
    world.page = pageWire([]);

    click(byPrefix(container, '[role="radio"], button', say("statusMissing")));
    await flushPromises(SETTLE_ROUNDS);

    const empty = requireIn(container, '[data-testid="translations-empty"]');
    expect(empty.textContent).toContain(say("states.emptyMissingTitle"));
  });
});
