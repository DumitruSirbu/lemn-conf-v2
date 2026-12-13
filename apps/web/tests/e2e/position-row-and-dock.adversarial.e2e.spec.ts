// M19 W1 adversarial QA at 390 x 844 with real touch (plan §6 AC-P1 to AC-P7, AC-D1 to AC-D4, AC-D6, AC-T1, AC-K1,
// AC-K2; §7 rows 1 to 9; ADR 0199 decisions 6 to 8). What `phone-sheet.e2e.spec.ts` and its adversarial twin do not
// reach: the enumerated 36-case sweep of the row, a real refusal beside a real `+50 mm` extension, two different
// refusals at once, the dock's geometry at N = 1, 2, 3, 4 and its box at 900 px, the arrow's place on the label's line,
// one copy of a refusal in the accessibility tree on each shell, and the tab order checked pair by pair against what is
// drawn.
//
// The real states: the sink cabinet `p0` narrowed by 50 mm has a refused left move (the M17 corner sentence) and a
// `+50 mm` extension on its right; `p8` is refused both ways with two different sentences; `p7` offers two sections and
// the slot left by removing `p0` offers one. The seeded L has no body with three sections or none (every placement was
// probed through the mounted panel), so N = 3 is made by removing a dock button in the page and N = 0 is left to the DOM
// test.
//
// **Must not run concurrently with any other persistence live run**: every test mints a row and deletes it (ADR 0006).
import { readFileSync } from "node:fs";

import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { expect, type Locator, type Page } from "@playwright/test";

import { selectByTap, updatedAtOf } from "./support/cabinet-move-extend";
import { ro } from "../support/romanian-content.e2e";
import { revealedCameraChip } from "./support/camera-row";
import { SINK_CABINET_TAP, tapCanvas } from "./support/canvas-taps";
import { openSheetSection, readSelection } from "./support/panel";
import { readingOrderBreaks } from "./support/reading-order";
import { selectBodyInRussian } from "./support/selection-width-label-journeys";
import { openSeededDesign, test } from "./support/seeded-design";

const SCENE_SETTLE_MS = 2000;
const LAYOUT_SETTLE_MS = 400;
const COMMAND_SETTLE_MS = 1200;
const PHONE = { width: 390, height: 844 } as const;
const SMALL_PHONE = { width: 320, height: 568 } as const;
const PHONE_WIDTHS = [PHONE.width, SMALL_PHONE.width] as const;
const RAIL_FROM_WIDTH_PX = 900;
/** The widest phone sheet: one pixel under the rail. */
const WIDEST_PHONE_PX = RAIL_FROM_WIDTH_PX - 1;
/** Every width a refusal's line is read at: the two phones, the widest phone sheet, the rail's first width and the
 *  desktop. */
const EVERY_SHELL_WIDTH = [
  PHONE.width,
  SMALL_PHONE.width,
  WIDEST_PHONE_PX,
  RAIL_FROM_WIDTH_PX,
  1440,
] as const;
const SLACK_PX = 1;
/** §10.1's touch floor, and frame C's pill height. */
const TOUCH_TARGET_PX = 44;
const DOCK_HEIGHT_PX = 64;
/** The segmented move control keeps its own width rather than filling the row (owner, 2026-12-12: about 165 px in
 *  Romanian); this bound holds the longest centre word, the Russian one, with room to spare. */
const MOVE_CONTROL_MAX_WIDTH_PX = 240;
/** How far an arrow's centre may sit from its segment's centre. */
const ARROW_CENTRE_SLACK_PX = 2;
const LONG_TEST_MS = 180_000;
const CAMERA_SETTLE_MS = 1500;
/** In the wall B camera, a tap here picks the fridge `p7` (a grid of real taps found it at x 20 to 70, y 550 to
 *  580; `selectByTap` cannot reach it, as its projected front stands at the canvas's left edge). */
const PICK_THE_FRIDGE = { x: 45, y: 565 };

interface PositionCopy {
  readonly title: string;
  readonly moveLeft: string;
  readonly moveRight: string;
  readonly moveWord: string;
  readonly extendWord: string;
}

function positionCopyOf(locale: "ro" | "ru"): PositionCopy {
  const messages = JSON.parse(
    readFileSync(
      new URL(`../../src/messages/${locale}.json`, import.meta.url),
      "utf8",
    ),
  ) as { panel: { position: PositionCopy } };
  return messages.panel.position;
}

const RO = positionCopyOf("ro");
const RU = positionCopyOf("ru");
const RO_TITLE = RO.title;

/* eslint-disable no-restricted-syntax -- AC-P4 allow-list: the expected names are literals so they cannot follow a change in the function that builds them, and the longest sentences are injected inputs, not asserted wording. */
/** `p0`'s refusal as the engine says it, with the label and the widths it has in the seeded L. A literal, so the name
 *  cannot follow a change in the function that builds it (AC-P4: byte-identical to the pre-M19 name). */
const SINK_REFUSAL =
  "„Dulap pentru chiuvetă” poate trece peste colț doar în locul unei coloane de aceeași lățime: aici sunt 750 mm, dincolo de colț 600 mm.";
const SINK_REFUSED_NAME = `${RO.moveLeft}. ${SINK_REFUSAL}`;
const SINK_EXTEND_NAME = "Extinde dulapul cu 50 mm, până la 800 mm";

/** The longest `MOVE_*` sentence: M17's corner refusal, its longer branch, the longest label, five-digit widths. */
const LONGEST_REFUSAL = {
  ro: "„Dulap suspendat cu uscător de vase” poate trece peste colț doar într-un spațiu liber de aceeași lățime: aici sunt 12000 mm, dincolo de colț spațiul are 10000 mm.",
  ru: "«Навесной шкаф с сушилкой для посуды» можно перенести через угол только в свободное место той же ширины: здесь 12000 мм, за углом 10000 мм.",
} as const;
const LONGEST_EXTENSION = { ro: "+800 din 800", ru: "+800 из 800" } as const;
/* eslint-enable no-restricted-syntax */

test.beforeEach(async ({ page, seededDesign }) => {
  await openSeededDesign(page, seededDesign);
  await page.waitForTimeout(SCENE_SETTLE_MS);
});

