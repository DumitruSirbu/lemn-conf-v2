// The journeys of the *Poziție* row, run identically at 390 x 844 and at 1440 x 900 (ADR 0191; DEVELOPMENT-SPEC §9;
// mockup `Configurare actiuni dulap.dc.html`). Each journey asserts what a customer would see; the instruments are
// in `cabinet-move-extend.ts`.
import type { Design, DesignWall } from "@lemnaria/configurator-domain";
import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";

import { ro } from "../../support/romanian-content.e2e";
import {
  idsOnWall,
  idsWithOrdinaryMovesOnWall,
  COPY,
  pressEvenIfRefused,
  isRefused,
  MINIMUM_SHIFT_PX,
  moveAndMeasure,
  noticeText,
  openEditor,
  positionControl,
  positionControls,
  pressAndAwaitSave,
  projectedXOf,
  reloadEditor,
  type ScreenSide,
  type ShiftOnScreen,
  selectAMovableBody,
  selectByTap,
  updatedAtOf,
} from "./cabinet-move-extend";
import { readScene } from "./mirror-flow";
import { openSheetSection, storedRevision } from "./panel";
import {
  issueShareLink,
  openSharedDesign,
  type SeededDesign,
} from "./seeded-design";

/** The minimum a finger can aim at (DEVELOPMENT-SPEC §10.1), declared here so the assertion does not move with the
 *  token it checks. */
export const TOUCH_TARGET_PX = 44;

