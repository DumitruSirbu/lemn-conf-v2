// M21 W7, S7: the consumer's PDF in a real browser, against the e2e dev server and the test database
// (`playwright.w5-captures.config.ts`). Pictures and downloads for the eye and for the checks below, not a CI test.
//
// A consumer organization (organization 1) is reachable only through a mapped host, so, unlike W5's rewrites, this spec
// runs against the real thing: the server is started with `TRUSTED_HOST_SOURCE=host` (the W5 config sets it when
// `W7_MANIFEST` is set), a host row maps `platform.localhost` to organization 1, and the designs of the kitchens below
// are rows of that organization owned by one visitor cookie. A scratch script outside the repository plants those rows
// and writes the manifest this spec reads (`W7_MANIFEST` names it); the spec fails by name without it. The Postgres
// driver stays out of the repository, which is why the planting is not here. Lemnaria's own review is `localhost`, which
// the same server answers with the fallback organization.
//
// What it checks, per kitchen: the file is a PDF, its name, its picture count (one overview and one per wall), that every
// request made during the press is same-origin and names no design id, and that the console held no error and no policy
// violation. What it cannot show: production's Content-Security-Policy (the dev server relaxes it), a real phone's
// browser, or text extraction (the files are saved so the PDFs can be read by a PDF reader afterwards).
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  chromium,
  devices,
  expect,
  test as base,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
  type Request,
} from "@playwright/test";

import { ro } from "../support/romanian-content.e2e";
import {
  mintSeededDesign,
  openSeededDesign,
} from "../e2e/support/seeded-design";
import { deleteMintedDesigns } from "../e2e/support/minted-designs";

const MOBILE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
type ViewportName = "mobile" | "desktop";
const VIEWPORTS: Readonly<
  Record<ViewportName, { width: number; height: number }>
> = { mobile: MOBILE, desktop: DESKTOP };

/** The wall count of each planted kitchen: its PDF holds one overview and one picture per wall. */
const WALLS_OF = {
  straight: 1,
  l: 2,
  u: 3,
  narrowL: 2,
  narrowLPantry: 2,
} as const;
type KitchenName = keyof typeof WALLS_OF;

const CONSUMER_VISITOR_COOKIE = "__Host-lemnaria_visitor";
const WRITE_TOKEN_COOKIE_PREFIX = "lemnaria_write_token_";
const FILE_NAME = /^(bucatarie|kuhnya)-\d{4}-\d{2}-\d{2}\.pdf$/;
/** What the page's own scripts for the PDF are called in the dev server's output; the same matcher is asked of Lemnaria's own. */
const PDF_CHUNK = /jspdf|write-kitchen-pdf|build-kitchen-pdf/i;
/** The second of the three materials and of the three hardware tiers, as the settings sheet names them (not the defaults). */
const CHOSEN_MATERIAL = "MDF vopsit mat";
const CHOSEN_HARDWARE = "Hettich";
const FONT_PATH = "/fonts/NotoSans-Regular.ttf";

const READY_WAIT_MS = 90_000;
const BUILD_WAIT_MS = 90_000;
const SAVE_WAIT_MS = 20_000;
const MAX_PRESSES = 3;

const HYDRATION_WORDS =
  /hydrat|did not match|didn't match|text content does not match/i;
const POLICY_WORDS =
  /content security policy|refused to (load|connect|apply|execute)/i;

interface Manifest {
  readonly host: string;
  readonly visitor: string;
  readonly designs: Readonly<Record<string, { id: string; token: string }>>;
}

function manifestOfTheRun(): Manifest {
  const path = process.env.W7_MANIFEST?.trim();
  if (!path) {
    throw new Error(
      "W7_MANIFEST is not set: it names the manifest the planting script wrote (the host row and the designs of the consumer organization).",
    );
  }
  return JSON.parse(readFileSync(path, "utf8")) as Manifest;
}

