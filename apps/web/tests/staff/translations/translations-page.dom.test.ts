// @vitest-environment happy-dom
//
// „Traduceri”, the page a person actually uses (M14 W5, A5-1 to A5-5): the real page and the real catalogue over a stand-in
// for the panel's routes. What is asserted is what a person sees (the words of the catalogue, read by key) and what the
// page sent, never how the components are built.
import { createTranslator } from "next-intl";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import roMessages from "@/messages/ro.json";
import { TranslationsPage } from "@/staff/translations/translations-page";

import {
  allIn,
  byWords,
  click,
  mountInCatalogue,
  requireIn,
  type MountedScreen,
} from "../../support/render-with-intl";
import { flushPromises } from "../../support/render-hook";
import {
  NO_BADGES,
  answerWith,
  installPanelWorld,
  keyWire,
  pageWire,
  rowWire,
  type PanelWorld,
} from "../../support/translation-panel-world";

const copy = roMessages.staffTranslations;
const say = createTranslator({
  locale: "ro",
  messages: roMessages,
  namespace: "staffTranslations",
});
const WALL_KEY = "room.planWallIssue.tooShort";
const WALL_TEXT_RO = roMessages.room.planWallIssue.tooShort;
const SETTLE_ROUNDS = 8;

let screen: MountedScreen | undefined;
let world: PanelWorld;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  screen?.unmount();
  screen = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function mountPage(page = pageWire([wallRow()])): Promise<HTMLElement> {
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
  await flushPromises(SETTLE_ROUNDS);
  return screen.container;
}

function wallRow(overrides: Parameters<typeof keyWire>[1] = {}) {
  return rowWire([keyWire(WALL_KEY, overrides)]);
}

function fieldOf(container: HTMLElement, locale: "ro" | "ru"): HTMLElement {
  return requireIn(container, `[data-testid="translation-field-${locale}"]`);
}

