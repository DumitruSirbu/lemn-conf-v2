// A shape card tapped on the server-rendered form, **before React has hydrated it**, is still the
// customer's choice: once the page hydrates the shape stays chosen, the form asks for that shape's fields, and the
// URL settles to it rather than to the default L the bare route is replaced with on mount.
//
// The card's radio is a controlled input. A tap that lands before hydration checks the DOM radio
// natively; React then hydrates with no choice in state and records the radio's *already checked*
// value as its baseline, so the tap is never reported as a change, and every further tap on that
// radio is a no-op too. Measured under a load average of 25 (2026-09-30): the card drew as chosen,
// *Continuă* stayed disabled for 30 s of repeated taps, and two unrelated specs failed the same way. The race now
// has a second party: the mount replaces the bare URL with the default room, and that must not undo the tap.
//
// The JavaScript is **held back deliberately** rather than raced, so the ordering is the stimulus and
// this test does not depend on the machine being slow.
import { expect, test, type Page, type Route } from "@playwright/test";

const ROOM = "/ro/configurator/room";

/** The fields each shape's form is drawn with: the way to tell that hydration kept the tapped shape's form. */
const FIELDS_OF = {
  linear: ["wallA", "height"],
  L: ["wallA", "wallB", "height"],
  U: ["wallA", "wallB", "wallC", "height"],
} as const;

const SCRIPT_REQUESTS = "**/_next/static/**/*.js";

/** React writes `__reactProps$…` onto a DOM node when it hydrates it; nothing else does. */
async function isHydrated(page: Page, testId: string): Promise<boolean> {
  return page.getByTestId(testId).evaluate((node) => {
    return Object.keys(node).some((key) => key.startsWith("__reactProps$"));
  });
}

async function holdScripts(page: Page): Promise<() => Promise<void>> {
  const held: Route[] = [];
  let isHolding = true;
  await page.route(SCRIPT_REQUESTS, async (route) => {
    if (isHolding) {
      held.push(route);
      return;
    }
    await route.continue();
  });
  return async () => {
    isHolding = false;
    await Promise.all(held.map((route) => route.continue()));
  };
}

for (const shape of ["linear", "L", "U"] as const) {
  test(`a ${shape} card tapped before hydration is still the chosen shape once the page hydrates`, async ({
    page,
  }) => {
    const releaseScripts = await holdScripts(page);
    await page.goto(ROOM, { waitUntil: "domcontentloaded" });

    await page.getByTestId(`room-shape-card-${shape}`).click();
    await expect(page.getByTestId(`room-shape-${shape}`)).toBeChecked();
    expect(await isHydrated(page, `room-shape-${shape}`)).toBe(false);

    await releaseScripts();
    await expect.poll(() => isHydrated(page, `room-shape-${shape}`)).toBe(true);

    await expect(page.getByTestId(`room-shape-${shape}`)).toBeChecked();
    await expect(page).toHaveURL(new RegExp(`[?&]shape=${shape}(&|$)`));
    await expect(page.getByTestId(`room-shape-${shape}`)).toBeChecked();
    await expect(
      page.locator("input[data-testid^='room-length-']"),
    ).toHaveCount(FIELDS_OF[shape].length);
    for (const field of FIELDS_OF[shape]) {
      await expect(page.getByTestId(`room-length-${field}`)).toBeVisible();
    }
    await expect(page.getByTestId("room-continue")).toBeVisible();
  });
}
