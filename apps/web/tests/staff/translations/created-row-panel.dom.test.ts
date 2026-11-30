// @vitest-environment happy-dom
//
// A Catalog row in „Traduceri” (M14 W6): its words are read raw, so syntax in them is a character and not a chip, and its
// Russian, which has no text yet (Lipsă), opens as an empty field that can be written. The page asks of the server what the
// server would; here the server is a stand-in and what is asserted is what a person sees and what the page sent.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkFields } from "@/staff/translations/field-check";
import { fieldedTextOf } from "@/staff/translations/field-model";
import { TranslationsPage } from "@/staff/translations/translations-page";
import { createdRowKeyOf } from "@/translations/created-row-keys";

import {
  mountInCatalogue,
  requireIn,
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

const ROW_ID = "ClassTier000000000001";
const KEY = createdRowKeyOf(ROW_ID, "name");
const AUTHORED = "Clasa {GTV} d'Or";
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

/** The Catalog row as the read model sends it: Romanian is the authored word, Russian has no text. */
function catalogRow() {
  const wire = keyWire("room.title", {
    key: KEY,
    reading: "raw",
    texts: { ro: AUTHORED, ru: null },
    deployed: { ro: AUTHORED, ru: null },
    badges: {
      ro: NO_BADGES,
      ru: { isUnpublished: false, reviewReasons: [], isMissing: true },
    },
  });
  return rowWire([wire], {
    id: KEY,
    group: "catalog",
    groupLabel: "Catalog",
    where: "Catalog › Clasa GTV",
  });
}

async function mountPage(): Promise<HTMLElement> {
  world = installPanelWorld(pageWire([catalogRow()]));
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

function fieldOf(container: HTMLElement, locale: "ro" | "ru"): HTMLElement {
  return requireIn(container, `[data-testid="translation-field-${locale}"]`);
}

function typeWords(field: HTMLElement, text: string): void {
  act(() => {
    field.textContent = text;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function leave(field: HTMLElement): void {
  act(() => {
    field.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
}

describe("a Catalog row's words are read raw", () => {
  it("is one field of words for a text with syntax in it: no chip, nothing to lose", () => {
    const fielded = fieldedTextOf(AUTHORED, "ro", "raw");

    expect(fielded.fields).toHaveLength(1);
    expect(fielded.fields[0]?.segments).toEqual([
      { kind: "words", text: AUTHORED },
    ]);
  });

  it("is a text no ICU parser takes as one field of words as well, and a catalogue message is still read as ICU", () => {
    expect(() => fieldedTextOf("Clasa {A", "ro")).toThrow();
    expect(fieldedTextOf("Clasa {A", "ro", "raw").fields).toHaveLength(1);
    const message = fieldedTextOf("Clasa {GTV}", "ro");

    expect(
      message.fields[0]?.segments.some(({ kind }) => kind === "chip"),
    ).toBe(true);
  });

  it("checks what is typed as raw text: syntax is fine; a blank text and a new address are refused", () => {
    const fielded = fieldedTextOf("", "ru", "raw");
    const check = (typed: string) =>
      checkFields({
        fielded,
        edited: new Map([["root", [{ kind: "words", text: typed }]]]),
        locale: "ru",
        key: KEY,
        shownText: "",
        deployedText: "",
        reading: "raw",
      });

    expect(check("Класс {GTV} <b>").problem).toBeUndefined();
    expect(check("   ").problem).toEqual({ kind: "refused", code: "empty" });
    expect(check("see https://x.example").problem).toEqual({
      kind: "refused",
      code: "new-link-or-address",
    });
  });
});

describe("a Catalog row on the page", () => {
  it("opens its missing Russian as a field that can be written, and sends the typed text as a set over no base", async () => {
    const container = await mountPage();
    const russian = fieldOf(container, "ru");

    expect(russian.textContent).toBe("");
    typeWords(russian, "Класс {GTV} <b>");
    leave(russian);
    await flushPromises(SETTLE_ROUNDS);

    const [sent] = world.writes();
    expect(sent?.method).toBe("PUT");
    expect(sent?.body).toMatchObject({
      kind: "set",
      locale: "ru",
      key: KEY,
      text: "Класс {GTV} <b>",
      expected: { ro: AUTHORED, ru: null },
    });
  });

  it("shows its Romanian, syntax and all, as the one word it is", async () => {
    const container = await mountPage();

    expect(fieldOf(container, "ro").textContent).toBe(AUTHORED);
    expect(
      container.querySelector(
        '[data-testid="translation-field-ro"] [data-chip-kind]',
      ),
    ).toBeNull();
  });
});
