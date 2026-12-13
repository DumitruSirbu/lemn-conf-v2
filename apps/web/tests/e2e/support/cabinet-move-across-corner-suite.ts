// The *Poziție* row's move over a corner as one suite, registered by the phone spec and the desktop spec alike so the
// two viewports cannot drift into asserting different things (ADR 0196 decision 11; DEVELOPMENT-SPEC §9 2a and §11
// rows 37 to 42; mockup `Configurare actiuni dulap.dc.html`).
//
// **Must not run concurrently with any other persistence live run**: every test mints a row and deletes it (ADR 0006).
import {
  KITCHEN_L_DESIGN,
  type Design,
  type DesignWall,
} from "@lemnaria/configurator-domain";
import { expect, type Page } from "@playwright/test";

import { ro } from "../../support/romanian-content.e2e";
import {
  COPY,
  isRefused,
  MINIMUM_SHIFT_PX,
  noticeText,
  openEditor,
  positionControl,
  positionControls,
  pressAndAwaitSave,
  pressEvenIfRefused,
  projectedXOf,
  reloadEditor,
  selectByTap,
  updatedAtOf,
} from "./cabinet-move-extend";
import { expectKeysToMoveNothing } from "./cabinet-move-extend-journeys";
import {
  composeOwnersKitchen,
  memberIn,
  mountedBody,
  readQuietCamera,
  spanOf,
  storedMembers,
  theOwnersColumns,
  verdictOf,
  type StoredMember,
  type TheOwnersColumns,
} from "./cabinet-move-across-corner";
import { everyHandle } from "./canvas-handles";
import { centreOf } from "./mirror-flow";
import { deleteMintedDesigns } from "./minted-designs";
import { openSheetSection, storedRevision } from "./panel";
import {
  issueShareLink,
  openSharedDesign,
  test,
  type SeededDesign,
} from "./seeded-design";
import { seedDesign } from "./u-design";

const LONG_TEST_MS = 180_000;

/** The scene's tolerance for where a mounted body's centre stands against a span the document names, in metres. */
const MOUNTED_CENTRE_TOLERANCE_M = 0.05;
const MM_PER_M = 1000;

async function withSeeded(
  page: Page,
  document: Design,
  run: (design: SeededDesign) => Promise<void>,
): Promise<void> {
  const design = await seedDesign(page, document);
  try {
    await run(design);
  } finally {
    await deleteMintedDesigns([design.id]);
  }
}

/** "Perete B", read off the header's own message, so a wording change moves the test with the catalogue and a wrong
 *  wall still fails it. */
function wallWord(wall: DesignWall): string {
  const [word] = ro.panel.headerMeta(wall, "", 0, 0).split(" · ");
  if (word === undefined || word.length === 0)
    throw new Error("the header message names no wall");
  return word;
}

function placementsOf(design: Design): Map<string, StoredMember> {
  return new Map(
    design.placements.map((placement) => [
      placement.id,
      {
        id: placement.id,
        wall: placement.wall,
        alongMm: placement.alongMm,
        widthMm: placement.body.widthMm,
      },
    ]),
  );
}

/**
 * The two columns exchanged and nothing else: each member of the sink's column now stands on wall B where the
 * dishwasher's column stood, each member of the dishwasher's on wall A where the sink's stood, and every other
 * placement is where it was. The owner's figures (900 to 1500 mm on both walls) are asserted on the bases.
 */
