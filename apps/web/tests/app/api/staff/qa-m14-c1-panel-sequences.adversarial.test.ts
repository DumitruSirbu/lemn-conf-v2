import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";
import { rowIdOfKey } from "@/translations/catalogue-groups";

import {
  captureConsole,
  freshAccountWorld,
} from "../../../support/account-world";
import {
  currentTranslationWorld,
  freshTranslationWorld,
} from "../../../support/translation-world";
import {
  expectedOf,
  panelOf,
  pendingOf,
  publishShown,
  restoreShown,
  saveOf,
  signedInAdministrator,
  versionsOf,
} from "../../../support/translation-routes";

const getRootLocale = vi.hoisted(() => vi.fn());
const connection = vi.hoisted(() => vi.fn(() => Promise.resolve()));

vi.mock("next/root-params", () => ({ locale: getRootLocale }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection,
}));
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/translations/translation-stores", () =>
  import("../../../support/translation-world").then((world) =>
    world.translationStoresModule(),
  ),
);
vi.mock("@/lib/server/translations/translation-created-rows", () =>
  import("../../../support/translation-world").then((world) =>
    world.createdRowsModule(),
  ),
);

const { createI18nRequestConfig } = await import("@/i18n/request");

// M14 C1: the plan's section 4 properties, driven as the page drives them. `text-status.test.ts` proves rules 5, 9 and 10 over
// the pure functions and `translation-restore-property.test.ts` proves A4-6 over the services; nothing yet runs random
// sequences of saves, reverts, confirms, publishes and restores through the six routes, the limiter, the fake store and
// the real request config together, and asks the properties that cross those layers:
//  - a command on key K changes no other key's texts, reference or badges (rule 5's invariant, A1-7's isolation);
//  - a save in one language never changes what the other renders (rule 10);
//  - "Publica (N)", the dialog's list, the stored count and the audit row are one number (A4-10), always;
//  - a publish changes no badge but Nepublicat (rule 7, M-4), and what the next request renders is what the page showed
//    (A4-5, M-1);
//  - no answer is a server error, whatever order the commands came in.

const KEYS = [
  "room.title",
  "reviewScreen.callToAction",
  "accountLogin.forgot",
] as const;
type PlainKey = (typeof KEYS)[number];
type Locale = "ro" | "ru";

const FILES: Record<Locale, unknown> = { ro: roMessages, ru: ruMessages };
const reached = { published: 0, restored: 0, flagged: 0, saved: 0 };
const WORDS = ["Alpha", "Beta", "Gamma delta"] as const;
// No random command writes this word, so the closing save below is always a real change and its publish always has
// something to publish. Without it, how many runs reached a successful publish was left to chance.
const CLOSING_WORD = "Epsilon";
const CLOSING_SAVE_AND_PUBLISH: readonly Operation[] = [
  { kind: "set", locale: "ro", key: "room.title", text: CLOSING_WORD },
  { kind: "publish" },
];

function fileText(locale: Locale, key: PlainKey): string {
  let cursor = FILES[locale] as Record<string, unknown>;
  const path = key.split(".");
  for (const segment of path.slice(0, -1)) {
    cursor = cursor[segment] as Record<string, unknown>;
  }
  return cursor[path[path.length - 1] ?? ""] as string;
}

type Operation =
  | { kind: "set"; locale: Locale; key: PlainKey; text: string }
  | { kind: "setToFile"; locale: Locale; key: PlainKey }
  | { kind: "reset" | "confirm" | "keep"; locale: Locale; key: PlainKey }
  | { kind: "publish" }
  | { kind: "restore"; pick: number };

const localeArbitrary = fc.constantFrom<Locale>("ro", "ru");
const keyArbitrary = fc.constantFrom<PlainKey>(...KEYS);

