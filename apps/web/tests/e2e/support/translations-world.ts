import { readFileSync } from "node:fs";

import {
  appendTranslationVersionForTests,
  countStaffFixturesForTests,
  NeonTranslationStore,
  openScopedExecutor,
  prepareStaffAuditRecord,
  removeStaffFixturesForTests,
  resolveTestDatabaseUrl,
  type OrganizationId,
  type StaffFixtureCounts,
} from "@lemnaria/persistence";
import { expect, type Locator, type Page } from "@playwright/test";
import { createTranslator, type Messages } from "next-intl";

import { readFallbackOrganizationId } from "../../../scripts/fallback-organization";
import { ACCOUNT_KIND } from "../../../src/lib/server/rate-limit/bucket-subject";
import {
  STAFF_TRANSLATION_DRAFT_BY_ACCOUNT_POLICY,
  STAFF_TRANSLATION_PREVIEW_BY_ACCOUNT_POLICY,
  STAFF_TRANSLATION_PUBLISH_BY_ACCOUNT_POLICY,
  STAFF_TRANSLATION_RESTORE_BY_ACCOUNT_POLICY,
  STAFF_TRANSLATIONS_READ_BY_ACCOUNT_POLICY,
} from "../../../src/lib/server/rate-limit/limit-policy";
import { bucketKeyOfBlock, secretOfThisRun } from "./e2e-rate-limit-run";
import { sessionTokenHashOf } from "./staff-session";
import {
  plantSignedInAdministrator,
  type SignedInAdministrator,
  type WorldMember,
} from "./staff-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../support/lemnaria-organization";

// The scenario the translations specs share: an administrator with a live session on the test database, who edits and
// publishes through the application's own routes, and the way every such spec **leaves the files live**.
//
// Translation versions are append-only and the application role has no DELETE, so a spec never removes one: it ends by
// resetting the draft through the store's own `writeDraft` and appending an **empty** version, so the files are what
// every later reader renders (M14 plan, C1; security read S8). The administrator's account row, its sessions and its
// counters are removed as every staff spec's are.

/** The words of the Romanian and the Russian screens, read from the same files the application reads. */
function translatorOf(locale: "ro" | "ru") {
  const messages = JSON.parse(
    readFileSync(
      new URL(`../../../src/messages/${locale}.json`, import.meta.url),
      "utf8",
    ),
  ) as Messages;
  return createTranslator({ locale, messages });
}

const translators = { ro: translatorOf("ro"), ru: translatorOf("ru") };

/** The words of one language at a key of the files, with the values an ICU argument needs. */
export function wordsOf(
  locale: "ro" | "ru",
  key: string,
  values?: Readonly<Record<string, string | number>>,
): string {
  const translate = translators[locale] as unknown as (
    key: string,
    values?: Readonly<Record<string, string | number>>,
  ) => string;
  return translate(key, values);
}

/** The panel's own words (`staffTranslations.*`), Romanian. */
export function panelWord(
  key: string,
  values?: Readonly<Record<string, string | number>>,
): string {
  return wordsOf("ro", `staffTranslations.${key}`, values);
}

const IDLE_LIFETIME_SECONDS = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
} as const;

export const TRANSLATIONS_PAGE_PATH = "/ro/staff/translations";

const POLICIES = [
  STAFF_TRANSLATIONS_READ_BY_ACCOUNT_POLICY,
  STAFF_TRANSLATION_DRAFT_BY_ACCOUNT_POLICY,
  STAFF_TRANSLATION_PUBLISH_BY_ACCOUNT_POLICY,
  STAFF_TRANSLATION_RESTORE_BY_ACCOUNT_POLICY,
  STAFF_TRANSLATION_PREVIEW_BY_ACCOUNT_POLICY,
] as const;

export interface TranslationsWorld {
  readonly signedIn: SignedInAdministrator;
  readonly administrator: WorldMember;
  /** The five translation buckets of the administrator, under the run's secret. */
  readonly rateLimitKeys: readonly string[];
}

export async function plantTranslationsWorld(): Promise<TranslationsWorld> {
  const signedIn = await plantSignedInAdministrator();
  const { administrator } = signedIn;
  return {
    signedIn,
    administrator,
    rateLimitKeys: POLICIES.map((policy) =>
      bucketKeyOfBlock(secretOfThisRun(), policy.name, {
        kind: ACCOUNT_KIND,
        subject: administrator.accountId,
      }),
    ),
  };
}

/**
 * The translation store of the organization the test database's directory names the fallback of unmapped hosts, which is
 * the one the servers under test resolve: Lemnaria's draft and versions are the only ones before the contract migration
 * (M18 W6b D11). The organization is read from the directory, never written as a number here.
 */
