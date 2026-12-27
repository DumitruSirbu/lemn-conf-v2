import {
  isSameAddress,
  readEditableFields,
} from "@lemnaria/configurator-domain";
import { expect, test, type Page } from "@playwright/test";

import { FIRST_PASSWORD } from "../e2e-signup/support/confirmation-page";
import { romanianMessages } from "../e2e-signup/support/copy";
import { expectCleanContext } from "../e2e-signup/support/fixtures";
import { slugOfTheRun } from "../e2e-signup/support/run-environment";
import { factsOfOrganization } from "../e2e-signup/support/sign-up-rows";
import {
  hostOfShop,
  LEMNARIA_HOST,
  LEMNARIA_ORIGIN,
  originOfShop,
} from "./servers";
import {
  bookOfOrganization,
  latestSequenceOf,
  readableBookOfOrganization,
  ruleIdsOfTheKitchen,
  statusOfOrganization,
} from "./support/book-prices";
import { requireCommandOnTheRunsDatabase } from "./support/command-target";
import { pathsWhereKitchensDiffer } from "./support/design-comparison";
import { DESKTOP, openJourneyContext, PHONE } from "./support/journey-contexts";
import { LEMNARIA_ID } from "./support/lemnaria-side";
import { recordLemnariaDesign } from "./support/run-files";
import { signUpThroughThePages } from "./support/sign-up-steps";
import {
  publishPendingPrice,
  raiseOneOfThePrices,
} from "./support/staff-price";
import {
  sessionOfThePage,
  signInOnLoginPage,
  STAFF_AREA_CAPABILITY,
} from "./support/staff-steps";
import {
  captureAsChromeShowsIt,
  pollUntilShopAnswers,
  readThatFollowedTheChange,
  runPlatformCommand,
  statusInBrowser,
  statusOfShop,
} from "./support/suspension";
import {
  figureExpectedFor,
  figureOnThePage,
  makeKitchen,
  pageFigureOf,
  readDesign,
  whatTheVisitorIsShown,
  type VisitorKitchen,
} from "./support/visitor-steps";

// M23 W6, decision D10: one organization (A) through the real pages, a second (B) beside it that never publishes, and
// Lemnaria's side read as a visitor. One test of six steps, since each stands on the one before it (the organization, the
// staff's session, the published price, the visitor's kitchen and its cookie). The steps and what each proves are named
// in `docs/milestones/M23-W6-platform-command-plan.md`, section 2, slice S2.

const RAISE_OF_A_PRICE_LEI = 3000;
const MINOR_PER_LEU = 100;
/** A page that answers for any organization that is served and nothing for one that is not. */
const ENTRY_PATH = "/ro/account/login";
const API_PATH = "/api/presets";
/** A one-off: when it names a file, step 6 saves what a phone's browser is shown on the suspended shop there. */
const SUSPENDED_SHOT_VARIABLE = "E2E_JOURNEY_SUSPENDED_SHOT";
const PUBLISHED_VERSION_NAME = "Pret nou al calatorului";
const TEMPLATE_SEQUENCE = 1;
const PUBLISHED_SEQUENCE = 2;
const SERVED = 200;
const STOPPED = 503;