const operationArbitrary: fc.Arbitrary<Operation> = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({
      kind: fc.constant("set" as const),
      locale: localeArbitrary,
      key: keyArbitrary,
      text: fc.constantFrom(...WORDS),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("setToFile" as const),
      locale: localeArbitrary,
      key: keyArbitrary,
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constantFrom(
        "reset" as const,
        "confirm" as const,
        "keep" as const,
      ),
      locale: localeArbitrary,
      key: keyArbitrary,
    }),
  },
  { weight: 2, arbitrary: fc.constant({ kind: "publish" as const }) },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("restore" as const),
      pick: fc.nat(8),
    }),
  },
);

beforeEach(() => {
  freshAccountWorld();
  freshTranslationWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", undefined);
  getRootLocale.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

interface KeyView {
  readonly ro: string | null;
  readonly ru: string | null;
  readonly reference: unknown;
  readonly badges: unknown;
}

async function viewOf(cookie: string, key: PlainKey): Promise<KeyView> {
  const page = await panelOf(
    cookie,
    `?row=${encodeURIComponent(rowIdOfKey(key))}`,
  );
  const view = page.rows
    .flatMap((row) => row.keys)
    .find((candidate) => candidate.key === key);
  if (view === undefined) throw new Error(`no row for ${key}`);
  return {
    ro: view.texts.ro,
    ru: view.texts.ru,
    reference: view.reference,
    badges: view.badges,
  };
}

async function viewsOf(cookie: string): Promise<Record<PlainKey, KeyView>> {
  const entries = await Promise.all(
    KEYS.map(async (key) => [key, await viewOf(cookie, key)] as const),
  );
  return Object.fromEntries(entries) as Record<PlainKey, KeyView>;
}

function withoutUnpublished(badges: unknown): unknown {
  const byLanguage = badges as Record<
    Locale,
    { reviewReasons: unknown; isMissing: unknown }
  >;
  return {
    ro: [byLanguage.ro.reviewReasons, byLanguage.ro.isMissing],
    ru: [byLanguage.ru.reviewReasons, byLanguage.ru.isMissing],
  };
}

async function renderedLeaf(locale: Locale, key: PlainKey): Promise<unknown> {
  const config = await createI18nRequestConfig(locale);
  let cursor = config.messages as Record<string, unknown>;
  const path = key.split(".");
  for (const segment of path.slice(0, -1)) {
    cursor = cursor[segment] as Record<string, unknown>;
  }
  return cursor[path[path.length - 1] ?? ""];
}

describe("random command sequences through the routes (section 4 properties, M-1, M-4, A4-10)", () => {
  it("keeps every key's state to itself, one number for the changes, and the page equal to what renders after a publish", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc
          .array(operationArbitrary, { minLength: 1, maxLength: 18 })
          .map((operations) => [...operations, ...CLOSING_SAVE_AND_PUBLISH]),
        async (operations) => {
          freshAccountWorld();
          const world = freshTranslationWorld();
          const { session } = await signedInAdministrator();
          const cookie = session.cookie;

          for (const operation of operations) {
            const before = await viewsOf(cookie);
            const pendingBefore = await pendingOf(cookie);
            const status = await apply(cookie, operation);

            expect(status, JSON.stringify(operation)).toBeLessThan(500);
            if (status === 200) countReached(operation, status);
            const after = await viewsOf(cookie);
            const pending = await pendingOf(cookie);
            const page = await panelOf(cookie);

            // One number, whatever came before.
            expect(pending.count).toBe(pending.changes.length);
            expect(page.pendingCount).toBe(pending.count);
            // Section 4 rule 2: the count never holds a no-op, so no listed text change reads "same text to same text".
            for (const change of pending.changes) {
              if (change.kind === "text") {
                expect(
                  change.after,
                  `${change.locale} ${change.key} is listed with no visible change`,
                ).not.toBe(change.before);
              }
            }

            if (operation.kind === "publish" && status === 200) {
              expect(pending.count).toBe(0);
              expect(pending.newestSequenceNumber).toBe(
                pendingBefore.newestSequenceNumber + 1,
              );
              await expectPublishedAsShown(
                cookie,
                before,
                after,
                pendingBefore.count,
              );
            } else if (
              operation.kind === "restore" ||
              operation.kind === "publish"
            ) {
              continue;
            } else {
              expectIsolation(operation, before, after);
            }
          }

          const audit = world.fake.heldAuditEvents();
          for (const event of audit) {
            expect(JSON.stringify(event.detail)).not.toMatch(
              new RegExp([...WORDS, CLOSING_WORD].join("|")),
            );
          }
        },
      ),
      { numRuns: 25 },
    );
    // A sequence that never published, restored or saved would pass over nothing.
    expect(reached.published).toBeGreaterThan(5);
    expect(reached.restored).toBeGreaterThan(0);
    expect(reached.saved).toBeGreaterThan(50);
  }, 180_000);
});