function expectTheTwoColumnsExchanged(
  stored: ReadonlyMap<string, StoredMember>,
  original: ReadonlyMap<string, StoredMember>,
  columns: TheOwnersColumns,
): void {
  const sinkBefore = memberIn(original, columns.sink.baseId);
  const dishwasherBefore = memberIn(original, columns.dishwasher.baseId);
  expect(spanOf(sinkBefore), "the sink starts on wall A at 900..1500").toEqual({
    wall: "A",
    fromMm: 900,
    toMm: 1500,
  });
  expect(
    spanOf(dishwasherBefore),
    "the dishwasher starts on wall B at 900..1500",
  ).toEqual({ wall: "B", fromMm: 900, toMm: 1500 });

  expect(spanOf(memberIn(stored, columns.sink.baseId))).toEqual({
    wall: "B",
    fromMm: 900,
    toMm: 1500,
  });
  expect(spanOf(memberIn(stored, columns.dishwasher.baseId))).toEqual({
    wall: "A",
    fromMm: 900,
    toMm: 1500,
  });
  for (const id of columns.sink.ids) {
    expect(memberIn(stored, id), `${id} (sink column) now`).toMatchObject({
      wall: "B",
      alongMm: dishwasherBefore.alongMm,
    });
  }
  for (const id of columns.dishwasher.ids) {
    expect(memberIn(stored, id), `${id} (dishwasher column) now`).toMatchObject(
      { wall: "A", alongMm: sinkBefore.alongMm },
    );
  }
  const exchanged = new Set([...columns.sink.ids, ...columns.dishwasher.ids]);
  for (const [id, before] of original) {
    if (exchanged.has(id)) continue;
    expect(memberIn(stored, id), `${id} is not part of the jump`).toEqual(
      before,
    );
  }
  expect(stored.size, "no placement appeared or vanished").toBe(original.size);
}

function expectTheDocumentToBeAsSeeded(
  stored: ReadonlyMap<string, StoredMember>,
  original: ReadonlyMap<string, StoredMember>,
): void {
  expect([...stored.values()].sort(byId)).toEqual(
    [...original.values()].sort(byId),
  );
}

function byId(a: StoredMember, b: StoredMember): number {
  return a.id.localeCompare(b.id);
}

async function expectTheOpenPanelToStandOn(
  page: Page,
  id: string,
  wall: DesignWall,
): Promise<void> {
  await expect(page.getByTestId("selection-debug")).toHaveAttribute(
    "data-selection-id",
    id,
  );
  await expect(page.getByTestId("editor-panel")).toBeVisible();
  await expect(page.getByTestId("panel-detail")).toHaveText(
    new RegExp(`^${wallWord(wall)} ·`),
  );
}

/** The owner's case, measured through the saved document, the status line, the camera and the scene's own bodies. */
async function expectTheJumpForTheOwner(page: Page): Promise<void> {
  const kitchen = composeOwnersKitchen();
  const columns = theOwnersColumns(kitchen);
  expect(
    verdictOf(kitchen, columns.sink.baseId, "lower"),
    "the engine offers the sink the jump toward the corner",
  ).toEqual({ status: "available", acrossCorner: true });
  await withSeeded(page, kitchen, async (design) => {
    await openEditor(page, design);
    const xBefore = await projectedXOf(page, columns.sink.baseId);
    await selectByTap(page, columns.sink.baseId, "A");
    await expectTheOpenPanelToStandOn(page, columns.sink.baseId, "A");
    const moveRight = positionControl(page, "position-move-right");
    await expect(moveRight).toHaveAttribute("aria-disabled", "false");
    await expect(moveRight).toHaveAttribute("aria-label", COPY.moveRight);
    const cameraBefore = await readQuietCamera(page);

    await pressAndAwaitSave(page, design, moveRight, design.revision);

    expectTheTwoColumnsExchanged(
      await storedMembers(page, design.id),
      placementsOf(kitchen),
      columns,
    );
    await expectTheOpenPanelToStandOn(page, columns.sink.baseId, "B");
    await expect(page.getByTestId("panel-notice")).toHaveText(
      COPY.confirmMovedRightAcrossCorner,
    );
    expect(
      await readQuietCamera(page),
      "a jump leaves the camera where it was: no ease lands",
    ).toEqual(cameraBefore);

    await reloadEditor(page);
    expect(
      await projectedXOf(page, columns.sink.baseId),
      "the sink's centre moves to the right on screen",
    ).toBeGreaterThan(xBefore + MINIMUM_SHIFT_PX);
    await expectBodiesMountedOnTheirNewWalls(page, columns);
  });
}

