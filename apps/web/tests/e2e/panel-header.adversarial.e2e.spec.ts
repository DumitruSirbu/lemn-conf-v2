// M19 W2 adversarial QA on the phone (plan §6 AC-H1 to AC-H7, AC-N1, AC-O1 to AC-O3, AC-C1, AC-C5, AC-S1, AC-K1's
// header half, AC-K2's header half; §7 rows 10 to 20; ADR 0199 decisions 2 to 5 and 10; ADR 0065 7b). What
// `price-header-growth.e2e.spec.ts` cannot reach: it injects the warning, so here the flagged total is the real one,
// produced the way `overflow-mark.e2e.spec.ts` produces it (wall A stored narrower than the run on it, ADR 0083
// decision 10), and read through the model and the stylesheet the customer gets. Beside it: the header's boxes, names,
// colours and type in both locales at both phones, the heights the plan sets on a quiet body, a real move confirmation
// in the collapsed and the open sheet, the access check that failed and its retry in the tab order, the share view's
// reason, and a pick that lands where the bin now stands.
//
// **Must not run concurrently with any other persistence live run**: every test mints a row and deletes it (ADR 0006).
import { readFileSync } from "node:fs";

import { NARROWED_ROOM_OVERFLOWING_DESIGN } from "@lemnaria/configurator-domain";
import { expect, type Page, type TestInfo } from "@playwright/test";

import { selectByTap } from "./support/cabinet-move-extend";
import { revealedCameraChip } from "./support/camera-row";
import {
  atThisCanvas,
  SINK_CABINET_TAP,
  tapCanvas,
} from "./support/canvas-taps";
import {
  openSheetSection,
  readSelection,
  storedRevision,
} from "./support/panel";
import {
  issueShareLink,
  openSeededDesign,
  openSharedDesign,
  test,
  type SeededDesign,
} from "./support/seeded-design";

const SCENE_SETTLE_MS = 2000;
const LAYOUT_SETTLE_MS = 400;
const COMMAND_SETTLE_MS = 1200;
const CAMERA_SETTLE_MS = 1500;
const LONG_TEST_MS = 180_000;
const PHONE = { width: 390, height: 844 } as const;
const SMALL_PHONE = { width: 320, height: 568 } as const;
const PHONES = [PHONE, SMALL_PHONE] as const;
const RAIL_FROM_WIDTH_PX = 900;
const SLACK_PX = 1;
/** §10.1's touch floor, the phone's `--chip-height`. */
const TOUCH_TARGET_PX = 44;
/** ADR 0199 decision 10's token, as the browser computes `#3f7a45`. */
const CONFIRM_RGB = "rgb(63, 122, 69)";
const WHITE_RGB = "rgb(255, 255, 255)";
/** WCAG AA for text and the icons standing in for it. */
const MIN_CONTRAST = 4.5;
/** AC-C1: frame C's 198 px [doc] with production line heights. */
const QUIET_COLLAPSED_MAX_PX = 215;
/** AC-O1, the owner's number: the room an open section has on a quiet sheet. */
const QUIET_OPEN_CONTENT_MIN_PX = 422;
/** AC-O2, a planning threshold: 422 less one notice line. */
const ONE_NOTICE_OPEN_CONTENT_MIN_PX = 380;
/** AC-O3: at least one offer row (`--row-height`). */
const ONE_ROW_PX = 82;
/** §10: an open sheet is 78 dvh. */
const OPEN_SHEET_FRACTION = 0.78;
/** AC-H6's witness, the longest label the seeded catalogue has: 295 px of Romanian at the title's size [measured]. */
// eslint-disable-next-line no-restricted-syntax -- an injected input whose width is the point, not asserted wording.
const LONG_TITLE = "Dulap suspendat cu uscător de vase";
/** The sections AC-O1 names. */
const OPEN_SECTIONS = ["replace", "finish", "handle", "width"] as const;
/** In the wall B camera a tap here picks the oven tower `p5` and, once its collapsed sheet is up, stands on its enabled
 *  bin. Found by a grid of real taps (x 272 to 328, y 592 to 640, by 4 px, in the three cameras, M19 W2 QA): only wall B
 *  has the case, at x 288 to 304 for y 604 and 608 and x 280 to 288 for y 612; this is the middle of the first two rows. */
const PICK_UNDER_THE_BIN = { x: 296, y: 606 };
/** The narrowed room's width (ADR 0083 decision 10): wall A then holds less than the run standing on it. */
const NARROWED_ROOM_WIDTH_MM = NARROWED_ROOM_OVERFLOWING_DESIGN.room.widthMm;

type Locale = "ro" | "ru";

interface HeaderCopy {
  readonly remove: string;
  readonly done: string;
  readonly overflowingTotalWarning: string;
}

function headerCopyOf(locale: Locale): HeaderCopy {
  const messages = JSON.parse(
    readFileSync(
      new URL(`../../src/messages/${locale}.json`, import.meta.url),
      "utf8",
    ),
  ) as {
    panel: { remove: string; done: string };
    price: { overflowingTotalWarning: string };
  };
  return {
    remove: messages.panel.remove,
    done: messages.panel.done,
    overflowingTotalWarning: messages.price.overflowingTotalWarning,
  };
}

const COPY: Readonly<Record<Locale, HeaderCopy>> = {
  ro: headerCopyOf("ro"),
  ru: headerCopyOf("ru"),
};

// ---------------------------------------------------------------------------------------------------------------------
// Opening and picking

async function openAndSettle(
  page: Page,
  design: SeededDesign,
  locale?: Locale,
): Promise<void> {
  await openSeededDesign(page, design, locale ? { locale } : {});
  await page.waitForTimeout(SCENE_SETTLE_MS);
}

/** Picks the sink cabinet `p0` from a closed panel in the overview, the one canvas point that holds in every locale. */
async function pickTheSinkCabinet(page: Page): Promise<void> {
  if ((await page.getByTestId("editor-panel").count()) > 0) {
    await page.getByTestId("panel-done").tap();
    await expect(page.getByTestId("editor-panel")).toHaveCount(0);
  }
  await tapCanvas(page, SINK_CABINET_TAP);
  await expect(page.getByTestId("editor-panel")).toHaveCount(1);
  await expect(async () => {
    expect((await readSelection(page)).selectionId).toBe("p0");
  }).toPass({ timeout: 2000 });
}

/** The tall pantry `p6`: no refused move, no extension, no notice, so its sheet is the plan's quiet one. */
async function pickTheQuietPantry(page: Page): Promise<void> {
  await selectByTap(page, "p6", "B");
  await expect(page.getByTestId("editor-panel")).toHaveAttribute(
    "data-sheet",
    "collapsed",
  );
  await expect(page.getByTestId("panel-notice")).toHaveAttribute(
    "data-empty",
    "true",
  );
  await expect(page.getByTestId("position-reasons")).toHaveCount(0);
  await expect(page.locator('[data-testid^="position-extend-"]')).toHaveCount(
    0,
  );
}

