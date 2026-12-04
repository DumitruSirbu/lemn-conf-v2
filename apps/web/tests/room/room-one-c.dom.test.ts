// @vitest-environment happy-dom
//
// **Sub-state 1C on the form** — M7 wave 7F2 slice S3, criteria 1, 3, 4, 5, 6, 11 and 12.
//
// The real screen is rendered through the real parser, over a mocked router one layer below
// next-intl's (the harness `room-url-round-trip.dom.test.ts` documents). Two kinds of claim:
//
// - **Properties over rooms reached from a URL.** A room arrived at is not a room being typed, so
//   every 1C surface is on screen at once and the claim is *which* surfaces: each sweep's arm is
//   built from the approved policy's own bounds (ADR 0121 decision 4), and its expected fields are
//   the arm's definition, checked against the parser the criterion names.
// - **The clock, driven keystroke by keystroke** (C-7F2-1, extended 2026-09-21): a surface appears
//   once typing has paused `URL_SETTLE_MS` and clears on the keystroke that fixes the room, with the
//   router's echo **withheld** — so a surface read off the URL could never appear.
//
// Romanian is never spelled here; every sentence is read out of the catalogue under test.
import { fc } from "@fast-check/vitest";
import {
  APPROVED_ROOM_POLICY,
  type LWallBounds,
  type RoomPolicy,
  type RoomShape,
} from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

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

import {
  createRoomDraft,
  withEnteredText,
  type RoomDraft,
  type RoomLengthField,
} from "@/room/room-draft";
import {
  canonicalRoomQuery,
  queryEntriesOf,
  URL_SETTLE_MS,
} from "@/room/room-query-sync";
import { RoomScreen } from "@/room/room-screen";
import { parseRoomUrlState, type RoomUrlState } from "@/room/room-url-state";

import {
  CATALOGUES,
  requireLeafAt,
  type Catalogue,
  type CatalogueLocale,
} from "../support/catalogues";
import { policyWithoutU } from "../support/policy-without-u";

const SAMPLES_PER_ARM = 100;

/** Criterion 1's outer sweep, past both ends of every approved bound, on a 1 mm grid. */
const SWEPT_WALL_MM = { min: 100, max: 7000 } as const;
const SWEPT_CEILING_MM = { min: 1000, max: 5000 } as const;

const EVERY_LENGTH_FIELD: readonly RoomLengthField[] = [
  "wallA",
  "wallB",
  "wallC",
  "height",
];

// ---------------------------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------------------------

let container: HTMLDivElement;
let root: Root;
let rendered: readonly [CatalogueLocale, Catalogue] = CATALOGUES[0];
/** The policy a test fabricates; `undefined` is the component's own default, the approved policy. */
let renderedPolicy: RoomPolicy | undefined;
let echoesEveryWrite = true;

function render(
  search: string,
  catalogue: readonly [CatalogueLocale, Catalogue] = CATALOGUES[0],
  policy?: RoomPolicy,
): void {
  rendered = catalogue;
  renderedPolicy = policy;
  arriveAt(search);
}

function arriveAt(search: string): void {
  browser.search = new URLSearchParams(search).toString();
  act(() => {
    root.render(theScreen());
  });
}

function theScreen(): ReactElement {
  const [locale, messages] = rendered;
  return createElement(NextIntlClientProvider, {
    children: createElement(
      RoomScreen,
      renderedPolicy === undefined ? {} : { policy: renderedPolicy },
    ),
    locale,
    messages,
    timeZone: "Europe/Chisinau",
  });
}

function searchOf(href: string): string {
  const questionMark = href.indexOf("?");
  return questionMark === -1 ? "" : href.slice(questionMark + 1);
}

/** The router keeps every write to itself: `useSearchParams` never learns of it. */
function withholdTheEchoes(): void {
  echoesEveryWrite = false;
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

function fieldFor(field: RoomLengthField): HTMLInputElement {
  const input = elementAt(`room-length-${field}`);
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`the ${field} field is not an input`);
  }
  return input;
}

function continueButton(): HTMLButtonElement {
  const cta = elementAt("room-continue");
  if (!(cta instanceof HTMLButtonElement)) {
    throw new Error("the footer's control is not a button");
  }
  return cta;
}

/** *Continuă* is never `disabled`; whether it leads on is `data-ready`. */
function isContinueReady(): boolean {
  return continueButton().getAttribute("data-ready") === "true";
}