/** Picks `p0` from a closed panel: an open sheet would cover the point the pick is aimed at. */
async function pickTheSinkCabinet(page: Page): Promise<void> {
  if ((await page.getByTestId("editor-panel").count()) > 0) {
    await page.getByTestId("panel-close").tap();
    await expect(page.getByTestId("editor-panel")).toHaveCount(0);
  }
  await tapCanvas(page, SINK_CABINET_TAP);
  await expect(page.getByTestId("editor-panel")).toHaveCount(1);
  await expect(async () => {
    expect((await readSelection(page)).selectionId).toBe("p0");
  }).toPass({ timeout: 2000 });
}

/** `p0` 50 mm narrower: its left move refused for the corner, and a `+50 mm` extension on its right. Collapsed. */
async function narrowTheSinkCabinet(page: Page): Promise<void> {
  await pickTheSinkCabinet(page);
  await openSheetSection(page, "width");
  await page.getByTestId("width-step-narrower").tap();
  await expect(page.getByTestId("position-extend-right")).toHaveCount(1);
  await page.waitForTimeout(COMMAND_SETTLE_MS);
  await pickTheSinkCabinet(page);
  await expect(page.getByTestId("editor-panel")).toHaveAttribute(
    "data-sheet",
    "collapsed",
  );
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("expected the element to have a layout box");
  return box;
}

async function atWidth(
  page: Page,
  width: number,
  height: number = PHONE.height,
): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(LAYOUT_SETTLE_MS);
}

/** A phone of this width at its own height: 320 x 568 is the short phone, below §10's 640 px pinning rule. */
async function atPhone(page: Page, width: number): Promise<void> {
  await atWidth(
    page,
    width,
    width === SMALL_PHONE.width ? SMALL_PHONE.height : PHONE.height,
  );
}

function occurrencesOf(text: string, part: string): number {
  return text.split(part).length - 1;
}

// ---------------------------------------------------------------------------------------------------------------------
// AC-P1 to AC-P4, AC-P7, AC-T1: the enumerated sweep

interface SweepCase {
  readonly extensions: 0 | 1 | 2;
  readonly refused: "none" | "one" | "both";
  readonly locale: "ro" | "ru";
}

interface SweepInput extends SweepCase {
  readonly moveLeft: string;
  readonly moveRight: string;
  readonly moveWord: string;
  readonly extendWord: string;
  readonly controlMaxWidth: number;
  readonly arrowCentreSlack: number;
  readonly extensionLabel: string;
  readonly refusal: string;
}

const SWEEP_CASES: readonly SweepCase[] = ([0, 1, 2] as const).flatMap(
  (extensions) =>
    (["none", "one", "both"] as const).flatMap((refused) =>
      (["ro", "ru"] as const).map((locale) => ({
        extensions,
        refused,
        locale,
      })),
    ),
);

function sweepInputOf(sweepCase: SweepCase): SweepInput {
  const copy = sweepCase.locale === "ro" ? RO : RU;
  return {
    ...sweepCase,
    moveLeft: copy.moveLeft,
    moveRight: copy.moveRight,
    moveWord: copy.moveWord,
    extendWord: copy.extendWord,
    controlMaxWidth: MOVE_CONTROL_MAX_WIDTH_PX,
    arrowCentreSlack: ARROW_CENTRE_SLACK_PX,
    extensionLabel: LONGEST_EXTENSION[sweepCase.locale],
    refusal: LONGEST_REFUSAL[sweepCase.locale],
  };
}

/** Writes one case into the live row (restored first from the copy taken on the first call), then returns every broken
 *  rule as a sentence, and the measurements. Runs in the page. */