/** The dishwasher `p1`, between two neighbours on wall A: its right move swaps it with `p2` and leaves both moves offered,
 *  so the confirmation is the only thing the press adds to the sheet (`p6`'s left move, say, also adds a refusal line). */
async function pickTheDishwasher(page: Page): Promise<void> {
  await selectByTap(page, "p1", "A");
  await expect(page.getByTestId("panel-notice")).toHaveAttribute(
    "data-empty",
    "true",
  );
  await expect(page.getByTestId("position-reasons")).toHaveCount(0);
}

/** Presses the right move and waits for its confirmation; the row itself must come out of it as it went in. */
async function moveRightAndConfirm(page: Page): Promise<void> {
  const rowBefore = await page.getByTestId("section-position").boundingBox();
  await page.getByTestId("position-move-right").tap();
  await expect(page.getByTestId("panel-notice")).toHaveAttribute(
    "data-empty",
    "false",
  );
  await page.waitForTimeout(COMMAND_SETTLE_MS);
  await expect(page.getByTestId("position-reasons")).toHaveCount(0);
  const rowAfter = await page.getByTestId("section-position").boundingBox();
  expect(
    Math.abs((rowAfter?.height ?? 0) - (rowBefore?.height ?? 0)),
    "the move left the position row's own height alone",
  ).toBeLessThanOrEqual(SLACK_PX);
}

async function atViewport(
  page: Page,
  viewport: { readonly width: number; readonly height: number },
): Promise<void> {
  await page.setViewportSize(viewport);
  await page.waitForTimeout(LAYOUT_SETTLE_MS);
}

/** Stores the seeded kitchen with wall A declared narrower than the run standing on it, built from the document the
 *  API returns so it cannot drift; the design still saves (ADR 0065 decision 7), and its total is then flagged. */
async function storeANarrowedRoom(
  page: Page,
  stored: SeededDesign,
): Promise<void> {
  const status = await page.evaluate(
    async (target: SeededDesign & { readonly widthMm: number }) => {
      const loaded = await fetch(`/api/designs/${target.id}`);
      const { design } = (await loaded.json()) as {
        design: { room: Record<string, unknown> };
      };
      const saved = await fetch(`/api/designs/${target.id}`, {
        method: "PUT",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-expected-revision": target.revision,
        },
        body: JSON.stringify({
          ...design,
          room: { ...design.room, widthMm: target.widthMm },
        }),
      });
      return saved.status;
    },
    { ...stored, widthMm: NARROWED_ROOM_WIDTH_MM },
  );
  expect(status).toBe(200);
}

/** Opens the narrowed design and picks the body standing at the sink's point, so a real flagged total is on the sheet. */
async function openTheFlaggedTotal(
  page: Page,
  design: SeededDesign,
): Promise<void> {
  await page.goto("/ro/configurator/room");
  await storeANarrowedRoom(page, design);
  await openAndSettle(page, design);
  await page.tap("canvas", {
    position: await atThisCanvas(page, SINK_CABINET_TAP),
  });
  await expect(page.getByTestId("editor-panel")).toHaveCount(1);
  await expect(page.getByTestId("panel-price-overflow")).toHaveCount(1);
}

// ---------------------------------------------------------------------------------------------------------------------
// Reading the header in the page

interface Box {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly width: number;
  readonly height: number;
}

interface HeaderReading {
  readonly viewport: { readonly width: number; readonly height: number };
  readonly sheet: Box;
  readonly header: Box;
  readonly headerContent: { readonly left: number; readonly right: number };
  readonly headerOverflowX: number;
  readonly headerChildren: readonly string[];
  readonly text: Box;
  readonly actions: Box;
  readonly title: Box & {
    readonly lineHeight: number;
    readonly isTruncated: boolean;
    readonly textOverflow: string;
  };
  readonly detail: Box & {
    readonly lineHeight: number;
    readonly overflowX: number;
    readonly overflowY: number;
    readonly textOverflow: string;
    readonly text: string;
  };
  readonly buttons: readonly {
    readonly id: string;
    readonly box: Box;
    readonly name: string;
    readonly radius: string;
    readonly color: string;
    readonly background: string;
    readonly isInHeader: boolean;
    readonly isInActions: boolean;
    readonly isHittable: boolean;
    readonly isDisabled: boolean;
  }[];
  readonly prices: number;
  readonly price?: {
    readonly isInTextColumn: boolean;
    readonly ariaLive: string;
    readonly display: string;
    readonly label: {
      readonly size: string;
      readonly weight: string;
      readonly transform: string;
    };
    readonly amount: {
      readonly size: string;
      readonly weight: string;
      readonly transform: string;
    };
  };
  readonly region: {
    readonly count: number;
    readonly role: string;
    readonly display: string;
    readonly indexInHeader: number;
  };
  readonly warning?: Box & {
    readonly text: string;
    readonly display: string;
    readonly lineHeight: number;
    readonly isClipped: boolean;
    readonly textOverflow: string;
    readonly isInRegion: boolean;
  };
  readonly reason?: Box & {
    readonly lines: number;
    readonly overflowX: number;
  };
  readonly closes: number;
  readonly footers: number;
  readonly dock?: Box;
  readonly position?: Box;
  /** Interactive elements outside the body and the dock that stand below the dock's top. */
  readonly belowTheDock: readonly string[];
}

