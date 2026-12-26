import type { Design } from "@lemnaria/configurator-domain";
import type { Page } from "@playwright/test";

import { expect } from "../../e2e-signup/support/fixtures";
import { ro } from "../../support/romanian-content.e2e";
import { describeStartingPrice } from "../../../src/price/starting-price";
import { pricingOf, type BookOfAnOrganization } from "./book-prices";

// A visitor with no session on one shop's host: a kitchen is made (the application's own default one, which is what
// `POST /api/designs` makes), opened at `/ro/d/<id>`, and its price read where a person reads it, in the price bar. The
// browser that made the design holds its write cookie, so the design is opened only by that browser.

export interface VisitorKitchen {
  readonly id: string;
  readonly design: Design;
}

interface Minted {
  readonly status: number;
  readonly id: string;
}

/** Makes a design as the page would, from inside it, so that the write cookie lands in this browser's jar. */
export async function makeKitchen(
  page: Page,
  origin: string,
  onMade: (designId: string) => void,
): Promise<VisitorKitchen> {
  await page.goto(`${origin}/ro/configurator/room`);
  const minted = await page.evaluate(async (): Promise<Minted> => {
    const response = await fetch("/api/designs", {
      method: "POST",
      credentials: "same-origin",
    });
    const payload = (await response.json().catch(() => ({}))) as {
      id?: string;
    };
    return { status: response.status, id: payload.id ?? "" };
  });
  if (minted.id !== "") onMade(minted.id);
  expect(minted.status, "a visitor's kitchen is made").toBe(201);
  await page.goto(`${origin}/ro/d/${minted.id}`);
  return { id: minted.id, design: await readDesign(page, minted.id) };
}

/** The design as the server holds it, read by this browser (which holds the cookie the read is gated on). */
export async function readDesign(
  page: Page,
  designId: string,
): Promise<Design> {
  const body = await page.evaluate(async (id) => {
    const response = await fetch(`/api/designs/${id}`);
    return {
      status: response.status,
      json: (await response.json()) as unknown,
    };
  }, designId);
  expect(body.status, "the kitchen is read back").toBe(200);
  return (body.json as { design: Design }).design;
}

/** The figure the price bar shows: its label and its amount, as text. */
export async function figureOnThePage(
  page: Page,
): Promise<{ label: string; amount: string }> {
  const label = page.getByTestId("price-bar-label");
  const amount = page.getByTestId("price-bar-total");
  await expect(amount).toBeVisible();
  return {
    // The DOM's own text: `innerText` is the text as the stylesheet cases it (the label is drawn in lower case).
    label: ((await label.textContent()) ?? "").trim(),
    amount: ((await amount.textContent()) ?? "").trim(),
  };
}

/** The pair a page shows, as `figureOnThePage` reads it, from what was expected. */
export function pageFigureOf(expected: { label: string; amount: string }): {
  label: string;
  amount: string;
} {
  return { label: expected.label, amount: expected.amount };
}

/** What the page must show for this design under this book: the label and the amount the product's own formatter makes. */
export function figureExpectedFor(
  book: BookOfAnOrganization,
  design: Design,
): { label: string; amount: string; totalMinor: number } {
  const { totalMinor } = pricingOf(book.root, design);
  const figure = describeStartingPrice({ totalMinor, copy: ro.price });
  return { label: figure.label, amount: figure.amountText, totalMinor };
}

/** What a visitor is shown for a kitchen: a figure, or no price at all (a shop whose book cannot be read shows none). */
export type ShownFigure =
  | { readonly kind: "price"; readonly label: string; readonly amount: string }
  | { readonly kind: "no-price" };

/** Waits for the editor to be drawn, then reads what the price bar shows, which may be nothing. */
export async function whatTheVisitorIsShown(page: Page): Promise<ShownFigure> {
  await page.waitForSelector('canvas, [data-testid="webgl-unavailable"]', {
    state: "attached",
  });
  if ((await page.getByTestId("price-bar-total").count()) === 0) {
    return { kind: "no-price" };
  }
  return { kind: "price", ...(await figureOnThePage(page)) };
}
