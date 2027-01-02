import { test } from "@playwright/test";

import {
  isVisited,
  PAGE_CENSUS,
  type PageAudience,
  type VisitedPage,
} from "../app/page-census-table";
import { FIRST_PASSWORD } from "../e2e-signup/support/confirmation-page";
import { expect, expectCleanContext } from "../e2e-signup/support/fixtures";
import { ownerQuery } from "../e2e-signup/support/owner-database";
import { slugOfTheRun } from "../e2e-signup/support/run-environment";
import {
  bookOfOrganization,
  ruleIdsOfTheKitchen,
} from "../e2e-signup-journey/support/book-prices";
import {
  openJourneyContext,
  PHONE,
  DESKTOP,
} from "../e2e-signup-journey/support/journey-contexts";
import {
  publishPendingPrice,
  raiseOneOfThePrices,
} from "../e2e-signup-journey/support/staff-price";
import { signInOnLoginPage } from "../e2e-signup-journey/support/staff-steps";
import {
  makeKitchen,
  type VisitorKitchen,
} from "../e2e-signup-journey/support/visitor-steps";
import { originOfShop } from "../e2e-signup-journey/servers";
import {
  keyOfVisit,
  onWatchedPage,
  pathOfRow,
  VARIANTS,
  visitRow,
  type CensusRun,
  type RowVisit,
  type StorageState,
  type Variant,
} from "./support/census-visit";
import {
  forgetServerErrors,
  openServerErrors,
  PLANTED_BROWSER_ERROR,
  PLANTED_SERVER_ERROR,
  watchFaults,
  withoutThePlantedLine,
} from "./support/faults";
import {
  expectPanelSteps,
  expectTheSharedLinkToOfferThePreset,
  registerAClient,
  saveAPresetFromThePanel,
  sendTheKitchen,
  sentKitchenTokenMailedTo,
  signUpInBothLanguages,
} from "./support/first-run-steps";

// M20 W3 slice S5, the plan's section 5: every row of the page census in two languages at two widths, in the order that
// keeps each row's precondition true, and the panel's life from three steps to none. A row's visit is judged softly, so
// one run lists every wrong page; a step of the lifecycle is judged hard, since the next one stands on it.

const AUDIT_PAGE = "[locale]/staff/audit/page.tsx";
const KITCHENS_PAGE = "[locale]/staff/kitchens/page.tsx";
const ROOM_PAGE = "[locale]/configurator/room/page.tsx";
const DONE_PAGE = "[locale]/d/[id]/done/page.tsx";
const SHARE_PAGE = "[locale]/s/[token]/page.tsx";
/** A kitchen id of the right shape that no kitchen holds. */
const UNKNOWN_KITCHEN_ID = "firstRunNoSuchKitchen";
const RAISE_LEI = 100;
const TEMPLATE_SEQUENCE = 1;

/** Every staff action the pass itself takes: its reads of the log, the lists, the price books and a kitchen, one price
 *  change and one publication. The preset save writes none. */
const ACTIONS_OF_THE_PASS = [
  "audit-viewed",
  "kitchens-listed",
  "kitchen-opened",
  "kitchen-seen",
  "kitchen-viewed-3d",
  "price-catalogue-viewed",
  "price-draft-changed",
  "price-published",
];

/** The rows that take an id of the template, each with the list that shows it. */
const TEMPLATE_PARAMETERS = [
  {
    page: "[locale]/staff/catalog/cabinets/[ruleId]/page.tsx",
    list: "catalog/cabinets",
    row: "[data-rule-id]",
    attribute: "data-rule-id",
    name: "ruleId",
  },
  {
    page: "[locale]/staff/catalog/materials/[tierId]/page.tsx",
    list: "catalog/materials",
    row: '[data-testid="material-row"]',
    attribute: "data-tier-id",
    name: "tierId",
  },
  {
    page: "[locale]/staff/catalog/hardware/[tierId]/page.tsx",
    list: "catalog/hardware",
    row: '[data-testid="hardware-row"]',
    attribute: "data-tier-id",
    name: "tierId",
  },
  {
    page: "[locale]/staff/catalog/accessories/[accessoryId]/page.tsx",
    list: "catalog/accessories",
    row: '[data-testid="accessory-row"]',
    attribute: "data-accessory-id",
    name: "accessoryId",
  },
  {
    page: "[locale]/staff/catalog/publish/[versionId]/page.tsx",
    list: "catalog/publish/history",
    row: '[data-testid="version-row"]',
    attribute: "data-version-id",
    name: "versionId",
  },
];