function applyAndMeasure(input: SweepInput): {
  failures: string[];
  measured: Record<string, number>;
} {
  interface Stash {
    row: Element;
    reasons: Element;
  }
  const holder = window as unknown as { m19Pristine?: Stash };
  const liveRow = document.querySelector('[data-testid="position-row"]');
  const liveReasons = document.querySelector(
    '[data-testid="position-reasons"]',
  );
  if (!liveRow) throw new Error("no position row");
  if (!holder.m19Pristine) {
    if (!liveReasons)
      throw new Error("the pristine state needs a refused move");
    holder.m19Pristine = {
      row: liveRow.cloneNode(true) as Element,
      reasons: liveReasons.cloneNode(true) as Element,
    };
  }
  const row = holder.m19Pristine.row.cloneNode(true) as HTMLElement;
  liveRow.replaceWith(row);
  liveReasons?.remove();
  const reasons = holder.m19Pristine.reasons.cloneNode(true) as HTMLElement;

  const [left, right] = [
    ...row.querySelectorAll<HTMLElement>('[data-testid^="position-move-"]'),
  ];
  if (!left || !right) throw new Error("two moves expected");
  const control = row.children[0];
  const word = control?.children[1];
  if (!control || !word) throw new Error("no segmented move control");
  word.textContent = input.moveWord;
  const refuse = (move: HTMLElement, label: string) => {
    move.setAttribute("aria-disabled", "true");
    move.setAttribute("aria-label", `${label}. ${input.refusal}`);
  };
  const allow = (move: HTMLElement, label: string) => {
    move.setAttribute("aria-disabled", "false");
    move.setAttribute("aria-label", label);
  };
  if (input.refused === "none") {
    allow(left, input.moveLeft);
    allow(right, input.moveRight);
  } else {
    refuse(left, input.moveLeft);
    if (input.refused === "both") refuse(right, input.moveRight);
    else allow(right, input.moveRight);
    const line = reasons.querySelector("p");
    if (!line) throw new Error("no reason line");
    const arrow = line.querySelector("span");
    line.replaceChildren(
      ...(input.refused === "one" && arrow ? [arrow] : []),
      input.refusal,
    );
    for (const extra of [...reasons.querySelectorAll("p")].slice(1))
      extra.remove();
    row.after(reasons);
  }

  const extensionGroup = row.children[1];
  const pill = extensionGroup?.querySelector<HTMLElement>("button");
  if (!extensionGroup || !pill)
    throw new Error("the pristine row has no extension");
  const amount = pill.querySelector('[class*="positionAmount"]');
  if (!amount) throw new Error("the extension pill has no amount");
  amount.textContent = input.extensionLabel;
  // The pill's word: the first piece of its line, before the stacked amount (the Russian one is the longer).
  const extendWord = pill.querySelector("span")?.firstElementChild;
  if (!extendWord) throw new Error("the extension pill draws no word");
  extendWord.textContent = input.extendWord;
  if (input.extensions === 0) extensionGroup.remove();
  if (input.extensions === 2) {
    const second = pill.cloneNode(true) as HTMLElement;
    second.setAttribute("data-testid", "position-extend-left");
    second.setAttribute("data-side", "left");
    pill.before(second);
  }

  const failures: string[] = [];
  const fail = (rule: string) => failures.push(rule);
  const body = document.querySelector('[data-testid="panel-body"]');
  if (!body) throw new Error("no panel body");
  const bodyStyle = getComputedStyle(body);
  const bodyBox = body.getBoundingClientRect();
  const contentLeft = bodyBox.left + Number.parseFloat(bodyStyle.paddingLeft);
  const contentRight =
    bodyBox.right - Number.parseFloat(bodyStyle.paddingRight);
  const slack = 1;

  if (row.scrollWidth - row.clientWidth > 0)
    fail(`row overflows by ${String(row.scrollWidth - row.clientWidth)} px`);
  if (document.documentElement.scrollWidth > window.innerWidth)
    fail("the page scrolls sideways");
  // A group that scrolls inside the row hides its overflow from the row's own scroll width (§7 row 3).
  for (const group of row.children) {
    if (group.scrollWidth - group.clientWidth > 0)
      fail(
        `a group in the row overflows by ${String(group.scrollWidth - group.clientWidth)} px`,
      );
  }
  const buttons = [...row.querySelectorAll<HTMLElement>("button")];
  for (const button of buttons) {
    const box = button.getBoundingClientRect();
    const id = button.getAttribute("data-testid") ?? "?";
    if (box.left < contentLeft - slack || box.right > contentRight + slack)
      fail(`${id} leaves the content edge`);
    if (button.scrollWidth > button.clientWidth)
      fail(`${id}'s content overflows its pill`);
    // A pill that shrinks under unwrapping text spills it over its own border without any scroll width to show for
    // it, so every drawn piece is read against the pill's box.
    for (const part of button.querySelectorAll(":scope *:not(svg *)")) {
      const partBox = part.getBoundingClientRect();
      if (partBox.width === 0) continue;
      if (partBox.left < box.left - slack || partBox.right > box.right + slack)
        fail(
          `${id}'s "${part.textContent}" spills ${String(Math.max(box.left - partBox.left, partBox.right - box.right))} px past its pill`,
        );
    }
    if (box.height < 44 - slack || box.width < 44 - slack)
      fail(
        `${id} is under 44 px (${String(box.width)} x ${String(box.height)})`,
      );
  }

  const leftBox = left.getBoundingClientRect();
  const rightBox = right.getBoundingClientRect();
  if (Math.abs(leftBox.top - rightBox.top) > slack)
    fail("the moves are on different lines");
  if (leftBox.left >= rightBox.left)
    fail("the left move is not left of the right move");
  if (
    input.refused === "one" &&
    Math.abs(leftBox.height - rightBox.height) > slack
  ) {
    fail(
      `the refused pill is ${String(leftBox.height)} px against ${String(rightBox.height)} px`,
    );
  }
  const movesBottom = Math.max(leftBox.bottom, rightBox.bottom);
  for (const extension of row.querySelectorAll(
    '[data-testid^="position-extend-"]',
  )) {
    const box = extension.getBoundingClientRect();
    const isOnTheMovesLine = Math.abs(box.top - leftBox.top) <= slack;
    if (!isOnTheMovesLine && box.top < movesBottom - slack)
      fail("an extension straddles the moves' line");
  }

  // The segmented control (owner, 2026-12-12): ‹ | word | ›, one 44 px control of its own width, each arrow centred
  // in its segment. The labels are names, not drawn.
  const controlBox = control.getBoundingClientRect();
  const wordBox = word.getBoundingClientRect();
  if (Math.abs(controlBox.height - 44) > slack)
    fail(`the move control is ${String(controlBox.height)} px tall`);
  if (controlBox.width > input.controlMaxWidth)
    fail(`the move control stretches to ${String(controlBox.width)} px`);
  if (
    wordBox.left < leftBox.right - slack ||
    wordBox.right > rightBox.left + slack
  )
    fail("the centre word is not between the two arrows");
  if (word.scrollWidth > word.clientWidth) fail("the centre word is clipped");
  for (const move of [left, right]) {
    const arrow = move.querySelector('[aria-hidden="true"]');
    if (!arrow) {
      fail(`${move.getAttribute("data-testid") ?? "?"} draws no arrow`);
      continue;
    }
    const arrowBox = arrow.getBoundingClientRect();
    const moveBox = move.getBoundingClientRect();
    const offCentre =
      (arrowBox.left + arrowBox.right) / 2 - (moveBox.left + moveBox.right) / 2;
    if (Math.abs(offCentre) > input.arrowCentreSlack)
      fail(
        `${move.getAttribute("data-testid") ?? "?"}'s arrow is ${String(offCentre)} px off centre`,
      );
  }

  const measured: Record<string, number> = {
    rowHeight: row.getBoundingClientRect().height,
    controlWidth: controlBox.width,
  };
  if (input.refused !== "none") {
    const reasonsBox = reasons.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    if (reasonsBox.top < rowBox.bottom - slack)
      fail("the reason line starts above the row's bottom");
    if (
      Math.abs(reasonsBox.width - rowBox.width) > slack ||
      Math.abs(reasonsBox.left - rowBox.left) > slack
    ) {
      fail("the reason line does not span the row");
    }
    for (const line of reasons.querySelectorAll("p")) {
      const lineHeight = Number.parseFloat(getComputedStyle(line).lineHeight);
      const lines = Math.round(
        line.getBoundingClientRect().height / lineHeight,
      );
      if (getComputedStyle(line).webkitLineClamp !== "none")
        fail("the reason line is clamped");
      if (line.scrollHeight > line.clientHeight + slack)
        fail("the reason line is cut");
      if (!line.textContent.endsWith(input.refusal))
        fail("the reason line does not hold the whole sentence");
      if (line.scrollWidth > line.clientWidth)
        fail("the reason line overflows sideways");
      measured.reasonLines = lines;
    }
    measured.reasonHeight = reasonsBox.height;
    // A clamp can sit on the block that holds the lines as well as on a line: every line must end inside it, and no
    // ancestor up to the sheet may cut the block's foot off.
    if (reasons.scrollHeight > reasons.clientHeight + slack)
      fail("the reasons block cuts its own lines");
    for (
      let clip: HTMLElement | null = reasons.parentElement;
      clip && clip !== body.parentElement;
      clip = clip.parentElement
    ) {
      const clipStyle = getComputedStyle(clip);
      const isClipping =
        clipStyle.overflowY !== "visible" || clipStyle.clipPath !== "none";
      if (
        isClipping &&
        reasonsBox.bottom > clip.getBoundingClientRect().bottom + slack
      ) {
        fail(
          `the reason line's foot is cut by ${clip.getAttribute("data-testid") ?? clip.className}`,
        );
      }
    }
    // Where the body cuts the block, the sentence must still be reachable: scrolled to its end, the body shows the
    // whole block. Read, then put the body back where the next case expects it.
    const bodyBottom = bodyBox.bottom;
    if (reasonsBox.bottom > bodyBottom + slack) {
      measured.reasonCutPx = reasonsBox.bottom - bodyBottom;
      body.scrollTop = body.scrollHeight;
      const scrolled = reasons.getBoundingClientRect();
      // A finger scrolls only a body that is a scroll container (`overflow: hidden` would still take `scrollTop`).
      const isScrollable = ["auto", "scroll"].includes(bodyStyle.overflowY);
      measured.reachableByScrolling =
        isScrollable &&
        scrolled.top >= bodyBox.top - slack &&
        scrolled.bottom <= bodyBottom + slack
          ? 1
          : 0;
      body.scrollTop = 0;
    }
    if (left.textContent.includes(input.refusal))
      fail("the refused pill holds a copy of its reason");
  }
  return { failures, measured };
}

