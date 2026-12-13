// M19 W2 adversarial QA on the desktop rail at 1440 x 900 (plan §6 AC-W1, AC-H1's 52 px half, AC-H3's and AC-H4's
// "not visible at ≥ 900 px", AC-H5's reason on the rail; §7 row 17; ADR 0199 decisions 2, 3 and 11, OQ-1 (a)). The
// rail takes the phone's header actions, the ✓ where the × stood and the bin beside it, and keeps the rest: 420 px,
// every section stacked, no dock, no price, no flag. Its title keeps wrapping; the ellipsis is the phone's.
//
// **Must not run concurrently with any other persistence live run**: every test mints a row and deletes it (ADR 0006).
import { readFileSync } from "node:fs";

import { NARROWED_ROOM_OVERFLOWING_DESIGN } from "@lemnaria/configurator-domain";
import { expect, type Page } from "@playwright/test";

import { selectByTap } from "./support/cabinet-move-extend";
import { readSelection, storedRevision } from "./support/panel";
import {
  issueShareLink,
  openSeededDesign,
  openSharedDesign,
  test,
  type SeededDesign,
} from "./support/seeded-design";

const SCENE_SETTLE_MS = 2000;
const LAYOUT_SETTLE_MS = 400;
const RAIL_WIDTH_PX = 420;
/** The rail's `--chip-height`, which sizes its round buttons as it sized the × (ADR 0199 decision 11). */
const RAIL_BUTTON_PX = 52;
const SLACK_PX = 1;
/** §9's order of the sections the sink cabinet offers, after *Poziție*. */
const SINK_SECTIONS = [
  "section-position",
  "section-replace",
  "section-finish",
  "section-handle",
  "section-width",
] as const;
/** AC-H6's witness; on the rail it must wrap rather than end in an ellipsis. */
const LONG_TITLE =
  // eslint-disable-next-line no-restricted-syntax -- an injected input whose width is the point, not asserted wording.
  "Dulap suspendat cu uscător de vase pentru colțul din stânga al peretelui";
const NARROWED_ROOM_WIDTH_MM = NARROWED_ROOM_OVERFLOWING_DESIGN.room.widthMm;

const RO_PANEL = (
  JSON.parse(
    readFileSync(
      new URL("../../src/messages/ro.json", import.meta.url),
      "utf8",
    ),
  ) as { panel: { remove: string; done: string } }
).panel;

async function openAndPickTheSink(
  page: Page,
  design: SeededDesign,
): Promise<void> {
  await openSeededDesign(page, design);
  await page.waitForTimeout(SCENE_SETTLE_MS);
  await selectByTap(page, "p0", "A");
  await expect(page.getByTestId("editor-panel")).toHaveCount(1);
}

interface RailReading {
  readonly rail: { readonly width: number; readonly left: number };
  readonly closes: number;
  readonly footers: number;
  readonly sections: readonly string[];
  readonly hiddenParts: Readonly<Record<string, string>>;
  readonly region: {
    readonly role: string;
    readonly display: string;
    readonly index: number;
  };
  readonly buttons: readonly {
    readonly id: string;
    readonly width: number;
    readonly height: number;
    readonly radius: string;
    readonly name: string;
    readonly isInHeader: boolean;
    readonly top: number;
    readonly bottom: number;
    readonly left: number;
    readonly right: number;
  }[];
  readonly header: {
    readonly top: number;
    readonly bottom: number;
    readonly left: number;
    readonly right: number;
  };
  readonly title: {
    readonly height: number;
    readonly lineHeight: number;
    readonly overflowX: number;
  };
}