interface Shop {
  readonly origin: string;
  readonly slug: string;
  readonly email: string;
  readonly organizationId: number;
  readonly staff: StorageState;
}

test("the collectors catch a planted console.error", async ({ browser }) => {
  const context = await browser.newContext();
  const faults = watchFaults(context, {
    documentAnswering404: "about:blank",
  });
  const page = await context.newPage();
  await page.evaluate((line) => {
    console.error(line);
  }, PLANTED_BROWSER_ERROR);

  await expect
    .poll(() => faults)
    .toEqual([`console: ${PLANTED_BROWSER_ERROR}`]);
  expect(openServerErrors().takeNew()).toContain(PLANTED_SERVER_ERROR);
  await context.close();
});

test("every page of a new organization, and the panel's first run", async ({
  browser,
}) => {
  const run: CensusRun = {
    browser,
    serverErrors: openServerErrors(),
    visited: new Set(),
  };
  try {
    const shop = await test.step("sign up and sign in", () =>
      provisionTheShop(run));
    expectNoServerErrors(run, "sign up and sign in");
    await test.step("the audit log, then every staff page", () =>
      visitTheNewStaffPages(run, shop));
    const visitor = await test.step("a visitor's pages at version 1", () =>
      visitTheVisitorPages(run, shop));
    await test.step("a preset, the shared link, a sent kitchen", () =>
      takeTheFirstRun(run, shop, visitor));
    await test.step("one publication, and the panel is gone", () =>
      publishOnce(run, shop, visitor.kitchen));
    await test.step("the account pages and the pages that are 404", () =>
      visitTheRemainingPages(run, shop));
    await test.step("an unknown kitchen, outside the console rule", () =>
      expectTheUnknownKitchen(run, shop));
    await test.step("the audit rows of the run", () =>
      expectOnlyTheActionsOfThePass(shop.organizationId));
    expectNoServerErrors(run, "after the last page");
    expectEveryRowVisited(run);
  } finally {
    forgetServerErrors();
  }
});

async function provisionTheShop(run: CensusRun): Promise<Shop> {
  const slug = slugOfTheRun("first");
  const asked = {
    slug,
    companyName: "Mobila Primul Pas SRL",
    email: `${slug}@example.test`,
  };
  const signUp = await openJourneyContext(run.browser, PHONE);
  const organizationId = await signUpInBothLanguages(
    await signUp.context.newPage(),
    asked,
  );
  expectCleanContext(signUp.watched);
  await signUp.context.close();
  expect(organizationId, "an organization of its own").toBeGreaterThan(2);
  const origin = originOfShop(slug);
  const signIn = await openJourneyContext(run.browser, DESKTOP);
  await signInOnLoginPage(await signIn.context.newPage(), {
    loginUrl: `${origin}/ro/account/login`,
    email: asked.email,
    password: FIRST_PASSWORD,
  });
  const staff = await signIn.context.storageState();
  await signIn.context.close();
  return { origin, slug, email: asked.email, organizationId, staff };
}

async function visitTheNewStaffPages(
  run: CensusRun,
  shop: Shop,
): Promise<void> {
  const audit = rowOf(AUDIT_PAGE);
  for (const [index, variant] of VARIANTS.entries()) {
    await visitRow(run, {
      ...staffVisit(shop, audit, variant),
      view: index === 0 ? audit : audit.laterVisits,
    });
  }
  const parameters = await readTemplateParameters(run, shop);
  for (const row of rowsOf("staff-new-administrator")) {
    if (row.page === AUDIT_PAGE) continue;
    for (const variant of VARIANTS) {
      await visitRow(run, {
        ...staffVisit(shop, row, variant, parameters.get(row.page)),
        ...(row.page === KITCHENS_PAGE
          ? {
              alsoExpect: (page) =>
                expectPanelSteps(page, ["prices", "preset", "share"]),
            }
          : {}),
      });
    }
  }
}

function staffVisit(
  shop: Shop,
  row: VisitedPage,
  variant: Variant,
  parameters?: Readonly<Record<string, string>>,
): RowVisit {
  return {
    row,
    variant,
    url: `${shop.origin}${pathOfRow(row, variant.locale, parameters)}`,
    storageState: shop.staff,
  };
}