/**
 * **DEFERRED to M19 W2 — flip, do not delete** (coordinator ruling, 2026-12-13; WORKFLOW "Nothing ships
 * mid-milestone"). At 320 x 568 with two extensions and a refused move, the sheet stands at its 78 dvh cap and the
 * footer W2 removes (ADR 0199: price, remove and done move into the header) leaves the body too short, so the body cuts
 * the reason block's foot; the sentence stays reachable by scrolling the body. These four cases must show exactly that
 * cut today, and the sweep goes red the moment they stop showing it: W2 then deletes this constant and
 * `isDeferredToW2`, and the four cases are held as strictly as the other 104.
 */
const FOOTER_CUT_DEFERRED_TO_W2 = "the reason line's foot is cut by panel-body";

function isDeferredToW2(width: number, sweepCase: SweepCase): boolean {
  return (
    width === SMALL_PHONE.width &&
    sweepCase.extensions === 2 &&
    sweepCase.refused !== "none"
  );
}

test.describe("the position row over the enumerated cases (AC-P1 to AC-P4, AC-P7, AC-T1; §7 rows 1 to 4)", () => {
  test.setTimeout(LONG_TEST_MS);

  test("never scrolls sideways, keeps both arrows in one control of its own width with the word between them, wraps the extensions below it, and shows the whole reason, in all 36 cases at 390, 320 and 899 px (four 320 px cases deferred to W2)", async ({
    page,
  }, testInfo) => {
    await narrowTheSinkCabinet(page);

    const results: {
      width: number;
      sweepCase: SweepCase;
      failures: string[];
      measured: Record<string, number>;
    }[] = [];
    for (const width of [...PHONE_WIDTHS, WIDEST_PHONE_PX]) {
      await atPhone(page, width);
      for (const sweepCase of SWEEP_CASES) {
        const outcome = await page.evaluate(
          applyAndMeasure,
          sweepInputOf(sweepCase),
        );
        results.push({ width, sweepCase, ...outcome });
      }
    }

    await testInfo.attach("position-row-sweep", {
      body: JSON.stringify(results, null, 1),
      contentType: "application/json",
    });
    expect(results).toHaveLength(SWEEP_CASES.length * 3);
    const caseLine = (result: (typeof results)[number]) =>
      `${String(result.width)} ${JSON.stringify(result.sweepCase)}: ${result.failures.join("; ")}`;
    expect(
      results
        .filter((result) => !isDeferredToW2(result.width, result.sweepCase))
        .filter((result) => result.failures.length > 0)
        .map(caseLine),
    ).toEqual([]);

    const deferred = results.filter((result) =>
      isDeferredToW2(result.width, result.sweepCase),
    );
    expect(deferred).toHaveLength(4);
    for (const result of deferred) {
      expect(
        result.failures,
        `${caseLine(result)} — if this case is no longer cut, W2 has removed the footer: delete FOOTER_CUT_DEFERRED_TO_W2 and isDeferredToW2 so the case is strict again (ADR 0199)`,
      ).toEqual([FOOTER_CUT_DEFERRED_TO_W2]);
      expect(
        result.measured.reachableByScrolling,
        `${caseLine(result)}: the cut sentence is reachable by scrolling the body`,
      ).toBe(1);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// A real refusal beside a real extension

test.describe("a real refused move beside a real +50 mm extension", () => {
  test.setTimeout(LONG_TEST_MS);

  test("keeps the 44 px pills, shows the word then the amount over the double arrow, and gives a reader the refusal once on every shell", async ({
    page,
  }, testInfo) => {
    await narrowTheSinkCabinet(page);
    const refused = page.getByTestId("position-move-left");
    const extension = page.getByTestId("position-extend-right");
    const measured: Record<string, unknown> = {};

    for (const width of [
      PHONE.width,
      SMALL_PHONE.width,
      RAIL_FROM_WIDTH_PX - 1,
    ]) {
      await atPhone(page, width);
      await expect(refused).toHaveAccessibleName(SINK_REFUSED_NAME);
      await expect(extension).toHaveAccessibleName(SINK_EXTEND_NAME);
      await expect(refused).toHaveAttribute("aria-disabled", "true");
      expect(
        (await boxOf(refused)).height,
        `${String(width)}: refused pill`,
      ).toBeCloseTo(TOUCH_TARGET_PX, 0);
      expect(
        (await boxOf(extension)).height,
        `${String(width)}: extension pill`,
      ).toBeCloseTo(TOUCH_TARGET_PX, 0);

      const pill = await extension.evaluate((element) => {
        const box = (part: Element | null | undefined) =>
          part?.getBoundingClientRect().toJSON() as DOMRect | undefined;
        return {
          drawnText: (element as HTMLElement).innerText,
          border: getComputedStyle(element).borderTopStyle,
          icon: box(element.querySelector("svg")),
          amount: box(element.querySelector('[class*="positionAmount"]')),
          word: box(element.querySelector("span")?.firstElementChild),
        };
      });
      // The owner's ruling of 2026-12-12: *Extinde*, then the amount stacked over a double arrow about 32 px wide.
      expect(pill.drawnText, `${String(width)}: the word is drawn`).toContain(
        RO.extendWord,
      );
      expect(pill.drawnText).toContain("+50 mm");
      expect(pill.border).toBe("dashed");
      expect(pill.icon?.width ?? 0).toBeCloseTo(32, 0);
      expect(pill.icon?.top ?? 0).toBeGreaterThanOrEqual(
        (pill.amount?.bottom ?? 0) - SLACK_PX,
      );
      expect(pill.amount?.left ?? 0).toBeGreaterThanOrEqual(
        (pill.word?.right ?? 0) - SLACK_PX,
      );

      const snapshot = await page.getByTestId("editor-panel").ariaSnapshot();
      expect(
        occurrencesOf(snapshot, SINK_REFUSAL),
        `${String(width)}: copies in the accessibility tree`,
      ).toBe(1);
      await expect(page.getByTestId("position-reasons")).toBeVisible();
      measured[String(width)] = {
        row: await boxOf(page.getByTestId("position-row")),
        reasons: await boxOf(page.getByTestId("position-reasons")),
        sheet: await boxOf(page.getByTestId("editor-panel")),
      };
    }

    const isInALiveRegion = await page
      .getByTestId("position-reasons")
      .evaluate(
        (element) =>
          element.closest(
            '[aria-live], [role="status"], [role="alert"], [role="log"]',
          ) !== null,
      );
    expect(isInALiveRegion, "the line is never announced on its own").toBe(
      false,
    );

    for (const width of [RAIL_FROM_WIDTH_PX, 1440]) {
      await atWidth(page, width, 900);
      await expect(refused).toHaveAccessibleName(SINK_REFUSED_NAME);
      // The owner's ruling of 2026-12-13: the rail draws the same control and the same line under the row as the phone.
      await expect(page.getByTestId("position-reasons")).toBeVisible();
      await expect(page.getByTestId("position-reasons")).toContainText(
        SINK_REFUSAL,
      );
      expect((await refused.textContent()) ?? "").not.toContain(SINK_REFUSAL);
      // Last, so a failure here hides nothing above: the line draws the sentence beside the named button, and that text
      // is a second copy in the tree unless it is hidden from it (AC-P7: one copy, on both shells).
      const snapshot = await page.getByTestId("editor-panel").ariaSnapshot();
      expect(
        occurrencesOf(snapshot, SINK_REFUSAL),
        `${String(width)}: copies in the accessibility tree`,
      ).toBe(1);
    }
    await testInfo.attach("real-refusal-and-extension", {
      body: JSON.stringify(measured, null, 1),
      contentType: "application/json",
    });
  });
});

test.describe("two different refusals at once", () => {
  test.setTimeout(LONG_TEST_MS);

  test("draws each sentence on its own line under the row, each whole and none wider than the row", async ({
    page,
  }, testInfo) => {
    await selectByTap(page, "p8", "A");
    const reasons = page.getByTestId("position-reasons");
    const measured: Record<string, unknown> = {};

    for (const width of PHONE_WIDTHS) {
      await atPhone(page, width);
      const lines = await reasons.locator("p").evaluateAll((elements) =>
        elements.map((element) => ({
          lines: Math.round(
            element.getBoundingClientRect().height /
              Number.parseFloat(getComputedStyle(element).lineHeight),
          ),
          overflowX: element.scrollWidth - element.clientWidth,
          overflowY: element.scrollHeight - element.clientHeight,
          lineClamp: getComputedStyle(element).webkitLineClamp,
          text: element.textContent,
        })),
      );
      // Each refused move's name is its label, then its sentence (`blockedName`).
      const sentences = (
        await page
          .locator('[data-testid^="position-move-"][aria-disabled="true"]')
          .evaluateAll((moves) =>
            moves.map((move) => move.getAttribute("aria-label") ?? ""),
          )
      ).map((name) => name.slice(name.indexOf(". ") + 2));
      const rowBox = await boxOf(page.getByTestId("position-row"));
      const reasonsBox = await boxOf(reasons);
      measured[String(width)] = { lines, reasonsHeight: reasonsBox.height };

      expect(lines, `${String(width)}: one line per sentence`).toHaveLength(2);
      expect(sentences).toHaveLength(2);
      for (const sentence of sentences) {
        expect(
          lines.filter((line) => line.text.endsWith(sentence)),
          `${String(width)}: the whole sentence is drawn`,
        ).toHaveLength(1);
      }
      for (const line of lines) {
        expect(line.lineClamp).toBe("none");
        expect(line.overflowY).toBeLessThanOrEqual(SLACK_PX);
        expect(line.overflowX).toBeLessThanOrEqual(0);
      }
      expect(reasonsBox.y).toBeGreaterThanOrEqual(
        rowBox.y + rowBox.height - SLACK_PX,
      );
      expect(reasonsBox.width).toBeCloseTo(rowBox.width, 0);
    }
    await testInfo.attach("two-refusals", {
      body: JSON.stringify(measured, null, 1),
      contentType: "application/json",
    });
  });
});

/** The phone's own height at a width, and the desktop's 900 px from the rail up. */
async function atShell(page: Page, width: number): Promise<void> {
  if (width >= RAIL_FROM_WIDTH_PX) await atWidth(page, width, 900);
  else await atPhone(page, width);
}

/** Each refused move's sentence: its name is its label, then the sentence (`blockedName`). */
async function refusedSentences(page: Page): Promise<string[]> {
  const names = await page
    .locator('[data-testid^="position-move-"][aria-disabled="true"]')
    .evaluateAll((moves) =>
      moves.map((move) => move.getAttribute("aria-label") ?? ""),
    );
  return names.map((name) => name.slice(name.indexOf(". ") + 2));
}

/** Every drawn reason line, whole or not, read where a clamp on the line or on its block would show. */
async function reasonLinesDrawn(page: Page) {
  return page.getByTestId("position-reasons").evaluate((block) => ({
    isBlockCut: block.scrollHeight > block.clientHeight + 1,
    lines: [...block.querySelectorAll("p")].map((line) => ({
      text: line.textContent,
      isCut:
        line.scrollHeight > line.clientHeight + 1 ||
        line.scrollWidth > line.clientWidth,
      lineClamp: getComputedStyle(line).webkitLineClamp,
    })),
  }));
}

test.describe("two different refusals on every shell, in both locales (AC-P7)", () => {
  test.setTimeout(LONG_TEST_MS);

  for (const locale of ["ro", "ru"] as const) {
    test(`gives a reader each sentence exactly once and draws each whole, at 390, 320, 899, 900 and 1440 px, in ${locale}`, async ({
      page,
      seededDesign,
    }, testInfo) => {
      if (locale === "ru") {
        await openSeededDesign(page, seededDesign, { locale });
        await page.waitForTimeout(SCENE_SETTLE_MS);
      }
      // `selectByTap` stands the camera by its Romanian chip names, so Russian presses the front from the overview.
      if (locale === "ru")
        await selectBodyInRussian(page, KITCHEN_L_DESIGN, "p8", "wallA");
      else await selectByTap(page, "p8", "A");
      const measured: Record<string, unknown> = {};

      for (const width of EVERY_SHELL_WIDTH) {
        await atShell(page, width);
        const label = `${locale} ${String(width)} px`;
        const sentences = await refusedSentences(page);
        expect(sentences, `${label}: two refused moves`).toHaveLength(2);
        expect(new Set(sentences).size, `${label}: two different`).toBe(2);

        const snapshot = await page.getByTestId("editor-panel").ariaSnapshot();
        for (const sentence of sentences) {
          expect(
            occurrencesOf(snapshot, sentence),
            `${label}: copies of "${sentence}" in the accessibility tree`,
          ).toBe(1);
        }

        const drawn = await reasonLinesDrawn(page);
        measured[label] = drawn;
        expect(drawn.isBlockCut, `${label}: the block cuts a line`).toBe(false);
        expect(drawn.lines, `${label}: one line per sentence`).toHaveLength(2);
        for (const sentence of sentences) {
          const carriers = drawn.lines.filter((line) =>
            line.text.endsWith(sentence),
          );
          expect(carriers, `${label}: "${sentence}" drawn whole`).toHaveLength(
            1,
          );
          expect(carriers[0]?.isCut, `${label}: "${sentence}" cut`).toBe(false);
          expect(carriers[0]?.lineClamp).toBe("none");
        }
      }
      await testInfo.attach(`two-refusals-every-shell-${locale}`, {
        body: JSON.stringify(measured, null, 1),
        contentType: "application/json",
      });
    });
  }
});

test.describe("the segmented control under a finger", () => {
  test.setTimeout(LONG_TEST_MS);

  test("a tap on the centre word moves nothing, as the word is not a button", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);
    const before = await updatedAtOf(page);
    const word = await page.getByTestId("position-row").evaluate((row) => {
      const centre = row.firstElementChild?.children[1];
      if (!centre) throw new Error("no centre word");
      const box = centre.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    });
    // The control: the finger is over the word and over no button, so a pass is not a tap that missed the row.
    const underTheFinger = await page.evaluate(({ x, y }) => {
      const hit = document.elementFromPoint(x, y);
      return {
        isInTheControl: hit?.closest('[data-testid="position-row"]') !== null,
        button: hit?.closest("button")?.getAttribute("data-testid") ?? "",
      };
    }, word);
    expect(underTheFinger).toEqual({ isInTheControl: true, button: "" });

    await page.touchscreen.tap(word.x, word.y);
    await page.waitForTimeout(COMMAND_SETTLE_MS);

    expect(await updatedAtOf(page)).toBe(before);
    expect((await readSelection(page)).selectionId).toBe("p0");
    await expect(page.getByTestId("panel-notice")).toHaveAttribute(
      "data-empty",
      "true",
    );
  });

  test("greys a refused arrow against an allowed one, keeps it focusable and named, and a tap on it moves nothing", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);
    const refused = page.getByTestId("position-move-left");
    const allowed = page.getByTestId("position-move-right");
    await expect(refused).toHaveAttribute("aria-disabled", "true");
    await expect(allowed).toHaveAttribute("aria-disabled", "false");
    const arrowColourOf = (move: Locator) =>
      move.evaluate((element) => {
        const arrow = element.querySelector('[aria-hidden="true"]');
        return arrow ? getComputedStyle(arrow).color : "";
      });

    const refusedColour = await arrowColourOf(refused);
    const allowedColour = await arrowColourOf(allowed);

    expect(refusedColour).not.toBe("");
    expect(refusedColour, "the refused arrow is greyed").not.toBe(
      allowedColour,
    );
    expect(
      await refused.evaluate((element) => element.hasAttribute("disabled")),
      "aria-disabled, never the disabled attribute",
    ).toBe(false);
    await refused.focus();
    await expect(refused).toBeFocused();

    // A finger, not `locator.tap`, which waits for an enabled element and so never presses an `aria-disabled` one.
    const before = await updatedAtOf(page);
    const refusedBox = await boxOf(refused);
    await page.touchscreen.tap(
      refusedBox.x + refusedBox.width / 2,
      refusedBox.y + refusedBox.height / 2,
    );
    await page.waitForTimeout(COMMAND_SETTLE_MS);
    expect(await updatedAtOf(page)).toBe(before);
  });
});

test.describe("the position row's title (AC-P6; §7 row 7)", () => {
  test("occupies no visible box on the phone yet is never display: none, names the section and the group, and is drawn from 900 px", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);
    const titleId =
      (await page
        .getByTestId("section-position")
        .getAttribute("aria-labelledby")) ?? "";
    const title = page.locator(`[id="${titleId}"]`);
    const titleFacts = () =>
      title.evaluate((element) => {
        const displays: string[] = [];
        for (
          let node: Element | null = element;
          node;
          node = node.parentElement
        ) {
          displays.push(getComputedStyle(node).display);
        }
        const frame = element.parentElement;
        if (!frame) throw new Error("the title has no frame");
        const frameStyle = getComputedStyle(frame);
        const frameBox = frame.getBoundingClientRect();
        return {
          displays,
          frameArea: frameBox.width * frameBox.height,
          isFrameClipping:
            frameStyle.overflow === "hidden" || frameStyle.clipPath !== "none",
          height: element.getBoundingClientRect().height,
        };
      });

    for (const width of PHONE_WIDTHS) {
      await atPhone(page, width);
      const facts = await titleFacts();
      expect(
        facts.displays,
        `${String(width)}: no ancestor is display: none`,
      ).not.toContain("none");
      expect(
        facts.frameArea,
        `${String(width)}: the title's frame draws at most 1 x 1`,
      ).toBeLessThanOrEqual(1);
      expect(facts.isFrameClipping, `${String(width)}: clipped`).toBe(true);
      await expect(page.getByRole("group", { name: RO_TITLE })).toHaveCount(1);
      await expect(page.getByRole("region", { name: RO_TITLE })).toHaveCount(1);
    }

    await atWidth(page, RAIL_FROM_WIDTH_PX);
    await expect(title).toBeVisible();
    expect((await titleFacts()).height).toBeGreaterThan(SLACK_PX);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The dock

/** The dock's box and each button's, read in one pass. */
async function dockGeometry(page: Page) {
  return page.getByTestId("section-nav").evaluate((nav) => {
    const sheet = nav.parentElement;
    const box = (element: Element) =>
      element.getBoundingClientRect().toJSON() as DOMRect;
    return {
      isLastChild: sheet?.lastElementChild === nav,
      nav: box(nav),
      sheet: sheet ? box(sheet) : undefined,
      buttons: [...nav.querySelectorAll("button")].map((button) => {
        const [label] = [...button.querySelectorAll("span")];
        return {
          id: button.getAttribute("data-testid") ?? "",
          box: box(button),
          icon: box(button.querySelector("svg") ?? button),
          label: label ? box(label) : undefined,
          isClipped:
            button.scrollWidth > button.clientWidth ||
            (label ? label.scrollWidth > label.clientWidth : true),
          countBadges: button.querySelectorAll("span").length - 1,
        };
      }),
    };
  });
}

function expectEqualColumnsFillingTheDock(
  geometry: Awaited<ReturnType<typeof dockGeometry>>,
  label: string,
): void {
  const widths = geometry.buttons.map((button) => button.box.width);
  const expectedWidth = geometry.nav.width / widths.length;
  for (const width of widths)
    expect(width, `${label}: column width`).toBeCloseTo(expectedWidth, 0);
  expect(geometry.buttons[0]?.box.x, `${label}: first column`).toBeCloseTo(
    geometry.nav.x,
    0,
  );
  const last = geometry.buttons.at(-1)?.box;
  expect(
    (last?.x ?? 0) + (last?.width ?? 0),
    `${label}: last column`,
  ).toBeCloseTo(geometry.nav.x + geometry.nav.width, 0);
}

test.describe("the dock (AC-D1 to AC-D4, AC-D6; §7 rows 5, 6 and 9)", () => {
  test.setTimeout(LONG_TEST_MS);

  test("at N = 4 sits 64 px tall at the sheet's foot in four equal columns, icon above an unclipped label, and stays put while the body scrolls", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);

    for (const width of PHONE_WIDTHS) {
      await atPhone(page, width);
      const geometry = await dockGeometry(page);
      const label = `${String(width)} px`;
      expect(geometry.isLastChild, label).toBe(true);
      expect(geometry.nav.height, label).toBeCloseTo(DOCK_HEIGHT_PX, 0);
      expect(
        (geometry.sheet?.bottom ?? 0) - geometry.nav.bottom,
        label,
      ).toBeLessThanOrEqual(SLACK_PX);
      expect(geometry.buttons).toHaveLength(4);
      expectEqualColumnsFillingTheDock(geometry, label);
      for (const button of geometry.buttons) {
        expect(button.isClipped, `${label}: ${button.id} label`).toBe(false);
        expect(
          button.icon.bottom,
          `${label}: ${button.id} icon above label`,
        ).toBeLessThanOrEqual((button.label?.top ?? 0) + SLACK_PX);
        expect(button.box.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
      }
      expect(
        geometry.buttons
          .filter((button) => button.countBadges > 0)
          .map((button) => button.id),
        label,
      ).toEqual(["section-nav-replace"]);
    }

    await atWidth(page, PHONE.width);
    await openSheetSection(page, "replace");
    const before = await boxOf(page.getByTestId("section-nav"));
    await page.getByTestId("panel-body").evaluate((body) => {
      body.scrollTop = body.scrollHeight;
    });
    await page.waitForTimeout(LAYOUT_SETTLE_MS);
    expect(
      await page.getByTestId("panel-body").evaluate((body) => body.scrollTop),
    ).toBeGreaterThan(0);
    expect((await boxOf(page.getByTestId("section-nav"))).y).toBeCloseTo(
      before.y,
      0,
    );
  });

  test("marks the open section with an accent bar over a tint that no unmarked button has", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);
    await openSheetSection(page, "handle");

    const paint = await page.getByTestId("section-nav").evaluate((nav) =>
      [...nav.querySelectorAll("button")].map((button) => ({
        isMarked: button.getAttribute("aria-current") === "true",
        image: getComputedStyle(button).backgroundImage,
        colour: getComputedStyle(button).backgroundColor,
      })),
    );

    const marked = paint.filter((button) => button.isMarked);
    const unmarked = paint.filter((button) => !button.isMarked);
    expect(marked).toHaveLength(1);
    expect(marked[0]?.image).toContain("linear-gradient");
    for (const button of unmarked) {
      expect(button.image).toBe("none");
      expect(button.colour).not.toBe(marked[0]?.colour);
    }
  });

  test("draws N = 3 and N = 1 as equal columns across the whole dock, not at a fixed quarter width", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);

    for (const keep of [3, 1]) {
      await page.getByTestId("section-nav").evaluate((nav, count) => {
        for (const button of [...nav.querySelectorAll("button")].slice(count))
          button.remove();
      }, keep);
      const geometry = await dockGeometry(page);
      expect(geometry.buttons).toHaveLength(keep);
      expectEqualColumnsFillingTheDock(geometry, `N = ${String(keep)}`);
    }
  });

  test("is one full-width button for a slot and two halves for the fridge, both real bodies", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);
    await page.getByTestId("panel-remove").tap();
    await expect
      .poll(async () => (await readSelection(page)).metaKind)
      .toBe("void");
    const slot = await dockGeometry(page);
    expect(slot.buttons).toHaveLength(1);
    expectEqualColumnsFillingTheDock(slot, "slot, N = 1");
    expect(slot.buttons[0]?.isClipped).toBe(false);

    await page.getByTestId("panel-close").tap();
    await expect(page.getByTestId("editor-panel")).toHaveCount(0);
    await (
      await revealedCameraChip(page, ro.configure.cameraPresets.wallB)
    ).tap();
    await page.waitForTimeout(CAMERA_SETTLE_MS);
    await page.touchscreen.tap(PICK_THE_FRIDGE.x, PICK_THE_FRIDGE.y);
    await expect
      .poll(async () => (await readSelection(page)).selectionId)
      .toBe("p7");
    const fridge = await dockGeometry(page);
    expect(fridge.buttons).toHaveLength(2);
    expectEqualColumnsFillingTheDock(fridge, "p7, N = 2");
  });

  test("takes no box at 900 px and is back at 64 px at 899 px", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);

    await atWidth(page, RAIL_FROM_WIDTH_PX);
    expect(await page.getByTestId("section-nav").boundingBox()).toBeNull();
    for (const kind of ["replace", "finish", "handle", "width"]) {
      await expect(page.getByTestId(`section-${kind}`)).toBeVisible();
    }

    await atWidth(page, RAIL_FROM_WIDTH_PX - 1);
    expect((await boxOf(page.getByTestId("section-nav"))).height).toBeCloseTo(
      DOCK_HEIGHT_PX,
      0,
    );
  });
});

