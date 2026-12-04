// @vitest-environment happy-dom
//
// **Adversarial QA — wave 7F2 slice S5, 1C beside a field that does not read.**
//
// The model file proves the plan and the parser agree about a missing wall. This file drives the
// real `RoomScreen` — shape rows, keystrokes, pauses, deep links and the URL echo — and after every step
// reads what is painted:
//
// - the picture draws a pin for exactly the walls the chosen shape asks for, each filled exactly when its
//   input reads as a length, and the picture is the chosen shape's;
// - no field reason, `aria-invalid`, red pin, room reason or 1C note is on screen while a field the shape
//   asks for does not read;
// - the picture never changes size.
import { fc } from "@fast-check/vitest";
import {
  APPROVED_ROOM_POLICY,
  type RoomPolicy,
  type RoomShape,
} from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const browser = vi.hoisted(() => ({
  pathname: "/ro/configurator/room",
  search: "",
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => browser.pathname,
  useSearchParams: () => new URLSearchParams(browser.search),
  useRouter: () => ({
    push: browser.push,
    replace: browser.replace,
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
  }),
}));

import { parseMillimetres } from "@/room/parse-millimetres";
import type { RoomLengthField } from "@/room/room-draft";
import { URL_SETTLE_MS } from "@/room/room-query-sync";
import { RoomScreen } from "@/room/room-screen";
import { requiredFieldsFor } from "@/room/room-url-state";

import { CATALOGUES } from "../support/catalogues";
import { policyWithoutU } from "../support/policy-without-u";

const SHAPES: readonly RoomShape[] = ["linear", "L", "U"];
const WALL_FIELDS: readonly RoomLengthField[] = ["wallA", "wallB", "wallC"];
const LETTER_OF_FIELD: Readonly<Record<string, string>> = {
  wallA: "A",
  wallB: "B",
  wallC: "C",
};

const A_FILLED_L = "shape=L&wallA=3.6&wallB=2.4&height=2.6&direction=left";
const A_FILLED_U =
  "shape=U&wallA=3.6&wallB=2.4&wallC=1.2&height=2.6&direction=right";
const A_ONE_C_L = "shape=L&wallA=3.6&wallB=0.45&height=2.6&direction=left";

// ---------------------------------------------------------------------------------------------
// Harness — `qa-7f2-s4-shape-refusal.adversarial.dom.test.ts`'s, restated
// ---------------------------------------------------------------------------------------------

let container: HTMLDivElement;
let root: Root;
let screenPolicy: RoomPolicy = APPROVED_ROOM_POLICY;

function theScreen(): ReactElement {
  return createElement(NextIntlClientProvider, {
    children: createElement(RoomScreen, { policy: screenPolicy }),
    locale: CATALOGUES[0][0],
    messages: CATALOGUES[0][1],
    timeZone: "Europe/Chisinau",
  });
}

function arriveAt(search: string): void {
  browser.search = new URLSearchParams(search).toString();
  act(() => {
    root.render(theScreen());
  });
}

function searchOf(href: string): string {
  const questionMark = href.indexOf("?");
  return questionMark === -1 ? "" : href.slice(questionMark + 1);
}

function maybeAt(testId: string): HTMLElement | null {
  const element = container.querySelector(`[data-testid="${testId}"]`);
  return element instanceof HTMLElement ? element : null;
}

function elementAt(testId: string): HTMLElement {
  const element = maybeAt(testId);
  if (element === null) throw new Error(`the screen draws no ${testId}`);
  return element;
}

function inputAt(testId: string): HTMLInputElement {
  const input = elementAt(testId);
  if (!(input instanceof HTMLInputElement))
    throw new Error(`${testId} is not an input`);
  return input;
}