function pictureDirectory(): string {
  const directory = process.env.W5_CAPTURE_DIR?.trim();
  if (!directory) throw new Error("W5_CAPTURE_DIR names where the pictures go");
  mkdirSync(join(directory, "pdf"), { recursive: true });
  return directory;
}

interface Observed {
  readonly problems: string[];
  readonly pictures: string[];
}

const test = base.extend<{ observed: Observed }>({
  observed: [
    // eslint-disable-next-line no-empty-pattern -- Playwright reads which fixtures a function needs from its first parameter's pattern; this one needs none
    async ({}, use) => {
      const observed: Observed = { problems: [], pictures: [] };
      await use(observed);
      expect(
        observed.problems,
        "console errors, policy violations, hydration warnings",
      ).toEqual([]);
      expect(
        observed.pictures.length,
        "the spec took at least one picture or file",
      ).toBeGreaterThan(0);
    },
    { auto: true },
  ],
});

/** Everything a page said or asked for that a capture may not excuse, and every request it made. */
class Watch {
  readonly requests: Request[] = [];

  constructor(page: Page, observed: Observed) {
    page.on("request", (request) => this.requests.push(request));
    page.on("console", (message) => {
      const text = message.text();
      if (
        message.type() === "error" ||
        HYDRATION_WORDS.test(text) ||
        POLICY_WORDS.test(text)
      ) {
        observed.problems.push(
          `console ${message.type()}: ${text.slice(0, 300)}`,
        );
      }
    });
    page.on("pageerror", (error) => {
      observed.problems.push(`page error: ${error.message.slice(0, 300)}`);
    });
  }

  /** The requests made since `mark`, without the data and blob ones that never leave the page. */
  since(mark: number): Request[] {
    return this.requests
      .slice(mark)
      .filter((request) => !/^(blob|data):/.test(request.url()));
  }
}

async function consumerContext(
  browser: Browser,
  viewport: ViewportName,
  designNames: readonly string[],
): Promise<BrowserContext> {
  const { host, visitor, designs } = manifestOfTheRun();
  const isMobile = viewport === "mobile";
  const context = await browser.newContext({
    ...(isMobile ? devices["Pixel 7"] : devices["Desktop Chrome"]),
    viewport: VIEWPORTS[viewport],
    deviceScaleFactor: 1,
    acceptDownloads: true,
  });
  await context.addCookies([
    {
      name: CONSUMER_VISITOR_COOKIE,
      value: visitor,
      domain: host,
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Lax",
    },
    ...designNames.map((name) => {
      const design = designs[name];
      if (design === undefined)
        throw new Error(`the manifest holds no kitchen named ${name}`);
      return {
        name: `${WRITE_TOKEN_COOKIE_PREFIX}${design.id}`,
        value: design.token,
        domain: host,
        path: `/api/designs/${design.id}`,
        secure: true,
        httpOnly: true,
        sameSite: "Lax" as const,
      };
    }),
  ]);
  return context;
}

/** The origin of the consumer's host on the capture server's port. */
function consumerOrigin(): string {
  return `http://${manifestOfTheRun().host}:${process.env.W5_CAPTURE_PORT ?? "4330"}`;
}

function designIdOf(name: string): string {
  const design = manifestOfTheRun().designs[name];
  if (design === undefined)
    throw new Error(`the manifest holds no kitchen named ${name}`);
  return design.id;
}

function reviewUrl(name: string, locale: "ro" | "ru"): string {
  return `${consumerOrigin()}/${locale}/d/${designIdOf(name)}/review`;
}

async function takePicture(
  page: Page,
  observed: Observed,
  name: string,
  of?: Locator,
): Promise<void> {
  const path = join(pictureDirectory(), `${name}.png`);
  if (of === undefined) await page.screenshot({ path });
  else await of.screenshot({ path });
  observed.pictures.push(path);
}

async function openReview(
  page: Page,
  name: string,
  locale: "ro" | "ru" = "ro",
): Promise<void> {
  await page.goto(reviewUrl(name, locale));
  await expect(page.getByTestId("review-document-action")).toBeVisible({
    timeout: READY_WAIT_MS,
  });
}

