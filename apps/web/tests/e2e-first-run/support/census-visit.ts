import { readFileSync } from "node:fs";

import type { Browser, BrowserContext, Locator, Page } from "@playwright/test";

import { capture, expect } from "../../e2e-signup/support/fixtures";
import {
  DESKTOP,
  openJourneyContext,
  PHONE,
} from "../../e2e-signup-journey/support/journey-contexts";
import { scrubbed } from "../../e2e-signup-journey/support/redaction";
import type {
  DrawnView,
  NamedState,
  ViewAfterSteps,
  VisitedPage,
} from "../../app/page-census-table";
import {
  watchFaults,
  withoutThePlantedLine,
  type ServerErrors,
} from "./faults";

// How one row of the page census is visited and judged: the status, every named state drawn and every absent one not,
// and no fault in the browser or on the server while the page was open. Every expectation here is soft: the pass is run
// to list what is wrong, so one page's failure does not end it.

export type Locale = "ro" | "ru";
export type Viewport = "phone" | "desktop";

export interface Variant {
  readonly locale: Locale;
  readonly viewport: Viewport;
}

export const VARIANTS: readonly Variant[] = (["ro", "ru"] as const).flatMap(
  (locale) =>
    (["phone", "desktop"] as const).map((viewport) => ({ locale, viewport })),
);

const OPTIONS_OF_VIEWPORT = { phone: PHONE, desktop: DESKTOP };

export type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

export interface CensusRun {
  readonly browser: Browser;
  readonly serverErrors: ServerErrors;
  /** `keyOfVisit` of every visit made, so that a row no step visits is told at the end. */
  readonly visited: Set<string>;
}

export interface Session {
  /** Names the visit in a failure. Never an address: an address may hold a token. */
  readonly label: string;
  readonly viewport: Viewport;
  readonly storageState?: StorageState | undefined;
  /** Kept out of every failure this session reports. */
  readonly secrets?: readonly string[];
  readonly documentAnswering404?: string | undefined;
}

/** A page of its own browser context, watched: after `work`, the page must have reported nothing and the server too. */
export async function onWatchedPage<Result>(
  run: CensusRun,
  session: Session,
  work: (page: Page, context: BrowserContext) => Promise<Result>,
): Promise<Result> {
  const { context, watched } = await openJourneyContext(run.browser, {
    ...OPTIONS_OF_VIEWPORT[session.viewport],
    ...(session.storageState === undefined
      ? {}
      : { storageState: session.storageState }),
  });
  const faults = watchFaults(context, {
    ...(session.documentAnswering404 === undefined
      ? {}
      : { documentAnswering404: session.documentAnswering404 }),
  });
  try {
    const page = await context.newPage();
    const result = await work(page, context);
    await page.waitForLoadState("networkidle");
    return result;
  } finally {
    const all = [
      ...faults,
      ...withoutThePlantedLine(run.serverErrors.takeNew()).map(
        (line) => `server: ${line}`,
      ),
    ];
    const secrets = session.secrets ?? [];
    expect
      .soft(
        all.map((fault) => scrubbed(fault, secrets)),
        `${session.label}: faults`,
      )
      .toEqual([]);
    expect.soft(watched.foreign.length, `${session.label}: foreign`).toBe(0);
    await context.close();
  }
}

export interface RowVisit {
  readonly row: VisitedPage;
  readonly variant: Variant;
  readonly url: string;
  /** What this visit draws, where it is not what the row draws on a first arrival. */
  readonly view?: DrawnView | undefined;
  readonly storageState?: StorageState | undefined;
  readonly secrets?: readonly string[];
  readonly alsoExpect?: (page: Page) => Promise<void>;
}

export function keyOfVisit(page: string, variant: Variant): string {
  return `${page} ${variant.locale} ${variant.viewport}`;
}

export async function visitRow(run: CensusRun, visit: RowVisit): Promise<void> {
  const { row, variant } = visit;
  const label = keyOfVisit(row.page, variant);
  run.visited.add(label);
  try {
    await onWatchedPage(run, sessionOf(visit, label), (page) =>
      judgeRow(page, visit, label),
    );
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : "not an error";
    expect
      .soft(scrubbed(message, visit.secrets ?? []), `${label}: did not finish`)
      .toBe("");
  }
}

