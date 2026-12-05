// The *Poziție* row's browser journeys as one suite, registered by the phone spec and the desktop spec alike so the two
// viewports cannot drift into asserting different things (ADR 0191; DEVELOPMENT-SPEC §9).
//
// **Must not run concurrently with any other persistence live run**: every test mints a row and deletes it (ADR 0006).
import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import type { Page } from "@playwright/test";

import { COPY, seededKitchenWithout } from "./cabinet-move-extend";
import {
  expectARefusedMoveToBeDisabledWithItsReason,
  expectArrowKeysToActOnlyInTheRow,
  expectExtendToWidenTheSelectedCabinet,
  expectMovesToFollowTheScreen,
  expectTabToReachTheRow,
  expectTheConfirmationToSurviveItsSave,
  expectTheShareViewToLockTheRow,
} from "./cabinet-move-extend-journeys";
import { deleteMintedDesigns } from "./minted-designs";
import { test, type SeededDesign } from "./seeded-design";
import { composeKitchen, composeU, seedDesign, U_3000 } from "./u-design";

/** A right-hand L at the room Step 1 composes in `mirror-flow` (its left-hand twin is the seeded fixture's shape). */
const RIGHT_HAND_L = composeKitchen({
  shape: "L",
  widthMm: 3560,
  depthMm: 4250,
  heightMm: 2700,
  cornerDirection: "right",
});

const GAP_BESIDE_P6 = seededKitchenWithout(["p7", "p24"]);

const LONG_TEST_MS = 180_000;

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

export function defineMoveExtendSuite(): void {
  test.describe(`the ${COPY.title} row moves a cabinet the way its label says, measured through the scene's own camera`, () => {
    test.setTimeout(LONG_TEST_MS);

    test("wall A of a left-hand L", async ({
      page,
      seededDesign,
    }, testInfo) => {
      await expectMovesToFollowTheScreen(page, testInfo, {
        design: seededDesign,
        kitchen: KITCHEN_L_DESIGN,
        wall: "A",
        title: "left-hand L, wall A",
      });
    });

    test("wall B of a left-hand L", async ({
      page,
      seededDesign,
    }, testInfo) => {
      await expectMovesToFollowTheScreen(page, testInfo, {
        design: seededDesign,
        kitchen: KITCHEN_L_DESIGN,
        wall: "B",
        title: "left-hand L, wall B",
      });
    });

    for (const wall of ["A", "B"] as const) {
      test(`wall ${wall} of a right-hand L`, async ({ page }, testInfo) => {
        await withSeeded(page, RIGHT_HAND_L, (design) =>
          expectMovesToFollowTheScreen(page, testInfo, {
            design,
            kitchen: RIGHT_HAND_L,
            wall,
            title: `right-hand L, wall ${wall}`,
          }),
        );
      });
    }

    test("wall C of a U", async ({ page }, testInfo) => {
      const document = composeU(U_3000);
      await withSeeded(page, document, (design) =>
        expectMovesToFollowTheScreen(page, testInfo, {
          design,
          kitchen: document,
          wall: "C",
          title: "U, wall C",
        }),
      );
    });
  });

  test.describe("the row's other behaviour", () => {
    test.setTimeout(LONG_TEST_MS);

    test("a refused move stays in the row, disabled, with the engine's reason, and does nothing", async ({
      page,
      seededDesign,
    }) => {
      await expectARefusedMoveToBeDisabledWithItsReason(page, seededDesign);
    });

    test("Extinde widens the selected cabinet, confirms the width, and a reload keeps it", async ({
      page,
    }) => {
      await withSeeded(page, GAP_BESIDE_P6, (design) =>
        expectExtendToWidenTheSelectedCabinet(page, design),
      );
    });

    test("the confirmation is still there once the save has come back", async ({
      page,
      seededDesign,
    }) => {
      await expectTheConfirmationToSurviveItsSave(
        page,
        seededDesign,
        KITCHEN_L_DESIGN,
      );
    });

    test("the arrow keys move the cabinet from the row and from nowhere else", async ({
      page,
      seededDesign,
    }) => {
      await expectArrowKeysToActOnlyInTheRow(
        page,
        seededDesign,
        KITCHEN_L_DESIGN,
      );
    });

    test("Tab from the panel's close control reaches the row", async ({
      page,
      seededDesign,
    }) => {
      await expectTabToReachTheRow(page, seededDesign, KITCHEN_L_DESIGN);
    });

    test("a share view disables every control of the row with the read-only reason", async ({
      page,
      seededDesign,
    }) => {
      await expectTheShareViewToLockTheRow(
        page,
        seededDesign,
        KITCHEN_L_DESIGN,
      );
    });
  });
}
