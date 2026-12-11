import { expect, type Locator, type Page } from "@playwright/test";

// On a phone the camera row folds to the chip of the view shown (ADR 0195 A9): the other chips are `display: none`,
// so a role query does not find them until the chevron opens the row. Desktop draws every chip and no chevron.

const FOLD_TEST_ID = "camera-row-fold";
const HYDRATION_RETRY_MS = 1_000;

/** The camera chip named `label`, with the phone's folded row opened first if the chip is folded away. */
export async function revealedCameraChip(
  page: Page,
  label: string,
): Promise<Locator> {
  const chip = page.getByRole("button", { name: label });
  if (await chip.isVisible()) return chip;
  await openCameraRow(page);
  await expect(chip).toBeVisible();
  return chip;
}

/** Opens the phone's folded camera row onto every view; a no-op on desktop, where the chevron is not drawn. */
export async function openCameraRow(page: Page): Promise<void> {
  const fold = page.getByTestId(FOLD_TEST_ID);
  if (!(await fold.isVisible())) return;
  // Retried because a click that lands before hydration attaches no handler and opens nothing.
  await expect(async () => {
    if ((await fold.getAttribute("aria-expanded")) !== "true")
      await fold.click();
    await expect(fold).toHaveAttribute("aria-expanded", "true", {
      timeout: HYDRATION_RETRY_MS,
    });
  }).toPass();
}