test("one organization, from the sign-up form to a suspension", async ({
  browser,
}) => {
  const slug = slugOfTheRun("journey");
  const asked = {
    slug,
    companyName: "Mobila Calatoare SRL",
    email: `${slug}@example.test`,
  };
  const slugOfB = slugOfTheRun("second");
  const askedOfB = {
    slug: slugOfB,
    companyName: "Mobila Statornica SRL",
    email: `${slugOfB}@example.test`,
  };
  const loginUrl = `${originOfShop(slug)}/ro/account/login`;
  const signUp = await openJourneyContext(browser, PHONE);
  const staff = await openJourneyContext(browser, DESKTOP);
  const visitor = await openJourneyContext(browser, PHONE);
  let organizationId = 0;
  let kitchenOfA: VisitorKitchen | undefined;
  let pageOfA: Page | undefined;
  let pageOfLemnaria: Page | undefined;
  let pageOfB: Page | undefined;
  let kitchenOfLemnaria: VisitorKitchen | undefined;
  let shownOnLemnariaBefore: Awaited<ReturnType<typeof whatTheVisitorIsShown>>;
  let lemnariaVersionsBefore = 0;

  try {
    await test.step("1. the form, the mail, and the mail's own link", async () => {
      const page = await signUp.context.newPage();
      organizationId = (await signUpThroughThePages(page, asked, 1))
        .organizationId;
    });

    await test.step("2. signing in on its own host with the chosen password", async () => {
      const page = await staff.context.newPage();
      await signInOnLoginPage(page, {
        loginUrl,
        email: asked.email,
        password: FIRST_PASSWORD,
      });
      const session = await sessionOfThePage(page);
      expect(session).toMatchObject({
        status: 200,
        state: "signed-in",
        email: asked.email,
      });
      expect(session.capabilities, "the staff area is open to it").toEqual(
        expect.arrayContaining([STAFF_AREA_CAPABILITY]),
      );
      expect((await factsOfOrganization(slug)).administrators).toHaveLength(1);
    });

    await test.step("3. a price that differs from the template's, published through the staff pages", async () => {
      const staffPage = staff.context.pages()[0];
      if (staffPage === undefined) {
        throw new Error("the staff browser has no page");
      }
      const template = await bookOfOrganization(
        organizationId,
        TEMPLATE_SEQUENCE,
      );
      pageOfA = await visitor.context.newPage();
      const kitchen = await makeKitchen(
        pageOfA,
        originOfShop(slug),
        () => undefined,
      );
      kitchenOfA = kitchen;
      expect(
        await figureOnThePage(pageOfA),
        "before the publication the page shows the template's price",
      ).toEqual(pageFigureOf(figureExpectedFor(template, kitchen.design)));

      // Lemnaria's side, read as a visitor before anything is published: its figure, or no price at all.
      lemnariaVersionsBefore = await latestSequenceOf(LEMNARIA_ID);
      pageOfLemnaria = await visitor.context.newPage();
      kitchenOfLemnaria = await makeKitchen(
        pageOfLemnaria,
        LEMNARIA_ORIGIN,
        recordLemnariaDesign,
      );
      shownOnLemnariaBefore = await whatTheVisitorIsShown(pageOfLemnaria);

      const change = await raiseOneOfThePrices(
        staffPage,
        originOfShop(slug),
        ruleIdsOfTheKitchen(template.root, kitchen.design),
        RAISE_OF_A_PRICE_LEI,
      );
      await publishPendingPrice(
        staffPage,
        originOfShop(slug),
        PUBLISHED_VERSION_NAME,
      );

      const published = await bookOfOrganization(organizationId);
      expect(published.sequenceNumber, "the second version is active").toBe(
        PUBLISHED_SEQUENCE,
      );
      const before = readEditableFields(template.root.book);
      const changed = readEditableFields(published.root.book).filter(
        (after) => {
          const was = before.find((field) =>
            isSameAddress(field.address, after.address),
          );
          return was?.value !== after.value;
        },
      );
      expect(
        changed,
        "exactly one price differs from the template's",
      ).toHaveLength(1);
      expect(changed[0]?.address).toMatchObject({ ruleId: change.ruleId });
      expect(changed[0]?.value).toBe(change.afterLei * MINOR_PER_LEU);
    });

    await test.step("4. a visitor on the new host reads the published price of a kitchen", async () => {
      const page = pageOfA;
      const kitchen = kitchenOfA;
      if (page === undefined || kitchen === undefined) {
        throw new Error("step 3 made no kitchen");
      }
      const template = await bookOfOrganization(
        organizationId,
        TEMPLATE_SEQUENCE,
      );
      const published = await bookOfOrganization(organizationId);
      await page.reload();

      const shown = await figureOnThePage(page);
      const expected = figureExpectedFor(published, kitchen.design);
      const underTemplate = figureExpectedFor(template, kitchen.design);
      expect(
        expected.totalMinor,
        "the price that was changed belongs to an item of this kitchen",
      ).toBeGreaterThan(underTemplate.totalMinor);
      expect(
        expected.amount,
        "and the change moves the figure a person reads",
      ).not.toBe(underTemplate.amount);
      expect(shown, "the page shows the published book's total").toEqual(
        pageFigureOf(expected),
      );
    });

    await test.step("5. a second organization keeps its own prices, and what Lemnaria shows does not change", async () => {
      const own = kitchenOfA;
      const lemnariaPage = pageOfLemnaria;
      const pageA = pageOfA;
      if (
        own === undefined ||
        lemnariaPage === undefined ||
        pageA === undefined
      ) {
        throw new Error("steps 3 and 4 made no kitchens");
      }
      const published = await bookOfOrganization(organizationId);

      // B: the same pages, its own form, mail, link and confirmation; it publishes nothing.
      const signUpPage = await signUp.context.newPage();
      const { organizationId: idOfB } = await signUpThroughThePages(
        signUpPage,
        askedOfB,
        2,
      );
      expect(idOfB, "a second organization").not.toBe(organizationId);
      pageOfB = await visitor.context.newPage();
      const kitchenOfB = await makeKitchen(
        pageOfB,
        originOfShop(slugOfB),
        () => undefined,
      );
      expect(
        pathsWhereKitchensDiffer(own.design, kitchenOfB.design),
        "the same kitchen on both organizations",
      ).toEqual([]);
      const bookOfB = await bookOfOrganization(idOfB);
      expect(
        await latestSequenceOf(idOfB),
        "B has only its first version",
      ).toBe(TEMPLATE_SEQUENCE);
      const expectedOfB = figureExpectedFor(bookOfB, kitchenOfB.design);
      const expectedOfA = figureExpectedFor(published, own.design);
      expect(
        expectedOfB.totalMinor,
        "B's own total is not A's published one",
      ).not.toBe(expectedOfA.totalMinor);
      expect(
        await figureOnThePage(pageOfB),
        "B's page shows the total of B's own first version",
      ).toEqual(pageFigureOf(expectedOfB));
      await pageA.reload();
      expect(
        await figureOnThePage(pageA),
        "A's page still shows A's published total",
      ).toEqual(pageFigureOf(expectedOfA));

      // Lemnaria: what its visitor is shown has not moved, and nothing was published there.
      await lemnariaPage.reload();
      const shownOnLemnariaAfter = await whatTheVisitorIsShown(lemnariaPage);
      expect(
        shownOnLemnariaAfter,
        "what Lemnaria's visitor is shown is the same after A published",
      ).toEqual(shownOnLemnariaBefore);
      expect(
        await latestSequenceOf(LEMNARIA_ID),
        "Lemnaria published nothing during the run",
      ).toBe(lemnariaVersionsBefore);
      const lemnaria = await readableBookOfOrganization(LEMNARIA_ID);
      expect(
        shownOnLemnariaAfter.kind,
        "a price is shown exactly when Lemnaria's book can be read",
      ).toBe(lemnaria === undefined ? "no-price" : "price");
      if (
        lemnaria !== undefined &&
        kitchenOfLemnaria !== undefined &&
        shownOnLemnariaAfter.kind === "price"
      ) {
        expect(shownOnLemnariaAfter).toEqual({
          kind: "price",
          ...pageFigureOf(
            figureExpectedFor(lemnaria, kitchenOfLemnaria.design),
          ),
        });
      }
      console.log(
        `signup journey: Lemnaria's visitor is shown ${
          shownOnLemnariaAfter.kind === "price"
            ? `a price, the same before and after (${shownOnLemnariaAfter.amount})`
            : "NO PRICE (its book cannot be read), the same before and after: this proves nothing about Lemnaria's prices"
        }`,
      );
    });

    await test.step("6. suspended by the platform command, then reactivated", async () => {
      const page = pageOfA;
      const kitchen = kitchenOfA;
      if (page === undefined || kitchen === undefined) {
        throw new Error("steps 3 and 4 made no visitor kitchen");
      }
      requireCommandOnTheRunsDatabase();
      // Nothing else of the run may be asking a shop while A is stopped: a background request would be answered 503 and
      // counted as a fault, and one made during the command could refresh the snapshot before the command had ended.
      for (const watched of [signUp.watched, staff.watched]) {
        expectCleanContext(watched);
      }
      await Promise.all([signUp.context.close(), staff.context.close()]);
      const designUrl = `${originOfShop(slug)}/ro/d/${kitchen.id}`;
      await page.goto(designUrl);
      const figureBefore = await figureOnThePage(page);
      for (const open of [page, pageOfB, pageOfLemnaria]) {
        await open?.goto("about:blank");
      }
      const host = hostOfShop(slug);
      const hostOfB = hostOfShop(slugOfB);

      const suspending = await runPlatformCommand("suspend", slug);
      expect(suspending.exitCode, "the command suspends").toBe(0);
      expect(await statusOfOrganization(organizationId)).toBe("suspended");
      const stopped = await pollUntilShopAnswers(host, ENTRY_PATH, STOPPED);
      expect(stopped, "the shop answers 503 within the deadline").toBeDefined();
      if (stopped === undefined) throw new Error("the shop never stopped");
      expect(
        stopped.first,
        "it is the proxy's refusal in two sentences, never stored and never indexed",
      ).toMatchObject({
        robotsTag: "noindex",
        cacheControl: "no-store",
        contentType: "text/html; charset=utf-8",
      });
      expect(stopped.first.bodyText).toContain(
        romanianMessages.designLoadError.suspendedTitle,
      );
      expect(stopped.first.bodyText).toContain(
        romanianMessages.designLoadError.suspendedBody,
      );
      expect(
        stopped.first.bodyText,
        "it names no organization and gives no reason",
      ).not.toContain(slug);
      expect(
        await statusOfShop(host, API_PATH),
        "a route under /api is refused empty",
      ).toMatchObject({ status: STOPPED, bodyBytes: 0, robotsTag: "noindex" });
      expect(
        readThatFollowedTheChange(suspending, stopped),
        "a snapshot read began after the command and ended before the first 503",
      ).toBeDefined();
      expect(
        (await statusOfShop(hostOfB, ENTRY_PATH)).status,
        "B is still served while A is stopped",
      ).toBe(SERVED);
      expect(
        (await statusOfShop(LEMNARIA_HOST, ENTRY_PATH)).status,
        "Lemnaria is still served while A is stopped",
      ).toBe(SERVED);
      expect(
        await statusInBrowser(browser, designUrl),
        "a phone's browser is given the 503 too",
      ).toBe(STOPPED);
      const capturePath = process.env[SUSPENDED_SHOT_VARIABLE];
      if (capturePath !== undefined && capturePath !== "") {
        console.log(
          `signup journey: capture of the suspended shop, first words: ${await captureAsChromeShowsIt(designUrl, capturePath)}`,
        );
      }
      console.log(
        `signup journey: suspended, 503 after ${String(stopped.first.answeredAt - suspending.finishedAt)} ms and ${String(stopped.polls)} polls`,
      );

      const reactivating = await runPlatformCommand("reactivate", slug);
      expect(reactivating.exitCode, "the command reactivates").toBe(0);
      expect(await statusOfOrganization(organizationId)).toBe("active");
      const serving = await pollUntilShopAnswers(host, ENTRY_PATH, SERVED);
      expect(
        serving,
        "the shop serves again within the deadline",
      ).toBeDefined();
      if (serving === undefined) throw new Error("the shop never served again");
      expect(
        readThatFollowedTheChange(reactivating, serving),
        "a snapshot read began after the command and ended before the first 200",
      ).toBeDefined();
      console.log(
        `signup journey: reactivated, 200 after ${String(serving.first.answeredAt - reactivating.finishedAt)} ms and ${String(serving.polls)} polls`,
      );

      await page.goto(designUrl);
      expect(await figureOnThePage(page), "its price is kept").toEqual(
        figureBefore,
      );
      expect(
        pathsWhereKitchensDiffer(
          await readDesign(page, kitchen.id),
          kitchen.design,
        ),
        "its design is kept",
      ).toEqual([]);
    });
    expectCleanContext(visitor.watched);
  } finally {
    await Promise.all(
      [signUp, staff, visitor].map(({ context }) => context.close()),
    );
  }
});