/** The scene's own bodies, after a reload: the sink stands on wall B at 900..1500 and the dishwasher on wall A there.
 *  A right-hand room is the left-hand one reflected in x, so both bodies stand at negative x. */
async function expectBodiesMountedOnTheirNewWalls(
  page: Page,
  columns: TheOwnersColumns,
): Promise<void> {
  const [sinkX = NaN, , sinkZ = NaN] = centreOf(
    await mountedBody(page, columns.sink.baseId),
  );
  const [dishwasherX = NaN, , dishwasherZ = NaN] = centreOf(
    await mountedBody(page, columns.dishwasher.baseId),
  );
  const middleOfTheSpanM = 1200 / MM_PER_M;
  expect(
    Math.abs(sinkZ - middleOfTheSpanM),
    "the sink is mid-span along wall B",
  ).toBeLessThan(MOUNTED_CENTRE_TOLERANCE_M);
  expect(sinkX, "wall B is the right-hand room's reflected wall").toBeLessThan(
    0,
  );
  expect(Math.abs(sinkX), "the sink is against wall B").toBeLessThan(0.5);
  expect(
    Math.abs(dishwasherX + middleOfTheSpanM),
    "the dishwasher is mid-span along wall A",
  ).toBeLessThan(MOUNTED_CENTRE_TOLERANCE_M);
  expect(dishwasherZ, "the dishwasher is against wall A").toBeLessThan(0.5);
}

/** The press on the other wall puts everything back, and the screen says so: the way back is the other button. */
async function expectTheJumpBackToRestoreTheDocument(
  page: Page,
): Promise<void> {
  const kitchen = composeOwnersKitchen();
  const columns = theOwnersColumns(kitchen);
  await withSeeded(page, kitchen, async (design) => {
    await openEditor(page, design);
    await selectByTap(page, columns.sink.baseId, "A");
    const there = await pressAndAwaitSave(
      page,
      design,
      positionControl(page, "position-move-right"),
      design.revision,
    );
    expectTheTwoColumnsExchanged(
      await storedMembers(page, design.id),
      placementsOf(kitchen),
      columns,
    );

    await reloadEditor(page);
    const xOnWallB = await projectedXOf(page, columns.sink.baseId);
    await selectByTap(page, columns.sink.baseId, "B");
    await expectTheOpenPanelToStandOn(page, columns.sink.baseId, "B");
    const moveLeft = positionControl(page, "position-move-left");
    await expect(
      moveLeft,
      "on wall B the jump back is the left button",
    ).toHaveAttribute("aria-disabled", "false");
    await pressAndAwaitSave(page, design, moveLeft, there);

    await expect(page.getByTestId("panel-notice")).toHaveText(
      COPY.confirmMovedLeftAcrossCorner,
    );
    await expectTheOpenPanelToStandOn(page, columns.sink.baseId, "A");
    expectTheDocumentToBeAsSeeded(
      await storedMembers(page, design.id),
      placementsOf(kitchen),
    );
    await reloadEditor(page);
    expect(
      await projectedXOf(page, columns.sink.baseId),
      "the sink's centre moves back to the left on screen",
    ).toBeLessThan(xOnWallB - MINIMUM_SHIFT_PX);
  });
}

/**
 * A corner side whose partner is another width is refused, and the refusal is a control a customer can still reach:
 * `aria-disabled`, never `disabled`, focusable, with the engine's sentence both shown and in its accessible name; a
 * press and an arrow key do nothing.
 */
