// The Traduceri page on a desktop, signed in as the administrator by a real session planted on the test database: the list,
// an inline edit with its warning and its badges, the publish dialog, the versions dialog and its restore.
// An operator is shown the refusal inside the staff frame and no navigation item.
//
// This runs on the suite's own server, which serves the files and never asks the database for a published text
// (`LEMNARIA_TRANSLATIONS_FILES_ONLY`, ADR 0188 D3). The panel's routes are the exception: they use the real store, so every
// publish here writes a version to the **shared test database**. Versions are append-only and the application role has no
// DELETE, so this spec never removes one: it ends by emptying the draft and appending an empty version, which makes the
// files what every later reader renders (`leaveTheFilesLive`). The draft is one row for the whole database, so the whole
// spec is one file and serial.
//
// That a published text then shows on a customer page is proved by `translations-overrides-on.live.spec.ts`, which needs a
// server that reads the database and has a config of its own.
import { plantStaffAccountForTests } from "@lemnaria/persistence";
import { expect, test } from "@playwright/test";

import { LEMNARIA_ORGANIZATION_ID } from "../support/lemnaria-organization";
import { NOTHING_LEFT, signIn } from "./support/staff-world";
import {
  mintSessionValue,
  sessionCookieOf,
  sessionTokenHashOf,
} from "./support/staff-session";
import { shootForReview } from "./support/staff-pages";
import {
  fieldOf,
  leaveTheFilesLive,
  panelWord,
  plantTranslationsWorld,
  publishButton,
  removeTranslationsWorld,
  rowOf,
  searchFor,
  startFromAnEmptyDraft,
  TRANSLATIONS_PAGE_PATH,
  numberedWords,
  typeAndSave,
  wordsOf,
  type TranslationsWorld,
} from "./support/translations-world";

const KEY = "accountLogin.forgot";
const OTHER_KEY = "accountLogin.noAccount";
const TYPED_ROMANIAN = "Ai uitat parola? Scrie-ne";
const SETUP_TIMEOUT_MS = 120_000;
const PUBLISH_WAIT_MS = 30_000;
const SUITE_HOST_ORIGIN = "http://localhost";

let world: TranslationsWorld;
let operatorCookieValue: string;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  test.setTimeout(SETUP_TIMEOUT_MS);
  world = await plantTranslationsWorld();
  operatorCookieValue = mintSessionValue();
  await plantStaffAccountForTests(world.signedIn.marker, {
    organizationId: LEMNARIA_ORGANIZATION_ID,
    role: "operator",
    sessionTokenHash: sessionTokenHashOf(operatorCookieValue),
  });
  await startFromAnEmptyDraft(world);
});

test.afterAll(async () => {
  test.setTimeout(SETUP_TIMEOUT_MS);
  await leaveTheFilesLive(world);
  const left = await removeTranslationsWorld(world);
  expect(left, "rows left behind by the world").toEqual(NOTHING_LEFT);
});

