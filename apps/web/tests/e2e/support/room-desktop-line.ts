// **Step 1's desktop line: what its three spec files share.** The viewports, frame figures, rooms,
// shared assertions, navigation and readouts of `room-desktop-line.criteria-03`, `-04-10` and
// `-12-17.desktop.e2e.spec.ts`, moved here when the one spec was split by criterion so that no
// file outgrows an e2e shard (`scripts/gates/e2e-shard-budget.mjs`). The head comment of each spec
// carries the contract; nothing here is a test. Restated for frame C1 (owner ruling 2026-12-03): the shape rows and
// the picture share the form's screen, so the readouts below measure those, and the plan readouts that remain are
// 1F's own.
import { readFileSync } from "node:fs";

import {
  expect,
  type Browser,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test";

import { expectDefaultRoomOpen } from "./open-step-one";
import { countPixels } from "./pixels";
import { stepSentence } from "./step-one-by-touch";

export type Locale = "ro" | "ru";

export const LOCALES: readonly Locale[] = ["ro", "ru"];

export interface Viewport {
  readonly width: number;
  readonly height: number;
}

/** The `desktop` project's own viewport (`playwright.config.ts:58-68`). */
export const DESKTOP: Viewport = { width: 1440, height: 900 };
/** One pixel either side of the codebase's one breakpoint (D2, criterion 3). */
export const LAST_PHONE_WIDTH: Viewport = { width: 899, height: 900 };
export const FIRST_DESKTOP_WIDTH: Viewport = { width: 900, height: 900 };
/** A short laptop (criterion 10, risk R7). */
export const SHORT_DESKTOP: Viewport = { width: 1280, height: 720 };
/** The frames' own width (`Desktop.dc.html:51`). */
export const WIDE_DESKTOP: Viewport = { width: 1920, height: 1080 };
/** The phone the `mobile` project pins, reached here by resizing (criterion 14). */
export const PHONE: Viewport = { width: 390, height: 844 };

/** Criterion 17's widths, each at a height inside its 720–1080 band. */
export const SIDEWAYS_VIEWPORTS: readonly Viewport[] = [
  FIRST_DESKTOP_WIDTH,
  SHORT_DESKTOP,
  DESKTOP,
  WIDE_DESKTOP,
];

// -------------------------------------------------------------------------------------------
// Frame figures — each cited to its mockup line, never read back from the stylesheet.
// -------------------------------------------------------------------------------------------

/** The top bar's band (frames D1A and C1 alike). */
export const TOP_BAR_BAND_PX = 76;
/** D1A `:52`: `padding: 0 40px` — the locale chip's right edge stands this far in. */
export const TOP_BAR_INSET_PX = 40;
/** *Continuă*'s height. */
export const CTA_HEIGHT_PX = 52;
/** Frame C1's form column, which `grid-template-columns` makes exactly this wide on a desktop. */
export const FORM_COLUMN_PX = 480;
/** Frame C1's gap between the form column and the picture. */
export const PICTURE_GAP_PX = 36;
/** D1F `:475`: the gap between 1F's steps column and its plan panel. */
export const COLUMN_GAP_PX = 56;
/** D1F `:475`: the steps column. */
export const STEPS_COLUMN_MAX_PX = 620;
/** D1F `:509`: the composition's plan panel. */
export const COMPOSE_PANEL_MAX_PX = 840;
/** `globals.css`'s `--touch-target`, written out: read from the page it would agree with any value. */
export const TOUCH_TARGET_PX = 44;

/** Every "±1" the criteria allow. */
export const LAYOUT_TOLERANCE_PX = 1;
/** Criterion 4's band tolerance. */
export const BAND_TOLERANCE_PX = 0.5;

// -------------------------------------------------------------------------------------------
// Rooms, in the URL's own metres (ADR 0126).
// -------------------------------------------------------------------------------------------

export interface RoomWitness {
  readonly name: string;
  readonly query: string;
}

/** Frame D1C's own room (`Desktop.dc.html:198-272`): an L at 3600 x 450 x 2600. Wall B is under the
 *  approved L minimum, wall A and the height validate as a straight room — so wall B is refused and
 *  the linear suggestion shows (`room-issue-model.ts`'s `isLinearSuggested`). */
export const FRAME_ONE_C_ROOM = {
  name: "frame D1C's L room (3600 x 450 x 2600)",
  query: "shape=L&wallA=3.6&wallB=0.45&height=2.6&direction=left",
  /** Wall A and the height as the customer typed them, which a switch to linear keeps. */
  typed: { wallA: "3600", height: "2600" },
  /** The straight room the same wall A and height settle to: no wall B, no direction (ADR 0130 D7). */
  asLinearQuery: "shape=linear&wallA=3.6&height=2.6",
} as const;
/** 1C's vertical worst case (7F2 criterion 14): both walls too short and the ceiling too low. */
export const WORST_CASE_ROOM: RoomWitness = {
  name: "1C's worst case (800 x 800 x 2000)",
  query: "shape=L&wallA=0.8&wallB=0.8&height=2&direction=left",
};
/** D1B's own room (`Desktop.dc.html:179-188`), 3,60 m x 2,40 m, with the phone's 2600 ceiling. */
export const TYPED_L_ROOM = {
  wallA: 3600,
  wallB: 2400,
  height: 2600,
  query: "shape=L&wallA=3.6&wallB=2.4&height=2.6&direction=left",
} as const;

/** The four 1B states criterion 6 and 16 walk: both L corners, the straight room, the U. */
export const ONE_B_STATES = [
  {
    name: "an L room, left corner",
    shape: "L",
    query: "shape=L&direction=left",
  },
  {
    name: "an L room, right corner",
    shape: "L",
    query: "shape=L&direction=right",
  },
  { name: "a straight room", shape: "linear", query: "shape=linear" },
  { name: "a U room", shape: "U", query: "shape=U&direction=left" },
] as const;

/** Which shapes draw the corner toggle. **Restated 2026-09-30 (M7B U5 S1; Q-U4 (b), ADR 0132
 *  decision 8): a U has one hand, so it draws none** — as a straight room, which has no corner, draws
 *  none. This spec expected the toggle on a U while nothing had said what a U's corner meant. */
export const DRAWS_THE_CORNER_TOGGLE = {
  L: true,
  linear: false,
  U: false,
} as const;

/** 1B for each shape, as the settle writes it: a straight room carries no direction (ADR 0130 D7). */
export const ONE_B_QUERY = {
  L: "shape=L&direction=left",
  linear: "shape=linear",
  U: "shape=U&direction=left",
} as const;

/** The fields each shape asks for, in field order (`requiredFieldsFor`), written out so the order
 *  the page draws is checked against something other than itself. */
export const FIELD_ORDER = {
  L: ["wallA", "wallB", "height"],
  linear: ["wallA", "height"],
  U: ["wallA", "wallB", "wallC", "height"],
} as const;

// -------------------------------------------------------------------------------------------
// Copy — the top bar's titles, read from the catalogues the app renders.
// -------------------------------------------------------------------------------------------

export interface RoomTitles {
  readonly room: {
    readonly title: string;
    readonly compose: { readonly title: string };
  };
}

export function titlesFor(locale: Locale): RoomTitles {
  return JSON.parse(
    readFileSync(
      new URL(`../../../src/messages/${locale}.json`, import.meta.url),
      "utf8",
    ),
  ) as RoomTitles;
}

// ===========================================================================================
// Shared assertions — criteria that more than one sub-state owes.
// ===========================================================================================

export async function expectTheTopBarOfD1A(
  page: Page,
  expected: { readonly locale: Locale; readonly title: string },
): Promise<void> {
  await expect(page.getByTestId("top-bar-title")).toHaveText(expected.title);
  await expect(page.getByTestId("top-bar-step")).toHaveAttribute(
    "aria-label",
    stepSentence(expected.locale, 1),
  );
  await expect(page.locator("[role='progressbar'], progress")).toHaveCount(0);

  const bar = await readTopBar(page);
  const detail = JSON.stringify(bar);
  expect(
    Math.abs(height(bar.band) - TOP_BAR_BAND_PX),
    detail,
  ).toBeLessThanOrEqual(BAND_TOLERANCE_PX);
  expect(
    Math.abs(bar.viewportWidth - bar.chip.right - TOP_BAR_INSET_PX),
    detail,
  ).toBeLessThanOrEqual(LAYOUT_TOLERANCE_PX);
  expect(bar.chip.left, detail).toBeGreaterThan(bar.titleTextRight);
  expect(bar.chipIsLastInTheBand, detail).toBe(true);
  // The account control (frame DA19A) is the one thing the owner put between the title and the chip: it stands after
  // the title, and the chip is still the band's last item and not behind it.
  expect(bar.account.left, detail).toBeGreaterThan(bar.titleTextRight);
  expect(bar.account.right, detail).toBeLessThanOrEqual(
    bar.chip.left + LAYOUT_TOLERANCE_PX,
  );

  // **Nothing painted between the title and the account control** — the borrowed divider is gone. Every pixel
  // of the strip, above the band's own bottom rule, is the band's paper.
  const strip = {
    x: Math.ceil(bar.titleTextRight) + 2,
    y: Math.ceil(bar.band.top) + 2,
    width: Math.floor(bar.account.left) - Math.ceil(bar.titleTextRight) - 4,
    height: Math.floor(height(bar.band)) - 6,
  };
  expect(strip.width, detail).toBeGreaterThan(0);
  const paperPixels = await countPixels(page, strip, {
    kind: "near",
    color: bar.paper,
    tolerance: PAPER_TOLERANCE,
  });
  expect(paperPixels, detail).toBe(strip.width * strip.height);
}

/** Rendering noise on a flat fill: the band is one colour with no gradient and no image, so anything
 *  past this is a painted thing rather than antialiasing. */
export const PAPER_TOLERANCE = 3;

export async function expectNothingSidewaysAtEveryWidth(
  page: Page,
): Promise<void> {
  for (const viewport of SIDEWAYS_VIEWPORTS) {
    await page.setViewportSize(viewport);
    const overflow = await readSidewaysOverflow(page);
    const detail = JSON.stringify({ viewport, overflow });
    expect(overflow.document.scrollWidth, detail).toBeLessThanOrEqual(
      overflow.document.clientWidth,
    );
    for (const column of overflow.columns) {
      expect(column.scrollWidth, detail).toBeLessThanOrEqual(
        column.clientWidth,
      );
    }
  }
}

/** Every shape row, field, reason, note and *Continuă* can be scrolled to and tapped at its centre, and
 *  nothing in the form column scrolls sideways — `room-length-fields-fit.e2e.spec.ts`'s reach claim,
 *  at desktop. */
export async function expectEveryTargetReachable(page: Page): Promise<void> {
  const column = await formColumnScroll(page);
  const detail = JSON.stringify(column);
  expect(column.scrollWidth, detail).toBeLessThanOrEqual(column.clientWidth);
  expect(column.overflowX, detail).toBe("hidden");
  expect(["auto", "scroll"], detail).toContain(column.overflowY);
  expect(await documentScrollsSideways(page)).toBe(false);

  const reachable = [
    ...(await page
      .locator(
        [
          "input[data-testid^='room-shape-']",
          "input[data-testid^='room-length-']",
          "[data-testid^='room-length-reason-']",
          "[data-testid='room-presets-after-valid']",
        ].join(", "),
      )
      .all()),
    continueButton(page),
  ];
  expect(reachable.length).toBeGreaterThan(8);
  for (const target of reachable) {
    await target.scrollIntoViewIfNeeded();
    const reach = await reachOf(target);
    expect(reach.isTopmostAtItsCentre, JSON.stringify(reach)).toBe(true);
    expect(reach.clippedPx, JSON.stringify(reach)).toBeLessThan(1);
  }
}

// ===========================================================================================
// Navigation — how the tests reach a state. No assertion lives below this line.
// ===========================================================================================

export const COMPOSE_TIMEOUT_MS = 90_000;

export function roomScreen(page: Page): Locator {
  return page.locator("main[data-room-substate]");
}

export function continueButton(page: Page): Locator {
  return page.getByTestId("room-continue");
}

export async function openRoom(
  page: Page,
  locale: Locale,
  query = "",
): Promise<void> {
  const search = query === "" ? "" : `?${query}`;
  await page.goto(`/${locale}/configurator/room${search}`);
  await roomScreen(page).waitFor();
}

/** The bare route, opened and waited on until it is the default L room (frame C1: replaced once, drawn at 1B). */
export async function openDefaultRoom(
  page: Page,
  locale: Locale,
): Promise<void> {
  const path = `/${locale}/configurator/room`;
  await page.goto(path);
  await expectDefaultRoomOpen(page, path);
}

export interface HeldWrites {
  readonly release: () => Promise<void>;
}

/** Holds every `POST /api/designs` — the mint that ends composition — so 1F stays on screen for as
 *  long as a test measures it, and aborts them on release so no row is ever written. */
export async function holdDesignWrites(page: Page): Promise<HeldWrites> {
  const held: Route[] = [];
  const isDesignMint = (url: URL) => url.pathname === "/api/designs";
  await page.route(isDesignMint, async (route) => {
    if (route.request().method() === "POST") {
      held.push(route);
      return;
    }
    await route.continue();
  });
  return {
    release: async () => {
      await Promise.all(
        held.map((route) => route.abort().catch(() => undefined)),
      );
      await page.unrouteAll({ behavior: "ignoreErrors" });
    },
  };
}

/** From a valid room at 1D: *Continuă*, then wait for the composition to finish while its write is
 *  held. */
export async function composeAndHold(page: Page): Promise<void> {
  await continueButton(page).click();
  await expect(page.getByTestId("room-compose-notice")).toHaveAttribute(
    "data-compose-phase",
    "composed",
    { timeout: COMPOSE_TIMEOUT_MS / 2 },
  );
}

export interface SettledShapeChange {
  readonly query: string;
  readonly substate: string | null;
  readonly fields: Readonly<Record<string, string>>;
  readonly focusedTestId: string | null;
  readonly designWrites: readonly string[];
  readonly everComposed: boolean;
}

/** Opens frame D1C's room in a fresh page, activates something, and reads the state it settled in:
 *  the canonical query, the fields as typed, where focus went, and anything written or composed. */
export async function settleFromFrameRoom(
  browser: Browser,
  activate: (page: Page) => Promise<void>,
): Promise<SettledShapeChange> {
  const context = await browser.newContext({ viewport: DESKTOP });
  const page = await context.newPage();
  const designWrites: string[] = [];
  page.on("request", (request) => {
    if (
      new URL(request.url()).pathname.startsWith("/api/designs") &&
      ["POST", "PUT"].includes(request.method())
    ) {
      designWrites.push(`${request.method()} ${request.url()}`);
    }
  });
  await page.addInitScript(() => {
    const flags = window as unknown as { __everComposed: boolean };
    flags.__everComposed = false;
    new MutationObserver(() => {
      if (document.querySelector("[data-testid='room-compose']") !== null) {
        flags.__everComposed = true;
      }
    }).observe(document, { childList: true, subtree: true });
  });
  try {
    await openRoom(page, "ro", FRAME_ONE_C_ROOM.query);
    await page.getByTestId("room-suggestion-action").waitFor();
    await activate(page);
    await page.waitForURL((url) => url.searchParams.get("shape") === "linear");
    await expect(roomScreen(page)).toHaveAttribute("data-room-substate", "1D");
    await page.waitForLoadState("networkidle");
    return {
      query: canonicalQuery(new URL(page.url()).search),
      substate: await roomScreen(page).getAttribute("data-room-substate"),
      fields: {
        wallA: await page.getByTestId("room-length-wallA").inputValue(),
        height: await page.getByTestId("room-length-height").inputValue(),
      },
      focusedTestId: await page.evaluate(
        () => document.activeElement?.getAttribute("data-testid") ?? null,
      ),
      designWrites,
      everComposed: await page.evaluate(
        () => (window as unknown as { __everComposed: boolean }).__everComposed,
      ),
    };
  } finally {
    await context.close();
  }
}

/** A query with its keys sorted, so two settles are compared by content rather than key order. */
export function canonicalQuery(search: string): string {
  const params = new URLSearchParams(search);
  params.sort();
  return params.toString();
}

/** The `data-testid` (or tag) of each stop a keyboard walk from the top of the page lands on. */
export async function tabStops(page: Page): Promise<readonly string[]> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  });
  const stops: string[] = [];
  for (let press = 0; press < MAX_TAB_STOPS; press += 1) {
    await page.keyboard.press("Tab");
    stops.push(
      await page.evaluate(() => {
        const focused = document.activeElement;
        return focused?.getAttribute("data-testid") ?? focused?.tagName ?? "";
      }),
    );
  }
  return stops;
}