function readTheHeader(page: Page): Promise<HeaderReading> {
  return page.evaluate(() => {
    const boxOf = (element: Element): Box => {
      const { top, bottom, left, right, width, height } =
        element.getBoundingClientRect();
      return { top, bottom, left, right, width, height };
    };
    const must = <T extends Element>(
      element: T | null | undefined,
      name: string,
    ): T => {
      if (!element) throw new Error(`the sheet has no ${name}`);
      return element;
    };
    const sheet = must(
      document.querySelector('[data-testid="editor-panel"]'),
      "panel",
    );
    const header = must(sheet.querySelector(":scope > header"), "header");
    const [text, actions] = [...header.children];
    const title = must(
      header.querySelector('[data-testid="panel-label"]'),
      "title",
    );
    const detail = must(
      header.querySelector('[data-testid="panel-detail"]'),
      "details",
    );
    const dock = sheet.querySelector('[data-testid="section-nav"]');
    const body = sheet.querySelector('[data-testid="panel-body"]');
    const headerStyle = getComputedStyle(header);
    const headerBox = header.getBoundingClientRect();
    const titleStyle = getComputedStyle(title);
    const detailStyle = getComputedStyle(detail);
    const price = document.querySelector('[data-testid="panel-price"]');
    const region = sheet.querySelector(
      '[data-testid="panel-price-flag-region"]',
    );
    const warning = sheet.querySelector('[data-testid="panel-price-overflow"]');
    const reason = sheet.querySelector('[data-testid="panel-remove-reason"]');
    const fontOf = (element: Element | undefined) => {
      const style = element ? getComputedStyle(element) : undefined;
      return {
        size: style?.fontSize ?? "",
        weight: style?.fontWeight ?? "",
        transform: style?.textTransform ?? "",
      };
    };
    const dockTop = dock
      ? dock.getBoundingClientRect().top
      : Number.POSITIVE_INFINITY;
    const belowTheDock = [
      ...sheet.querySelectorAll("button, a[href], input, [tabindex]"),
    ]
      .filter(
        (element) =>
          !(body?.contains(element) ?? false) &&
          !(dock?.contains(element) ?? false),
      )
      .filter((element) => element.getBoundingClientRect().height > 0)
      .filter((element) => element.getBoundingClientRect().top >= dockTop - 1)
      .map((element) => element.getAttribute("data-testid") ?? element.tagName);
    return {
      viewport: { width: innerWidth, height: innerHeight },
      sheet: boxOf(sheet),
      header: boxOf(header),
      headerContent: {
        left: headerBox.left + Number.parseFloat(headerStyle.paddingLeft),
        right: headerBox.right - Number.parseFloat(headerStyle.paddingRight),
      },
      headerOverflowX: header.scrollWidth - header.clientWidth,
      headerChildren: [...header.children].map(
        (child) =>
          child.getAttribute("data-testid") ?? child.tagName.toLowerCase(),
      ),
      text: boxOf(must(text, "text column")),
      actions: boxOf(must(actions, "actions cluster")),
      title: {
        ...boxOf(title),
        lineHeight: Number.parseFloat(titleStyle.lineHeight),
        isTruncated: title.scrollWidth > title.clientWidth,
        textOverflow: titleStyle.textOverflow,
      },
      detail: {
        ...boxOf(detail),
        lineHeight: Number.parseFloat(detailStyle.lineHeight),
        overflowX: detail.scrollWidth - detail.clientWidth,
        overflowY: detail.scrollHeight - detail.clientHeight,
        textOverflow: detailStyle.textOverflow,
        text: (detail as HTMLElement).innerText,
      },
      buttons: ["panel-remove", "panel-done"].flatMap((id) => {
        const button = document.querySelector(`[data-testid="${id}"]`);
        if (!button) return [];
        const box = button.getBoundingClientRect();
        const hit = document.elementFromPoint(
          box.left + box.width / 2,
          box.top + box.height / 2,
        );
        const style = getComputedStyle(button);
        return [
          {
            id,
            box: boxOf(button),
            name: button.getAttribute("aria-label") ?? "",
            radius: style.borderTopLeftRadius,
            color: style.color,
            background: style.backgroundColor,
            isInHeader: header.contains(button),
            isInActions: actions?.contains(button) ?? false,
            isHittable: hit === button || button.contains(hit),
            isDisabled: (button as HTMLButtonElement).disabled,
          },
        ];
      }),
      prices: document.querySelectorAll('[data-testid="panel-price"]').length,
      ...(price
        ? {
            price: {
              isInTextColumn: text?.contains(price) ?? false,
              ariaLive: price.getAttribute("aria-live") ?? "",
              display: getComputedStyle(price).display,
              label: fontOf(price.children[0]),
              amount: fontOf(price.children[1]),
            },
          }
        : {}),
      region: {
        count: document.querySelectorAll(
          '[data-testid="panel-price-flag-region"]',
        ).length,
        role: region?.getAttribute("role") ?? "",
        display: region ? getComputedStyle(region).display : "",
        indexInHeader: region ? [...header.children].indexOf(region) : -1,
      },
      ...(warning
        ? {
            warning: {
              ...boxOf(warning),
              text: warning.textContent,
              display: getComputedStyle(warning).display,
              lineHeight: Number.parseFloat(
                getComputedStyle(warning).lineHeight,
              ),
              isClipped:
                warning.scrollHeight > warning.clientHeight + 1 ||
                warning.scrollWidth > warning.clientWidth + 1,
              textOverflow: getComputedStyle(warning).textOverflow,
              isInRegion: region?.contains(warning) ?? false,
            },
          }
        : {}),
      ...(reason
        ? {
            reason: {
              ...boxOf(reason),
              lines: Math.round(
                reason.getBoundingClientRect().height /
                  Number.parseFloat(getComputedStyle(reason).lineHeight),
              ),
              overflowX: reason.scrollWidth - reason.clientWidth,
            },
          }
        : {}),
      closes: document.querySelectorAll('[data-testid="panel-close"]').length,
      footers: sheet.querySelectorAll("footer").length,
      ...(dock ? { dock: boxOf(dock) } : {}),
      ...((): { position?: Box } => {
        const position = sheet.querySelector(
          '[data-testid="section-position"]',
        );
        return position ? { position: boxOf(position) } : {};
      })(),
      belowTheDock,
    };
  });
}

/** Attaches a measurement to the report and prints it, so a passing run still leaves the figure in its log. */
async function recordMeasurement(
  testInfo: TestInfo,
  name: string,
  value: unknown,
): Promise<void> {
  const body = JSON.stringify(value);
  console.log(`[m19-w2-qa] ${name} ${body}`);
  await testInfo.attach(name, { body, contentType: "application/json" });
}