function readTheRail(page: Page): Promise<RailReading> {
  return page.evaluate(() => {
    const rail = document.querySelector('[data-testid="editor-panel"]');
    const header = rail?.querySelector(":scope > header");
    const title = header?.querySelector('[data-testid="panel-label"]');
    if (!rail || !header || !title) throw new Error("the rail has no header");
    const displayOf = (testId: string) => {
      const element = rail.querySelector(`[data-testid="${testId}"]`);
      return element ? getComputedStyle(element).display : "absent";
    };
    const region = header.querySelector(
      '[data-testid="panel-price-flag-region"]',
    );
    const titleStyle = getComputedStyle(title);
    const box = (element: Element) => element.getBoundingClientRect();
    return {
      rail: { width: box(rail).width, left: box(rail).left },
      closes: document.querySelectorAll('[data-testid="panel-close"]').length,
      footers: rail.querySelectorAll("footer").length,
      sections: [...rail.querySelectorAll('[data-testid^="section-"]')]
        .map((section) => section.getAttribute("data-testid") ?? "")
        .filter((id) => !id.startsWith("section-nav")),
      hiddenParts: Object.fromEntries(
        ["section-nav", "panel-price", "panel-price-overflow"].map((id) => [
          id,
          displayOf(id),
        ]),
      ),
      region: {
        role: region?.getAttribute("role") ?? "",
        display: region ? getComputedStyle(region).display : "",
        index: region ? [...header.children].indexOf(region) : -1,
      },
      buttons: ["panel-remove", "panel-done"].flatMap((id) => {
        const button = rail.querySelector(`[data-testid="${id}"]`);
        if (!button) return [];
        const { width, height, top, bottom, left, right } = box(button);
        return [
          {
            id,
            width,
            height,
            top,
            bottom,
            left,
            right,
            radius: getComputedStyle(button).borderTopLeftRadius,
            name: button.getAttribute("aria-label") ?? "",
            isInHeader: header.contains(button),
          },
        ];
      }),
      header: (({ top, bottom, left, right }) => ({
        top,
        bottom,
        left,
        right,
      }))(box(header)),
      title: {
        height: box(title).height,
        lineHeight: Number.parseFloat(titleStyle.lineHeight),
        overflowX: title.scrollWidth - title.clientWidth,
      },
    };
  });
}

test("the rail's header carries the bin and the ✓ at 52 px and no ×; the rail keeps 420 px, every section in §9 order, and no dock, price, flag or footer (AC-W1, §7 row 17)", async ({
  page,
  seededDesign,
}) => {
  await openAndPickTheSink(page, seededDesign);
  const reading = await readTheRail(page);

  expect(reading.closes).toBe(0);
  expect(reading.footers).toBe(0);
  expect(Math.abs(reading.rail.width - RAIL_WIDTH_PX)).toBeLessThanOrEqual(
    SLACK_PX,
  );
  expect(reading.sections).toEqual([...SINK_SECTIONS]);
  expect(reading.hiddenParts).toEqual({
    "section-nav": "none",
    "panel-price": "none",
    "panel-price-overflow": "absent",
  });
  expect(reading.region).toEqual({
    role: "status",
    display: "contents",
    index: 2,
  });
  expect(reading.buttons.map((button) => [button.id, button.name])).toEqual([
    ["panel-remove", RO_PANEL.remove],
    ["panel-done", RO_PANEL.done],
  ]);
  for (const button of reading.buttons) {
    expect(button.isInHeader, button.id).toBe(true);
    expect(
      Math.abs(button.width - RAIL_BUTTON_PX),
      button.id,
    ).toBeLessThanOrEqual(SLACK_PX);
    expect(
      Math.abs(button.height - RAIL_BUTTON_PX),
      button.id,
    ).toBeLessThanOrEqual(SLACK_PX);
    expect(button.radius, button.id).toBe("50%");
  }
  const [bin, done] = reading.buttons;
  // The ✓ in the ×'s place, at the header's right, and the bin on its line beside it.
  expect(Math.abs((bin?.top ?? 0) - (done?.top ?? 0))).toBeLessThanOrEqual(
    SLACK_PX,
  );
  expect(bin?.right ?? 0).toBeLessThanOrEqual((done?.left ?? 0) + SLACK_PX);
  await expect(page.getByTestId("panel-price")).toBeHidden();
  await expect(page.getByTestId("section-nav")).toBeHidden();
});