/** More than one pass over 1C's controls, so a stop that exists is met. */
export const MAX_TAB_STOPS = 30;

// ===========================================================================================
// Readouts — measurement only, taken in the page.
// ===========================================================================================

export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The item a readout needs, or a thrown error naming it — never a silent `undefined`. */
export function nth<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined)
    throw new Error(`no item ${String(index)} of ${String(items.length)}`);
  return item;
}

export function present<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined)
    throw new Error(`missing: ${what}`);
  return value;
}

export function width(rect: Rect): number {
  return rect.right - rect.left;
}

export function height(rect: Rect): number {
  return rect.bottom - rect.top;
}

export function overlaps(first: Rect, second: Rect): boolean {
  return (
    first.left < second.right &&
    second.left < first.right &&
    first.top < second.bottom &&
    second.top < first.bottom
  );
}

export interface OneCColumn {
  readonly fieldRowBottom: number;
  readonly firstFieldLeft: number;
  readonly lastFieldRight: number;
  readonly reasons: readonly Rect[];
  readonly clause: Rect | null;
  readonly card: Rect | null;
  readonly note: Rect | null;
}

/** 1C's column: where the row of field boxes ends, the reasons under it, and what follows. */
export async function readOneCColumn(page: Page): Promise<OneCColumn> {
  return page.getByTestId("room-fields").evaluate((fields) => {
    const need = <T>(value: T | null | undefined, what: string): T => {
      if (value === null || value === undefined)
        throw new Error(`missing: ${what}`);
      return value;
    };
    const rectOf = (element: Element) => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      return { left, top, right, bottom };
    };
    const rectOrNull = (testId: string) => {
      const element = document.querySelector(`[data-testid='${testId}']`);
      return element === null ? null : rectOf(element);
    };
    const boxes = [
      ...fields.querySelectorAll("input[data-testid^='room-length-']"),
    ].map((input) =>
      need(input.parentElement, "a field box").getBoundingClientRect(),
    );
    return {
      fieldRowBottom: Math.max(...boxes.map((box) => box.bottom)),
      firstFieldLeft: Math.min(...boxes.map((box) => box.left)),
      lastFieldRight: Math.max(...boxes.map((box) => box.right)),
      reasons: [
        ...fields.querySelectorAll("[data-testid^='room-length-reason-']"),
      ].map(rectOf),
      clause: rectOrNull("room-linear-suggestion"),
      card: rectOrNull("room-suggestion-card"),
      note: rectOrNull("room-presets-after-valid"),
    };
  });
}