async function readTemplateParameters(
  run: CensusRun,
  shop: Shop,
): Promise<Map<string, Record<string, string>>> {
  return onWatchedPage(
    run,
    { label: "template ids", viewport: "desktop", storageState: shop.staff },
    async (page) => {
      const parameters = new Map<string, Record<string, string>>();
      for (const each of TEMPLATE_PARAMETERS) {
        await page.goto(`${shop.origin}/ro/staff/${each.list}`);
        const value = await page
          .locator(each.row)
          .first()
          .getAttribute(each.attribute);
        parameters.set(each.page, { [each.name]: value ?? "" });
      }
      return parameters;
    },
  );
}

interface Visitor {
  readonly kitchen: VisitorKitchen;
  readonly state: StorageState;
}

async function visitTheVisitorPages(
  run: CensusRun,
  shop: Shop,
): Promise<Visitor> {
  const visitor = await onWatchedPage(
    run,
    { label: "the visitor's kitchen", viewport: "phone" },
    async (page, context) => {
      const kitchen = await makeKitchen(page, shop.origin, () => undefined);
      return { kitchen, state: await context.storageState() };
    },
  );
  for (const row of rowsOf("visitor")) {
    if (row.page === DONE_PAGE || row.page === SHARE_PAGE) continue;
    for (const variant of VARIANTS) {
      await visitRow(run, {
        row,
        variant,
        url: `${shop.origin}${pathOfRow(row, variant.locale, { id: visitor.kitchen.id })}`,
        // Step 1 as it opens: a browser with a kitchen of its own would be taken back to it.
        storageState: row.page === ROOM_PAGE ? undefined : visitor.state,
      });
    }
  }
  return visitor;
}

async function takeTheFirstRun(
  run: CensusRun,
  shop: Shop,
  visitor: Visitor,
): Promise<void> {
  const roomQuery = rowOf(ROOM_PAGE).afterSteps?.query ?? "";
  const asStaff = {
    viewport: "desktop" as const,
    storageState: shop.staff,
  };
  const presetId = await onWatchedPage(
    run,
    { label: "save a preset", ...asStaff },
    (page) => saveAPresetFromThePanel(page, shop.origin, roomQuery),
  );
  const shownLink = await onWatchedPage(
    run,
    { label: "the preset step is gone", ...asStaff },
    async (page) => {
      await page.goto(`${shop.origin}/ro/staff/kitchens`);
      await expectPanelSteps(page, ["prices", "share"]);
      return page.getByTestId("getting-started-share-link").textContent();
    },
  );
  await onWatchedPage(
    run,
    { label: "the shared link", viewport: "phone" },
    (page) =>
      expectTheSharedLinkToOfferThePreset(page, shownLink ?? "", {
        shop: shop.origin,
        roomQuery,
        presetId,
      }),
  );
  await onWatchedPage(
    run,
    { label: "send", viewport: "phone", storageState: visitor.state },
    (page) => sendTheKitchen(page, shop.origin, visitor.kitchen.id),
  );
  await visitTheSentKitchen(run, shop, visitor);
  await onWatchedPage(
    run,
    { label: "the share step is gone", ...asStaff },
    async (page) => {
      await page.goto(`${shop.origin}/ro/staff/kitchens`);
      await expectPanelSteps(page, ["prices"]);
    },
  );
}

/** The pages that need a sent kitchen: the visitor's confirmation, the staff's two pages and the view-only link. */
async function visitTheSentKitchen(
  run: CensusRun,
  shop: Shop,
  visitor: Visitor,
): Promise<void> {
  const done = rowOf(DONE_PAGE);
  for (const variant of VARIANTS) {
    await visitRow(run, {
      row: done,
      variant,
      url: `${shop.origin}${pathOfRow(done, variant.locale, { id: visitor.kitchen.id })}`,
      storageState: visitor.state,
    });
  }
  const sentId = await onWatchedPage(
    run,
    { label: "the sent row", viewport: "desktop", storageState: shop.staff },
    async (page) => {
      await page.goto(`${shop.origin}/ro/staff/kitchens`);
      return page.locator("a[data-row-id]").first().getAttribute("data-row-id");
    },
  );
  for (const row of rowsOf("staff-after-sent-kitchen")) {
    for (const variant of VARIANTS) {
      await visitRow(run, staffVisit(shop, row, variant, { id: sentId ?? "" }));
    }
  }
  await visitTheViewOnlyLink(run, shop);
}