test.describe("as the administrator", () => {
  test.beforeEach(async ({ context }) => {
    await signIn(context, world.administrator);
  });

  test("the page lists the texts in both languages, with the publish button off while nothing is waiting", async ({
    page,
  }) => {
    await page.goto(TRANSLATIONS_PAGE_PATH);

    await expect(page.getByTestId("staff-translations-heading")).toHaveText(
      panelWord("title"),
    );
    await expect(page.getByTestId("translation-row").first()).toBeVisible();
    await expect(publishButton(page)).toBeDisabled();
    await expect(publishButton(page)).toHaveText(panelWord("publishButton"));
    await searchFor(page, KEY);
    await expect(fieldOf(page, KEY, "ro")).toContainText(wordsOf("ro", KEY));
    await expect(fieldOf(page, KEY, "ru")).toContainText(wordsOf("ru", KEY));
    await shootForReview(page, "translations-1440-list");
  });

  test("a search that matches nothing says so, and clearing it brings the rows back", async ({
    page,
  }) => {
    await page.goto(TRANSLATIONS_PAGE_PATH);
    const box = page.getByRole("searchbox", {
      name: panelWord("searchLabel"),
    });

    await box.fill("zzzz-no-such-text-zzzz");
    await expect(
      page.getByText(
        panelWord("states.emptySearchTitle", {
          query: "zzzz-no-such-text-zzzz",
        }),
      ),
    ).toBeVisible();
    await expect(page.getByTestId("translation-row")).toHaveCount(0);
    await box.fill("");
    await expect(page.getByTestId("translation-row").first()).toBeVisible();
  });

  test("editing Romanian warns about Russian before the save, then saves in the row and turns the row unpublished", async ({
    page,
  }) => {
    await page.goto(TRANSLATIONS_PAGE_PATH);
    await searchFor(page, KEY);
    const field = fieldOf(page, KEY, "ro");

    await field.click();
    await field.press("ControlOrMeta+a");
    await field.pressSequentially(TYPED_ROMANIAN);
    await expect(page.getByTestId("translation-field-warning")).toHaveText(
      panelWord("otherLanguageWarning", {
        languageOn: panelWord("languageOnRu"),
      }),
    );
    await field.press("ControlOrMeta+Enter");

    await expect(page.getByTestId("translation-saved")).toContainText(
      panelWord("saved"),
    );
    await expect(rowOf(page, KEY)).toContainText(panelWord("badgeUnpublished"));
    await expect(rowOf(page, KEY)).toContainText(panelWord("badgeReview"));
    await expect(publishButton(page)).toHaveText(
      panelWord("publishButtonCount", { count: 1 }),
    );
    await expect(fieldOf(page, KEY, "ro")).toContainText(TYPED_ROMANIAN);
    await expect(fieldOf(page, KEY, "ru")).toContainText(wordsOf("ru", KEY));
    await shootForReview(page, "translations-1440-edited");
  });

  test("a refused text keeps what was typed and blocks the save with the reason, writing nothing", async ({
    page,
  }) => {
    await page.goto(TRANSLATIONS_PAGE_PATH);
    await searchFor(page, OTHER_KEY);
    const field = fieldOf(page, OTHER_KEY, "ro");

    await typeAndSave(field, "Nu ai cont? https://x.example");

    await expect(page.getByTestId("translation-field-alert")).toBeVisible();
    await expect(field).toContainText("https://x.example");
    await expect(rowOf(page, OTHER_KEY)).not.toContainText(
      panelWord("badgeUnpublished"),
    );
    await expect(publishButton(page)).toHaveText(
      panelWord("publishButtonCount", { count: 1 }),
    );
  });

  test("the edit survives a reload as one waiting change, and the row menu takes it back to the file text", async ({
    page,
  }) => {
    await page.goto(TRANSLATIONS_PAGE_PATH);
    await searchFor(page, KEY);
    await expect(fieldOf(page, KEY, "ro")).toContainText(TYPED_ROMANIAN);

    await rowOf(page, KEY)
      .getByRole("button", { name: panelWord("moreFor", { key: KEY }) })
      .click();
    await page
      .getByRole("menuitem", { name: panelWord("panel.revertToFiles") })
      .click();

    await expect(fieldOf(page, KEY, "ro")).toContainText(wordsOf("ro", KEY));
    await expect(publishButton(page)).toBeDisabled();
    await expect(rowOf(page, KEY)).not.toContainText(
      panelWord("badgeUnpublished"),
    );
  });

  test("the publish button lists the change, makes the next version, and the page then says so and has nothing waiting", async ({
    page,
  }) => {
    await page.goto(TRANSLATIONS_PAGE_PATH);
    await searchFor(page, KEY);
    await typeAndSave(fieldOf(page, KEY, "ro"), TYPED_ROMANIAN);
    await expect(publishButton(page)).toHaveText(
      panelWord("publishButtonCount", { count: 1 }),
    );

    await publishButton(page).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(
      panelWord("publish.title", { count: 1 }),
    );
    await expect(dialog.getByTestId("translation-publish-change")).toHaveCount(
      1,
    );
    await expect(dialog.getByTestId("translation-publish-list")).toContainText(
      KEY,
    );
    await shootForReview(page, "translations-1440-publish");
    await dialog
      .getByRole("button", { name: panelWord("publish.confirm") })
      .click();

    await expect(page.getByTestId("translations-note")).toContainText(
      numberedWords("states.publishedNote"),
      { timeout: PUBLISH_WAIT_MS },
    );
    await expect(publishButton(page)).toBeDisabled();
    await expect(rowOf(page, KEY)).not.toContainText(
      panelWord("badgeUnpublished"),
    );
    await expect(fieldOf(page, KEY, "ro")).toContainText(TYPED_ROMANIAN);
  });

  test("the suite's server serves the files, whatever was published: a customer page keeps the file text", async ({
    page,
  }) => {
    await page.goto("/ro/account/login");

    await expect(page.getByText(wordsOf("ro", KEY))).toBeVisible();
    await expect(page.getByText(TYPED_ROMANIAN)).toHaveCount(0);
  });

  test("the versions dialog lists the live version first and takes version 1 back into the changes, which then publish", async ({
    page,
  }) => {
    await page.goto(TRANSLATIONS_PAGE_PATH);
    await page
      .getByRole("button", { name: panelWord("versionsButton") })
      .click();
    const dialog = page.getByRole("dialog");
    const versions = dialog.getByTestId("translation-version");
    await expect(versions.first()).toHaveAttribute("data-current", "true");
    await expect(versions.first()).toContainText(panelWord("versions.liveNow"));
    await expect(versions.first()).toContainText(world.administrator.email);
    await expect(versions.nth(1)).not.toContainText(
      panelWord("versions.liveNow"),
    );

    const pager = dialog.getByRole("navigation");
    if ((await pager.count()) > 0) {
      await pager
        .getByRole("button")
        .filter({ hasText: /^\d+$/ })
        .last()
        .click();
    }
    const first = dialog.getByRole("button", {
      name: panelWord("versions.restoreFor", { sequenceNumber: 1 }),
      exact: true,
    });
    await expect(first).toBeVisible();
    await expect(
      dialog.getByTestId("translation-version").last(),
    ).toContainText(panelWord("versions.initialWho"));
    await first.click();

    await expect(page.getByTestId("translations-note")).toContainText(
      panelWord("versions.restored", { sequenceNumber: 1 }),
    );
    await expect(publishButton(page)).toHaveText(
      panelWord("publishButtonCount", { count: 1 }),
    );
    await publishButton(page).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: panelWord("publish.confirm") })
      .click();
    await expect(publishButton(page)).toBeDisabled({
      timeout: PUBLISH_WAIT_MS,
    });
    await searchFor(page, KEY);
    await expect(fieldOf(page, KEY, "ro")).toContainText(wordsOf("ro", KEY));
  });
});