export interface TopBarReadout {
  readonly viewportWidth: number;
  readonly band: Rect;
  readonly chip: Rect;
  /** The account control's cell, which stands between the title and the chip since M8B Lot 2 U3 (frame DA19A). */
  readonly account: Rect;
  readonly titleTextRight: number;
  readonly chipIsLastInTheBand: boolean;
  readonly paper: readonly [number, number, number];
}

export async function readTopBar(page: Page): Promise<TopBarReadout> {
  return page.getByTestId("top-bar-title").evaluate((title) => {
    const need = <T>(value: T | null | undefined, what: string): T => {
      if (value === null || value === undefined)
        throw new Error(`missing: ${what}`);
      return value;
    };
    const rectOf = (element: Element) => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      return { left, top, right, bottom };
    };
    const cell = need(title.closest("header"), "the title cell");
    const band = need(cell.parentElement, "the band");
    const chip = need(
      document.querySelector("[data-testid='top-bar-locale']"),
      "the locale chip",
    );
    const account = need(
      document.querySelector("[data-testid='top-bar-account']"),
      "the account control's cell",
    );
    const range = document.createRange();
    range.selectNodeContents(title);
    const chipBox = chip.getBoundingClientRect();
    const everythingInTheBand = [...band.querySelectorAll("*")].filter(
      (element) =>
        element.getBoundingClientRect().width > 0 &&
        !chip.contains(element) &&
        !element.contains(chip),
    );
    const paper = need(
      getComputedStyle(cell).backgroundColor.match(/\d+/g),
      "the paper colour",
    )
      .slice(0, 3)
      .map(Number) as [number, number, number];
    return {
      viewportWidth: document.documentElement.clientWidth,
      band: rectOf(band),
      chip: rectOf(chip),
      account: rectOf(account),
      titleTextRight: range.getBoundingClientRect().right,
      chipIsLastInTheBand: everythingInTheBand.every(
        (element) =>
          element.getBoundingClientRect().right <= chipBox.left + 0.5,
      ),
      paper,
    };
  });
}