async function visitTheViewOnlyLink(run: CensusRun, shop: Shop): Promise<void> {
  const row = rowOf(SHARE_PAGE);
  const token = await sentKitchenTokenMailedTo(shop.email);
  if (token === undefined) {
    reportUntested(run, row, "no notice to the shop carried a view-only link");
    return;
  }
  for (const variant of VARIANTS) {
    await visitRow(run, {
      row,
      variant,
      url: `${shop.origin}${pathOfRow(row, variant.locale, { token })}`,
      secrets: [token],
    });
  }
}

function reportUntested(
  run: CensusRun,
  row: VisitedPage,
  reason: string,
): void {
  if (row.onlyIf === undefined) {
    throw new Error(`first run: ${row.page} may not be left untested`);
  }
  for (const variant of VARIANTS) {
    run.visited.add(keyOfVisit(row.page, variant));
  }
  console.log(`first run: UNTESTED ${row.page}: ${reason}`);
  test.info().annotations.push({
    type: "untested",
    description: `${row.page}: ${reason}`,
  });
}

async function publishOnce(
  run: CensusRun,
  shop: Shop,
  kitchen: VisitorKitchen,
): Promise<void> {
  const template = await bookOfOrganization(
    shop.organizationId,
    TEMPLATE_SEQUENCE,
  );
  await onWatchedPage(
    run,
    { label: "publish", viewport: "desktop", storageState: shop.staff },
    async (page) => {
      await raiseOneOfThePrices(
        page,
        shop.origin,
        ruleIdsOfTheKitchen(template.root, kitchen.design),
        RAISE_LEI,
      );
      await publishPendingPrice(page, shop.origin, "Prima publicare");
      await page.goto(`${shop.origin}/ro/staff/kitchens`);
      await expectPanelSteps(page, []);
      await expect(page.getByTestId("getting-started-panel")).toHaveCount(0);
    },
  );
}

async function visitTheRemainingPages(
  run: CensusRun,
  shop: Shop,
): Promise<void> {
  const client = await onWatchedPage(
    run,
    { label: "register a client", viewport: "phone" },
    (page, context) =>
      registerAClient(page, context, {
        shop: shop.origin,
        email: `client-${shop.email}`,
      }),
  );
  const audiences: readonly [PageAudience, StorageState | undefined][] = [
    ["account-anonymous", undefined],
    ["client", client],
    ["not-found-by-design", undefined],
  ];
  for (const [audience, storageState] of audiences) {
    for (const row of rowsOf(audience)) {
      for (const variant of VARIANTS) {
        await visitRow(run, {
          row,
          variant,
          url: `${shop.origin}${pathOfRow(row, variant.locale)}`,
          storageState,
        });
      }
    }
  }
}

/** The browser logs the failed 404 load of an unknown kitchen, so this page is read with no watch on its console. */
async function expectTheUnknownKitchen(
  run: CensusRun,
  shop: Shop,
): Promise<void> {
  const { context } = await openJourneyContext(run.browser, {
    ...DESKTOP,
    storageState: shop.staff,
  });
  const page = await context.newPage();
  await page.goto(`${shop.origin}/ro/staff/kitchens/${UNKNOWN_KITCHEN_ID}`);
  await expect.soft(page.getByTestId("staff-kitchen-not-found")).toBeVisible();
  await context.close();
}

async function expectOnlyTheActionsOfThePass(
  organizationId: number,
): Promise<void> {
  const rows = await ownerQuery(
    "select distinct action from staff_audit_events where organization_id = $1::bigint",
    [organizationId],
  );
  expect
    .soft(
      rows
        .map((row) => String(row.action))
        .filter((action) => !ACTIONS_OF_THE_PASS.includes(action)),
      "audit actions the pass did not take",
    )
    .toEqual([]);
}

/** For what the server writes while no watched page is open. */
function expectNoServerErrors(run: CensusRun, label: string): void {
  expect
    .soft(withoutThePlantedLine(run.serverErrors.takeNew()), `${label}: server`)
    .toEqual([]);
}

function expectEveryRowVisited(run: CensusRun): void {
  const missing = PAGE_CENSUS.filter(isVisited)
    .flatMap((row) => VARIANTS.map((variant) => keyOfVisit(row.page, variant)))
    .filter((key) => !run.visited.has(key));
  expect(missing, "census rows no step visited").toEqual([]);
}

function rowsOf(audience: PageAudience): VisitedPage[] {
  return PAGE_CENSUS.filter(isVisited).filter(
    (row) => row.audience === audience,
  );
}

function rowOf(page: string): VisitedPage {
  const row = PAGE_CENSUS.filter(isVisited).find((each) => each.page === page);
  if (row === undefined) throw new Error(`first run: no row for ${page}`);
  return row;
}