test.describe("as an operator", () => {
  test.beforeEach(async ({ context }) => {
    await context.addCookies([
      sessionCookieOf(operatorCookieValue, SUITE_HOST_ORIGIN),
    ]);
  });

  test("the staff navigation holds no Translations item, and the address answers with the refusal inside the frame", async ({
    page,
  }) => {
    await page.goto("/ro/staff/kitchens");
    await expect(page.getByTestId("staff-nav")).toBeVisible();
    await expect(
      page.getByTestId("staff-nav").getByRole("link", {
        name: panelWord("title"),
      }),
    ).toHaveCount(0);

    await page.goto(TRANSLATIONS_PAGE_PATH);

    await expect(
      page.getByTestId("staff-translations-forbidden"),
    ).toBeVisible();
    await expect(page.getByTestId("translation-row")).toHaveCount(0);
  });
});

test.describe("as the administrator, the navigation", () => {
  test.beforeEach(async ({ context }) => {
    await signIn(context, world.administrator);
  });

  test("holds a Translations item that opens the page", async ({ page }) => {
    await page.goto("/ro/staff/audit");

    await page
      .getByTestId("staff-nav")
      .getByRole("link", { name: panelWord("title") })
      .click();

    await expect(page).toHaveURL(/\/ro\/staff\/translations$/);
    await expect(page.getByTestId("staff-translations-heading")).toBeVisible();
  });
});