/** The button is on (the scene has settled or its wait has run out). */
async function waitForTheButtonToBeOn(page: Page): Promise<void> {
  await expect(page.getByTestId("review-download-pdf")).toHaveAttribute(
    "aria-disabled",
    "false",
    {
      timeout: READY_WAIT_MS,
    },
  );
}

/** How many pictures a file holds, from its own image dictionaries (they are plain text even in a compressed file). */
function imageCountOf(file: Buffer): number {
  return file.toString("latin1").match(/\/Subtype\s*\/Image\b/g)?.length ?? 0;
}

interface MadePdf {
  readonly path: string;
  readonly fileName: string;
  readonly images: number;
  readonly presses: number;
  readonly requestsOfTheLastPress: readonly string[];
}

/**
 * Presses the button and saves the file it offers. A slow phone, or this machine's software GL, can enable the button
 * before every picture was made; the second press the page offers beside the link is then used, which is what it is for.
 */
async function pressAndSave(
  page: Page,
  watch: Watch,
  tag: string,
  expectedImages: number,
): Promise<MadePdf> {
  let made: MadePdf | undefined;
  for (let press = 1; press <= MAX_PRESSES; press += 1) {
    const mark = watch.requests.length;
    const download = page.waitForEvent("download", { timeout: BUILD_WAIT_MS });
    await page.getByTestId("review-download-pdf").click();
    const offered = await download;
    const path = join(
      pictureDirectory(),
      "pdf",
      `${tag}${press > 1 ? `-press${String(press)}` : ""}.pdf`,
    );
    await offered.saveAs(path);
    made = {
      path,
      fileName: offered.suggestedFilename(),
      images: imageCountOf(readFileSync(path)),
      presses: press,
      requestsOfTheLastPress: watch
        .since(mark)
        .map((request) => `${request.method()} ${request.url()}`),
    };
    if (made.images >= expectedImages) break;
    await waitForTheButtonToBeOn(page);
  }
  if (made === undefined) throw new Error("no press was made");
  return made;
}

function expectAnHonestFile(made: MadePdf, page: Page, ownId: string): void {
  expect(readFileSync(made.path).subarray(0, 5).toString("latin1")).toBe(
    "%PDF-",
  );
  expect(made.fileName).toMatch(FILE_NAME);
  const origin = new URL(page.url()).origin;
  for (const line of made.requestsOfTheLastPress) {
    const [, url = ""] = line.split(" ");
    expect(new URL(url).origin, `${line} is same-origin`).toBe(origin);
    expect(url, `${line} names no design id`).not.toContain(ownId);
  }
}

function annotatePressesOf(made: MadePdf, expectedImages: number): void {
  test.info().annotations.push({
    type: "pdf",
    description: `${made.fileName}: ${String(made.images)} of ${String(expectedImages)} pictures after ${String(made.presses)} press(es)`,
  });
}