async function expectAnUnequalWidthToBeRefusedWithItsReason(
  page: Page,
  design: SeededDesign,
  selection: { readonly id: string; readonly wall: DesignWall },
): Promise<void> {
  const verdict = verdictOf(KITCHEN_L_DESIGN, selection.id, "lower");
  if (verdict.status !== "refused")
    throw new Error(`${selection.id} is not refused toward the corner`);
  expect(verdict.reason.code).toBe("MOVE_ACROSS_CORNER_WIDTH_DIFFERS");
  const sentence = ro.rejection(verdict.reason, "left", selection.wall);
  await openEditor(page, design);
  await selectByTap(page, selection.id, selection.wall);
  const revisionBefore = await storedRevision(page, design.id);
  const updatedBefore = await updatedAtOf(page);

  const carriers = [];
  for (const control of await positionControls(page).all()) {
    if (((await control.getAttribute("aria-label")) ?? "").includes(sentence))
      carriers.push(control);
  }
  expect(
    carriers,
    "exactly one control carries the width sentence",
  ).toHaveLength(1);
  const [refused] = carriers;
  if (!refused) throw new Error("unreachable: one carrier was asserted");
  await expect(refused).toHaveAttribute("aria-disabled", "true");
  expect(
    await refused.evaluate((element) => element.hasAttribute("disabled")),
    "a refusal is aria-disabled and never the disabled attribute",
  ).toBe(false);
  // Drawn whole on exactly one line under the row, after the refused side's arrow, as the one move carries it.
  await expect(
    page
      .getByTestId("position-reasons")
      .locator("p")
      .filter({ hasText: sentence }),
  ).toHaveText([`\u2039${sentence}`]);
  // The line's arrow points the refused way, and the pill itself draws no copy of the sentence (QA M19 W1b: neither
  // was held here, and each could break with the line above still green).
  await expect(
    page
      .getByTestId("position-reasons")
      .locator("p")
      .filter({ hasText: sentence })
      .locator("span"),
  ).toHaveAttribute(
    "data-side",
    (await refused.getAttribute("data-side")) ?? "",
  );
  expect((await refused.textContent()) ?? "").not.toContain(sentence);
  await refused.focus();
  await expect(refused).toBeFocused();

  const refusedKey =
    (await refused.getAttribute("data-side")) === "left"
      ? "ArrowLeft"
      : "ArrowRight";
  await pressEvenIfRefused(page, refused);
  await page.keyboard.press(refusedKey);
  await page.waitForTimeout(600);
  await expect(page.getByTestId("selection-debug")).toHaveAttribute(
    "data-updated-at",
    updatedBefore,
  );
  expect(await noticeText(page)).toBe("");
  expect(await storedRevision(page, design.id)).toBe(revisionBefore);
}

/**
 * A share view cannot write: the owner's jump is disabled with the editability reason, in place of any engine
 * sentence, no canvas handle is drawn, and neither a press nor a key moves anything. The owner's own view of the same
 * selection draws the handles, so their absence here is not a selector that finds nothing.
 */
async function expectTheShareViewToLockTheJump(page: Page): Promise<void> {
  const kitchen = composeOwnersKitchen();
  const columns = theOwnersColumns(kitchen);
  await withSeeded(page, kitchen, async (design) => {
    await openEditor(page, design);
    await selectByTap(page, columns.sink.baseId, "A");
    expect(
      await everyHandle(page).count(),
      "the owner's selection draws handles",
    ).toBeGreaterThan(0);
    const sharePath = await issueShareLink(page, design);

    await openSharedDesign(page, sharePath, { locale: "ro" });
    await expect(page.getByTestId("selection-debug")).toBeAttached();
    await selectByTap(page, columns.sink.baseId, "A");

    const controls = positionControls(page);
    expect(await controls.count()).toBeGreaterThanOrEqual(2);
    for (const control of await controls.all()) {
      await expect(control).toHaveAttribute("aria-disabled", "true");
      const name = (await control.getAttribute("aria-label")) ?? "";
      expect(name).toContain(ro.panel.readOnlyReason);
    }
    const moveRight = positionControl(page, "position-move-right");
    expect(
      (await moveRight.getAttribute("aria-label")) ?? "",
      "the reason is the editability one, not a width sentence",
    ).toBe(COPY.blockedName(COPY.moveRight, ro.panel.readOnlyReason));
    expect(await everyHandle(page).count(), "no canvas handle").toBe(0);

    const updatedBefore = await updatedAtOf(page);
    await pressEvenIfRefused(page, moveRight);
    await moveRight.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(300);
    await expect(page.getByTestId("selection-debug")).toHaveAttribute(
      "data-updated-at",
      updatedBefore,
    );
    expect(await isRefused(moveRight)).toBe(true);

    await openEditor(page, design);
    expectTheDocumentToBeAsSeeded(
      await storedMembers(page, design.id),
      placementsOf(kitchen),
    );
  });
}