export async function composedPinTexts(page: Page): Promise<readonly string[]> {
  return page.locator("[data-testid^='room-composed-pin-']").allTextContents();
}

export interface ComposeLayout {
  readonly steps: Rect;
  readonly panel: Rect;
  readonly canvasCount: number;
}

export async function readComposeLayout(page: Page): Promise<ComposeLayout> {
  return page.getByTestId("room-compose").evaluate((compose) => {
    const need = <T>(value: T | null | undefined, what: string): T => {
      if (value === null || value === undefined)
        throw new Error(`missing: ${what}`);
      return value;
    };
    const rectOf = (element: Element) => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      return { left, top, right, bottom };
    };
    const rows = need(
      compose.querySelector("[data-testid='room-compose-rows']"),
      "the rows",
    );
    return {
      steps: rectOf(rows),
      panel: rectOf(
        need(
          compose.querySelector("[data-testid='room-composed-picture']"),
          "the picture",
        ),
      ),
      canvasCount: compose.querySelectorAll("canvas").length,
    };
  });
}

export interface SidewaysOverflow {
  readonly document: {
    readonly scrollWidth: number;
    readonly clientWidth: number;
  };
  readonly columns: readonly {
    readonly testId: string;
    readonly scrollWidth: number;
    readonly clientWidth: number;
  }[];
}