for (const viewport of ["mobile", "desktop"] as const) {
  test.describe(`${viewport}: the consumer's review`, () => {
    test("shows the summary with the button on, the work in progress, and the link to the file", async ({
      browser,
      observed,
    }) => {
      const context = await consumerContext(browser, viewport, ["l"]);
      const page = await context.newPage();
      const watch = new Watch(page, observed);
      let releaseTheFont: () => void = () => undefined;
      const fontIsHeld = new Promise<void>((resolve) => {
        releaseTheFont = resolve;
      });
      await page.route(`**${FONT_PATH}`, async (route) => {
        await fontIsHeld;
        await route.continue();
      });

      await openReview(page, "l");
      await takePicture(
        page,
        observed,
        `${viewport}-01-summary-while-the-scene-loads`,
      );
      await waitForTheButtonToBeOn(page);
      await takePicture(page, observed, `${viewport}-02-summary-button-on`);

      await page.getByTestId("review-download-pdf").click();
      await expect(page.getByTestId("review-download-pdf")).toHaveText(
        ro.review.document.preparing,
      );
      await takePicture(page, observed, `${viewport}-03-preparing`);
      const download = page.waitForEvent("download", {
        timeout: BUILD_WAIT_MS,
      });
      releaseTheFont();
      const offered = await download;
      await offered.saveAs(
        join(pictureDirectory(), "pdf", `${viewport}-states.pdf`),
      );
      await expect(page.getByTestId("review-open-pdf")).toBeVisible();
      await takePicture(page, observed, `${viewport}-04-ready-link`);
      expect(watch.requests.length).toBeGreaterThan(0);
      await context.close();
    });

    test("shows the button off, with its reasons, for a kitchen that overflows its walls", async ({
      browser,
      observed,
    }) => {
      const context = await consumerContext(browser, viewport, ["overflow"]);
      const page = await context.newPage();
      new Watch(page, observed);

      await openReview(page, "overflow");
      await expect(page.getByTestId("review-download-pdf")).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await takePicture(page, observed, `${viewport}-05-refused-with-reasons`);
      await context.close();
    });

    for (const kitchen of Object.keys(WALLS_OF) as KitchenName[]) {
      test(`downloads the PDF of the ${kitchen} kitchen`, async ({
        browser,
        observed,
      }) => {
        const context = await consumerContext(browser, viewport, [kitchen]);
        const page = await context.newPage();
        const watch = new Watch(page, observed);
        await openReview(page, kitchen);
        await waitForTheButtonToBeOn(page);
        await takePicture(page, observed, `${viewport}-${kitchen}-summary`);
        const expectedImages = 1 + WALLS_OF[kitchen];

        const made = await pressAndSave(
          page,
          watch,
          `${viewport}-${kitchen}`,
          expectedImages,
        );

        observed.pictures.push(made.path);
        annotatePressesOf(made, expectedImages);
        expectAnHonestFile(
          made,
          page,
          new URL(page.url()).pathname.split("/")[3] ?? "",
        );
        expect(made.images, "pictures in the file").toBe(expectedImages);
        expect(
          watch.requests.some((request) => PDF_CHUNK.test(request.url())),
          "the PDF's chunk was fetched on the press",
        ).toBe(true);
        await context.close();
      });
    }
  });
}

test("the Russian summary, once", async ({ browser, observed }) => {
  const context = await consumerContext(browser, "mobile", ["l"]);
  const page = await context.newPage();
  new Watch(page, observed);

  await openReview(page, "l", "ru");
  await waitForTheButtonToBeOn(page);
  await takePicture(page, observed, "mobile-06-russian-summary");
  await context.close();
});

test("a device without WebGL gets the summary and a PDF with the notice, and no pictures", async ({
  observed,
}) => {
  const browser = await chromium.launch({
    args: [
      "--disable-features=LocalNetworkAccessChecks",
      "--disable-3d-apis",
      "--disable-gpu",
    ],
  });
  const context = await consumerContext(browser, "mobile", ["l"]);
  const page = await context.newPage();
  const watch = new Watch(page, observed);

  await openReview(page, "l");
  await waitForTheButtonToBeOn(page);
  await takePicture(page, observed, "mobile-07-no-webgl-summary");
  const made = await pressAndSave(page, watch, "mobile-no-webgl", 0);

  observed.pictures.push(made.path);
  expect(made.images, "no pictures").toBe(0);
  expectAnHonestFile(
    made,
    page,
    new URL(page.url()).pathname.split("/")[3] ?? "",
  );
  await browser.close();
});