async function lemnariaTranslationStore(): Promise<{
  readonly store: NeonTranslationStore;
  readonly organization: OrganizationId;
}> {
  const connectionUrl = resolveTestDatabaseUrl();
  const organization = await readFallbackOrganizationId(connectionUrl);
  const store = new NeonTranslationStore(
    openScopedExecutor(organization, connectionUrl),
  );
  return { store, organization };
}

/**
 * Appends a published version to the fallback organization's own sequence: its newest number and one more, which the
 * store tells (a number is per organization, and a test never guesses another's).
 */
export async function appendVersionForLemnaria(
  version: Pick<
    Parameters<typeof appendTranslationVersionForTests>[1],
    "texts" | "reviews" | "publishedByAccountId"
  >,
): Promise<void> {
  const { store, organization } = await lemnariaTranslationStore();
  const newest = await store.readNewestVersionId();
  await appendTranslationVersionForTests(organization, {
    ...version,
    sequenceNumber: newest.sequenceNumber + 1,
  });
}

/**
 * Leaves the files live: empties the draft, then appends an empty version. Both go through the test database's own
 * writers and **delete nothing**. The administrator must still hold a live session (the draft write takes its actor from
 * it), so this runs before the person is removed.
 */
export async function leaveTheFilesLive(
  world: TranslationsWorld,
): Promise<void> {
  const { store } = await lemnariaTranslationStore();
  const draft = await store.readDraft();
  const written = await store.writeDraft({
    expectedDraftRevision: draft.draftRevision,
    changes: {},
    audit: prepareStaffAuditRecord({
      sessionTokenHash: sessionTokenHashOf(world.administrator.cookieValue),
      idleLifetimeSeconds: IDLE_LIFETIME_SECONDS,
      entry: {
        action: "translation-draft-changed",
        detail: { locale: "ro", kind: "reset", key: "brand.name" },
      },
      designId: null,
      subjectAccountId: null,
    }),
  });
  expect(written.kind, "the draft was emptied").toBe("ok");
  await appendVersionForLemnaria({
    texts: {},
    reviews: {},
    publishedByAccountId: world.administrator.accountId,
  });
}

/** Empties a draft an earlier run left, before the spec's own edits, so nothing foreign is published or counted. */
export async function startFromAnEmptyDraft(
  world: TranslationsWorld,
): Promise<void> {
  const { store } = await lemnariaTranslationStore();
  const draft = await store.readDraft();
  const isEmpty = JSON.stringify(draft.changes) === "{}";
  if (isEmpty) return;
  await leaveTheFilesLive(world);
}

/** Removes the person, its sessions and counters, and answers what is left: every figure must be zero. */
export async function removeTranslationsWorld(
  world: TranslationsWorld,
): Promise<StaffFixtureCounts> {
  const scope = {
    rateLimitKeys: world.rateLimitKeys,
    organizationId: LEMNARIA_ORGANIZATION_ID,
  };
  await removeStaffFixturesForTests(world.signedIn.marker, scope);
  return countStaffFixturesForTests(world.signedIn.marker, scope);
}

// ---------------------------------------------------------------------------------------------------------------------
// The page, as a person reads it
// ---------------------------------------------------------------------------------------------------------------------

export function rowOf(page: Page, key: string): Locator {
  return page.locator(`[data-testid="translation-row"][data-row-id="${key}"]`);
}

export function fieldOf(page: Page, key: string, locale: "ro" | "ru"): Locator {
  return rowOf(page, key).getByTestId(`translation-field-${locale}`);
}

/** Narrows the list to one key by the search box, and waits for the row. */
export async function searchFor(page: Page, key: string): Promise<void> {
  const box = page.getByRole("searchbox", { name: panelWord("searchLabel") });
  await box.fill(key);
  await expect(rowOf(page, key)).toBeVisible();
}

/** Types over a field's whole text and presses the save key, as a person does. */
export async function typeAndSave(field: Locator, text: string): Promise<void> {
  await field.click();
  await field.press("ControlOrMeta+a");
  await field.pressSequentially(text);
  await field.press("ControlOrMeta+Enter");
}

export function publishButton(page: Page): Locator {
  return page.getByTestId("translations-publish-button");
}

/** A sentence of the panel that names a version number, as a pattern: the number is whatever the shared database holds. */
export function numberedWords(key: string): RegExp {
  const probe = 987_654_321;
  const escaped = panelWord(key, { sequenceNumber: probe }).replace(
    /[.*+?^${}()|[\]\\]/gu,
    String.raw`\$&`,
  );
  return new RegExp(escaped.replace(String(probe), String.raw`\d+`), "u");
}