/** The document, and every column the screen is built of — the top bar, the body and the footer. */
export async function readSidewaysOverflow(
  page: Page,
): Promise<SidewaysOverflow> {
  return page.evaluate(() => {
    const columns = [
      ...document.querySelectorAll("main[data-room-substate] > div"),
    ];
    return {
      document: {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      },
      columns: columns.map((column, index) => ({
        testId: column.getAttribute("data-testid") ?? `column-${String(index)}`,
        scrollWidth: column.scrollWidth,
        clientWidth: column.clientWidth,
      })),
    };
  });
}

export async function documentScrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
}

export interface FormColumnScroll {
  readonly overflowX: string;
  readonly overflowY: string;
  readonly scrollWidth: number;
  readonly clientWidth: number;
}

/** The first ancestor of the fields that clips or scrolls — the form column. */
export async function formColumnScroll(page: Page): Promise<FormColumnScroll> {
  return page.getByTestId("room-fields").evaluate((fields) => {
    let column: HTMLElement | null = fields.parentElement;
    while (
      column !== null &&
      getComputedStyle(column).overflowY === "visible"
    ) {
      column = column.parentElement;
    }
    if (column === null)
      throw new Error("no column clips or scrolls the fields");
    return {
      overflowX: getComputedStyle(column).overflowX,
      overflowY: getComputedStyle(column).overflowY,
      scrollWidth: column.scrollWidth,
      clientWidth: column.clientWidth,
    };
  });
}

