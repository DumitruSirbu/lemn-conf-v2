// The overrides-on run (M14 C1; plan section 12, M-1, M-2, M-8; security read S8): a server that **reads published
// translations** from the shared **test** database, and a second whose store is unreachable.
//
// Two journeys, each in its own serial block so that one failing does not hide the other:
//  - **the panel's own**: an administrator edits a Romanian and a Russian text in the panel and publishes; the next customer
//    request in each language shows its text with no deploy, cache call or file write; restoring version 1 and publishing
//    puts the files back (M-1, M-8);
//  - **the loader's own**: versions appended straight to the database by the test helper (the manual smoke check of W3) are
//    live on the next request in both languages, the unreachable server serves the file text with the same status, and an
//    appended empty version puts the files back (M-2, A3-1, A3-2).
//
// Run with `pnpm test:e2e:translations-overrides` (its own config starts both servers). It is not part of `pnpm test:e2e`:
// that config serves the files only, so no published text can move a key-based assertion.
//
// **Nothing is ever deleted.** Versions are append-only and the application role has no DELETE. The spec ends by emptying
// the draft through the store's own `writeDraft` and appending an **empty** version, so the files are what every later
// reader renders; version 1 is untouched. The administrator's account, sessions and counters are removed as every staff
// spec's are, after that. The draft is one row for the whole database, so run this alone on the test database.
import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  appendVersionForLemnaria,
  fieldOf,
  leaveTheFilesLive,
  numberedWords,
  panelWord,
  plantTranslationsWorld,
  publishButton,
  removeTranslationsWorld,
  searchFor,
  startFromAnEmptyDraft,
  TRANSLATIONS_PAGE_PATH,
  typeAndSave,
  wordsOf,
  type TranslationsWorld,
} from "../e2e/support/translations-world";
import { NOTHING_LEFT, signIn } from "../e2e/support/staff-world";
import {
  CUSTOMER_PAGE_PATH,
  READING_ORIGIN,
  UNREACHABLE_ORIGIN,
} from "./servers";

const KEY = "accountLogin.forgot";
const SETUP_TIMEOUT_MS = 120_000;
const LIVE_WITHIN_MS = 20_000;
const LIVE_POLL_INTERVAL_MS = 500;
const FIRST_VERSION = 1;

let world: TranslationsWorld;
let romanianText: string;
let russianText: string;

test.beforeAll(async () => {
  test.setTimeout(SETUP_TIMEOUT_MS);
  world = await plantTranslationsWorld();
  const { marker } = world.signedIn;
  // Plain words, written over the file's own text: admission compares the whole structure and the words are free, and no
  // character in them is ICU's, a control character or a link.
  romanianText = `${wordsOf("ro", KEY)} Scrie-ne ${marker}`;
  russianText = `${wordsOf("ru", KEY)} Напиши нам ${marker}`;
  await startFromAnEmptyDraft(world);
});

test.afterAll(async () => {
  test.setTimeout(SETUP_TIMEOUT_MS);
  await leaveTheFilesLive(world);
  const left = await removeTranslationsWorld(world);
  expect(left, "rows left behind by the world").toEqual(NOTHING_LEFT);
});

interface CustomerPage {
  readonly status: number;
  readonly body: string;
}

async function customerPage(
  request: APIRequestContext,
  origin: string,
  locale: "ro" | "ru",
): Promise<CustomerPage> {
  const answer = await request.get(`${origin}/${locale}${CUSTOMER_PAGE_PATH}`);
  return { status: answer.status(), body: await answer.text() };
}

/** The characters an HTML response writes as entities; the texts of this spec hold none but are escaped all the same. */
function escapedForHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");
}

/** Asks until the reading server's page holds (or no longer holds) the words; says how many requests it took. */
async function requestsUntil(
  request: APIRequestContext,
  locale: "ro" | "ru",
  words: string,
  expectation: "shows" | "does-not-show",
): Promise<number> {
  let asked = 0;
  await expect
    .poll(
      async () => {
        asked += 1;
        const { body } = await customerPage(request, READING_ORIGIN, locale);
        return body.includes(escapedForHtml(words));
      },
      {
        timeout: LIVE_WITHIN_MS,
        intervals: [LIVE_POLL_INTERVAL_MS],
        message: `${locale} page ${expectation} "${words}"`,
      },
    )
    .toBe(expectation === "shows");
  return asked;
}

async function expectTheFilesLive(request: APIRequestContext): Promise<void> {
  await requestsUntil(request, "ro", romanianText, "does-not-show");
  await requestsUntil(request, "ru", russianText, "does-not-show");
  for (const locale of ["ro", "ru"] as const) {
    expect(
      (await customerPage(request, READING_ORIGIN, locale)).body,
    ).toContain(escapedForHtml(wordsOf(locale, KEY)));
  }
}

