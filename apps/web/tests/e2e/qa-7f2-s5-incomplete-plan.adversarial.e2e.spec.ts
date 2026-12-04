// **Adversarial QA for M7 wave 7F2, slice S5, in a real browser: the picture keeps its place.**
//
// Restated for frame C1 (the plan preview left the form; the picture with its pins took its place). The
// picture stands above the shape tiles and the fields on the phone, so nothing under a keystroke may move it, and
// the picture itself must not move or resize while the last wall is typed and its pin fills in, nor when a wall is
// cleared and the pin empties. This spec measures `getBoundingClientRect` on the picture panel, its frame and the
// first length field after every keystroke, ro and ru, 390 x 844, in the body's own scrolled coordinates (the body
// scrolls on the phone, and focusing a field may scroll it).
import { expect, test, type Page } from "@playwright/test";

const LOCALES = ["ro", "ru"] as const;
const PHONE_WIDTH_PX = 390;

interface Rect {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

interface Layout {
  readonly panel: Rect;
  readonly frame: Rect;
  readonly firstField: Rect;
  readonly documentWidth: number;
}

/** The body's own content coordinates: the scroll offset of the column that scrolls is added back. */
async function layoutOf(page: Page): Promise<Layout> {
  return page.evaluate(() => {
    const panel = document.querySelector("[data-testid='room-picture']");
    const frame = document.querySelector("[data-testid='room-picture-image']");
    const field = document.querySelector("[data-testid='room-length-wallA']");
    if (panel === null || frame === null || field === null) {
      throw new Error("the picture or wall A's field is not drawn");
    }
    let scroller: HTMLElement | null = panel.parentElement;
    while (
      scroller !== null &&
      getComputedStyle(scroller).overflowY === "visible"
    ) {
      scroller = scroller.parentElement;
    }
    const scrolled = scroller?.scrollTop ?? 0;
    const rectOf = (element: Element) => {
      const { top, left, width, height } = element.getBoundingClientRect();
      return { top: top + scrolled, left, width, height };
    };
    return {
      panel: rectOf(panel),
      frame: rectOf(frame),
      firstField: rectOf(field),
      documentWidth: document.documentElement.scrollWidth,
    };
  });
}

/** A pin's words on one line: the letter and what follows it are two elements, which `innerText` breaks apart. */
async function pinTextOf(page: Page, wall: "A" | "B" | "C"): Promise<string> {
  const text = await page.getByTestId(`room-picture-pin-${wall}`).textContent();
  return (text ?? "").replace(/\s+/g, " ").trim();
}

async function openAt(
  page: Page,
  locale: string,
  search: string,
): Promise<void> {
  await page.goto(`/${locale}/configurator/room?${search}`);
  await expect(page.getByTestId("room-picture")).toBeVisible();
}

for (const locale of LOCALES) {
  test(`an L's picture does not move anything while wall B is typed and cleared, in ${locale}`, async ({
    page,
  }) => {
    await openAt(page, locale, "shape=L&wallA=3.6&height=2.6&direction=left");
    const empty = await layoutOf(page);
    expect(empty.documentWidth).toBeLessThanOrEqual(PHONE_WIDTH_PX);
    const emptyPin = page.getByTestId("room-picture-pin-B");
    const emptyPinText = await pinTextOf(page, "B");

    const wallB = page.getByTestId("room-length-wallB");
    for (const digit of "2400") {
      await wallB.press(digit);
      expect(await layoutOf(page)).toEqual(empty);
    }
    await expect(emptyPin).toContainText("2400");
    expect(await pinTextOf(page, "B")).not.toBe(emptyPinText);

    for (let remaining = 4; remaining > 0; remaining -= 1) {
      await wallB.press("Backspace");
      expect(await layoutOf(page)).toEqual(empty);
    }
    expect(await pinTextOf(page, "B")).toBe(emptyPinText);
  });

  test(`a U tile over a filled L keeps the picture in place, and wall C fills its pin in place, in ${locale}`, async ({
    page,
  }) => {
    await openAt(
      page,
      locale,
      "shape=L&wallA=3.6&wallB=2.4&height=2.6&direction=right",
    );
    const drawn = await layoutOf(page);
    await expect(page.getByTestId("room-picture-pin-A")).toBeVisible();
    await expect(page.getByTestId("room-picture-pin-B")).toBeVisible();
    await expect(page.getByTestId("room-picture-pin-C")).toHaveCount(0);

    await page.getByTestId("room-shape-card-U").click();
    await expect(page.getByTestId("room-picture-pin-C")).toBeVisible();
    const emptied = await layoutOf(page);
    // The approved policy builds the U, so the tile brings no shape refusal in above the picture: the panel keeps
    // its place and the frame keeps its size.
    expect(emptied.panel).toEqual(drawn.panel);
    expect([emptied.frame.width, emptied.frame.height]).toEqual([
      drawn.frame.width,
      drawn.frame.height,
    ]);

    await page.getByTestId("room-length-wallC").pressSequentially("1200");
    await expect(page.getByTestId("room-picture-pin-C")).toContainText("1200");
    expect(await layoutOf(page)).toEqual(emptied);
  });
}