export async function footerBox(page: Page): Promise<Rect> {
  return continueButton(page).evaluate((cta) => {
    const need = <T>(value: T | null | undefined, what: string): T => {
      if (value === null || value === undefined)
        throw new Error(`missing: ${what}`);
      return value;
    };
    const { left, top, right, bottom } = need(
      cta.parentElement,
      "the footer",
    ).getBoundingClientRect();
    return { left, top, right, bottom };
  });
}

export interface Reach {
  readonly isTopmostAtItsCentre: boolean;
  readonly clippedPx: number;
}

/** Whether a tap at the element's centre lands on it, and how much of it its scrolling column — or,
 *  outside one, the viewport — still cuts off (`room-length-fields-fit.e2e.spec.ts`'s `reachOf`). */
export async function reachOf(target: Locator): Promise<Reach> {
  return target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const answered = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    let column: HTMLElement | null = element.parentElement;
    while (
      column !== null &&
      getComputedStyle(column).overflowY === "visible"
    ) {
      column = column.parentElement;
    }
    const visible =
      column === null
        ? { top: 0, bottom: window.innerHeight }
        : column.getBoundingClientRect();
    return {
      isTopmostAtItsCentre: answered !== null && element.contains(answered),
      clippedPx:
        Math.max(0, visible.top - box.top) +
        Math.max(0, box.bottom - visible.bottom),
    };
  });
}

