import type { Page } from "@playwright/test";

import { expect } from "../../e2e-signup/support/fixtures";
import { romanian } from "../../e2e/support/staff-world";

// Step 3, as the administrator does it: one cabinet's price is changed on the price list, the page for the pending
// prices names the version and publishes it. Nothing here writes a price by a route: every change is typed into the
// field a person types into, and the draft and the publication are the pages' own.

const CABINETS_PATH = "/ro/staff/catalog/cabinets";
const PUBLISH_PATH = "/ro/staff/catalog/publish";
const DRAFT_ROUTE = "/api/staff/prices/draft";
const OK = 200;
const EDIT_PRICE_NAME = romanian("priceDashboard.cabinets.editPriceAria", {
  name: "",
}).trim();

export interface PriceChange {
  readonly ruleId: string;
  readonly beforeLei: number;
  readonly afterLei: number;
}

/**
 * Raises, by `raiseLei`, the price of the first of these rules whose row the list shows with a price to type into, through
 * that inline field, and waits for the draft write the page makes. Answers the rule, the figure before and the figure
 * typed. The rules are the ones the visitor's kitchen holds, so that the change is one the kitchen can feel.
 */
export async function raiseOneOfThePrices(
  page: Page,
  origin: string,
  ruleIds: readonly string[],
  raiseLei: number,
): Promise<PriceChange> {
  await page.goto(`${origin}${CABINETS_PATH}`);
  await expect(page.getByTestId("cabinet-list")).toBeVisible();
  const rule = await firstEditableRuleOf(page, ruleIds);
  const row = page.locator(`[data-rule-id="${rule}"]`);
  await row.getByRole("button", { name: EDIT_PRICE_NAME }).click();
  const field = row.getByRole("textbox");
  const beforeLei = Number((await field.inputValue()).replace(",", "."));
  const afterLei = beforeLei + raiseLei;
  await field.fill(String(afterLei));
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === DRAFT_ROUTE &&
      response.request().method() !== "GET",
  );
  await field.press("Enter");
  expect((await saved).status(), "the draft takes the price").toBe(OK);
  await expect(field, "the field closes").toHaveCount(0);
  return { ruleId: rule, beforeLei, afterLei };
}

async function firstEditableRuleOf(
  page: Page,
  ruleIds: readonly string[],
): Promise<string> {
  for (const ruleId of ruleIds) {
    const button = page
      .locator(`[data-rule-id="${ruleId}"]`)
      .getByRole("button", { name: EDIT_PRICE_NAME });
    if (await button.isVisible()) return ruleId;
  }
  throw new Error(
    `none of the ${String(ruleIds.length)} rules the kitchen holds has a price to type into on the list`,
  );
}

/** Names the version, presses publish and confirms; waits for the page to say the version is active. */
export async function publishPendingPrice(
  page: Page,
  origin: string,
  versionName: string,
): Promise<void> {
  await page.goto(`${origin}${PUBLISH_PATH}`);
  await expect(page.getByTestId("publish-page")).toBeVisible();
  await page
    .getByLabel(romanian("priceDashboard.publish.versionNameLabel"))
    .fill(versionName);
  await page
    .getByRole("button", {
      name: romanian("priceDashboard.publish.publishAction", { count: 1 }),
    })
    .click();
  await page
    .getByRole("button", {
      name: romanian("priceDashboard.publish.confirmAction"),
      exact: true,
    })
    .click();
  await expect(page.getByTestId("publish-notice")).toContainText(versionName);
}
