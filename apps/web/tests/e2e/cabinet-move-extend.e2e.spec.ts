// The editor panel's *Poziție* row at 390 x 844 with real touch (ADR 0191; DEVELOPMENT-SPEC §9, §10.1; mockup
// `Configurare actiuni dulap.dc.html` lines 85, 107): the same journeys as the desktop line, and every control of the row
// at least a 44 x 44 px target on the phone.
//
// **Must not run concurrently with any other persistence live run**: every test mints a row and deletes it (ADR 0006).
import { seededKitchenWithout } from "./support/cabinet-move-extend";
import { expectEveryControlToBeATouchTarget } from "./support/cabinet-move-extend-journeys";
import { defineMoveExtendSuite } from "./support/cabinet-move-extend-suite";
import { openEditor, selectByTap } from "./support/cabinet-move-extend";
import { deleteMintedDesigns } from "./support/minted-designs";
import { test } from "./support/seeded-design";
import { seedDesign } from "./support/u-design";

defineMoveExtendSuite();

test.describe("the row's touch targets on the phone", () => {
  test.setTimeout(180_000);

  test("a row with a refused move and an available one: every control is a touch target", async ({
    page,
    seededDesign,
  }) => {
    await openEditor(page, seededDesign);
    await selectByTap(page, "p0", "A");

    await expectEveryControlToBeATouchTarget(page);
  });

  test("a row with an Extinde between its two moves: every control is a touch target", async ({
    page,
  }) => {
    const design = await seedDesign(page, seededKitchenWithout(["p7", "p24"]));
    try {
      await openEditor(page, design);
      await selectByTap(page, "p6", "B");

      await expectEveryControlToBeATouchTarget(page);
    } finally {
      await deleteMintedDesigns([design.id]);
    }
  });
});