/** The grid the hit area is sampled on. A measured side can read short of the true one by a step. */
export const SCAN_STEP_PX = 0.5;
/** How far past the button's own box the grid reaches, so a widened target is not cut off by it. */
export const SCAN_MARGIN_PX = 24;

export interface HelpLayout {
  readonly inputs: readonly { readonly id: string; readonly box: Rect }[];
  readonly targets: readonly {
    readonly id: string;
    readonly hit: Rect;
    readonly box: Rect;
  }[];
}

/** Every visible input, and each help button's hit area as `elementFromPoint` answers it —
 *  `room-length-fields-fit.e2e.spec.ts`'s scan, at desktop. */
export async function helpTargetsAndInputs(page: Page): Promise<HelpLayout> {
  return page.evaluate(
    ({ step, margin }) => {
      const rectOf = (element: Element) => {
        const { left, top, right, bottom } = element.getBoundingClientRect();
        return { left, top, right, bottom };
      };
      const inputs = [...document.querySelectorAll("input")]
        .filter((input) => input.getBoundingClientRect().width > 0)
        .map((input) => ({
          id: input.dataset.testid ?? "",
          box: rectOf(input),
        }));
      const buttons = [
        ...document.querySelectorAll<HTMLElement>(
          "[data-testid^='room-length-help-wall']",
        ),
      ];
      const targets = buttons.map((button) => {
        const box = rectOf(button);
        const hit = {
          left: Infinity,
          top: Infinity,
          right: -Infinity,
          bottom: -Infinity,
        };
        for (let y = box.top - margin; y < box.bottom + margin; y += step) {
          for (let x = box.left - margin; x < box.right + margin; x += step) {
            const answered = document.elementFromPoint(x, y);
            if (answered === null || !button.contains(answered)) continue;
            hit.left = Math.min(hit.left, x);
            hit.top = Math.min(hit.top, y);
            hit.right = Math.max(hit.right, x + step);
            hit.bottom = Math.max(hit.bottom, y + step);
          }
        }
        return { id: button.dataset.testid ?? "", hit, box };
      });
      return { inputs, targets };
    },
    { step: SCAN_STEP_PX, margin: SCAN_MARGIN_PX },
  );
}

export function recordPageErrors(page: Page): readonly string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    errors.push(error.message);
  });
  return errors;
}

// ===========================================================================================
// Frame C1's readouts — the shape rows and tiles, the form and the picture.
// ===========================================================================================

export interface ShapeCards {
  readonly cardIds: readonly string[];
  readonly cards: readonly Rect[];
  /** Each card's radio, which is stretched over the card's whole box. */
  readonly radios: readonly Rect[];
}

/** The three shape cards in markup order, and the radio inside each. */
export async function readShapeCards(page: Page): Promise<ShapeCards> {
  return page.getByTestId("room-shapes").evaluate((shapes) => {
    const rectOf = (element: Element) => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      return { left, top, right, bottom };
    };
    const cards = [
      ...shapes.querySelectorAll<HTMLElement>(
        "[data-testid^='room-shape-card-']",
      ),
    ];
    return {
      cardIds: cards.map((card) => card.dataset.testid ?? ""),
      cards: cards.map(rectOf),
      radios: cards.map((card) => {
        const radio = card.querySelector("input[type='radio']");
        if (radio === null) throw new Error("a card without its radio");
        return rectOf(radio);
      }),
    };
  });
}