test("a title too long for one line wraps on the rail rather than ending in an ellipsis, and the buttons stay whole", async ({
  page,
  seededDesign,
}) => {
  await openAndPickTheSink(page, seededDesign);
  await page.getByTestId("panel-label").evaluate((title, text) => {
    title.textContent = text;
  }, LONG_TITLE);
  await page.waitForTimeout(LAYOUT_SETTLE_MS);
  const reading = await readTheRail(page);

  expect(reading.title.height).toBeGreaterThan(reading.title.lineHeight * 1.5);
  expect(reading.title.overflowX).toBeLessThanOrEqual(0);
  for (const button of reading.buttons) {
    expect(
      Math.abs(button.width - RAIL_BUTTON_PX),
      button.id,
    ).toBeLessThanOrEqual(SLACK_PX);
    expect(button.right, button.id).toBeLessThanOrEqual(
      reading.header.right + SLACK_PX,
    );
  }
});

test("on a flagged total the rail shows neither the figure nor the warning, and keeps the status region mounted (AC-H3, AC-H4)", async ({
  page,
  seededDesign,
}) => {
  await page.goto("/ro/configurator/room");
  const status = await page.evaluate(
    async (target: SeededDesign & { readonly widthMm: number }) => {
      const loaded = await fetch(`/api/designs/${target.id}`);
      const { design } = (await loaded.json()) as {
        design: { room: Record<string, unknown> };
      };
      const saved = await fetch(`/api/designs/${target.id}`, {
        method: "PUT",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "x-expected-revision": target.revision,
        },
        body: JSON.stringify({
          ...design,
          room: { ...design.room, widthMm: target.widthMm },
        }),
      });
      return saved.status;
    },
    { ...seededDesign, widthMm: NARROWED_ROOM_WIDTH_MM },
  );
  expect(status).toBe(200);
  await openSeededDesign(page, seededDesign);
  await page.waitForTimeout(SCENE_SETTLE_MS);
  await selectByTap(page, "p8", "A");

  // The control: the flagged warning is in the DOM, so "not visible" is the stylesheet's doing.
  await expect(page.getByTestId("panel-price-overflow")).toHaveCount(1);
  await expect(page.getByTestId("panel-price-overflow")).toBeHidden();
  await expect(page.getByTestId("panel-price")).toBeHidden();
  const reading = await readTheRail(page);
  expect(reading.hiddenParts["panel-price-overflow"]).toBe("none");
  expect(reading.region).toEqual({
    role: "status",
    display: "contents",
    index: 2,
  });
});

test("on the share view the rail's disabled bin keeps its reason under the buttons, inside the header (AC-H5)", async ({
  page,
  seededDesign,
}) => {
  const path = await issueShareLink(page, seededDesign);
  await openSharedDesign(page, path);
  await page.waitForTimeout(SCENE_SETTLE_MS);
  await selectByTap(page, "p0", "A");
  await expect(page.getByTestId("panel-remove")).toBeDisabled();

  const reason = await page.getByTestId("panel-remove-reason").boundingBox();
  const reading = await readTheRail(page);
  if (!reason) throw new Error("no reason on the rail");
  const buttonsBottom = Math.max(
    ...reading.buttons.map((button) => button.bottom),
  );
  expect(reason.y).toBeGreaterThanOrEqual(buttonsBottom - SLACK_PX);
  expect(reason.y + reason.height).toBeLessThanOrEqual(
    reading.header.bottom + SLACK_PX,
  );
  expect(reason.x + reason.width).toBeLessThanOrEqual(
    reading.header.right + SLACK_PX,
  );
  await expect(page.getByTestId("panel-notice")).toHaveAttribute(
    "data-notice",
    "read-only",
  );
});

test("a click on the rail's ✓ closes it and writes nothing", async ({
  page,
  seededDesign,
}) => {
  await openAndPickTheSink(page, seededDesign);
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/designs") && request.method() !== "GET")
      writes.push(request.method());
  });

  await page.getByTestId("panel-done").click();
  await expect(page.getByTestId("editor-panel")).toHaveCount(0);
  expect((await readSelection(page)).selectionId).toBe("");
  await page.waitForTimeout(1000);
  expect(writes).toEqual([]);
  expect(await storedRevision(page, seededDesign.id)).toBe(
    seededDesign.revision,
  );
});