test("Lemnaria's own review has no PDF button and requests no PDF chunk", async ({
  page,
  observed,
}) => {
  const watch = new Watch(page, observed);
  const design = await mintSeededDesign(page);
  try {
    await openSeededDesign(page, design, { locale: "ro" });
    const mark = watch.requests.length;

    await page.goto(`/ro/d/${design.id}/review`);
    await expect(page.getByTestId("review-cta")).toBeVisible({
      timeout: READY_WAIT_MS,
    });

    await expect(page.getByTestId("review-download-pdf")).toHaveCount(0);
    expect(
      watch
        .since(mark)
        .filter((request) => PDF_CHUNK.test(request.url()))
        .map((request) => request.url()),
    ).toEqual([]);
    await takePicture(page, observed, "mobile-08-manufacturer-review");
  } finally {
    await deleteMintedDesigns([design.id]);
  }
});

test("a chosen material and hardware are saved and survive a reload, and the review names them", async ({
  browser,
  observed,
}) => {
  const context = await consumerContext(browser, "mobile", ["editable"]);
  const page = await context.newPage();
  new Watch(page, observed);
  const editorUrl = `${consumerOrigin()}/ro/d/${designIdOf("editable")}`;

  await page.goto(editorUrl);
  await expect(page.getByTestId("global-settings-trigger")).toBeEnabled({
    timeout: READY_WAIT_MS,
  });
  await page.getByTestId("global-settings-trigger").tap();
  const surface = page.getByTestId("global-settings-surface");
  await expect(surface).toBeVisible();
  const groups = page.getByTestId("global-settings-group");
  await expect(groups.nth(0).getByTestId("global-settings-option")).toHaveCount(
    3,
  );
  await expect(groups.nth(1).getByTestId("global-settings-option")).toHaveCount(
    3,
  );
  await expect(page.getByTestId("global-settings-figure")).toHaveCount(0);
  await expect(page.getByTestId("global-settings-delta")).toHaveCount(0);
  expect(await surface.innerText(), "no amount in the sheet").not.toMatch(
    /\d\s*(lei|ron|eur|€)/i,
  );

  const saves: number[] = [];
  page.on("response", (response) => {
    if (
      response.request().method() === "PUT" &&
      new URL(response.url()).pathname ===
        `/api/designs/${designIdOf("editable")}`
    ) {
      saves.push(response.status());
    }
  });
  await groups.nth(0).getByTestId("global-settings-option").nth(1).tap();
  await groups.nth(1).getByTestId("global-settings-option").nth(1).tap();
  await takePicture(page, observed, "mobile-09-settings-sheet-after-choosing");
  await page.getByTestId("global-settings-apply").tap();
  if ((await page.getByTestId("global-settings-confirm").count()) > 0) {
    await page.getByTestId("global-settings-confirm").tap();
  }
  await expect(surface).toHaveCount(0);
  await expect
    .poll(() => saves.length, { timeout: SAVE_WAIT_MS })
    .toBeGreaterThan(0);
  await expect(page.getByTestId("selection-debug")).toHaveAttribute(
    "data-save-status",
    "idle",
    {
      timeout: SAVE_WAIT_MS,
    },
  );
  expect(
    saves.every((status) => status === 200),
    `every save answered 200 (${saves.join(", ")})`,
  ).toBe(true);

  await page.goto(`${editorUrl}/review`);
  await expect(page.getByTestId("review-settings")).toContainText(
    CHOSEN_MATERIAL,
    { timeout: READY_WAIT_MS },
  );
  await expect(page.getByTestId("review-settings")).toContainText(
    CHOSEN_HARDWARE,
  );
  await page.reload();
  await expect(page.getByTestId("review-settings")).toContainText(
    CHOSEN_MATERIAL,
  );
  await expect(page.getByTestId("review-settings")).toContainText(
    CHOSEN_HARDWARE,
  );
  await takePicture(
    page,
    observed,
    "mobile-10-review-after-reload-names-the-choices",
  );
  const watch = new Watch(page, observed);
  await waitForTheButtonToBeOn(page);
  const made = await pressAndSave(
    page,
    watch,
    "mobile-c18-chosen",
    1 + WALLS_OF.l,
  );
  observed.pictures.push(made.path);
  expect(made.images, "pictures in the file of the chosen kitchen").toBe(
    1 + WALLS_OF.l,
  );
  await context.close();
});