function type(field: RoomLengthField, text: string): void {
  act(() => {
    const input = inputAt(`room-length-${field}`);
    Reflect.set(HTMLInputElement.prototype, "value", text, input);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function click(testId: string): void {
  act(() => {
    elementAt(testId).click();
  });
}

function advance(milliseconds: number): void {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
}

function shapeOnScreen(): RoomShape {
  const chosen = SHAPES.find((shape) => inputAt(`room-shape-${shape}`).checked);
  if (chosen === undefined) throw new Error("no shape is chosen");
  return chosen;
}

function pinElements(): readonly HTMLElement[] {
  return [
    ...container.querySelectorAll<HTMLElement>(
      "[data-testid^='room-picture-pin-']",
    ),
  ];
}

function pinLetters(): readonly string[] {
  return pinElements().map((pin) =>
    (pin.dataset.testid ?? "").replace("room-picture-pin-", ""),
  );
}

/** Whether a pin shows its wall's length rather than the invitation to add one. */
function isPinFilled(letter: string): boolean {
  const value = elementAt(`room-picture-pin-${letter}`).querySelector(
    "[data-filled]",
  );
  return value?.getAttribute("data-filled") === "true";
}

function flaggedPinLetters(): readonly string[] {
  return pinElements()
    .filter((pin) => pin.dataset.flagged === "true")
    .map((pin) => (pin.dataset.testid ?? "").replace("room-picture-pin-", ""));
}

/** The picture the chosen shape is drawn with, which an L takes from the corner's side. */
function expectedPictureName(): string {
  const shape = shapeOnScreen();
  if (shape !== "L") return shape === "U" ? "u" : "linear";
  return inputAt("room-corner-control-right").checked ? "l-right" : "l-left";
}

function pictureName(): string {
  const source = elementAt("room-picture-image").getAttribute("src") ?? "";
  return source.replace(/^.*\//, "").replace(/\.webp$/, "");
}

function pictureSize(): string {
  const image = elementAt("room-picture-image");
  return `${image.getAttribute("width") ?? ""}x${image.getAttribute("height") ?? ""}`;
}

/** The walls the shape on screen asks for, read off the inputs as the customer sees them. */
function wallsAskedFor(): readonly RoomLengthField[] {
  return requiredFieldsFor(shapeOnScreen()).filter((field) =>
    WALL_FIELDS.includes(field),
  );
}

function doesEveryAskedFieldRead(): boolean {
  return requiredFieldsFor(shapeOnScreen()).every(
    (field) => parseMillimetres(inputAt(`room-length-${field}`).value).ok,
  );
}

function oneCSurfacesOnScreen(): readonly string[] {
  const shown: string[] = [];
  if (container.querySelector("[data-testid^='room-length-reason-']"))
    shown.push("a field reason");
  if (container.querySelector("[aria-invalid='true']"))
    shown.push("aria-invalid");
  if (flaggedPinLetters().length > 0) shown.push("a red pin");
  if (maybeAt("room-room-reason")) shown.push("a room reason");
  if (maybeAt("room-presets-after-valid")) shown.push("the 1C note");
  return shown;
}

function expectThePictureToMatchTheInputs(detail: string): void {
  const letters = wallsAskedFor().map((field) => LETTER_OF_FIELD[field]);
  expect(pinLetters(), detail).toEqual(letters);
  for (const field of wallsAskedFor()) {
    expect(
      isPinFilled(LETTER_OF_FIELD[field] ?? ""),
      `${detail} ${field}`,
    ).toBe(parseMillimetres(inputAt(`room-length-${field}`).value).ok);
  }
  expect(pictureName(), detail).toBe(expectedPictureName());
  if (!doesEveryAskedFieldRead()) {
    expect(oneCSurfacesOnScreen(), detail).toEqual([]);
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  browser.push.mockClear();
  browser.replace.mockClear();
  browser.replace.mockImplementation((href: string) => {
    arriveAt(searchOf(href));
  });
  browser.search = "";
  screenPolicy = APPROVED_ROOM_POLICY;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------------------------
// Sequences
// ---------------------------------------------------------------------------------------------

const TEXTS = [
  "",
  "0",
  "000",
  "3,6",
  "3600mm",
  "8",
  "450",
  "2600",
  "3600",
  "6500",
  "12345678901234567",
] as const;

const ARRIVALS = [
  A_FILLED_L,
  A_FILLED_U,
  A_ONE_C_L,
  "shape=U&wallA=3.6&wallB=2.4&height=2.6&direction=left",
  "shape=L&wallA=3.6&wallC=2.4&height=2.6&direction=left",
  "shape=linear&wallA=3.6&height=2.6",
  "shape=L&wallA=abc&wallB=2.4&height=2.6&direction=left",
];

type Step =
  | {
      readonly kind: "type";
      readonly field: RoomLengthField;
      readonly text: string;
    }
  | { readonly kind: "wait"; readonly milliseconds: number }
  | { readonly kind: "shape"; readonly shape: RoomShape }
  | { readonly kind: "arrive"; readonly search: string };

const stepArbitrary: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({
      kind: fc.constant("type" as const),
      field: fc.constantFrom<RoomLengthField>(
        "wallA",
        "wallB",
        "wallC",
        "height",
      ),
      text: fc.constantFrom(...TEXTS),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("wait" as const),
      milliseconds: fc.constantFrom(50, URL_SETTLE_MS, 1000),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("shape" as const),
      shape: fc.constantFrom(...SHAPES),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("arrive" as const),
      search: fc.constantFrom(...ARRIVALS),
    }),
  },
);

function runStep(step: Step): void {
  if (step.kind === "type") {
    if (!requiredFieldsFor(shapeOnScreen()).includes(step.field)) return;
    type(step.field, step.text);
  } else if (step.kind === "wait") {
    advance(step.milliseconds);
  } else if (step.kind === "shape") {
    click(`room-shape-${step.shape}`);
  } else {
    arriveAt(step.search);
  }
}

describe("the picture follows the inputs on screen at every step", () => {
  it("draws the shape's whole set of pins, each filled as its input reads, shows no 1C beside an unread field, and keeps its size", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(A_FILLED_L, A_FILLED_U, A_ONE_C_L, "shape=L"),
        fc.array(stepArbitrary, { minLength: 1, maxLength: 14 }),
        (start, steps) => {
          act(() => {
            root.unmount();
          });
          root = createRoot(container);
          arriveAt(start);
          const size = pictureSize();
          expectThePictureToMatchTheInputs(JSON.stringify({ start, steps }));

          for (const step of steps) {
            runStep(step);
            const detail = JSON.stringify({ start, steps, step });

            expectThePictureToMatchTheInputs(detail);
            expect(pictureSize(), detail).toBe(size);
          }
        },
      ),
      { numRuns: 120 },
    );
  });
});

describe("a shape switched with values present", () => {
  it("keeps the typed lengths and shows wall C's pin empty when a filled L is switched to U, at once and after the pause", () => {
    arriveAt(A_FILLED_L);
    expect(pinLetters()).toEqual(["A", "B"]);
    expect(isPinFilled("A") && isPinFilled("B")).toBe(true);

    click("room-shape-U");
    expect(pinLetters()).toEqual(["A", "B", "C"]);
    expect(isPinFilled("C")).toBe(false);
    expect(oneCSurfacesOnScreen()).toEqual([]);
    advance(1000);
    expect(isPinFilled("C")).toBe(false);
    expect(oneCSurfacesOnScreen()).toEqual([]);
    expect(inputAt("room-length-wallA").value).toBe("3600");
  });

  it("draws a filled U switched to L as A and B only", () => {
    arriveAt(A_FILLED_U);
    expect(pinLetters()).toEqual(["A", "B", "C"]);

    click("room-shape-L");
    advance(1000);

    expect(pinLetters()).toEqual(["A", "B"]);
    expect(maybeAt("room-length-wallC")).toBeNull();
    expect(isPinFilled("A") && isPinFilled("B")).toBe(true);
  });

  it("shows wall B's pin empty when a linear room is switched to L while wall B is empty", () => {
    arriveAt("shape=linear&wallA=3.6&height=2.6");
    expect(pinLetters()).toEqual(["A"]);

    click("room-shape-L");

    expect(pinLetters()).toEqual(["A", "B"]);
    expect(isPinFilled("B")).toBe(false);
    expect(oneCSurfacesOnScreen()).toEqual([]);
  });

  it("shows nothing of 1C mid-burst: a keystroke into wall B, then the U shape before the pause ends", () => {
    arriveAt(A_FILLED_L);
    type("wallB", "240");
    click("room-shape-U");

    expect(isPinFilled("C")).toBe(false);
    expect(oneCSurfacesOnScreen()).toEqual([]);
    advance(50);
    expect(isPinFilled("C")).toBe(false);

    type("wallC", "1200");
    expect(pinLetters()).toEqual(["A", "B", "C"]);
    expect(isPinFilled("C")).toBe(true);
  });
});

describe("1C never stands beside an unread field", () => {
  it.each(["wallA", "wallB"] as const)(
    "clears the red pin and the reasons once %s of a 1C room is emptied, mid-burst and after",
    (field) => {
      arriveAt(A_ONE_C_L);
      advance(1000);
      expect(oneCSurfacesOnScreen()).toContain("a red pin");

      type(field, "");
      expect(isPinFilled(LETTER_OF_FIELD[field] ?? "")).toBe(false);
      expect(oneCSurfacesOnScreen()).toEqual([]);

      advance(1000);
      expect(oneCSurfacesOnScreen()).toEqual([]);
    },
  );

  // Census W19: the approved policy states the U (M7B U6), so this room is field-judged there — see
  // the next test — and the shape refusal is read under a policy that states no U.
  it("shows a filled U's refusal with every pin filled, and the pin empty once C is cleared, marking nothing", () => {
    screenPolicy = policyWithoutU();
    arriveAt("shape=U&wallA=0.8&wallB=7&wallC=0.05&height=1.5&direction=left");
    expect(pinLetters()).toEqual(["A", "B", "C"]);
    expect(isPinFilled("C")).toBe(true);
    expect(maybeAt("room-shape-refusal")).not.toBeNull();
    // A filled U is 1C on its shape, so frame 1C's note is correctly shown (criterion 11); its fields
    // are not judged, so nothing else of 1C is.
    expect(oneCSurfacesOnScreen()).toEqual(["the 1C note"]);

    type("wallC", "");

    expect(isPinFilled("C")).toBe(false);
    expect(maybeAt("room-shape-refusal")).not.toBeNull();
    expect(oneCSurfacesOnScreen()).toEqual([]);
  });

  it("judges the same U field by field under the approved policy, and shows none of 1C once C is cleared", () => {
    arriveAt("shape=U&wallA=0.8&wallB=7&wallC=0.05&height=1.5&direction=left");
    expect(pinLetters()).toEqual(["A", "B", "C"]);
    expect(maybeAt("room-shape-refusal")).toBeNull();
    expect(oneCSurfacesOnScreen()).toEqual([
      "a field reason",
      "aria-invalid",
      "a red pin",
      "the 1C note",
    ]);
    expect(flaggedPinLetters()).toEqual(["A", "B", "C"]);

    type("wallC", "");

    expect(isPinFilled("C")).toBe(false);
    expect(oneCSurfacesOnScreen()).toEqual([]);
  });
});