function countReached(operation: Operation, status: number): void {
  if (status !== 200) return;
  if (operation.kind === "publish") reached.published += 1;
  else if (operation.kind === "restore") reached.restored += 1;
  else reached.saved += 1;
}

async function apply(cookie: string, operation: Operation): Promise<number> {
  switch (operation.kind) {
    case "set":
      return (
        await saveOf(cookie, {
          kind: "set",
          locale: operation.locale,
          key: operation.key,
          text: operation.text,
        })
      ).status;
    case "setToFile":
      return (
        await saveOf(cookie, {
          kind: "set",
          locale: operation.locale,
          key: operation.key,
          text: fileText(operation.locale, operation.key),
        })
      ).status;
    case "reset":
    case "confirm":
    case "keep":
      return (
        await saveOf(cookie, {
          kind: operation.kind,
          locale: operation.locale,
          key: operation.key,
        })
      ).status;
    case "publish":
      return (await publishShown(cookie)).status;
    case "restore": {
      const { versions, pendingCount } = await versionsOf(cookie);
      const target = versions[operation.pick % versions.length];
      if (target === undefined) return 200;
      return (await restoreShown(cookie, target.versionId, pendingCount))
        .status;
    }
  }
}

function expectIsolation(
  operation: Exclude<Operation, { kind: "publish" } | { kind: "restore" }>,
  before: Record<PlainKey, KeyView>,
  after: Record<PlainKey, KeyView>,
): void {
  for (const key of KEYS) {
    if (key === operation.key) continue;
    expect(after[key], `${key} after a command on ${operation.key}`).toEqual(
      before[key],
    );
  }
  const other: Locale = operation.locale === "ro" ? "ru" : "ro";
  expect(
    after[operation.key][other],
    `${other} renders what it did, whatever ${operation.locale} became`,
  ).toBe(before[operation.key][other]);
}

async function expectPublishedAsShown(
  cookie: string,
  before: Record<PlainKey, KeyView>,
  after: Record<PlainKey, KeyView>,
  countBefore: number,
): Promise<void> {
  const versions = await versionsOf(cookie);
  expect(versions.versions[0]?.changeCount).toBe(countBefore);
  const world = currentTranslationWorld();
  const published = world.fake
    .heldAuditEvents()
    .filter((event) => event.action === "translation-published")
    .at(-1);
  expect(published?.detail).toMatchObject({ changeCount: countBefore });
  for (const key of KEYS) {
    expect(after[key].ro, key).toBe(before[key].ro);
    expect(after[key].ru, key).toBe(before[key].ru);
    expect(
      withoutUnpublished(after[key].badges),
      `${key}: badges but Nepublicat`,
    ).toEqual(withoutUnpublished(before[key].badges));
    expect(await renderedLeaf("ro", key), `${key} in ro`).toBe(after[key].ro);
    expect(await renderedLeaf("ru", key), `${key} in ru`).toBe(after[key].ru);
    expect(
      (await expectedOf(cookie, key)).reference,
      `${key}: the reference is stored data`,
    ).toEqual(after[key].reference);
  }
}