function relativeLuminanceOf(rgb: string): number {
  const channels = (rgb.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
  if (channels.length !== 3) throw new Error(`not an rgb colour: ${rgb}`);
  const [red, green, blue] = channels.map((channel) => {
    const unit = channel / 255;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastOf(foreground: string, background: string): number {
  const [lighter, darker] = [
    relativeLuminanceOf(foreground),
    relativeLuminanceOf(background),
  ].sort((first, second) => second - first) as [number, number];
  return (lighter + 0.05) / (darker + 0.05);
}

function expectWithin(inner: Box, outer: Box, what: string): void {
  expect(inner.left, `${what}: left`).toBeGreaterThanOrEqual(
    outer.left - SLACK_PX,
  );
  expect(inner.right, `${what}: right`).toBeLessThanOrEqual(
    outer.right + SLACK_PX,
  );
  expect(inner.top, `${what}: top`).toBeGreaterThanOrEqual(
    outer.top - SLACK_PX,
  );
  expect(inner.bottom, `${what}: bottom`).toBeLessThanOrEqual(
    outer.bottom + SLACK_PX,
  );
}

function viewportBox(reading: HeaderReading): Box {
  const { width, height } = reading.viewport;
  return { top: 0, left: 0, right: width, bottom: height, width, height };
}

/** Content area as AC-O1 defines it: from the bottom of the position section to the dock's top. */
async function contentAreaOf(page: Page): Promise<number> {
  return page.evaluate(() => {
    const position = document.querySelector('[data-testid="section-position"]');
    const dock = document.querySelector('[data-testid="section-nav"]');
    if (!position || !dock)
      throw new Error("the sheet has no position row or dock");
    return (
      dock.getBoundingClientRect().top - position.getBoundingClientRect().bottom
    );
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// AC-H1, AC-H2, AC-H3, AC-H6, AC-H7, AC-T1: the header in both locales at both phones

for (const locale of ["ro", "ru"] as const) {
  test(`in ${locale}, the header holds the round bin and ✓ by their names, one price at one size, and nothing below the dock, at 390 and 320`, async ({
    page,
    seededDesign,
  }, testInfo) => {
    test.setTimeout(LONG_TEST_MS);
    await openAndSettle(page, seededDesign, locale);
    await pickTheSinkCabinet(page);

    const measured: Record<string, unknown> = {};
    for (const phone of PHONES) {
      await atViewport(page, phone);
      const reading = await readTheHeader(page);
      const at = `${locale} ${String(phone.width)}`;
      measured[at] = {
        sheetHeight: reading.sheet.height,
        header: reading.header,
      };

      // AC-H1 and AC-H2: no ×, no footer, the two buttons in the header's actions cluster, round, at least 44 px.
      expect(reading.closes, at).toBe(0);
      expect(reading.footers, at).toBe(0);
      expect(reading.headerChildren, at).toHaveLength(3);
      expect(reading.headerChildren[2], at).toBe("panel-price-flag-region");
      expect(
        reading.buttons.map((button) => button.id),
        at,
      ).toEqual(["panel-remove", "panel-done"]);
      for (const button of reading.buttons) {
        const name = `${at} ${button.id}`;
        expect(button.isInHeader && button.isInActions, name).toBe(true);
        expect(button.box.width, name).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
        expect(button.box.height, name).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
        expect(
          Math.abs(button.box.width - button.box.height),
          name,
        ).toBeLessThanOrEqual(SLACK_PX);
        expect(button.radius, name).toBe("50%");
        expect(button.isHittable, name).toBe(true);
        expectWithin(button.box, reading.header, name);
        expectWithin(button.box, viewportBox(reading), name);
      }
      const [bin, done] = reading.buttons as [
        HeaderReading["buttons"][number],
        HeaderReading["buttons"][number],
      ];
      expect(bin.name, at).toBe(COPY[locale].remove);
      expect(done.name, at).toBe(COPY[locale].done);
      // The bin stands left of the ✓, on its line, and the text column stops before the cluster.
      expect(bin.box.right, at).toBeLessThanOrEqual(done.box.left + SLACK_PX);
      expect(Math.abs(bin.box.top - done.box.top), at).toBeLessThanOrEqual(
        SLACK_PX,
      );
      expect(reading.text.right, at).toBeLessThanOrEqual(
        reading.actions.left + SLACK_PX,
      );

      // AC-H1 and AC-H7: the ✓ is white on --confirm, and both icons clear 4.5:1 on their fills.
      expect(done.background, at).toBe(CONFIRM_RGB);
      expect(done.color, at).toBe(WHITE_RGB);
      expect(
        contrastOf(done.color, done.background),
        at,
      ).toBeGreaterThanOrEqual(MIN_CONTRAST);
      expect(contrastOf(bin.color, bin.background), at).toBeGreaterThanOrEqual(
        MIN_CONTRAST,
      );

      // AC-H2: nothing interactive outside the body stands below the dock, and the dock is the sheet's foot.
      expect(reading.belowTheDock, at).toEqual([]);
      expect(
        Math.abs((reading.dock?.bottom ?? 0) - phone.height),
        at,
      ).toBeLessThanOrEqual(SLACK_PX);

      // AC-H3: one price, in the text column, polite, label and amount at one size, 400 lowercase against 700.
      expect(reading.prices, at).toBe(1);
      expect(reading.price?.isInTextColumn, at).toBe(true);
      expect(reading.price?.ariaLive, at).toBe("polite");
      expect(reading.price?.display, at).not.toBe("none");
      expect(reading.price?.label.size, at).toBe(reading.price?.amount.size);
      expect(reading.price?.label.weight, at).toBe("400");
      expect(reading.price?.amount.weight, at).toBe("700");
      expect(reading.price?.label.transform, at).toBe("lowercase");
      expect(reading.price?.amount.transform, at).toBe("none");

      // AC-H4 (quiet half): the region is mounted, a status, display: contents, the header's third child.
      expect(reading.region, at).toEqual({
        count: 1,
        role: "status",
        display: "contents",
        indexInHeader: 2,
      });
      expect(reading.warning, at).toBeUndefined();

      // AC-H6: the title is one line; the details are never cut. Never a sideways scroll in the header.
      expect(
        Math.abs(reading.title.height - reading.title.lineHeight),
        at,
      ).toBeLessThanOrEqual(SLACK_PX);
      expect(reading.detail.overflowX, at).toBeLessThanOrEqual(0);
      expect(reading.detail.overflowY, at).toBeLessThanOrEqual(0);
      expect(reading.detail.textOverflow, at).not.toBe("ellipsis");
      expect(reading.headerOverflowX, at).toBeLessThanOrEqual(0);
      expectWithin(reading.header, viewportBox(reading), `${at} header`);
    }
    await recordMeasurement(testInfo, "header-measurements", measured);
  });
}

test("a title too long for its line ends in an ellipsis on one line at 390 and 320, and the buttons do not move for it (AC-H6)", async ({
  page,
  seededDesign,
}) => {
  await openAndSettle(page, seededDesign);
  await pickTheSinkCabinet(page);

  for (const phone of PHONES) {
    await atViewport(page, phone);
    const before = await readTheHeader(page);
    await page.getByTestId("panel-label").evaluate((title, text) => {
      title.textContent = text;
    }, LONG_TITLE);
    await page.waitForTimeout(LAYOUT_SETTLE_MS);
    const after = await readTheHeader(page);
    const at = String(phone.width);

    // The witness is real: the long title does not fit the text column at either width.
    expect(after.title.isTruncated, at).toBe(true);
    expect(after.title.textOverflow, at).toBe("ellipsis");
    expect(
      Math.abs(after.title.height - after.title.lineHeight),
      at,
    ).toBeLessThanOrEqual(SLACK_PX);
    expect(after.header.height, at).toBeCloseTo(before.header.height, 0);
    for (const [index, button] of after.buttons.entries()) {
      expect(button.box.left, `${at} ${button.id}`).toBeCloseTo(
        before.buttons[index]?.box.left ?? Number.NaN,
        0,
      );
    }
    expect(after.headerOverflowX, at).toBeLessThanOrEqual(0);
  }
});

test("at 320 the quiet pantry's details wrap to a second line and are shown whole, never truncated (AC-H6, §7 row 16)", async ({
  page,
  seededDesign,
}) => {
  await openAndSettle(page, seededDesign);
  await pickTheQuietPantry(page);
  await atViewport(page, SMALL_PHONE);
  const reading = await readTheHeader(page);

  // The witness: the details need more than the column's one line at this width.
  expect(reading.detail.height).toBeGreaterThan(
    reading.detail.lineHeight * 1.5,
  );
  expect(reading.detail.overflowX).toBeLessThanOrEqual(0);
  expect(reading.detail.overflowY).toBeLessThanOrEqual(0);
  expect(reading.detail.textOverflow).not.toBe("ellipsis");
  expect(reading.detail.text).toMatch(/\d+ × \d+ mm$/);
  expectWithin(reading.detail, reading.text, "details in the text column");
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-H4, AC-C5, AC-O3, §7 rows 11 and 18: the real flagged total

test.describe("the real flagged total (narrowed room, ADR 0083 decision 10)", () => {
  test.setTimeout(LONG_TEST_MS);

  test("shows the owner's sentence whole, full-width under the buttons, inside the one status region, at 390 and 320 (AC-H4)", async ({
    page,
    seededDesign,
  }) => {
    await openTheFlaggedTotal(page, seededDesign);

    for (const phone of PHONES) {
      await atViewport(page, phone);
      const reading = await readTheHeader(page);
      const at = String(phone.width);
      const warning = reading.warning;
      if (!warning)
        throw new Error(`${at}: the flagged total shows no warning`);

      expect(warning.text, at).toBe(COPY.ro.overflowingTotalWarning);
      expect(warning.isInRegion, at).toBe(true);
      expect(reading.region, at).toEqual({
        count: 1,
        role: "status",
        display: "contents",
        indexInHeader: 2,
      });
      expect(warning.display, at).not.toBe("none");
      // Full width under the header row: from the content's left edge to its right, below both buttons.
      expect(
        Math.abs(warning.left - reading.headerContent.left),
        at,
      ).toBeLessThanOrEqual(SLACK_PX);
      expect(
        Math.abs(warning.right - reading.headerContent.right),
        at,
      ).toBeLessThanOrEqual(SLACK_PX);
      const buttonsBottom = Math.max(
        ...reading.buttons.map((button) => button.box.bottom),
      );
      expect(warning.top, at).toBeGreaterThanOrEqual(buttonsBottom - SLACK_PX);
      expect(warning.bottom, at).toBeLessThanOrEqual(
        reading.header.bottom + SLACK_PX,
      );
      // Wrapped and whole.
      expect(warning.height, at).toBeGreaterThan(warning.lineHeight * 1.5);
      expect(warning.isClipped, at).toBe(false);
      expect(warning.textOverflow, at).not.toBe("ellipsis");
      // The price it qualifies is still the one price.
      expect(reading.prices, at).toBe(1);
      // §7 row 18: the dock is not pushed off the screen.
      expect(
        reading.dock?.bottom ?? Number.POSITIVE_INFINITY,
        at,
      ).toBeLessThanOrEqual(phone.height + SLACK_PX);
      expect(reading.header.top, at).toBeGreaterThanOrEqual(0);
    }
  });

  test("one status region and one polite price in the accessibility tree, the region kept when the warning is in it", async ({
    page,
    seededDesign,
  }) => {
    await openTheFlaggedTotal(page, seededDesign);
    const header = page.getByTestId("editor-panel").locator(":scope > header");

    await expect(header.getByRole("status")).toHaveCount(1);
    await expect(header.getByRole("status")).toHaveText(
      COPY.ro.overflowingTotalWarning,
    );
    const tree = await accessibilityNodesFor(page, [
      "panel-price-flag-region",
      "panel-price",
    ]);
    expect(tree["panel-price-flag-region"]).toEqual([
      { role: "status", isIgnored: false, live: "polite" },
    ]);
    expect(tree["panel-price"]).toHaveLength(1);
    expect(tree["panel-price"]?.[0]?.isIgnored).toBe(false);
    expect(tree["panel-price"]?.[0]?.live).toBe("polite");
  });

  test("hides the warning and the price from 900 px while keeping the region mounted, and shows both at 899", async ({
    page,
    seededDesign,
  }) => {
    await openTheFlaggedTotal(page, seededDesign);

    await atViewport(page, {
      width: RAIL_FROM_WIDTH_PX - 1,
      height: PHONE.height,
    });
    await expect(page.getByTestId("panel-price-overflow")).toBeVisible();
    await expect(page.getByTestId("panel-price")).toBeVisible();

    await atViewport(page, { width: RAIL_FROM_WIDTH_PX, height: PHONE.height });
    const reading = await readTheHeader(page);
    await expect(page.getByTestId("panel-price-overflow")).toBeHidden();
    await expect(page.getByTestId("panel-price")).toBeHidden();
    expect(reading.warning?.display).toBe("none");
    expect(reading.price?.display).toBe("none");
    expect(reading.region).toEqual({
      count: 1,
      role: "status",
      display: "contents",
      indexInHeader: 2,
    });
  });

  test("collapsed, the sheet grows upward by the warning's own height and no more, and the row and the dock stay put (AC-C5)", async ({
    page,
    seededDesign,
  }, testInfo) => {
    await openTheFlaggedTotal(page, seededDesign);

    const measured: Record<string, unknown> = {};
    for (const phone of PHONES) {
      await atViewport(page, phone);
      const flagged = await readTheHeader(page);
      const warning = flagged.warning;
      if (!warning) throw new Error("no warning");
      // The same sheet with its region emptied: React's next render puts it back.
      await page.getByTestId("panel-price-overflow").evaluate((element) => {
        element.remove();
      });
      await page.waitForTimeout(LAYOUT_SETTLE_MS);
      const quiet = await readTheHeader(page);
      const growth = flagged.sheet.height - quiet.sheet.height;
      measured[String(phone.width)] = {
        flaggedSheet: flagged.sheet.height,
        quietSheet: quiet.sheet.height,
        growth,
        warningHeight: warning.height,
      };
      await recordMeasurement(
        testInfo,
        `ac-c5-${String(phone.width)}`,
        measured[String(phone.width)],
      );

      expect(Math.abs(flagged.sheet.bottom - phone.height)).toBeLessThanOrEqual(
        SLACK_PX,
      );
      expect(
        Math.abs((flagged.position?.top ?? 0) - (quiet.position?.top ?? 0)),
      ).toBeLessThanOrEqual(SLACK_PX);
      expect(
        Math.abs((flagged.dock?.top ?? 0) - (quiet.dock?.top ?? 0)),
      ).toBeLessThanOrEqual(SLACK_PX);
      // AC-C5, coordinator ruling 2026-12-13: the collapsed height grows by the warning block's own height plus
      // the header grid's row gap that separates it from the header row (measured 10 px), +1 px. The gap is
      // the warning's spacing, not growth from elsewhere.
      const headerRowGap = await page
        .getByTestId("panel-price-flag-region")
        .evaluate(
          (region) =>
            Number.parseFloat(
              getComputedStyle(region.parentElement as Element).rowGap,
            ) || 0,
        );
      expect(
        growth,
        JSON.stringify(measured[String(phone.width)]),
      ).toBeLessThanOrEqual(warning.height + headerRowGap + SLACK_PX);
      // Restore the flagged sheet for the next phone: the tap constants are 390 px ones.
      await atViewport(page, PHONES[0]);
      await page.reload();
      await page.waitForTimeout(SCENE_SETTLE_MS);
      await page.tap("canvas", {
        position: await atThisCanvas(page, SINK_CABINET_TAP),
      });
      await expect(page.getByTestId("panel-price-overflow")).toHaveCount(1);
    }
  });

  test("at 320 x 568 with a section open, the header and the dock stay on screen and the section keeps at least a row (AC-O3, §7 row 18)", async ({
    page,
    seededDesign,
  }) => {
    await openTheFlaggedTotal(page, seededDesign);
    await atViewport(page, SMALL_PHONE);

    for (const kind of ["replace", "finish"] as const) {
      await openSheetSection(page, kind);
      await page.waitForTimeout(LAYOUT_SETTLE_MS);
      const reading = await readTheHeader(page);
      expectWithin(reading.header, viewportBox(reading), `${kind}: header`);
      if (!reading.dock) throw new Error("no dock");
      expectWithin(reading.dock, viewportBox(reading), `${kind}: dock`);
      for (const button of reading.buttons)
        expect(button.isHittable, `${kind}: ${button.id}`).toBe(true);
      const bodyRoom = await page.evaluate(() => {
        const body = document.querySelector('[data-testid="panel-body"]');
        return body ? body.getBoundingClientRect().height : 0;
      });
      expect(bodyRoom, kind).toBeGreaterThanOrEqual(ONE_ROW_PX);
    }
  });

  test("with the flag and the failed access check's notice and retry both showing, the header, the position row and the dock stay on screen and a section keeps a row, at 390 and 320 (AC-O3)", async ({
    page,
    seededDesign,
  }, testInfo) => {
    await page.goto("/ro/configurator/room");
    await storeANarrowedRoom(page, seededDesign);
    await refuseTheAccessCheck(page, seededDesign);
    await page.goto(`/ro/d/${seededDesign.id}`);
    await page.waitForSelector("canvas", { state: "attached" });
    await page.waitForTimeout(SCENE_SETTLE_MS);
    await page.tap("canvas", {
      position: await atThisCanvas(page, SINK_CABINET_TAP),
    });
    await expect(page.getByTestId("panel-notice")).toHaveAttribute(
      "data-notice",
      "access-uncheckable",
    );
    await expect(page.getByTestId("panel-price-overflow")).toHaveCount(1);
    await openSheetSection(page, "replace");

    const measured: Record<string, unknown> = {};
    for (const phone of PHONES) {
      await atViewport(page, phone);
      const reading = await readTheHeader(page);
      const at = String(phone.width);
      if (!reading.dock || !reading.position)
        throw new Error(`${at}: no dock or position row`);
      const body = await page.getByTestId("panel-body").boundingBox();
      const noticeHeight =
        (await page.getByTestId("panel-notice").boundingBox())?.height ?? 0;
      const isPinned = phone.height >= 640;
      // Pinned, the section's room is under the position row; below 640 px the row scrolls with it (§10).
      const room = isPinned
        ? reading.dock.top - reading.position.bottom
        : (body?.height ?? 0);
      measured[at] = { room, noticeHeight, sheet: reading.sheet.height };

      expectWithin(reading.header, viewportBox(reading), `${at}: header`);
      expectWithin(reading.dock, viewportBox(reading), `${at}: dock`);
      if (isPinned)
        expectWithin(reading.position, viewportBox(reading), `${at}: row`);
      expect(room, at).toBeGreaterThanOrEqual(ONE_ROW_PX);
    }
    await recordMeasurement(testInfo, "ac-o3", measured);
  });
});

/** Answers every read of the design as the limit on reads refuses one, so the access check fails (`check-failed`). */
async function refuseTheAccessCheck(
  page: Page,
  design: SeededDesign,
): Promise<void> {
  await page.route(`**/api/designs/${design.id}`, async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 429,
      contentType: "application/json",
      headers: { "Retry-After": "60" },
      body: JSON.stringify({
        error: "The limit on reading is reached for now.",
        code: "READ_LIMIT_REACHED",
      }),
    });
  });
}

/** The accessibility nodes Chromium builds for each test id's element, read over the DevTools protocol. */
async function accessibilityNodesFor(
  page: Page,
  testIds: readonly string[],
): Promise<
  Record<string, { role: string; isIgnored: boolean; live?: string }[]>
> {
  const session = await page.context().newCDPSession(page);
  const { nodes } = (await session.send("Accessibility.getFullAXTree")) as {
    nodes: {
      ignored: boolean;
      role?: { value: string };
      backendDOMNodeId?: number;
      properties?: { name: string; value: { value: unknown } }[];
    }[];
  };
  const { root } = await session.send("DOM.getDocument", { depth: 0 });
  const found: Record<
    string,
    { role: string; isIgnored: boolean; live?: string }[]
  > = {};
  for (const testId of testIds) {
    const { nodeId } = await session.send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector: `[data-testid="${testId}"]`,
    });
    const { node } = await session.send("DOM.describeNode", { nodeId });
    found[testId] = nodes
      .filter((axNode) => axNode.backendDOMNodeId === node.backendNodeId)
      .map((axNode) => {
        const live = axNode.properties?.find(
          (property) => property.name === "live",
        );
        return {
          role: axNode.role?.value ?? "",
          isIgnored: axNode.ignored,
          ...(live ? { live: String(live.value.value) } : {}),
        };
      });
  }
  await session.detach();
  return found;
}

// ---------------------------------------------------------------------------------------------------------------------
// AC-C1, AC-O1, AC-O2, AC-N1, AC-S1: heights on the quiet pantry

test.describe("the quiet sheet's heights", () => {
  test.setTimeout(LONG_TEST_MS);

  test("collapsed it is at most 215 px and stands on the screen's bottom edge, at 390 x 844 (AC-C1)", async ({
    page,
    seededDesign,
  }, testInfo) => {
    await openAndSettle(page, seededDesign);
    await pickTheQuietPantry(page);
    const reading = await readTheHeader(page);
    await recordMeasurement(testInfo, "ac-c1", {
      sheet: reading.sheet,
      header: reading.header,
    });

    expect(reading.sheet.height).toBeLessThanOrEqual(QUIET_COLLAPSED_MAX_PX);
    expect(Math.abs(reading.sheet.bottom - PHONE.height)).toBeLessThanOrEqual(
      SLACK_PX,
    );
  });

  test("open on each of the four sections it is 78 dvh and leaves the section at least 422 px (AC-O1)", async ({
    page,
    seededDesign,
  }, testInfo) => {
    await openAndSettle(page, seededDesign);
    await pickTheQuietPantry(page);
    const offered = await page
      .getByTestId("section-nav")
      .locator("button")
      .evaluateAll((buttons) =>
        buttons.map((button) =>
          (button.getAttribute("data-testid") ?? "").replace(
            "section-nav-",
            "",
          ),
        ),
      );
    expect(offered).toEqual([...OPEN_SECTIONS]);

    const areas: Record<string, number> = {};
    for (const kind of OPEN_SECTIONS) {
      await openSheetSection(page, kind);
      await page.waitForTimeout(LAYOUT_SETTLE_MS);
      areas[kind] = await contentAreaOf(page);
      const sheet = await page.getByTestId("editor-panel").boundingBox();
      expect(
        Math.abs((sheet?.height ?? 0) - PHONE.height * OPEN_SHEET_FRACTION),
        kind,
      ).toBeLessThanOrEqual(SLACK_PX);
    }
    await recordMeasurement(testInfo, "ac-o1", areas);
    for (const kind of OPEN_SECTIONS) {
      expect(areas[kind], kind).toBeGreaterThanOrEqual(
        QUIET_OPEN_CONTENT_MIN_PX,
      );
    }
  });

  test("a move's confirmation in the collapsed sheet grows it upward and leaves the position row and the dock where they were, also once it clears (AC-N1, §7 row 15)", async ({
    page,
    seededDesign,
  }) => {
    await openAndSettle(page, seededDesign);
    await pickTheDishwasher(page);
    const quiet = await readTheHeader(page);

    await moveRightAndConfirm(page);
    const confirmed = await readTheHeader(page);

    expect(confirmed.sheet.height).toBeGreaterThan(
      quiet.sheet.height + SLACK_PX,
    );
    expect(Math.abs(confirmed.sheet.bottom - PHONE.height)).toBeLessThanOrEqual(
      SLACK_PX,
    );
    expect(
      Math.abs((confirmed.position?.top ?? 0) - (quiet.position?.top ?? 0)),
    ).toBeLessThanOrEqual(SLACK_PX);
    expect(
      Math.abs((confirmed.dock?.top ?? 0) - (quiet.dock?.top ?? 0)),
    ).toBeLessThanOrEqual(SLACK_PX);
    expect(confirmed.sheet.top).toBeLessThan(quiet.sheet.top - SLACK_PX);

    // Cleared: a pick elsewhere and back drops the confirmation, and the controls are where they were.
    await pickTheSinkCabinet(page);
    await pickTheDishwasher(page);
    const cleared = await readTheHeader(page);
    expect(
      Math.abs((cleared.position?.top ?? 0) - (quiet.position?.top ?? 0)),
    ).toBeLessThanOrEqual(SLACK_PX);
    expect(
      Math.abs((cleared.dock?.top ?? 0) - (quiet.dock?.top ?? 0)),
    ).toBeLessThanOrEqual(SLACK_PX);
  });

  test("with a section open and a move's one-line confirmation showing, the section keeps at least 380 px (AC-O2)", async ({
    page,
    seededDesign,
  }, testInfo) => {
    await openAndSettle(page, seededDesign);
    await pickTheDishwasher(page);
    await openSheetSection(page, "finish");
    await moveRightAndConfirm(page);

    const noticeLines = await page
      .getByTestId("panel-notice")
      .evaluate((notice) => {
        const style = getComputedStyle(notice);
        const padding =
          Number.parseFloat(style.paddingTop) +
          Number.parseFloat(style.paddingBottom);
        return Math.round(
          (notice.getBoundingClientRect().height - padding) /
            Number.parseFloat(style.lineHeight),
        );
      });
    const area = await contentAreaOf(page);
    await recordMeasurement(testInfo, "ac-o2", { area, noticeLines });

    expect(noticeLines).toBe(1);
    expect(area).toBeGreaterThanOrEqual(ONE_NOTICE_OPEN_CONTENT_MIN_PX);
  });

  test("at 320 x 568 with a section open the header and the dock stay on screen, the position row scrolls with the body, and nothing is cut sideways (AC-S1)", async ({
    page,
    seededDesign,
  }, testInfo) => {
    await openAndSettle(page, seededDesign);
    // The canvas taps were found at 390 px: pick there, then stand the phone at 320 x 568.
    await pickTheSinkCabinet(page);
    await atViewport(page, SMALL_PHONE);
    const collapsed = await readTheHeader(page);
    await recordMeasurement(testInfo, "ac-s1-collapsed", {
      sheetHeight: collapsed.sheet.height,
    });

    await openSheetSection(page, "replace");
    await page.waitForTimeout(LAYOUT_SETTLE_MS);
    const open = await readTheHeader(page);
    expectWithin(open.header, viewportBox(open), "header");
    if (!open.dock) throw new Error("no dock");
    expectWithin(open.dock, viewportBox(open), "dock");
    const clippedSideways = await page
      .getByTestId("editor-panel")
      .evaluate((panel) =>
        [...panel.querySelectorAll("button")]
          .filter((button) => button.getBoundingClientRect().height > 0)
          .filter((button) => {
            const box = button.getBoundingClientRect();
            return box.left < -1 || box.right > innerWidth + 1;
          })
          .map(
            (button) =>
              button.getAttribute("data-testid") ?? button.textContent,
          ),
      );
    expect(clippedSideways).toEqual([]);

    const positionTop = open.position?.top ?? 0;
    await page.getByTestId("panel-body").evaluate((body) => {
      body.scrollTop = 120;
    });
    await page.waitForTimeout(LAYOUT_SETTLE_MS);
    const scrolled = await readTheHeader(page);
    expect(scrolled.position?.top ?? 0).toBeLessThan(positionTop - SLACK_PX);
    expect(Math.abs(scrolled.header.top - open.header.top)).toBeLessThanOrEqual(
      SLACK_PX,
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-H5's viewport clause, AC-K1 (§7 row 14), AC-K2: the locked header

for (const locale of ["ro", "ru"] as const) {
  test(`in ${locale} on the share view, the disabled bin's reason sits under the buttons inside the header and the screen at 390 and 320 (AC-H5)`, async ({
    page,
    seededDesign,
  }, testInfo) => {
    test.setTimeout(LONG_TEST_MS);
    const path = await issueShareLink(page, seededDesign);
    await openSharedDesign(page, path, { locale });
    await page.waitForTimeout(SCENE_SETTLE_MS);
    await pickTheSinkCabinet(page);
    await expect(page.getByTestId("panel-notice")).toHaveAttribute(
      "data-notice",
      "read-only",
    );

    const measured: Record<string, unknown> = {};
    for (const phone of PHONES) {
      await atViewport(page, phone);
      const reading = await readTheHeader(page);
      const at = `${locale} ${String(phone.width)}`;
      const reason = reading.reason;
      if (!reason) throw new Error(`${at}: no reason under the disabled bin`);
      measured[at] = {
        reasonLines: reason.lines,
        reasonHeight: reason.height,
        header: reading.header.height,
      };

      expect(
        reading.buttons.find((button) => button.id === "panel-remove")
          ?.isDisabled,
        at,
      ).toBe(true);
      expectWithin(reason, reading.header, `${at} reason in the header`);
      expectWithin(reason, viewportBox(reading), `${at} reason on screen`);
      expectWithin(
        reason,
        reading.actions,
        `${at} reason in the actions cluster`,
      );
      const buttonsBottom = Math.max(
        ...reading.buttons.map((button) => button.box.bottom),
      );
      expect(reason.top, at).toBeGreaterThanOrEqual(buttonsBottom - SLACK_PX);
      expect(reason.overflowX, at).toBeLessThanOrEqual(0);
      // Wrapped inside the two buttons' width rather than widening the cluster into the text column (decision 4).
      const buttonsLeft = Math.min(
        ...reading.buttons.map((button) => button.box.left),
      );
      expect(reading.actions.left, at).toBeGreaterThanOrEqual(
        buttonsLeft - SLACK_PX,
      );
      await expect(page.getByTestId("panel-remove-reason")).toBeVisible();
      await expect(page.getByTestId("panel-notice")).not.toHaveText("");
      expect(reading.headerOverflowX, at).toBeLessThanOrEqual(0);
    }
    await recordMeasurement(testInfo, "ac-h5-reason", measured);
  });
}

test("when the access check fails, Tab goes ✓, then the notice's retry, then the position row; the disabled bin is no stop (AC-K1, §7 row 14)", async ({
  page,
  seededDesign,
}) => {
  await refuseTheAccessCheck(page, seededDesign);
  await page.goto(`/ro/d/${seededDesign.id}`);
  await page.waitForSelector("canvas", { state: "attached" });
  await page.waitForTimeout(SCENE_SETTLE_MS);
  await pickTheSinkCabinet(page);
  await expect(page.getByTestId("panel-notice")).toHaveAttribute(
    "data-notice",
    "access-uncheckable",
  );
  await expect(page.getByTestId("panel-remove")).toBeDisabled();
  await expect(page.getByTestId("panel-remove-reason")).toBeVisible();

  await page.getByTestId("panel-done").focus();
  const stops: string[] = ["panel-done"];
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press("Tab");
    stops.push(
      await page.evaluate(
        () => document.activeElement?.getAttribute("data-testid") ?? "",
      ),
    );
  }
  expect(stops.slice(0, 2), stops.join(" > ")).toEqual([
    "panel-done",
    "panel-access-retry",
  ]);
  expect(stops[2], stops.join(" > ")).toMatch(/^position-/);

  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  expect(
    await page.evaluate(
      () => document.activeElement?.getAttribute("data-testid") ?? "",
    ),
  ).toBe("panel-done");
  await page.keyboard.press("Shift+Tab");
  expect(
    await page.evaluate(
      () => document.activeElement?.getAttribute("data-testid") ?? "",
    ),
  ).not.toBe("panel-remove");
});

test("the bin and the ✓ take no arrow key: focused, ←/→ move nothing and save nothing (AC-K2)", async ({
  page,
  seededDesign,
}) => {
  await openAndSettle(page, seededDesign);
  await pickTheQuietPantry(page);
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/designs") && request.method() !== "GET")
      writes.push(request.method());
  });
  const projectedBefore = await page
    .getByTestId("selection-debug")
    .getAttribute("data-selection-id");

  for (const testId of ["panel-remove", "panel-done"]) {
    await page.getByTestId(testId).focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowRight");
  }
  await page.waitForTimeout(COMMAND_SETTLE_MS);

  expect(writes).toEqual([]);
  await expect(page.getByTestId("panel-notice")).toHaveAttribute(
    "data-empty",
    "true",
  );
  expect(
    await page.getByTestId("selection-debug").getAttribute("data-selection-id"),
  ).toBe(projectedBefore);
  await expect(page.getByTestId("editor-panel")).toHaveCount(1);
  expect(await storedRevision(page, seededDesign.id)).toBe(
    seededDesign.revision,
  );
});

// ---------------------------------------------------------------------------------------------------------------------
// §7 row 19: a pick that lands where the bin now stands

test("the tap that opens the collapsed sheet is not delivered to the bin now under the finger: nothing is removed (§7 row 19)", async ({
  page,
  seededDesign,
}) => {
  await openAndSettle(page, seededDesign);
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/designs") && request.method() !== "GET")
      writes.push(request.method());
  });
  await (await revealedCameraChip(page, "Perete B")).tap();
  await page.waitForTimeout(CAMERA_SETTLE_MS);

  await page.touchscreen.tap(PICK_UNDER_THE_BIN.x, PICK_UNDER_THE_BIN.y);
  await page.waitForTimeout(COMMAND_SETTLE_MS);

  // The control: under the finger now stands an enabled bin, so a delivered press would have removed the body.
  const underTheFinger = await page.evaluate(({ x, y }) => {
    const button = document.elementFromPoint(x, y)?.closest("button");
    return {
      testId: button?.getAttribute("data-testid") ?? "",
      isDisabled: button?.disabled ?? true,
    };
  }, PICK_UNDER_THE_BIN);
  expect(underTheFinger).toEqual({ testId: "panel-remove", isDisabled: false });

  await expect(page.getByTestId("editor-panel")).toHaveCount(1);
  await expect(page.getByTestId("editor-panel")).toHaveAttribute(
    "data-sheet",
    "collapsed",
  );
  expect((await readSelection(page)).selectionId).toBe("p5");
  expect(writes).toEqual([]);
  expect(await storedRevision(page, seededDesign.id)).toBe(
    seededDesign.revision,
  );
  await expect(page.getByTestId("panel-notice")).toHaveAttribute(
    "data-empty",
    "true",
  );
});
