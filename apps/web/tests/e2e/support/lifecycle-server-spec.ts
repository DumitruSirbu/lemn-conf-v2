import {
  countStaffFixturesForTests,
  removeStaffFixturesForTests,
} from "@lemnaria/persistence";
import {
  HARDWARE_RATE_FIELDS,
  type ItemRef,
} from "@lemnaria/configurator-domain";
import {
  expect,
  type BrowserContext,
  type Page,
  type Response,
} from "@playwright/test";

import {
  BLUM,
  CI_ONLY_REASON,
  chipsOf,
  itemDialogOf,
  menuButtonOf,
  menuEntryOf,
  openHardwareList,
  rowOf,
  SERVER_IS_PRODUCTION_BUILD,
} from "./hardware-page";
import {
  chipsOf as materialChipsOf,
  editPageOf,
  MDF,
  openMaterial,
  openMaterialList,
  rowOf as materialRowOf,
  VENEER,
} from "./material-page";
import {
  discardDraft,
  OK,
  priceRateLimitKeysOf,
  STATE_ROUTE,
  test,
} from "./price-dashboard-session";
import {
  startProductionPolicyServer,
  type ProductionPolicyServer,
} from "./production-policy-server";
import { plainText, wordsOf } from "./publish-page";
import { shootForReview } from "./staff-pages";
import {
  NOTHING_LEFT,
  plantSignedInAdministrator,
  romanian,
  signIn,
  type SignedInAdministrator,
} from "./staff-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../support/lemnaria-organization";

// The lifecycle of an item against the server, in a browser: the page's switch goes to the availability route and what it
// wrote is there after a reload, and a view counts the items it shows in one request to the usage route. Run on a
// production build only, where the screens ask the server; `next dev` hands them an in-memory client instead, which the
// specs of each screen drive. The world is the e2e server's fake price book, in which no saved kitchen uses anything, so
// every count is 0: a count above 0 is held by the DOM tests over planted designs.
//
// Each viewport has a server of its own. The availability is one object for the whole server, like the draft, and it is
// what a customer is offered: on the suite's own server, on 2026-12-23, the materials switched off here were missing from
// the settings sheet a customer spec had just opened in another worker. Items are put back on after each test, so every
// test starts from the same state.

const AVAILABILITY_ROUTE = "/api/staff/prices/availability";
const USAGE_ROUTE = "/api/staff/prices/usage";
const CREATE_CLASS_ROUTE = "/api/staff/prices/draft/hardware-class";
const SERVER_START_TIMEOUT_MS = 300_000;
const NO_SAVED_KITCHENS = 0;

const BLUM_ITEM: ItemRef = { kind: "hardware", tierId: BLUM };
const MDF_ITEM: ItemRef = { kind: "material", tierId: MDF };
const VENEER_ITEM: ItemRef = { kind: "material", tierId: VENEER };

interface Viewport {
  readonly width: number;
  readonly height: number;
  /** Names a screenshot: `r4a5-<label>-…`. */
  readonly label: string;
  /** The port of this viewport's own server (`production-policy-server.ts` lists them). */
  readonly serverPort: number;
}