test.describe("the loader: versions appended to the test database, read by the next request (M-2, A3-1, A3-2)", () => {
  test.describe.configure({ mode: "serial" });

  test("shows an appended Romanian and a Russian text on the next customer page of each language", async ({
    page,
    request,
  }, testInfo) => {
    await appendVersionForLemnaria({
      texts: {
        ro: { [KEY]: { text: romanianText, base: wordsOf("ro", KEY) } },
        ru: { [KEY]: { text: russianText, base: wordsOf("ru", KEY) } },
      },
      reviews: {},
      publishedByAccountId: world.administrator.accountId,
    });

    const askedRomanian = await requestsUntil(
      request,
      "ro",
      romanianText,
      "shows",
    );
    const askedRussian = await requestsUntil(
      request,
      "ru",
      russianText,
      "shows",
    );
    testInfo.annotations.push({
      type: "requests until live",
      description: `ro ${String(askedRomanian)}, ru ${String(askedRussian)}`,
    });

    await page.goto(`/ro${CUSTOMER_PAGE_PATH}`);
    await expect(page.getByText(romanianText)).toBeVisible();
    await page.goto(`/ru${CUSTOMER_PAGE_PATH}`);
    await expect(page.getByText(russianText)).toBeVisible();
    // One language's text never moves the other's page.
    await expect(page.getByText(romanianText)).toHaveCount(0);
  });

  test("shows the file text, with the same status, on a server whose store is unreachable", async ({
    request,
  }) => {
    for (const locale of ["ro", "ru"] as const) {
      const reading = await customerPage(request, READING_ORIGIN, locale);
      const unreachable = await customerPage(
        request,
        UNREACHABLE_ORIGIN,
        locale,
      );

      expect(unreachable.status, `${locale}: the status code`).toBe(
        reading.status,
      );
      expect(unreachable.status).toBe(200);
      expect(unreachable.body).toContain(escapedForHtml(wordsOf(locale, KEY)));
      expect(unreachable.body).not.toContain(
        escapedForHtml(locale === "ro" ? romanianText : russianText),
      );
    }
  });

  test("shows the files again once an empty version is appended", async ({
    request,
  }) => {
    await appendVersionForLemnaria({
      texts: {},
      reviews: {},
      publishedByAccountId: world.administrator.accountId,
    });

    await expectTheFilesLive(request);
  });
});

// RED AT C1, and meant to be: this journey is the only test that runs the panel's writes with the loader on, and it found
// that, once the Traduceri page has been rendered, a draft write answers 503 `unavailable` (on `next dev` and on `next start`).
// The store the loader built is held on `globalThis` for the routes, and the audit record the route prepared carries a
// brand (`PREPARED_RECORD`, a module-local symbol) that the store's own copy of the persistence package does not recognise.
// Reproduced by hand: request the page with an administrator's cookie, then PUT the draft. The default suite cannot see it,
// since its server is in files-only mode and the loader never builds the store there.
test.describe("the panel: an administrator publishes a Romanian and a Russian text and restores version 1 (M-1, M-8)", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeEach(async ({ context }) => {
    await signIn(context, world.administrator);
  });

  test("publishes a Romanian and a Russian text through the panel", async ({
    page,
  }) => {
    await page.goto(TRANSLATIONS_PAGE_PATH);
    await searchFor(page, KEY);

    await typeAndSave(fieldOf(page, KEY, "ro"), romanianText);
    await expect(page.getByTestId("translation-saved")).toBeVisible();
    await typeAndSave(fieldOf(page, KEY, "ru"), russianText);
    await expect(publishButton(page)).toHaveText(
      panelWord("publishButtonCount", { count: 2 }),
    );
    await publishButton(page).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: panelWord("publish.confirm") })
      .click();

    await expect(page.getByTestId("translations-note")).toContainText(
      numberedWords("states.publishedNote"),
    );
    await expect(publishButton(page)).toBeDisabled();
  });

  test("shows both published texts on the next customer page of each language", async ({
    request,
  }) => {
    await requestsUntil(request, "ro", romanianText, "shows");
    await requestsUntil(request, "ru", russianText, "shows");
  });

  test("restores version 1 into the changes, and publishing them puts the files back on the next page", async ({
    page,
    request,
  }) => {
    await page.goto(TRANSLATIONS_PAGE_PATH);
    await page
      .getByRole("button", { name: panelWord("versionsButton") })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByTestId("translation-version").first(),
    ).toHaveAttribute("data-current", "true");
    const pager = dialog.getByRole("navigation");
    if ((await pager.count()) > 0) {
      await pager
        .getByRole("button")
        .filter({ hasText: /^\d+$/ })
        .last()
        .click();
    }
    await dialog
      .getByRole("button", {
        name: panelWord("versions.restoreFor", {
          sequenceNumber: FIRST_VERSION,
        }),
        exact: true,
      })
      .click();
    await expect(page.getByTestId("translations-note")).toContainText(
      panelWord("versions.restored", { sequenceNumber: FIRST_VERSION }),
    );
    // Restoring never publishes: the live pages still carry the texts.
    expect((await customerPage(request, READING_ORIGIN, "ro")).body).toContain(
      escapedForHtml(romanianText),
    );

    await expect(publishButton(page)).toHaveText(
      panelWord("publishButtonCount", { count: 2 }),
    );
    await publishButton(page).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: panelWord("publish.confirm") })
      .click();
    await expect(publishButton(page)).toBeDisabled();

    await expectTheFilesLive(request);
  });
});