function type(field: RoomLengthField, text: string): void {
  act(() => {
    const input = fieldFor(field);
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

function routerCalls(): number {
  return browser.push.mock.calls.length + browser.replace.mock.calls.length;
}

function fieldsWithAReason(): readonly RoomLengthField[] {
  return EVERY_LENGTH_FIELD.filter(
    (field) => maybeAt(`room-length-reason-${field}`) !== null,
  );
}

function fieldsMarkedInvalid(): readonly RoomLengthField[] {
  return EVERY_LENGTH_FIELD.filter(
    (field) =>
      maybeAt(`room-length-${field}`)?.getAttribute("aria-invalid") === "true",
  );
}

/** The pins the picture paints red: the walls the domain refuses and those *Continuă* asked to be filled. */
function markedPlanWalls(): readonly string[] {
  return [...container.querySelectorAll("[data-testid^='room-picture-pin-']")]
    .filter((pin) => pin.getAttribute("data-flagged") === "true")
    .map((pin) => pin.getAttribute("data-testid") ?? "");
}

function roomReasonTexts(): readonly string[] {
  return [
    ...container.querySelectorAll("[data-testid='room-room-reason']"),
  ].map((reason) => reason.textContent);
}

function isNoteShown(): boolean {
  return maybeAt("room-presets-after-valid") !== null;
}

/** Every 1C surface this slice draws, as one value, so "nothing is showing" is one assertion. */
function oneCOnScreen() {
  return {
    fieldReasons: fieldsWithAReason(),
    invalidFields: fieldsMarkedInvalid(),
    markedWalls: markedPlanWalls(),
    roomReasons: roomReasonTexts(),
    isNoteShown: isNoteShown(),
  };
}

const NOTHING_OF_ONE_C = {
  fieldReasons: [],
  invalidFields: [],
  markedWalls: [],
  roomReasons: [],
  isNoteShown: false,
};

function messageOf(key: string): string {
  return requireLeafAt(rendered[1], key);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  browser.push.mockClear();
  browser.replace.mockClear();
  echoesEveryWrite = true;
  browser.replace.mockImplementation((href: string) => {
    if (echoesEveryWrite) arriveAt(searchOf(href));
  });
  browser.search = "";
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
// Rooms, built from the approved policy's bounds
// ---------------------------------------------------------------------------------------------

interface LRoomMm {
  readonly wallA: number;
  readonly wallB: number;
  readonly height: number;
}

function approvedL(): LWallBounds {
  const bounds = APPROVED_ROOM_POLICY.buildableShapes.L;
  if (bounds === undefined) {
    throw new Error("the approved policy states no L bounds");
  }
  return bounds;
}

const walls = approvedL();
const ceiling = APPROVED_ROOM_POLICY.heightBounds;
const kitchen = walls.minimumKitchen;
const bothBodiesMm = kitchen.sinkWidthMm + kitchen.hobWidthMm;

const aOk = fc.integer({ min: walls.wallA.minMm, max: walls.wallA.maxMm });
const bOk = fc.integer({ min: walls.wallB.minMm, max: walls.wallB.maxMm });
const aShort = fc.integer({
  min: SWEPT_WALL_MM.min,
  max: walls.wallA.minMm - 1,
});
const bShort = fc.integer({
  min: SWEPT_WALL_MM.min,
  max: walls.wallB.minMm - 1,
});
const aLong = fc.integer({
  min: walls.wallA.maxMm + 1,
  max: SWEPT_WALL_MM.max,
});
const bLong = fc.integer({
  min: walls.wallB.maxMm + 1,
  max: SWEPT_WALL_MM.max,
});
const heightOk = fc.integer({ min: ceiling.minMm, max: ceiling.maxMm });
const heightLow = fc.integer({
  min: SWEPT_CEILING_MM.min,
  max: ceiling.minMm - 1,
});
const heightHigh = fc.integer({
  min: ceiling.maxMm + 1,
  max: SWEPT_CEILING_MM.max,
});

/** Wall A holding the sink and the hob beyond the corner by itself, so the kitchen fits whatever B
 *  is — the arm that must reach 1D. */
const aHoldingTheKitchen = fc.integer({
  min: kitchen.cornerReachMm.wallA + bothBodiesMm,
  max: walls.wallA.maxMm,
});

/** In range on both walls and holding the kitchen none of the three ways the domain accepts. The twin
 *  of `room-issue-model.test.ts`'s, written out again so this file's population is its own. */
function isTooSmallForKitchen({ wallA, wallB }: LRoomMm): boolean {
  const freeA = wallA - kitchen.cornerReachMm.wallA;
  const freeB = wallB - kitchen.cornerReachMm.wallB;
  const holdsPairOnOneWall = freeA >= bothBodiesMm || freeB >= bothBodiesMm;
  const holdsSplit =
    freeB >= kitchen.sinkWidthMm && freeA >= kitchen.hobWidthMm;
  return !holdsPairOnOneWall && !holdsSplit;
}

const tooSmallRoom = fc
  .record({
    wallA: fc.integer({
      min: walls.wallA.minMm,
      max: kitchen.cornerReachMm.wallA + bothBodiesMm - 1,
    }),
    wallB: fc.integer({
      min: walls.wallB.minMm,
      max: kitchen.cornerReachMm.wallB + bothBodiesMm - 1,
    }),
    height: heightOk,
  })
  .filter(isTooSmallForKitchen);

interface Arm {
  readonly name: string;
  readonly room: fc.Arbitrary<LRoomMm>;
  readonly expectedFields: readonly RoomLengthField[];
}

function armOf(
  name: string,
  parts: {
    readonly wallA: fc.Arbitrary<number>;
    readonly wallB: fc.Arbitrary<number>;
    readonly height: fc.Arbitrary<number>;
  },
  expectedFields: readonly RoomLengthField[],
): Arm {
  return { name, room: fc.record(parts), expectedFields };
}

/** Criterion 1's measured table, one arm per row. The mixed arms are the discriminating population:
 *  a screen that shows only the first issue passes every single-issue arm. */
const FIELD_ARMS: readonly Arm[] = [
  armOf("ok", { wallA: aHoldingTheKitchen, wallB: bOk, height: heightOk }, []),
  armOf("A short", { wallA: aShort, wallB: bOk, height: heightOk }, ["wallA"]),
  armOf("B short", { wallA: aOk, wallB: bShort, height: heightOk }, ["wallB"]),
  armOf("both short", { wallA: aShort, wallB: bShort, height: heightOk }, [
    "wallA",
    "wallB",
  ]),
  armOf("A long", { wallA: aLong, wallB: bOk, height: heightOk }, ["wallA"]),
  armOf("B long", { wallA: aOk, wallB: bLong, height: heightOk }, ["wallB"]),
  armOf("A long, B short", { wallA: aLong, wallB: bShort, height: heightOk }, [
    "wallA",
    "wallB",
  ]),
  armOf(
    "A short, B long, ceiling low",
    { wallA: aShort, wallB: bLong, height: heightLow },
    ["wallA", "wallB", "height"],
  ),
  armOf(
    "ceiling low",
    { wallA: aHoldingTheKitchen, wallB: bOk, height: heightLow },
    ["height"],
  ),
  armOf(
    "ceiling high",
    { wallA: aHoldingTheKitchen, wallB: bOk, height: heightHigh },
    ["height"],
  ),
];

function lDraft(room: LRoomMm): RoomDraft {
  return [
    ["wallA", room.wallA],
    ["wallB", room.wallB],
    ["height", room.height],
  ].reduce<RoomDraft>(
    (draft, [field, mm]) =>
      withEnteredText(draft, {
        field: field as RoomLengthField,
        text: String(mm),
      }),
    createRoomDraft("L"),
  );
}

function searchFor(draft: RoomDraft): string {
  return canonicalRoomQuery(draft).toString();
}

/** The criterion's own reference: the parser, over the draft's canonical query. */
function parsed(
  search: string,
  policy: RoomPolicy = APPROVED_ROOM_POLICY,
): RoomUrlState {
  return parseRoomUrlState(queryEntriesOf(search), policy);
}

function oneCLengthFieldsOf(state: RoomUrlState): readonly RoomLengthField[] {
  if (state.substate !== "1C") return [];
  return state.issues
    .map((issue) => issue.field)
    .filter((field): field is RoomLengthField => field !== "shape");
}

// ---------------------------------------------------------------------------------------------
// Criterion 1 — the reasons are exactly the parser's 1C, per field
// ---------------------------------------------------------------------------------------------

describe("the fields carrying a reason are the parser's 1C fields (criterion 1)", () => {
  it.each(FIELD_ARMS)("holds on the $name arm", ({ room, expectedFields }) => {
    fc.assert(
      fc.property(room, (mm) => {
        const search = searchFor(lDraft(mm));

        render(search);

        expect(fieldsWithAReason()).toEqual(oneCLengthFieldsOf(parsed(search)));
        expect(fieldsWithAReason()).toEqual(expectedFields);
      }),
      { numRuns: SAMPLES_PER_ARM },
    );
  });

  it.each(CATALOGUES)(
    "writes each reason beside its own field, in %s",
    (locale, messages) => {
      // The frame's own example room, 3600 x 450: wall B is too short and nothing else is.
      render("shape=L&wallA=3.6&wallB=0.45&height=2.6&direction=left", [
        locale,
        messages,
      ]);

      const reason = elementAt("room-length-reason-wallB");
      expect(reason.textContent).toBe(messageOf("room.issue.wallTooShort"));
      expect(reason.parentElement).toBe(
        fieldFor("wallB").parentElement?.parentElement,
      );
    },
  );
});

// ---------------------------------------------------------------------------------------------
// Criterion 3 — minimum not met is the room's reason, and nothing else
// ---------------------------------------------------------------------------------------------

describe("a room too small for the kitchen is told so once, about the room (criterion 3)", () => {
  const halves = [
    ["wall A wider", tooSmallRoom.filter(({ wallA, wallB }) => wallA > wallB)],
    ["wall B wider", tooSmallRoom.filter(({ wallA, wallB }) => wallB > wallA)],
  ] as const;

  it.each(halves)(
    "shows the room-level reason and marks no field and no wall, %s",
    (_, rooms) => {
      fc.assert(
        fc.property(rooms, (mm) => {
          const search = searchFor(lDraft(mm));
          expect(parsed(search)).toMatchObject({
            substate: "1C",
            issues: [{ field: "shape", code: "ROOM_TOO_SMALL_FOR_KITCHEN" }],
          });

          render(search);

          expect(oneCOnScreen()).toEqual({
            ...NOTHING_OF_ONE_C,
            roomReasons: [messageOf("room.issue.roomTooSmall")],
            isNoteShown: true,
          });
        }),
        { numRuns: SAMPLES_PER_ARM },
      );
    },
  );

  it.each(CATALOGUES)("says it in %s", (locale, messages) => {
    render("shape=L&wallA=0.9&wallB=2.16&height=2.2&direction=right", [
      locale,
      messages,
    ]);

    expect(roomReasonTexts()).toEqual([
      requireLeafAt(messages, "room.issue.roomTooSmall"),
    ]);
  });
});

// ---------------------------------------------------------------------------------------------
// Criterion 4 — live, on the client's clock
// ---------------------------------------------------------------------------------------------

/** Frame 1B's walls with the ceiling still to type — sub-state 1B until the first digit. */
const A_ROOM_AWAITING_ITS_CEILING =
  "shape=L&wallA=3.6&wallB=2.4&direction=left";

describe("1C appears as the customer types, on the pause, and never from the URL (criterion 4)", () => {
  it("paints nothing on any keystroke on the way to a valid ceiling", () => {
    // **The discriminating case, in millimetres** (S1b): *"2"*, *"26"* and *"260"* are each a readable
    // ceiling the domain refuses as too low. With no pause between keystrokes none of them may paint
    // a reason, a red field, the note — or turn *Continuă* on and off.
    render(A_ROOM_AWAITING_ITS_CEILING);
    withholdTheEchoes();

    for (const prefix of ["2", "26", "260"]) {
      type("height", prefix);

      expect(parsed(searchFor(draftWithCeiling(prefix))).substate).toBe("1C");
      expect(oneCOnScreen()).toEqual(NOTHING_OF_ONE_C);
      expect(isContinueReady()).toBe(false);
    }

    type("height", "2600");

    expect(oneCOnScreen()).toEqual(NOTHING_OF_ONE_C);
    expect(isContinueReady()).toBe(true);
  });

  it("shows the reason once typing has paused, from a URL that never learned of the keystroke", () => {
    // **The pause and the settle are one interval**, so the settle's write is due at the same
    // millisecond the reason is — and a fake clock runs every timer due at that instant together.
    // What makes the reason the client's is therefore asserted on the read side: the write's echo is
    // withheld, so the query the screen reads still has no ceiling, and nothing has been pushed.
    render(A_ROOM_AWAITING_ITS_CEILING);
    withholdTheEchoes();
    type("height", "2");

    advance(URL_SETTLE_MS - 1);
    expect(routerCalls()).toBe(0);
    expect(oneCOnScreen()).toEqual(NOTHING_OF_ONE_C);

    advance(1);

    expect(browser.push).not.toHaveBeenCalled();
    expect(browser.search).toBe(
      new URLSearchParams(A_ROOM_AWAITING_ITS_CEILING).toString(),
    );
    expect(oneCOnScreen()).toEqual({
      ...NOTHING_OF_ONE_C,
      fieldReasons: ["height"],
      invalidFields: ["height"],
      isNoteShown: true,
    });
    expect(elementAt("room-length-reason-height").textContent).toBe(
      messageOf("room.issue.heightTooLow"),
    );
    expect(isContinueReady()).toBe(false);
  });

  it("clears every surface on the keystroke that fixes the room, with no router call", () => {
    render(A_ROOM_AWAITING_ITS_CEILING);
    withholdTheEchoes();
    type("height", "260");
    advance(URL_SETTLE_MS);
    expect(fieldsWithAReason()).toEqual(["height"]);
    browser.replace.mockClear();

    type("height", "2600");

    expect(routerCalls()).toBe(0);
    expect(oneCOnScreen()).toEqual(NOTHING_OF_ONE_C);
    expect(isContinueReady()).toBe(true);
  });

  it("keeps a showing reason, red wall and note through keystrokes that do not fix it", () => {
    // *"Clear on the fixing keystroke"* and no other: wall B stays too short through *"24"* and
    // *"240"*, so nothing flickers off and on again, and it all goes on *"2400"*.
    render("shape=L&wallA=3.6&wallB=0.2&height=2.6&direction=left");
    withholdTheEchoes();
    const settledOnWallB = {
      ...NOTHING_OF_ONE_C,
      fieldReasons: ["wallB"],
      invalidFields: ["wallB"],
      markedWalls: ["room-picture-pin-B"],
      isNoteShown: true,
    };
    expect(oneCOnScreen()).toEqual(settledOnWallB);

    for (const stillShort of ["24", "240"]) {
      type("wallB", stillShort);

      expect(oneCOnScreen()).toEqual(settledOnWallB);
      expect(isContinueReady()).toBe(false);
    }

    type("wallB", "2400");

    expect(oneCOnScreen()).toEqual(NOTHING_OF_ONE_C);
    expect(isContinueReady()).toBe(true);
  });

  it("waits for the pause before adding a problem the customer has just typed", () => {
    render("shape=L&wallA=3.6&wallB=2.4&height=2&direction=left");
    withholdTheEchoes();
    expect(fieldsWithAReason()).toEqual(["height"]);

    type("wallA", "3");

    expect(fieldsWithAReason()).toEqual(["height"]);
    expect(markedPlanWalls()).toEqual([]);

    advance(URL_SETTLE_MS);

    expect(fieldsWithAReason()).toEqual(["wallA", "height"]);
    expect(markedPlanWalls()).toEqual(["room-picture-pin-A"]);
  });

  it("holds the Continue button active through a retyped wall of a valid room until the pause", () => {
    // The CTA's inactive state is on the same clock: a customer retyping 3600 does not see the
    // button go off on *"3"*, *"36"*, *"360"* — and if they stop on a refused value, it goes off.
    render("shape=L&wallA=3.6&wallB=2.4&height=2.6&direction=left");
    withholdTheEchoes();

    for (const prefix of ["3", "36", "360"]) {
      type("wallA", prefix);
      expect(isContinueReady()).toBe(true);
    }

    advance(URL_SETTLE_MS);

    expect(isContinueReady()).toBe(false);
    expect(fieldsWithAReason()).toEqual(["wallA"]);
  });
});

function draftWithCeiling(text: string): RoomDraft {
  return withEnteredText(lDraft({ wallA: 3600, wallB: 2400, height: 2600 }), {
    field: "height",
    text,
  });
}

// ---------------------------------------------------------------------------------------------
// Criterion 5 — Continuă is inactive exactly at 1C
// ---------------------------------------------------------------------------------------------

/** A room of a shape the approved policy refuses, every field filled — 1C for its shape alone. */
function refusedShapeSearch(shape: Exclude<RoomShape, "L">): string {
  const walls = shape === "U" ? ["wallA", "wallB", "wallC"] : ["wallA"];
  return searchFor(
    [...walls, "height"].reduce<RoomDraft>(
      (draft, field) =>
        withEnteredText(draft, {
          field: field as RoomLengthField,
          text: field === "height" ? "2600" : "3000",
        }),
      createRoomDraft(shape),
    ),
  );
}

describe("the Continue button leads on exactly when the room is one the domain accepts (criterion 5)", () => {
  it.each(FIELD_ARMS)("holds on the $name arm", ({ room }) => {
    fc.assert(
      fc.property(room, (mm) => {
        const search = searchFor(lDraft(mm));

        render(search);

        expect(isContinueReady()).toBe(parsed(search).substate === "1D");
      }),
      { numRuns: SAMPLES_PER_ARM },
    );
  });

  it("holds on the too-small arm", () => {
    fc.assert(
      fc.property(tooSmallRoom, (mm) => {
        render(searchFor(lDraft(mm)));

        expect(isContinueReady()).toBe(false);
      }),
      { numRuns: SAMPLES_PER_ARM },
    );
  });

  // Census W24: under the approved policy this same U (3000 / 3000 / 3000, h 2600) is a room it builds,
  // so it reaches 1D and leads Continue on; the dead end is read under a policy that states no U.
  it("is active for a filled U room, which the approved policy now builds", () => {
    const search = refusedShapeSearch("U");
    expect(parsed(search).substate).toBe("1D");

    render(search);

    expect(isContinueReady()).toBe(true);
  });

  it("is inactive for a filled U room, under a policy that does not build the U", () => {
    const search = refusedShapeSearch("U");
    const policy = policyWithoutU();
    expect(parsed(search, policy).substate).toBe("1C");

    render(search, undefined, policy);

    expect(isContinueReady()).toBe(false);
  });

  // 7J S5: this same fixture — wall A 3000, height 2600 — is now a straight room the approved
  // policy accepts (ADR 0108 Amendment G), so it reaches 1D and leads Continue on.
  it("is active for the same filled linear room, which the policy now builds", () => {
    const search = refusedShapeSearch("linear");
    expect(parsed(search).substate).toBe("1D");

    render(search);

    expect(isContinueReady()).toBe(true);
  });

  it("is never disabled, even over a room the domain refuses", () => {
    render("shape=L&wallA=3.6&wallB=0.45&height=2.6&direction=left");

    expect(continueButton().disabled).toBe(false);
    expect(isContinueReady()).toBe(false);
  });

  it("does nothing at all when tapped over a refused room: no navigation and no composition", () => {
    render("shape=L&wallA=3.6&wallB=0.45&height=2.6&direction=left");
    browser.replace.mockClear();

    click("room-continue");
    advance(URL_SETTLE_MS);

    expect(browser.push).not.toHaveBeenCalled();
    expect(maybeAt("room-compose")).toBe(null);
    expect(maybeAt("room-fields")).not.toBe(null);
  });

  it("does not request a field when tapped over a refused room whose fields are all filled", () => {
    render("shape=L&wallA=3.6&wallB=0.45&height=2.6&direction=left");

    click("room-continue");

    expect(elementAt("room-status-line").getAttribute("data-requested")).toBe(
      "false",
    );
    expect(fieldsMarkedInvalid()).toEqual(["wallB"]);
  });
});

// ---------------------------------------------------------------------------------------------
// Criterion 6 — accessibility is attached, not painted
// ---------------------------------------------------------------------------------------------

function describedByIds(element: HTMLElement): readonly string[] {
  return (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter((id) => id !== "");
}

function describedBy(input: HTMLInputElement): readonly string[] {
  return describedByIds(input);
}

describe("a refused field says so to a screen reader (criterion 6)", () => {
  it("describes a refused wall by the hint, its help and its reason, in that order", () => {
    // 7J S5: this room's wall A (3600) and height (2600) also validate as a straight kitchen on
    // their own, so wave 7L's D9 adds a fourth id — the suggestion's, after the reason, which is
    // how frame 1C's sentence reads (7L criterion 13).
    render("shape=L&wallA=3.6&wallB=0.45&height=2.6&direction=left");
    const hintId = elementAt("room-lengths-hint").id;
    const wallB = fieldFor("wallB");

    const [hint, help, reason, suggestion, ...rest] = describedBy(wallB);

    expect(hint).toBe(hintId);
    expect(help).toBe(`${wallB.id}-help`);
    expect(reason).toBe(elementAt("room-length-reason-wallB").id);
    expect(suggestion).toBe(elementAt("room-linear-suggestion").id);
    expect(rest).toEqual([]);
    expect(wallB.getAttribute("aria-invalid")).toBe("true");
  });

  it("describes a refused ceiling by its reason alone, since it has no hint and no help", () => {
    render("shape=L&wallA=3.6&wallB=2.4&height=2&direction=left");

    expect(describedBy(fieldFor("height"))).toEqual([
      elementAt("room-length-reason-height").id,
    ]);
    expect(fieldFor("height").getAttribute("aria-invalid")).toBe("true");
  });

  it("leaves every field the room does not refuse unmarked and undescribed by a reason", () => {
    render("shape=L&wallA=3.6&wallB=0.45&height=2.6&direction=left");

    expect(fieldsMarkedInvalid()).toEqual(["wallB"]);
    expect(describedBy(fieldFor("wallA"))).toHaveLength(2);
    expect(fieldFor("height").hasAttribute("aria-describedby")).toBe(false);
  });

  it("marks nothing at 1B (7F1 criterion 10)", () => {
    render("shape=L");

    expect(oneCOnScreen()).toEqual(NOTHING_OF_ONE_C);
  });
});

// ---------------------------------------------------------------------------------------------
// Criterion 11 — the note is 1C's
// ---------------------------------------------------------------------------------------------

describe("the note shows at 1C and nowhere else (criterion 11)", () => {
  it.each([
    ["a URL naming no shape", ""],
    ["1B", "shape=L"],
    ["1B, all but the ceiling", A_ROOM_AWAITING_ITS_CEILING],
    ["1D", "shape=L&wallA=3.6&wallB=2.4&height=2.6&direction=left"],
  ])("is absent at %s", (_, search) => {
    render(search);

    expect(isNoteShown()).toBe(false);
  });

  it.each(CATALOGUES)(
    "reads the frame's sentence at 1C, in %s",
    (locale, messages) => {
      render("shape=L&wallA=3.6&wallB=0.45&height=2.6&direction=left", [
        locale,
        messages,
      ]);

      expect(elementAt("room-presets-after-valid").textContent).toBe(
        requireLeafAt(messages, "room.presetsAfterValid"),
      );
    },
  );

  // Census W25: a room refused by shape alone exists only under a policy that omits its shape.
  it("shows for a room the policy refuses by shape alone", () => {
    render(refusedShapeSearch("U"), undefined, policyWithoutU());

    expect(isNoteShown()).toBe(true);
  });

  it.each(FIELD_ARMS)(
    "shows exactly when the parser says 1C, on the $name arm",
    ({ room }) => {
      fc.assert(
        fc.property(room, (mm) => {
          const search = searchFor(lDraft(mm));

          render(search);

          expect(isNoteShown()).toBe(parsed(search).substate === "1C");
        }),
        { numRuns: SAMPLES_PER_ARM },
      );
    },
  );
});

// ---------------------------------------------------------------------------------------------
// Criterion 12 — 1C removes nothing
// ---------------------------------------------------------------------------------------------

describe("1C keeps the shape rows and the corner toggle, and both still work (criterion 12)", () => {
  const THREE_REASONS = "shape=L&wallA=0.8&wallB=0.8&height=2&direction=left";

  it("draws the three shape rows and the toggle beside three reasons", () => {
    render(THREE_REASONS);
    expect(fieldsWithAReason()).toEqual(["wallA", "wallB", "height"]);

    expect(
      container.querySelectorAll("[data-testid^='room-shape-card-']"),
    ).toHaveLength(3);
    expect(maybeAt("room-corner")).not.toBe(null);
  });

  it("mirrors the corner from 1C", () => {
    render(THREE_REASONS);

    click("room-corner-control-right");
    advance(URL_SETTLE_MS);

    expect(new URLSearchParams(browser.search).get("direction")).toBe("right");
    expect(fieldsWithAReason()).toEqual(["wallA", "wallB", "height"]);
  });

  it("changes the shape from 1C", () => {
    render(THREE_REASONS);

    click("room-shape-U");

    expect(maybeAt("room-length-wallC")).not.toBe(null);
  });
});

// ---------------------------------------------------------------------------------------------
// After review — only what `qa-7f2-s3-one-c.adversarial.dom.test.ts` does not already assert.
// QA's file is the record for F1, F2 and F3 (review R1.9).
// ---------------------------------------------------------------------------------------------

const A_VALID_ROOM = "shape=L&wallA=3.6&wallB=2.4&height=2.6&direction=left";

describe("a changed sentence mid-burst is a new problem and waits for the pause (R1.1)", () => {
  it("shows no reason and no mark on wall A from 6500 to 650 until the pause", () => {
    render("shape=L&wallA=6.5&wallB=2.4&height=2.6&direction=left");
    withholdTheEchoes();
    expect(elementAt("room-length-reason-wallA").textContent).toBe(
      messageOf("room.issue.wallTooLong"),
    );

    type("wallA", "650");

    expect(fieldsWithAReason()).toEqual([]);
    expect(markedPlanWalls()).toEqual([]);

    advance(URL_SETTLE_MS);

    expect(elementAt("room-length-reason-wallA").textContent).toBe(
      messageOf("room.issue.wallTooShort"),
    );
    expect(markedPlanWalls()).toEqual(["room-picture-pin-A"]);
  });

  it("shows nothing on the way from an emptied 6500 to 4500, and leads on at 4500", () => {
    // The reviewer's trace: through 1B, where everything clears, and back up through *"4"*, *"45"*
    // and *"450"* — each too short, none of them the too-long sentence the burst began on.
    render("shape=L&wallA=6.5&wallB=2.4&height=2.6&direction=left");
    withholdTheEchoes();

    for (const text of ["", "4", "45", "450"]) {
      type("wallA", text);
      expect(fieldsWithAReason()).toEqual([]);
      expect(markedPlanWalls()).toEqual([]);
      expect(isContinueReady()).toBe(false);
    }

    type("wallA", "4500");

    expect(oneCOnScreen()).toEqual(NOTHING_OF_ONE_C);
    expect(isContinueReady()).toBe(true);
  });
});

describe("a shape chosen outside a burst shows its 1C at once (R1.4)", () => {
  // 7J S5: `A_VALID_ROOM`'s wall A (3600) and height (2600) carry over to the linear chip and
  // validate as a straight room on their own (ADR 0108 Amendment G), so that fixture no longer
  // reaches 1C on the chip swap. A valid L whose wall A sits below the straight kitchen's own
  // 1200 mm minimum (900, holding the kitchen through wall B alone) keeps the field present but
  // invalid, which is what this test is about — restated from a fixture that used to be refused for
  // a different reason (the shape).
  const A_VALID_L_BELOW_LINEAR_MIN =
    "shape=L&wallA=0.9&wallB=3&height=2.5&direction=left";

  it("shows the note as soon as the linear shape is chosen from a valid L", () => {
    // A shape choice is not typing: `noteEdit` carries a burst already running and never starts one. The
    // corner arm is equivalent and not repeated — a mirror never changes whether a room is valid.
    render(A_VALID_L_BELOW_LINEAR_MIN);
    expect(parsed(A_VALID_L_BELOW_LINEAR_MIN).substate).toBe("1D");
    expect(isNoteShown()).toBe(false);

    click("room-shape-linear");

    expect(isNoteShown()).toBe(true);
    expect(isContinueReady()).toBe(false);
  });

  it("shows no note when the linear shape is chosen from a valid L whose fields carry over as valid", () => {
    render(A_VALID_ROOM);
    expect(isNoteShown()).toBe(false);

    click("room-shape-linear");

    expect(isNoteShown()).toBe(false);
    expect(isContinueReady()).toBe(true);
  });
});

describe("the tap over an accepted room still leaves (F2's other arm)", () => {
  it("departs and leaves the form for the presets wait from a room the domain accepts, mid-burst", () => {
    // Held open: the tap starts the preset read, and an unstubbed `fetch` would open a real socket.
    vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    render(A_VALID_ROOM);
    type("wallA", "3700");

    click("room-continue");

    // Since M8C P8 the tap enters 1D, the wait for the presets that fit, and composition (1F) follows it only when none
    // does; `room-composition.dom.test.ts` holds that the 1F that follows is the room's.
    expect(maybeAt("room-presets-wait")).not.toBe(null);
    expect(maybeAt("room-fields")).toBe(null);
  });
});

describe("Continue is described by the status line alone while the note is not shown (F3)", () => {
  it("points at the status line at 1B, where it is not ready for want of a field", () => {
    render("shape=L");

    expect(isContinueReady()).toBe(false);
    expect(describedByIds(continueButton())).toEqual([
      elementAt("room-status-line").id,
    ]);
  });

  it("points at the status line alone mid-burst, while the note is not yet shown", () => {
    render("shape=L&wallA=3.6&wallB=2.4&direction=left");
    type("height", "2");

    expect(describedByIds(continueButton())).toEqual([
      elementAt("room-status-line").id,
    ]);
  });

  it("points at the status line and then the note once the note shows", () => {
    render("shape=L&wallA=3.6&wallB=0.45&height=2.6&direction=left");

    expect(describedByIds(continueButton())).toEqual([
      elementAt("room-status-line").id,
      elementAt("room-presets-after-valid").id,
    ]);
  });
});

// ---------------------------------------------------------------------------------------------
// *Continuă* pressed early asks for the empty fields instead of refusing silently (frame C1)
// ---------------------------------------------------------------------------------------------

function statusLine(): HTMLElement {
  return elementAt("room-status-line");
}

function isRequested(): boolean {
  return statusLine().getAttribute("data-requested") === "true";
}

function requestSentence(fields: readonly RoomLengthField[]): string {
  const names = fields.map((field) => messageOf(`room.status.field.${field}`));
  return messageOf("room.status.required").replace(
    "{fields}",
    names.join(", "),
  );
}

function remainingSentence(fields: readonly RoomLengthField[]): string {
  const names = fields.map((field) => messageOf(`room.status.field.${field}`));
  return messageOf("room.status.remaining").replace(
    "{fields}",
    names.join(", "),
  );
}

describe("Continue pressed over empty fields requests them and departs nowhere", () => {
  it("names what remains in the status line before anything is pressed, and marks nothing", () => {
    render("shape=L&wallA=3.6&direction=left");

    expect(statusLine().textContent).toBe(
      remainingSentence(["wallB", "height"]),
    );
    expect(isRequested()).toBe(false);
    expect(fieldsMarkedInvalid()).toEqual([]);
    expect(markedPlanWalls()).toEqual([]);
  });

  it("marks every empty field invalid, described by the status line, and rewrites the line as a request", () => {
    render("shape=L&direction=left");

    click("room-continue");

    expect(fieldsMarkedInvalid()).toEqual(["wallA", "wallB", "height"]);
    for (const field of ["wallA", "wallB", "height"] as const) {
      expect(describedBy(fieldFor(field))).toContain(statusLine().id);
    }
    expect(isRequested()).toBe(true);
    expect(statusLine().textContent).toBe(
      requestSentence(["wallA", "wallB", "height"]),
    );
  });

  it("moves focus to the first empty field and leaves a filled one alone", () => {
    render("shape=L&wallA=3.6&direction=left");

    click("room-continue");

    expect(document.activeElement).toBe(fieldFor("wallB"));
    expect(fieldsMarkedInvalid()).toEqual(["wallB", "height"]);
    expect(fieldFor("wallA").hasAttribute("aria-describedby")).toBe(true);
    expect(describedBy(fieldFor("wallA"))).not.toContain(statusLine().id);
  });

  it("departs nowhere, writes no entry and keeps the form", () => {
    render("shape=L&direction=left");
    browser.replace.mockClear();

    click("room-continue");
    advance(URL_SETTLE_MS);

    expect(browser.push).not.toHaveBeenCalled();
    expect(maybeAt("room-fields")).not.toBe(null);
    expect(maybeAt("room-presets-wait")).toBe(null);
    expect(continueButton().disabled).toBe(false);
    expect(isContinueReady()).toBe(false);
  });

  it("paints the pin of each empty wall red, and has no pin for the ceiling", () => {
    render("shape=L&wallA=3.6&direction=left");

    click("room-continue");

    expect(markedPlanWalls()).toEqual(["room-picture-pin-B"]);
    expect(maybeAt("room-picture-pin-height")).toBe(null);
  });

  it("asks for wall C as well in a U room", () => {
    render("shape=U&direction=left");

    click("room-continue");

    expect(fieldsMarkedInvalid()).toEqual([
      "wallA",
      "wallB",
      "wallC",
      "height",
    ]);
    expect(markedPlanWalls()).toEqual([
      "room-picture-pin-A",
      "room-picture-pin-B",
      "room-picture-pin-C",
    ]);
  });

  it("asks for the one wall and the ceiling in a linear room", () => {
    render("shape=linear&direction=left");

    click("room-continue");

    expect(fieldsMarkedInvalid()).toEqual(["wallA", "height"]);
    expect(document.activeElement).toBe(fieldFor("wallA"));
  });

  it("stops asking for a field once it is typed into, and keeps asking for the others", () => {
    render("shape=L&direction=left");
    click("room-continue");

    type("wallA", "3600");

    expect(fieldsMarkedInvalid()).toEqual(["wallB", "height"]);
    expect(markedPlanWalls()).toEqual(["room-picture-pin-B"]);
    expect(statusLine().textContent).toBe(requestSentence(["wallB", "height"]));
  });

  it("clears the request when the shape changes, for the new shape asks for other fields", () => {
    render("shape=L&direction=left");
    click("room-continue");
    expect(isRequested()).toBe(true);

    click("room-shape-linear");

    expect(isRequested()).toBe(false);
    expect(fieldsMarkedInvalid()).toEqual([]);
    expect(markedPlanWalls()).toEqual([]);
    expect(statusLine().textContent).toBe(
      remainingSentence(["wallA", "height"]),
    );
  });

  it("does not clear the request when the already chosen shape is chosen again", () => {
    render("shape=L&direction=left");
    click("room-continue");

    click("room-shape-L");

    expect(isRequested()).toBe(true);
    expect(fieldsMarkedInvalid()).toEqual(["wallA", "wallB", "height"]);
  });

  it("requests nothing over a shape the policy refuses, and leaves the reasons to the shape's own refusal", () => {
    render("shape=U&direction=left", undefined, policyWithoutU());

    click("room-continue");

    expect(isRequested()).toBe(false);
    expect(fieldsMarkedInvalid()).toEqual([]);
    expect(maybeAt("room-shape-refusal")).not.toBe(null);
  });

  it("states the room in one line once the domain accepts it, and no longer names a field", () => {
    render("shape=L&wallA=3.6&wallB=2.4&height=2.6&direction=left");

    expect(isContinueReady()).toBe(true);
    expect(statusLine().textContent).not.toBe("");
    expect(statusLine().textContent).not.toContain(
      messageOf("room.status.field.wallA"),
    );
    expect(isRequested()).toBe(false);
  });
});

describe("a wall's pin on the picture is a shortcut to its field", () => {
  it.each([
    ["L", ["A", "B"]],
    ["linear", ["A"]],
    ["U", ["A", "B", "C"]],
  ] as const)(
    "draws a pin per wall of the %s room and no more",
    (shape, walls) => {
      render(`shape=${shape}&direction=left`);

      const pins = [
        ...container.querySelectorAll("[data-testid^='room-picture-pin-']"),
      ].map((pin) => pin.getAttribute("data-testid"));

      expect(pins).toEqual(walls.map((wall) => `room-picture-pin-${wall}`));
    },
  );

  it.each([
    ["A", "wallA"],
    ["B", "wallB"],
    ["C", "wallC"],
  ] as const)(
    "moves focus to wall %s's input when its pin is pressed",
    (wall, field) => {
      render("shape=U&direction=left");

      click(`room-picture-pin-${wall}`);

      expect(document.activeElement).toBe(fieldFor(field));
    },
  );

  it("writes nothing when a pin is pressed: focus moves and the room is the same", () => {
    render("shape=L&wallA=3.6&wallB=2.4&height=2.6&direction=left");
    browser.replace.mockClear();

    click("room-picture-pin-B");
    advance(URL_SETTLE_MS);

    expect(routerCalls()).toBe(0);
    expect(fieldFor("wallB").value).toBe("2400");
  });

  it("is red while its field is refused, and stops being red when the field is fixed", () => {
    render("shape=L&wallA=3.6&wallB=0.45&height=2.6&direction=left");
    expect(markedPlanWalls()).toEqual(["room-picture-pin-B"]);
    expect(fieldsMarkedInvalid()).toEqual(["wallB"]);

    type("wallB", "2400");

    expect(markedPlanWalls()).toEqual([]);
    expect(fieldsMarkedInvalid()).toEqual([]);
  });
});