export function describeLifecycleAgainstTheServer(viewport: Viewport): void {
  let server: ProductionPolicyServer | undefined;
  let signedIn: SignedInAdministrator;
  let rateLimitKeys: readonly string[] = [];

  test.use({ baseURL: `http://localhost:${String(viewport.serverPort)}` });
  test.skip(!SERVER_IS_PRODUCTION_BUILD, CI_ONLY_REASON);

  test.beforeAll(async () => {
    test.setTimeout(SERVER_START_TIMEOUT_MS);
    server = await startProductionPolicyServer(viewport.serverPort);
    signedIn = await plantSignedInAdministrator();
    rateLimitKeys = priceRateLimitKeysOf(signedIn, server.secret);
  });

  test.afterAll(async () => {
    await server?.stop();
    const scope = {
      rateLimitKeys,
      organizationId: LEMNARIA_ORGANIZATION_ID,
    };
    const removed = await removeStaffFixturesForTests(signedIn.marker, scope);
    const left = await countStaffFixturesForTests(signedIn.marker, scope);
    expect(
      removed.rateLimitCounters,
      "the price routes' counters were found under the keys computed here, so they are the server's",
    ).toBeGreaterThan(0);
    expect(left, "rows left behind").toEqual(NOTHING_LEFT);
  });

  test.beforeEach(async ({ context, page }) => {
    expect(page.viewportSize(), "the viewport this project asked for").toEqual({
      width: viewport.width,
      height: viewport.height,
    });
    await signIn(context, signedIn.administrator);
  });

  test.afterEach(async ({ context }) => {
    for (const item of [BLUM_ITEM, MDF_ITEM, VENEER_ITEM]) {
      await switchThrough(context, item, true);
    }
    await discardDraft(context);
  });

  test(`${viewport.label}: a class switched off on the server is switched back on through the server, and stays on after a reload`, async ({
    page,
    context,
  }) => {
    const words = wordsOf("ro");
    await switchThrough(context, BLUM_ITEM, false);
    await openHardwareList(page);
    const row = rowOf(page, BLUM);
    const inactive = chipsOf(row).filter({
      hasText: romanian("priceDashboard.chips.inactive"),
    });
    await expect(
      inactive,
      "the server's switch-off is on the page",
    ).toHaveCount(1);

    await menuButtonOf(row).click();
    const entry = menuEntryOf(row, words, "switch-on");
    await expect(entry).not.toHaveAttribute("aria-disabled", "true");
    await entry.click();
    const dialog = itemDialogOf(page);
    expect(plainText(await dialog.innerText())).toContain(
      romanian("priceDashboard.lifecycle.activateBody"),
    );
    await shootForReview(page, `r4a5-${viewport.label}-d4f-switch-on-dialog`);

    const answered = page.waitForResponse(isAvailabilityWrite);
    await dialog
      .getByRole("button", {
        name: romanian("priceDashboard.lifecycle.activateConfirm"),
        exact: true,
      })
      .click();

    const response = await answered;
    expect(response.status(), "the server wrote the switch").toBe(OK);
    expect(response.request().postDataJSON()).toMatchObject({
      item: BLUM_ITEM,
      active: true,
    });
    await expect(dialog).toHaveCount(0);
    await expect(inactive, "the chip goes at once").toHaveCount(0);
    await shootForReview(page, `r4a5-${viewport.label}-d4f-blum-on`);

    await page.reload();
    await expect(
      chipsOf(rowOf(page, BLUM)).filter({
        hasText: romanian("priceDashboard.chips.inactive"),
      }),
      "the switch is on the server, so the reload keeps it",
    ).toHaveCount(0);
    expect(await disabledItemsOf(context)).toEqual([]);
  });

  test(`${viewport.label}: a class the draft created can be deleted, which takes the creation back out of the draft, and a published class is offered for deletion too, counted first and asked, with nothing written`, async ({
    page,
    context,
  }) => {
    const words = wordsOf("ro");
    const created = await createClassThroughTheRoute(context);
    await openHardwareList(page);

    const published = rowOf(page, BLUM);
    await menuButtonOf(published).click();
    const publishedDeletion = menuEntryOf(published, words, "delete");
    await expect(
      publishedDeletion,
      "a published class is offered for deletion",
    ).not.toHaveAttribute("aria-disabled", "true");
    await publishedDeletion.click();
    const asking = itemDialogOf(page);
    expect(
      plainText(await asking.innerText()),
      "no saved kitchen uses Blum in this world, so the deletion asks",
    ).toContain(romanian("priceDashboard.lifecycle.deleteBody"));
    await asking
      .getByRole("button", {
        name: romanian("priceDashboard.common.cancel"),
        exact: true,
      })
      .click();
    await expect(asking).toHaveCount(0);

    const row = rowOf(page, created.tierId);
    await menuButtonOf(row).click();
    const entry = menuEntryOf(row, words, "delete");
    await expect(
      entry,
      "a class the draft created is offered for deletion",
    ).not.toHaveAttribute("aria-disabled", "true");
    await entry.click();
    const dialog = itemDialogOf(page);
    expect(plainText(await dialog.innerText())).toContain(
      romanian("priceDashboard.lifecycle.deleteCreatedBody"),
    );
    await dialog
      .getByRole("button", {
        name: romanian("priceDashboard.common.delete"),
        exact: true,
      })
      .click();

    await expect(dialog).toHaveCount(0);
    await expect(row, "the class is gone from the list").toHaveCount(0);
    const state = await context.request.get(STATE_ROUTE);
    expect(
      ((await state.json()) as { draft: { changes: unknown[] } }).draft.changes,
      "the draft holds nothing of it",
    ).toEqual([]);
  });

  test(`${viewport.label}: the materials switched off are counted in one request, and the page says the server's figure`, async ({
    page,
    context,
  }) => {
    await switchThrough(context, MDF_ITEM, false);
    await switchThrough(context, VENEER_ITEM, false);
    const counts = usageRequestsOf(page);

    await openMaterialList(page);

    for (const tierId of [MDF, VENEER]) {
      await expect(
        materialChipsOf(materialRowOf(page, tierId)).filter({
          hasText: new RegExp(`^${romanian("priceDashboard.chips.inactive")}$`),
        }),
        `${tierId}: no saved kitchen uses it, so the chip says only that it is off`,
      ).toHaveCount(1);
    }
    expect(
      counts.map((items) => items.map(tierIdOf).sort()),
      "one request for the view, naming both materials",
    ).toEqual([[MDF, VENEER].sort()]);
    await shootForReview(page, `r4a5-${viewport.label}-d5e-counted-list`);

    counts.length = 0;
    await openMaterial(page, MDF);
    await expect(editPageOf(page).getByTestId("material-banner")).toBeVisible();
    await expect(
      editPageOf(page)
        .locator("dl > div")
        .filter({
          hasText: romanian("priceDashboard.materials.usedInKitchens"),
        }),
      "the page's fact line says the server's figure",
    ).toHaveText(
      new RegExp(
        `${romanian("priceDashboard.materials.usedInKitchens")}\\s*${String(NO_SAVED_KITCHENS)}$`,
      ),
    );
    expect(
      counts.map((items) => items.map(tierIdOf).sort()),
      "one request for the page, naming the material it is about and the other that is off",
    ).toEqual([[MDF, VENEER].sort()]);
    await shootForReview(page, `r4a5-${viewport.label}-d5f-counted-page`);
  });
}