test.describe("in Russian on the small phone", () => {
  test.setTimeout(LONG_TEST_MS);

  test("no dock label is clipped and every position-row and dock control is a touch target that stays on screen", async ({
    page,
    seededDesign,
  }) => {
    await openSeededDesign(page, seededDesign, { locale: "ru" });
    await page.waitForTimeout(SCENE_SETTLE_MS);
    await pickTheSinkCabinet(page);
    // The owner's Russian copy (2026-12-12 and 2026-12-13), as literals so a catalogue edit cannot carry the test with
    // it: the arrows' names and the centre word.
    await expect(page.getByTestId("position-move-right")).toHaveAccessibleName(
      "Переместить вправо",
    );
    expect(
      (await page
        .getByTestId("position-move-left")
        .getAttribute("aria-label")) ?? "",
    ).toMatch(/^Переместить влево\. \S/);
    expect(
      await page
        .getByTestId("position-row")
        .evaluate(
          (row) =>
            (row.firstElementChild?.children[1] as HTMLElement).innerText,
        ),
    ).toBe("Переместить");

    for (const width of PHONE_WIDTHS) {
      await atPhone(page, width);
      const geometry = await dockGeometry(page);
      for (const button of geometry.buttons) {
        expect(button.isClipped, `${String(width)}: ${button.id}`).toBe(false);
      }
      const controls = page.locator(
        '[data-testid="position-row"] button, [data-testid="section-nav"] button',
      );
      for (const box of await controls.evaluateAll((elements) =>
        elements.map(
          (element) => element.getBoundingClientRect().toJSON() as DOMRect,
        ),
      )) {
        expect(box.width).toBeGreaterThanOrEqual(TOUCH_TARGET_PX - SLACK_PX);
        expect(box.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX - SLACK_PX);
        expect(box.right).toBeLessThanOrEqual(width + SLACK_PX);
      }
      const row = page.getByTestId("position-row");
      expect(
        await row.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-K1, AC-K2

interface TabStop {
  readonly id: string;
  readonly outline: string;
}

/** Tabs from the panel's first control to `until`, reading each stop's focus ring while it holds focus. */
async function tabStopsTo(page: Page, until: string): Promise<TabStop[]> {
  const stops: TabStop[] = [];
  for (let step = 0; step < 80; step += 1) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const active = document.activeElement;
      if (!active?.closest('[data-testid="editor-panel"]')) return undefined;
      return {
        id: active.getAttribute("data-testid") ?? active.tagName,
        outline: getComputedStyle(active).outlineStyle,
      };
    });
    if (stop) stops.push(stop);
    if (stop?.id === until) return stops;
  }
  throw new Error(
    `Tab never reached ${until}: ${stops.map((stop) => stop.id).join(" > ")}`,
  );
}

test.describe("the keyboard on the phone (AC-K1, AC-K2; §7 row 8)", () => {
  test.setTimeout(LONG_TEST_MS);

  test("visits the panel in the order it is drawn, pair by pair, ending on the dock, with a visible ring on each dock button", async ({
    page,
  }) => {
    await narrowTheSinkCabinet(page);
    await openSheetSection(page, "width");
    await page.getByTestId("panel-close").focus();
    await page.keyboard.press("Shift+Tab");

    const stops = await tabStopsTo(page, "section-nav-width");

    const ids = stops.map((stop) => stop.id);
    expect(ids.slice(0, 4), ids.join(" > ")).toEqual([
      "panel-close",
      "position-move-left",
      "position-move-right",
      "position-extend-right",
    ]);
    const outOfOrder = await readingOrderBreaks(page, ids);
    expect(outOfOrder, ids.join(" > ")).toEqual([]);
    expect(ids.filter((id) => /^(offer|finish|handle)-/.test(id))).toEqual([]);
    expect(
      stops
        .filter(
          (stop) =>
            /^(position|section-nav)-/.test(stop.id) && stop.outline === "none",
        )
        .map((stop) => stop.id),
      "every position-row and dock control shows a focus ring",
    ).toEqual([]);
    const ring = await page
      .getByTestId("section-nav-width")
      .evaluate((element) => ({
        style: getComputedStyle(element).outlineStyle,
        width: Number.parseFloat(getComputedStyle(element).outlineWidth),
      }));
    expect(ring.style).not.toBe("none");
    expect(ring.width).toBeGreaterThan(0);
  });

  test("moves nothing on an arrow key from a dock button, while the same key from the row does move", async ({
    page,
  }) => {
    await pickTheSinkCabinet(page);
    const before = await updatedAtOf(page);

    for (const kind of ["replace", "finish", "handle", "width"]) {
      await page.getByTestId(`section-nav-${kind}`).focus();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowLeft");
    }
    await page.waitForTimeout(COMMAND_SETTLE_MS);

    expect(await updatedAtOf(page)).toBe(before);
    await expect(page.getByTestId("panel-notice")).toHaveAttribute(
      "data-empty",
      "true",
    );

    await page.getByTestId("position-move-right").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("panel-notice")).toHaveAttribute(
      "data-notice",
      "position-confirmation",
    );
    await expect.poll(async () => updatedAtOf(page)).not.toBe(before);
  });
});