function startsWith(sentence: string): RegExp {
  const stem = sentence.replace(/[.:]$/, "");
  return new RegExp(`^${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
}

/** The measured figures, kept on the test and printed, so a run's log shows how far each body moved. */
function note(testInfo: TestInfo, type: string, description: string): void {
  testInfo.annotations.push({ type, description });
  console.info(`[measured] ${type}: ${description}`);
}

/**
 * Each of the two moves, on the first body of `wall` that has both and neither a jump over a corner, shifts that
 * body's projected centre the way its label says: *Mută la stânga* decreases x and *Mută la dreapta* increases it,
 * measured through the scene's own matrices (never through `crossesOnScreen`, which a test of the mapping cannot check
 * against itself).
 */
export async function expectMovesToFollowTheScreen(
  page: Page,
  testInfo: TestInfo,
  scenario: {
    readonly design: SeededDesign;
    readonly kitchen: Design;
    readonly wall: DesignWall;
    readonly title: string;
  },
): Promise<void> {
  const { design, wall, title } = scenario;
  await openEditor(page, design);
  const candidates = idsWithOrdinaryMovesOnWall(scenario.kitchen, wall);
  expect(
    candidates.length,
    `${title}: wall ${wall} has bodies to try`,
  ).toBeGreaterThan(1);
  const found = await selectAMovableBody(page, candidates, wall);
  if (found.id === undefined) {
    throw new Error(
      `${title}: no body on wall ${wall} offers both moves (${found.refusals.join("; ")})`,
    );
  }

  // The first move goes toward the middle of the canvas, so the body is still on screen to be tapped for the second:
  // on the phone a body moved away from the middle can leave the canvas.
  const { first, second } = await sidesFromTheNearerEdge(page, found.id);
  const there = await moveAndMeasure(page, design, {
    id: found.id,
    wall,
    side: first,
    revision: design.revision,
  });
  const back = await moveAndMeasure(page, design, {
    id: found.id,
    wall,
    side: second,
    revision: there.revision,
  });

  note(
    testInfo,
    title,
    `${found.id} on wall ${wall}: x ${there.before.toFixed(1)} -> ${there.after.toFixed(1)} after ${first}, ` +
      `-> ${back.after.toFixed(1)} after ${second}`,
  );
  expectTheBodyToHaveMoved(title, first, there);
  expect(
    back.before,
    `${title}: a reload reads back the state the first move saved`,
  ).toBeCloseTo(there.after, 0);
  expectTheBodyToHaveMoved(title, second, back);
}

function expectTheBodyToHaveMoved(
  title: string,
  side: ScreenSide,
  shift: ShiftOnScreen,
): void {
  const message = `${title}: after the move to the ${side} ${shift.id} projects at ${shift.after.toFixed(1)}, from ${shift.before.toFixed(1)}`;
  if (side === "left") {
    expect(shift.after, message).toBeLessThan(shift.before - MINIMUM_SHIFT_PX);
  } else {
    expect(shift.after, message).toBeGreaterThan(
      shift.before + MINIMUM_SHIFT_PX,
    );
  }
}

async function sidesFromTheNearerEdge(
  page: Page,
  id: string,
): Promise<{ first: ScreenSide; second: ScreenSide }> {
  await reloadEditor(page);
  const x = await projectedXOf(page, id);
  const { canvasWidthPx } = await readScene(page);
  return x < canvasWidthPx / 2
    ? { first: "right", second: "left" }
    : { first: "left", second: "right" };
}

/**
 * A move the engine refuses stays in the row, disabled, with the engine's sentence both under the row and in its name,
 * reachable by keyboard, and does nothing when it is pressed or when the arrow key is.
 */
export async function expectARefusedMoveToBeDisabledWithItsReason(
  page: Page,
  design: SeededDesign,
): Promise<void> {
  await openEditor(page, design);
  await selectByTap(page, "p0", "A");
  const left = positionControl(page, "position-move-left");
  const revisionBefore = await storedRevision(page, design.id);
  const updatedBefore = await updatedAtOf(page);

  await expect(left).toHaveAttribute("aria-disabled", "true");
  const name = (await left.getAttribute("aria-label")) ?? "";
  const namePrefix = `${COPY.moveLeft}. `;
  expect(
    name.startsWith(namePrefix),
    "the name is the label, then the sentence",
  ).toBe(true);
  const sentence = name.slice(namePrefix.length);
  expect(sentence.length, "the reason is named").toBeGreaterThan(10);
  // Drawn whole on the line under the row, after the refused side's arrow, and nothing else there; the pill itself
  // draws only its arrow.
  const reasonLines = page.getByTestId("position-reasons").locator("p");
  await expect(reasonLines).toHaveText([`\u2039${sentence}`]);
  await expect(reasonLines.locator("span")).toHaveAttribute(
    "data-side",
    "left",
  );
  expect(
    await left.evaluate((element) => element.hasAttribute("disabled")),
  ).toBe(false);
  await left.focus();
  await expect(left).toBeFocused();

  await pressEvenIfRefused(page, left);
  await page.keyboard.press("ArrowLeft");

  await expect(page.getByTestId("selection-debug")).toHaveAttribute(
    "data-updated-at",
    updatedBefore,
  );
  expect(await noticeText(page)).toBe("");
  await page.waitForTimeout(600);
  expect(await storedRevision(page, design.id)).toBe(revisionBefore);
  await expect(positionControl(page, "position-move-right")).toHaveAttribute(
    "aria-disabled",
    "false",
  );
}

/**
 * *Extinde* on a cabinet with a gap beside it: the button is there with an amount, applying it widens that cabinet,
 * keeps it selected with the panel open, says the width it ended at (no *Anulează*), still says so once the save has
 * been acknowledged, and a reload keeps the width.
 */
export async function expectExtendToWidenTheSelectedCabinet(
  page: Page,
  design: SeededDesign,
): Promise<void> {
  await openEditor(page, design);
  await selectByTap(page, "p6", "B");
  const extend = positionControl(page, "position-extend-left");
  await expect(extend).toBeVisible();
  await expect(extend).toHaveText(new RegExp(`^${COPY.extendWord}\\+\\d+`));
  const widthBefore = await widthShown(page);

  const revision = await pressAndAwaitSave(
    page,
    design,
    extend,
    design.revision,
  );

  const notice = await noticeText(page);
  const widthAfter = await widthShown(page);
  expect(widthAfter).toBeGreaterThan(widthBefore);
  expect(notice, "the line names the width it ended at").toBe(
    COPY.confirmExtended(widthAfter),
  );
  await expect(page.getByTestId("selection-debug")).toHaveAttribute(
    "data-selection-id",
    "p6",
  );
  await expect(page.getByTestId("editor-panel")).toBeVisible();
  await expect(page.getByTestId("panel-notice").locator("button")).toHaveCount(
    0,
  );

  await reloadEditor(page);
  await selectByTap(page, "p6", "B");
  expect(await widthShown(page), "a reload keeps the extended width").toBe(
    widthAfter,
  );
  expect(await storedRevision(page, design.id)).toBe(revision);
}

async function widthShown(page: Page): Promise<number> {
  const text = (await page.getByTestId("width-value").textContent()) ?? "";
  return Number(/(\d+)/.exec(text)?.[1]);
}

/** The confirming line is still true, and still there, once the save it caused has come back. */
export async function expectTheConfirmationToSurviveItsSave(
  page: Page,
  design: SeededDesign,
  kitchen: Design,
): Promise<void> {
  await openEditor(page, design);
  const found = await selectAMovableBody(page, idsOnWall(kitchen, "A"), "A");
  if (found.id === undefined)
    throw new Error(`no movable body: ${found.refusals.join("; ")}`);

  await pressAndAwaitSave(
    page,
    design,
    positionControl(page, "position-move-right"),
    design.revision,
  );

  await expect(page.getByTestId("panel-notice")).toHaveText(
    startsWith(COPY.confirmMovedRight),
  );
  await expect(page.getByTestId("panel-notice").locator("button")).toHaveCount(
    0,
  );
  await expect(page.getByTestId("selection-debug")).toHaveAttribute(
    "data-selection-id",
    found.id,
  );
  await expect(page.getByTestId("editor-panel")).toBeVisible();
}

/**
 * ←/→ move the cabinet while the focus is in the row, and only then: from the width stepper, the language menu and the
 * whole-kitchen dialog the same keys change nothing. The first press is the control that proves the handler is live,
 * so the negatives below it cannot pass by the keys being dead.
 */
export async function expectArrowKeysToActOnlyInTheRow(
  page: Page,
  design: SeededDesign,
  kitchen: Design,
): Promise<void> {
  await openEditor(page, design);
  const found = await selectAMovableBody(page, idsOnWall(kitchen, "A"), "A");
  if (found.id === undefined)
    throw new Error(`no movable body: ${found.refusals.join("; ")}`);
  const untouched = await updatedAtOf(page);

  await positionControl(page, "position-move-left").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByTestId("selection-debug")).not.toHaveAttribute(
    "data-updated-at",
    untouched,
  );
  await expect(page.getByTestId("panel-notice")).toHaveText(
    startsWith(COPY.confirmMovedLeft),
  );
  const afterTheRow = await updatedAtOf(page);

  await openSheetSection(page, "width");
  await expectKeysToMoveNothing(
    page,
    page.getByTestId("section-width").getByRole("button").first(),
    afterTheRow,
  );
  await expectKeysToMoveNothing(
    page,
    page.getByTestId("top-bar-locale"),
    afterTheRow,
  );
  await page.getByTestId("top-bar-locale").click();
  await expectKeysToMoveNothing(
    page,
    page.getByTestId("top-bar-locale-list").getByRole("link").first(),
    afterTheRow,
  );
  await page.keyboard.press("Escape");
  await page.getByTestId("global-settings-trigger").click();
  await expect(page.getByTestId("global-settings-surface")).toBeVisible();
  await expectKeysToMoveNothing(
    page,
    page.getByTestId("global-settings-surface").getByRole("radio").first(),
    afterTheRow,
  );
}

export async function expectKeysToMoveNothing(
  page: Page,
  from: Locator,
  updatedAt: string,
): Promise<void> {
  await from.focus();
  await expect(from).toBeFocused();
  for (const key of ["ArrowLeft", "ArrowRight", "ArrowLeft"])
    await page.keyboard.press(key);
  await page.waitForTimeout(300);
  await expect(page.getByTestId("selection-debug")).toHaveAttribute(
    "data-updated-at",
    updatedAt,
  );
}

/** Tab, from the header's ✓ (the panel's last header control), reaches the row within a few stops (mockup line 31). */
export async function expectTabToReachTheRow(
  page: Page,
  design: SeededDesign,
  kitchen: Design,
): Promise<void> {
  await openEditor(page, design);
  const found = await selectAMovableBody(page, idsOnWall(kitchen, "A"), "A");
  if (found.id === undefined)
    throw new Error(`no movable body: ${found.refusals.join("; ")}`);
  await page.getByTestId("panel-done").focus();

  const stops: string[] = [];
  for (let stop = 0; stop < 8; stop++) {
    await page.keyboard.press("Tab");
    stops.push(
      (await page.evaluate(() =>
        document.activeElement?.getAttribute("data-testid"),
      )) ?? "",
    );
    if (stops.at(-1)?.startsWith("position-")) break;
  }

  expect(stops.at(-1), `Tab visited ${stops.join(", ")}`).toBe(
    "position-move-left",
  );
}

/** A share view is read-only: every control of the row is disabled with the editability reason, and nothing moves. */
export async function expectTheShareViewToLockTheRow(
  page: Page,
  design: SeededDesign,
  kitchen: Design,
): Promise<void> {
  await openEditor(page, design);
  const sharePath = await issueShareLink(page, design);
  await openSharedDesign(page, sharePath, { locale: "ro" });
  await expect(page.getByTestId("selection-debug")).toBeAttached();
  const sharedId = idsOnWall(kitchen, "A")[1];
  if (sharedId === undefined)
    throw new Error("the document has no second base body on wall A");
  await selectByTap(page, sharedId, "A");

  const controls = positionControls(page);
  expect(await controls.count()).toBeGreaterThanOrEqual(2);
  for (const control of await controls.all()) {
    await expect(control).toHaveAttribute("aria-disabled", "true");
    expect((await control.getAttribute("aria-label")) ?? "").toContain(
      ro.panel.readOnlyReason,
    );
  }
  const updatedBefore = await updatedAtOf(page);
  for (const control of await controls.all()) {
    await pressEvenIfRefused(page, control);
  }
  await positionControl(page, "position-move-right").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(300);
  await expect(page.getByTestId("selection-debug")).toHaveAttribute(
    "data-updated-at",
    updatedBefore,
  );
  expect(await isRefused(positionControl(page, "position-move-left"))).toBe(
    true,
  );
}

/** Every control of the row is at least a touch target in both directions, and is the element a finger at its centre
 *  would land on (the pinned footer and the sheet's edge cannot be on top of it). */
export async function expectEveryControlToBeATouchTarget(
  page: Page,
): Promise<void> {
  const controls = positionControls(page);
  const count = await controls.count();
  expect(count, "the row has controls to measure").toBeGreaterThanOrEqual(2);
  for (let index = 0; index < count; index++) {
    const control = controls.nth(index);
    await control.scrollIntoViewIfNeeded();
    const testId = await control.getAttribute("data-testid");
    const box = await control.boundingBox();
    if (!box) throw new Error(`${String(testId)} has no box`);
    expect(box.width, `${String(testId)} width`).toBeGreaterThanOrEqual(
      TOUCH_TARGET_PX,
    );
    expect(box.height, `${String(testId)} height`).toBeGreaterThanOrEqual(
      TOUCH_TARGET_PX,
    );
    const landsOnIt = await control.evaluate((element) => {
      const rectangle = element.getBoundingClientRect();
      const hit = document.elementFromPoint(
        rectangle.left + rectangle.width / 2,
        rectangle.top + rectangle.height / 2,
      );
      return hit !== null && element.contains(hit);
    });
    expect(
      landsOnIt,
      `a finger at the centre of ${String(testId)} lands on it`,
    ).toBe(true);
  }
}