/** What typing words does to the field: its last run of text becomes `text`, and the field says it changed. */
function typeWords(field: HTMLElement, text: string): void {
  const runs = [...field.childNodes].filter(
    (node) => node.nodeType === Node.TEXT_NODE,
  );
  const last = runs[runs.length - 1];
  act(() => {
    if (last === undefined) field.append(document.createTextNode(text));
    else last.textContent = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function leave(field: HTMLElement): void {
  act(() => {
    field.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
}

async function settle(): Promise<void> {
  await flushPromises(SETTLE_ROUNDS);
}

function chipsIn(field: HTMLElement): HTMLElement[] {
  return allIn(field, "[data-chip-kind]");
}

describe("A5-1 a chip is locked, and a missing one stops the save", () => {
  it("draws each value the application fills in as an atom the caret cannot enter", async () => {
    const container = await mountPage();

    const chips = chipsIn(fieldOf(container, "ro"));

    expect(chips).toHaveLength(1);
    expect(chips[0]?.getAttribute("contenteditable")).toBe("false");
    expect(chips[0]?.getAttribute("aria-readonly")).toBe("true");
    expect(chips[0]?.textContent).toBe("wall");
  });

  it("names a chip that was deleted, offers it back, and sends nothing while it is gone", async () => {
    const container = await mountPage();
    const field = fieldOf(container, "ro");

    act(() => {
      chipsIn(field)[0]?.remove();
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    leave(field);
    await settle();

    expect(
      requireIn(container, '[data-testid="translation-field-alert"]')
        .textContent,
    ).toContain(say("missingValue", { name: "wall" }));
    expect(
      byWords(container, "button", say("insertValue", { name: "wall" })),
    ).toBeTruthy();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(world.writes()).toEqual([]);
  });

  it("puts the chip back where it stood, and sends the whole text, chip and words", async () => {
    const container = await mountPage();
    const field = fieldOf(container, "ro");
    act(() => {
      chipsIn(field)[0]?.remove();
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });

    click(byWords(container, "button", say("insertValue", { name: "wall" })));
    typeWords(field, " e prea scurt");
    leave(field);
    await settle();

    expect(
      container.querySelector('[data-testid="translation-field-alert"]'),
    ).toBeNull();
    const [sent] = world.writes();
    expect(sent?.method).toBe("PUT");
    expect(sent?.body).toMatchObject({
      kind: "set",
      locale: "ro",
      key: WALL_KEY,
      text: "{wall} e prea scurt",
    });
  });

  it("does not take an element that merely looks like a chip for one", async () => {
    const container = await mountPage();
    const field = fieldOf(container, "ro");
    const lookalike = document.createElement("span");
    lookalike.setAttribute("data-chip-kind", "argument");
    lookalike.setAttribute("contenteditable", "false");
    lookalike.textContent = "wall";

    act(() => {
      chipsIn(field)[0]?.remove();
      field.prepend(lookalike);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    leave(field);
    await settle();

    expect(
      requireIn(container, '[data-testid="translation-field-alert"]')
        .textContent,
    ).toContain(say("missingValue", { name: "wall" }));
    expect(world.writes()).toEqual([]);
  });

  it("sends a save with the state of the key it was made from, and reads the row again after it", async () => {
    const container = await mountPage();
    const field = fieldOf(container, "ro");

    typeWords(field, " is very short");
    leave(field);
    await settle();

    const [sent] = world.writes();
    expect(sent?.body).toEqual({
      kind: "set",
      locale: "ro",
      key: WALL_KEY,
      text: "{wall} is very short",
      expected: {
        ro: WALL_TEXT_RO,
        ru: keyWire(WALL_KEY).texts.ru,
        reference: null,
      },
    });
    const rowReads = world.sent.filter(
      (request) =>
        request.method === "GET" && request.search.get("row") === WALL_KEY,
    );
    expect(rowReads).toHaveLength(1);
  });

  it("sends nothing for a text that was not changed", async () => {
    const container = await mountPage();
    const field = fieldOf(container, "ro");

    typeWords(field, " prea scurt");
    leave(field);
    await settle();

    expect(world.writes()).toEqual([]);
  });
});

describe("A5-3 the other language is announced before the save", () => {
  it("says Russian will be marked when Romanian is edited, and sends nothing yet", async () => {
    const container = await mountPage();

    typeWords(fieldOf(container, "ro"), " is very short");
    await settle();

    expect(
      requireIn(container, '[data-testid="translation-field-warning"]')
        .textContent,
    ).toBe(
      copy.otherLanguageWarning.replace("{languageOn}", copy.languageOnRu),
    );
    expect(world.writes()).toEqual([]);
  });

  it("says Romanian will be marked when Russian is edited", async () => {
    const container = await mountPage();

    typeWords(fieldOf(container, "ru"), " слишком короткая!");
    await settle();

    expect(
      requireIn(container, '[data-testid="translation-field-warning"]')
        .textContent,
    ).toBe(
      copy.otherLanguageWarning.replace("{languageOn}", copy.languageOnRo),
    );
  });

  it("says nothing for a text that was not changed", async () => {
    const container = await mountPage();

    typeWords(fieldOf(container, "ro"), " prea scurt");
    await settle();

    expect(
      container.querySelector('[data-testid="translation-field-warning"]'),
    ).toBeNull();
  });
});

describe("A5-4 a save that did not happen keeps what was typed", () => {
  it("keeps the typed words and offers the retry button when the connection broke", async () => {
    const container = await mountPage();
    world.answerDraft = () => answerWith(503, { status: "unavailable" });
    const field = fieldOf(container, "ro");

    typeWords(field, " is very short");
    leave(field);
    await settle();

    expect(field.textContent).toBe("wall is very short");
    expect(
      requireIn(container, '[data-testid="translation-save-failed"]')
        .textContent,
    ).toContain(copy.saveFailed);
    expect(byWords(container, "button", copy.retry)).toBeTruthy();
  });

  it("sends the same words again on retry, and then says they are saved", async () => {
    const container = await mountPage();
    world.answerDraft = () => answerWith(503, { status: "unavailable" });
    const field = fieldOf(container, "ro");
    typeWords(field, " is very short");
    leave(field);
    await settle();
    world.answerDraft = () =>
      answerWith(200, { status: "saved", draftRevision: "R2R2R2R2R2R2R2R2" });

    click(byWords(container, "button", copy.retry));
    await settle();

    expect(
      world.writes().map((request) => (request.body as { text: string }).text),
    ).toEqual(["{wall} is very short", "{wall} is very short"]);
    expect(
      requireIn(container, '[data-testid="translation-saved"]').textContent,
    ).toContain(copy.saved);
  });

  it("keeps the typed words and says the key moved, when the server answers changed-meanwhile", async () => {
    const container = await mountPage();
    world.answerDraft = () => answerWith(409, { status: "changed-meanwhile" });
    const field = fieldOf(container, "ro");

    typeWords(field, " is very short");
    leave(field);
    await settle();

    expect(field.textContent).toBe("wall is very short");
    expect(
      requireIn(container, '[data-testid="translation-save-failed"]')
        .textContent,
    ).toContain(copy.answers.changedMeanwhile);
  });

  it("words the server's refusal of a text with the panel's own sentence, and keeps the text", async () => {
    const container = await mountPage();
    world.answerDraft = () =>
      answerWith(422, { status: "refused", code: "new-link-or-address" });
    const field = fieldOf(container, "ro");

    typeWords(field, " is very short");
    leave(field);
    await settle();

    expect(field.textContent).toBe("wall is very short");
    expect(
      requireIn(container, '[data-testid="translation-save-failed"]')
        .textContent,
    ).toContain(copy.refusals.newLinkOrAddress);
  });
});

describe("A5-5 a status is words, and the publish button waits for something to publish", () => {
  it("writes each badge a row carries, never colour alone", async () => {
    const container = await mountPage(
      pageWire([
        rowWire([keyWire(WALL_KEY)], {
          badges: {
            isUnpublished: true,
            reviewReasons: ["file", "other-language"],
            isMissing: true,
          },
        }),
      ]),
    );

    const badges = allIn(container, "[data-kind]").map(
      (badge) => badge.textContent,
    );

    expect(badges).toEqual(
      expect.arrayContaining([
        copy.badgeUnpublished,
        copy.badgeReview,
        copy.badgeMissing,
      ]),
    );
  });

  it("draws no badge on a row that is as the live site is", async () => {
    const container = await mountPage(
      pageWire([rowWire([keyWire(WALL_KEY)], { badges: NO_BADGES })]),
    );

    expect(
      allIn(container, "span[data-kind]").map((badge) => badge.textContent),
    ).toEqual([]);
  });

  it("disables the publish button at nothing to publish", async () => {
    const container = await mountPage(
      pageWire([wallRow()], { pendingCount: 0 }),
    );

    const button = requireIn<HTMLButtonElement>(
      container,
      '[data-testid="translations-publish-button"]',
    );

    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe(copy.publishButton);
  });

  it("counts what is waiting on the publish button and enables it", async () => {
    const container = await mountPage(
      pageWire([wallRow()], { pendingCount: 3 }),
    );

    const button = requireIn<HTMLButtonElement>(
      container,
      '[data-testid="translations-publish-button"]',
    );

    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe(say("publishButtonCount", { count: 3 }));
  });

  it("shows a status filter's count beside its name", async () => {
    const container = await mountPage(
      pageWire([wallRow()], {
        counts: { all: 760, unpublished: 7, review: 9, missing: 78 },
      }),
    );

    const pressed = allIn(
      container,
      '[aria-label="' + copy.statusFilterLabel + '"] button',
    ).map((button) => button.textContent);

    expect(pressed).toEqual([
      `${say("statusAll")}760`,
      `${say("statusUnpublished")}7`,
      `${say("statusReview")}9`,
      `${say("statusMissing")}78`,
    ]);
  });
});