export interface FormLayout {
  readonly shapes: Rect;
  readonly corner: Rect | null;
  readonly fields: Rect;
  readonly labels: readonly Rect[];
  readonly fieldOrder: readonly string[];
  readonly picture: Rect;
  readonly bodyContentBottom: number;
  readonly bodyScrollWidth: number;
  readonly bodyClientWidth: number;
  readonly cta: Rect;
  readonly status: Rect;
  readonly footerContentLeft: number;
  readonly footerContentRight: number;
  readonly footerContentWidth: number;
}

/** The form's own boxes: the rows, the corner, the fields, the picture beside them and the footer. */
export async function readFormLayout(page: Page): Promise<FormLayout> {
  return page.getByTestId("room-fields").evaluate((fields) => {
    const need = <T>(value: T | null | undefined, what: string): T => {
      if (value === null || value === undefined)
        throw new Error(`missing: ${what}`);
      return value;
    };
    const rectOf = (element: Element) => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      return { left, top, right, bottom };
    };
    const byTestId = (testId: string) =>
      document.querySelector(`[data-testid='${testId}']`);
    const picture = need(byTestId("room-picture"), "the picture");
    const body = need(picture.parentElement, "the body");
    const corner = byTestId("room-corner");
    const cta = need(byTestId("room-continue"), "Continue");
    const footer = need(cta.parentElement, "the footer");
    const footerBox = footer.getBoundingClientRect();
    const footerStyle = getComputedStyle(footer);
    const footerLeft =
      footerBox.left + Number.parseFloat(footerStyle.paddingLeft);
    const footerRight =
      footerBox.right - Number.parseFloat(footerStyle.paddingRight);
    const inputs = [
      ...fields.querySelectorAll<HTMLInputElement>(
        "input[data-testid^='room-length-']",
      ),
    ].sort(
      (first, second) =>
        first.getBoundingClientRect().top -
          second.getBoundingClientRect().top ||
        first.getBoundingClientRect().left -
          second.getBoundingClientRect().left,
    );
    return {
      shapes: rectOf(need(byTestId("room-shapes"), "the shape rows")),
      corner: corner === null ? null : rectOf(corner),
      fields: rectOf(fields),
      labels: [...fields.querySelectorAll("label")].map(rectOf),
      fieldOrder: inputs.map((input) =>
        (input.dataset.testid ?? "").replace("room-length-", ""),
      ),
      picture: rectOf(picture),
      bodyContentBottom:
        body.getBoundingClientRect().bottom -
        Number.parseFloat(getComputedStyle(body).paddingBottom),
      bodyScrollWidth: body.scrollWidth,
      bodyClientWidth: body.clientWidth,
      cta: rectOf(cta),
      status: rectOf(need(byTestId("room-status-line"), "the status line")),
      footerContentLeft: footerLeft,
      footerContentRight: footerRight,
      footerContentWidth: footerRight - footerLeft,
    };
  });
}

export interface PinPaint {
  readonly flagged: string | null;
  /** The colours a flag would change, to compare a pin against one that is not flagged. */
  readonly ink: string;
  readonly background: string;
  readonly border: string;
}

/** What the picture's pin for `wall` says and how it is painted. */
export async function readPinPaint(
  page: Page,
  wall: "A" | "B" | "C",
): Promise<PinPaint> {
  return page.getByTestId(`room-picture-pin-${wall}`).evaluate((pin) => {
    // The pin is the 44 px target; its paint is on the chip inside it (ADR 0189 decision 3).
    const chip = pin.firstElementChild ?? pin;
    const style = getComputedStyle(chip);
    return {
      flagged: pin.getAttribute("data-flagged"),
      ink: style.color,
      background: style.backgroundColor,
      border: style.borderTopColor,
    };
  });
}