/** Creates a hardware class in the draft through the creation route; its row is the one the page shows for it. */
async function createClassThroughTheRoute(
  context: BrowserContext,
): Promise<{ tierId: string }> {
  const state = await context.request.get(STATE_ROUTE);
  const { draft } = (await state.json()) as {
    draft: { draftRevision: string };
  };
  const rates = Object.fromEntries(
    HARDWARE_RATE_FIELDS.map((field) => [field, 2_000]),
  );
  const created = await context.request.post(CREATE_CLASS_ROUTE, {
    data: {
      expectedDraftRevision: draft.draftRevision,
      value: { name: "Clasa de proba", description: "Pentru proba" },
      rates,
    },
  });
  expect(created.status(), "the class is created in the draft").toBe(OK);
  const { created: ref } = (await created.json()) as {
    created: { tierId: string };
  };
  return { tierId: ref.tierId };
}

function isAvailabilityWrite(response: Response): boolean {
  return (
    new URL(response.url()).pathname === AVAILABILITY_ROUTE &&
    response.request().method() === "POST"
  );
}

/** The items of each count the page asks for, in order. */
function usageRequestsOf(page: Page): ItemRef[][] {
  const asked: ItemRef[][] = [];
  page.on("request", (request) => {
    if (
      new URL(request.url()).pathname === USAGE_ROUTE &&
      request.method() === "POST"
    ) {
      asked.push((request.postDataJSON() as { items: ItemRef[] }).items);
    }
  });
  return asked;
}

function tierIdOf(item: ItemRef): string {
  return item.kind === "material" || item.kind === "hardware"
    ? item.tierId
    : "";
}

async function availabilityOf(
  context: BrowserContext,
): Promise<{ revision: string; disabled: ItemRef[] }> {
  const state = await context.request.get(STATE_ROUTE);
  expect(
    state.status(),
    "the dashboard's state, read for the availability",
  ).toBe(OK);
  const body = (await state.json()) as {
    active: { availability: { revision: string; disabled: ItemRef[] } };
  };
  return body.active.availability;
}

async function disabledItemsOf(context: BrowserContext): Promise<ItemRef[]> {
  return (await availabilityOf(context)).disabled;
}

/** Writes a switch through the route the screens use, unless the item is already as asked. */
async function switchThrough(
  context: BrowserContext,
  item: ItemRef,
  active: boolean,
): Promise<void> {
  const { revision, disabled } = await availabilityOf(context);
  const isOff = disabled.some(
    (held) => JSON.stringify(held) === JSON.stringify(item),
  );
  if (isOff === !active) return;
  const written = await context.request.post(AVAILABILITY_ROUTE, {
    data: { expectedRevision: revision, item, active },
  });
  expect(written.status(), "the switch is written through the route").toBe(OK);
}