/** The address of a row's page: its file's path in the language, each parameter given, an unmatched part invented. */
export function pathOfRow(
  row: VisitedPage,
  locale: Locale,
  parameters: Readonly<Record<string, string>> = {},
): string {
  const path = row.page
    .replace(/\/page\.tsx$/, "")
    .replace("[locale]", locale)
    .replace(/\[\[?\.\.\.unmatched\]?\]/, "no-such-page")
    .replace(/\[(\w+)\]/g, (_whole, name: string) => {
      const value = parameters[name];
      if (value === undefined || value === "") {
        throw new Error(`first run: ${row.page} has no value for ${name}`);
      }
      return value;
    });
  return `/${path}`;
}

function sessionOf(visit: RowVisit, label: string): Session {
  return {
    label,
    viewport: visit.variant.viewport,
    storageState: visit.storageState,
    ...(visit.secrets === undefined ? {} : { secrets: visit.secrets }),
    documentAnswering404:
      visit.row.consoleExclusion === undefined ? undefined : visit.url,
  };
}

async function judgeRow(
  page: Page,
  visit: RowVisit,
  label: string,
): Promise<void> {
  const { row, variant } = visit;
  const response = await page.goto(visit.url);
  expect.soft(response?.status(), `${label}: status`).toBe(row.status);
  await expectDrawn(page, visit.view ?? row, variant.locale, label);
  await visit.alsoExpect?.(page);
  await capture(
    page,
    `${row.page.replace(/\/page\.tsx$/, "").replaceAll("/", "-")}-${variant.locale}-${variant.viewport}`,
  );
  if (row.afterSteps !== undefined) {
    await expectAfterSteps(page, visit.url, row.afterSteps, variant.locale);
  }
}

/** The mint is held back, not answered for, so that the screen that stands only while it is out can be read. */
async function expectAfterSteps(
  page: Page,
  url: string,
  after: ViewAfterSteps,
  locale: Locale,
): Promise<void> {
  await page.goto(`${url}?${after.query}`);
  let release = (): void => undefined;
  const isReleased = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/designs", async (route) => {
    await isReleased;
    await route.continue();
  });
  try {
    await page.getByTestId(after.press).click();
    await expectDrawn(page, after, locale, `after ${after.press}`);
  } finally {
    release();
  }
  await page.waitForURL(/\/d\/[^/?]+$/);
}

async function expectDrawn(
  page: Page,
  view: DrawnView,
  locale: Locale,
  label: string,
): Promise<void> {
  for (const state of view.states) {
    await expect
      .soft(locatorOf(page, state, locale), `${label}: state`)
      .toBeVisible();
  }
  for (const testId of view.absent ?? []) {
    await expect
      .soft(page.getByTestId(testId), `${label}: absent ${testId}`)
      .toHaveCount(0);
  }
}

function locatorOf(page: Page, state: NamedState, locale: Locale): Locator {
  return everyMatchOf(page, state, locale).filter({ visible: true }).first();
}

function everyMatchOf(page: Page, state: NamedState, locale: Locale): Locator {
  switch (state.by) {
    case "test-id":
      return page.getByTestId(state.testId);
    case "data-section":
      return page.locator(`[data-section="${state.section}"]`);
    case "message":
      return page.getByText(wordsOf(state.messageKey, locale));
    case "framework-404":
      return page.getByText("This page could not be found.");
  }
}

const CATALOGUES: Readonly<Record<Locale, unknown>> = {
  ro: readCatalogue("ro"),
  ru: readCatalogue("ru"),
};

function readCatalogue(locale: Locale): unknown {
  const file = new URL(`../../../src/messages/${locale}.json`, import.meta.url);
  return JSON.parse(readFileSync(file, "utf8"));
}

/** The words of a catalogue key, rich tags aside. A key with a placeholder has no one sentence to look for. */
export function wordsOf(messageKey: string, locale: Locale): string {
  let node = CATALOGUES[locale];
  for (const part of messageKey.split(".")) {
    node = (node as Record<string, unknown> | undefined)?.[part];
  }
  if (typeof node !== "string" || node.includes("{")) {
    throw new Error(`first run: ${messageKey} is no plain sentence`);
  }
  return node.replace(/<\/?\w+>/g, "");
}