/**
 * ←/→ jump the column while focus is in the row and from nowhere else. The negatives come first, while the jump is
 * still on offer, so a key that leaked into the move would find something to do; the press in the row last proves the
 * handler is live and that the key does the same as the button.
 */
async function expectArrowKeysToJumpOnlyFromTheRow(page: Page): Promise<void> {
  const kitchen = composeOwnersKitchen();
  const columns = theOwnersColumns(kitchen);
  await withSeeded(page, kitchen, async (design) => {
    await openEditor(page, design);
    await selectByTap(page, columns.sink.baseId, "A");
    const untouched = await updatedAtOf(page);

    // A sink has no width stepper (its width is fixed), so the panel's other focusable controls stand in for it.
    await openSheetSection(page, "replace");
    const replaceRow = page
      .getByTestId("replace-rows")
      .locator("button:not([disabled])")
      .first();
    await expect(replaceRow).toBeVisible();
    await expectKeysToMoveNothing(page, replaceRow, untouched);
    await expectKeysToMoveNothing(
      page,
      page.getByTestId("top-bar-locale"),
      untouched,
    );
    await page.getByTestId("top-bar-locale").click();
    await expectKeysToMoveNothing(
      page,
      page.getByTestId("top-bar-locale-list").getByRole("link").first(),
      untouched,
    );
    await page.keyboard.press("Escape");
    await page.getByTestId("global-settings-trigger").click();
    await expect(page.getByTestId("global-settings-surface")).toBeVisible();
    await expectKeysToMoveNothing(
      page,
      page.getByTestId("global-settings-surface").getByRole("radio").first(),
      untouched,
    );
    await page.keyboard.press("Escape");
    expectTheDocumentToBeAsSeeded(
      await storedMembers(page, design.id),
      placementsOf(kitchen),
    );

    const moveRight = positionControl(page, "position-move-right");
    await moveRight.focus();
    await expect(moveRight).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("selection-debug")).not.toHaveAttribute(
      "data-updated-at",
      untouched,
    );
    await expect(page.getByTestId("panel-notice")).toHaveText(
      COPY.confirmMovedRightAcrossCorner,
    );
    await expect
      .poll(async () => storedRevision(page, design.id))
      .not.toBe(design.revision);
    expectTheTwoColumnsExchanged(
      await storedMembers(page, design.id),
      placementsOf(kitchen),
      columns,
    );
  });
}

export function defineAcrossCornerSuite(): void {
  test.describe("a move toward the corner jumps over it", () => {
    test.setTimeout(LONG_TEST_MS);

    test("the sink column and the dishwasher column exchange walls, the panel stays on the sink, the line says so, the camera stays", async ({
      page,
    }) => {
      await expectTheJumpForTheOwner(page);
    });

    test("the press on the other wall jumps back and restores every placement", async ({
      page,
    }) => {
      await expectTheJumpBackToRestoreTheDocument(page);
    });

    test("a corner side with a partner of another width is refused, reachable, and does nothing (wall A)", async ({
      page,
      seededDesign,
    }) => {
      await expectAnUnequalWidthToBeRefusedWithItsReason(page, seededDesign, {
        id: "p0",
        wall: "A",
      });
    });

    test("a corner side with a partner of another width is refused, reachable, and does nothing (wall B)", async ({
      page,
      seededDesign,
    }) => {
      await expectAnUnequalWidthToBeRefusedWithItsReason(page, seededDesign, {
        id: "p5",
        wall: "B",
      });
    });

    test("a share view disables the jump with the editability reason and draws no handle", async ({
      page,
    }) => {
      await expectTheShareViewToLockTheJump(page);
    });

    test("the arrow keys jump from the row and from nowhere else", async ({
      page,
    }) => {
      await expectArrowKeysToJumpOnlyFromTheRow(page);
    });
  });
}
