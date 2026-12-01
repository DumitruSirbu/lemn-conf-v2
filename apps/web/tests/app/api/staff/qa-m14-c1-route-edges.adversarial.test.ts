import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PUT as putDraft } from "@/app/api/staff/translations/draft/route";
import { POST as postPreview } from "@/app/api/staff/translations/preview/route";
import { POST as postPublish } from "@/app/api/staff/translations/publish/route";
import { POST as postRestore } from "@/app/api/staff/translations/versions/[id]/restore/route";
import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import {
  draftChangedAudit,
  publishedAudit,
} from "@/lib/server/translations/translation-audit";
import roMessages from "@/messages/ro.json";
import { rowIdOfKey } from "@/translations/catalogue-groups";

import {
  accountRequest,
  captureConsole,
  freshAccountWorld,
  jsonOf,
} from "../../../support/account-world";
import {
  currentTranslationWorld,
  freshTranslationWorld,
} from "../../../support/translation-world";
import {
  panelOf,
  pendingOf,
  publishShown,
  restoreShown,
  saveOf,
  signedInAdministrator,
  versionsOf,
} from "../../../support/translation-routes";
import { catalogueLeaves } from "../../../support/catalogues";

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

// M14 C1: what the route tests of W4 do not reach (their names are in each describe).
//  - a body outside the route's bounds, on all four write routes (A4-12's closed sets are covered; the bounds are not);
//  - a stale entry carried through a publish as written, and made to apply again by „Păstrez editarea mea" (R5, §4 rule 3);
//  - a publish whose complete documents pass 2 MiB although neither the draft nor the published version does (A2-6 as the
//    route meets it);
//  - the audit detail never holding a typed word, over random typed text (A4-4's property, which its test states for one
//    sentinel).

const KEY = "room.title";
const OTHER_KEY = "reviewScreen.callToAction";
const OLD_FILE_TEXT = "An older file text";
const WRITES = ["writeDraft", "publish", "restoreToDraft"];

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

function writesMade() {
  return currentTranslationWorld().calls.filter((call) =>
    WRITES.includes(call),
  );
}

function auditCount() {
  return currentTranslationWorld().fake.heldAuditEvents().length;
}

describe("a body outside the bounds, on every write route (A4-12's neighbours)", () => {
  const ROUTES = [
    {
      name: "the draft",
      send: (cookie: string, json: unknown, contentType?: string | null) =>
        putDraft(
          accountRequest("/api/staff/translations/draft", {
            method: "PUT",
            cookie,
            json,
            ...(contentType === undefined ? {} : { contentType }),
          }),
        ),
    },
    {
      name: "the publish",
      send: (cookie: string, json: unknown, contentType?: string | null) =>
        postPublish(
          accountRequest("/api/staff/translations/publish", {
            method: "POST",
            cookie,
            json,
            ...(contentType === undefined ? {} : { contentType }),
          }),
        ),
    },
    {
      name: "the preview",
      send: (cookie: string, json: unknown, contentType?: string | null) =>
        postPreview(
          accountRequest("/api/staff/translations/preview", {
            method: "POST",
            cookie,
            json,
            ...(contentType === undefined ? {} : { contentType }),
          }),
        ),
    },
    {
      name: "the restore",
      send: (cookie: string, json: unknown, contentType?: string | null) =>
        postRestore(
          accountRequest(
            "/api/staff/translations/versions/translationVersion001/restore",
            {
              method: "POST",
              cookie,
              json,
              ...(contentType === undefined ? {} : { contentType }),
            },
          ),
          { params: Promise.resolve({ id: "translationVersion001" }) },
        ),
    },
  ] as const;

  describe.each(ROUTES)("$name", ({ send }) => {
    it("answers 413 to a body past the bound, and writes nothing", async () => {
      const { session } = await signedInAdministrator();
      const huge = JSON.stringify({ padding: "x".repeat(200 * 1024) });

      const answer = await send(session.cookie, huge);

      expect(answer.status).toBe(413);
      expect(writesMade()).toEqual([]);
      expect(auditCount()).toBe(0);
    });

    it("answers 415 to a body that is not declared JSON, and writes nothing", async () => {
      const { session } = await signedInAdministrator();

      const answer = await send(session.cookie, "{}", "text/plain");

      expect(answer.status).toBe(415);
      expect(writesMade()).toEqual([]);
      expect(auditCount()).toBe(0);
    });

    it.each([
      ["a half-written object", "{"],
      ["an array", "[]"],
      ["a bare string", '"set"'],
      ["null", "null"],
      ["a number", "7"],
    ])(
      "refuses %s with a 400-class answer, and writes nothing",
      async (_n, body) => {
        const { session } = await signedInAdministrator();

        const answer = await send(session.cookie, body);

        expect(answer.status).toBeGreaterThanOrEqual(400);
        expect(answer.status).toBeLessThan(500);
        expect(writesMade()).toEqual([]);
        expect(auditCount()).toBe(0);
      },
    );
  });
});

/** A version the running file's text has moved on from: its entry's base is not what the deploy says now. */
async function publishDocuments(
  planted: Awaited<ReturnType<typeof signedInAdministrator>>,
  ro: Record<string, unknown>,
  changeCount = 1,
) {
  const { fake } = currentTranslationWorld();
  const draft = await fake.readDraft();
  const newest = await fake.readNewestVersionId();
  const result = await fake.publish({
    expectedDraftRevision: draft.draftRevision,
    expectedSequenceNumber: newest.sequenceNumber,
    texts: { ro, ru: {} },
    reviews: {},
    changeCount,
    audit: publishedAudit(
      {
        sessionTokenHash: planted.session.tokenHash,
        idleLifetimeSeconds: IDLE_LIFETIME_SECONDS_BY_ROLE,
      },
      { sequenceNumber: newest.sequenceNumber + 1, changeCount },
    ),
  });
  expect(result.kind).toBe("ok");
}

async function renderedRomanian(key: string): Promise<unknown> {
  const config = await createI18nRequestConfig("ro");
  let cursor = config.messages as Record<string, unknown>;
  const path = key.split(".");
  for (const segment of path.slice(0, -1)) {
    cursor = cursor[segment] as Record<string, unknown>;
  }
  return cursor[path[path.length - 1] ?? ""];
}

describe("a stale entry through a publish (R5, section 4 rule 3)", () => {
  it("is carried into the next version as written, still renders the file text, and still asks for review", async () => {
    const planted = await signedInAdministrator();
    await publishDocuments(planted, {
      [KEY]: { text: "Old live", base: OLD_FILE_TEXT },
    });
    await saveOf(planted.session.cookie, {
      kind: "set",
      locale: "ro",
      key: OTHER_KEY,
      text: "Live call",
    });

    const published = await publishShown(planted.session.cookie);

    expect(published.status).toBe(200);
    const newest = await currentTranslationWorld().fake.readNewestVersionId();
    const stored = await currentTranslationWorld().fake.readVersion(
      newest.versionId,
    );
    expect(
      stored.kind === "found" ? stored.version.texts : undefined,
    ).toMatchObject({
      ro: {
        [KEY]: { text: "Old live", base: OLD_FILE_TEXT },
        [OTHER_KEY]: { text: "Live call" },
      },
    });
    expect(await renderedRomanian(KEY)).toBe(roMessages.room.title);
    expect(await renderedRomanian(OTHER_KEY)).toBe("Live call");
    const page = await panelOf(
      planted.session.cookie,
      `?row=${encodeURIComponent(rowIdOfKey(KEY))}`,
    );
    expect(page.rows[0]?.keys[0]?.badges.ro.reviewReasons).toEqual(["file"]);
  });

  it("counts the stale entry nowhere: the publish that carried it counted one change, its own", async () => {
    const planted = await signedInAdministrator();
    await publishDocuments(planted, {
      [KEY]: { text: "Old live", base: OLD_FILE_TEXT },
    });
    await saveOf(planted.session.cookie, {
      kind: "set",
      locale: "ro",
      key: OTHER_KEY,
      text: "Live call",
    });

    await publishShown(planted.session.cookie);

    const { versions } = await versionsOf(planted.session.cookie);
    expect(versions[0]?.changeCount).toBe(1);
  });

  it("applies again once keeping the edit re-bases it on the file text, and the next request shows the edit", async () => {
    const planted = await signedInAdministrator();
    await publishDocuments(planted, {
      [KEY]: { text: "Old live", base: OLD_FILE_TEXT },
    });

    const kept = await saveOf(planted.session.cookie, {
      kind: "keep",
      locale: "ro",
      key: KEY,
    });
    const published = await publishShown(planted.session.cookie);

    expect(kept.status).toBe(200);
    expect(published.status).toBe(200);
    expect(await renderedRomanian(KEY)).toBe("Old live");
    const page = await panelOf(
      planted.session.cookie,
      `?row=${encodeURIComponent(rowIdOfKey(KEY))}`,
    );
    expect(page.rows[0]?.keys[0]?.badges.ro.reviewReasons).toEqual([]);
  });
});

describe("a publish whose complete documents pass 2 MiB (A2-6, as the route meets it)", () => {
  const LONG_TEXT = "a".repeat(2000);
  const KEYS = catalogueLeaves(roMessages)
    .map(([key]) => key)
    .filter((key) => !key.startsWith("accountMail."));

  it("answers 413 when the draft laid over the newest version is too large, inserting nothing and leaving the draft", async () => {
    const planted = await signedInAdministrator();
    const half = 700;
    const published = Object.fromEntries(
      KEYS.slice(0, half).map((key) => [
        key,
        { text: LONG_TEXT, base: "base" },
      ]),
    );
    await publishDocuments(planted, published);
    const { fake } = currentTranslationWorld();
    const draftBefore = await fake.readDraft();
    const written = await fake.writeDraft({
      expectedDraftRevision: draftBefore.draftRevision,
      changes: {
        texts: {
          ro: Object.fromEntries(
            KEYS.slice(half, half * 2).map((key) => [
              key,
              {
                kind: "set",
                text: LONG_TEXT,
                base: "base",
                by: planted.account.id,
                at: new Date().toISOString(),
              },
            ]),
          ),
          ru: {},
        },
        reviews: {},
      },
      audit: draftChangedAudit(
        {
          sessionTokenHash: planted.session.tokenHash,
          idleLifetimeSeconds: IDLE_LIFETIME_SECONDS_BY_ROLE,
        },
        { locale: "ro", kind: "set", key: KEY },
      ),
    });
    expect(written.kind).toBe("ok");
    const auditBefore = auditCount();
    const newestBefore = await fake.readNewestVersionId();
    const shown = await fake.readDraft();

    const answer = await postPublish(
      accountRequest("/api/staff/translations/publish", {
        method: "POST",
        cookie: planted.session.cookie,
        json: {
          expectedDraftRevision: shown.draftRevision,
          expectedNewestSequenceNumber: newestBefore.sequenceNumber,
        },
      }),
    );

    expect(answer.status).toBe(413);
    expect(await jsonOf(answer)).toEqual({ status: "too-large" });
    expect((await fake.readNewestVersionId()).sequenceNumber).toBe(
      newestBefore.sequenceNumber,
    );
    expect((await fake.readDraft()).draftRevision).toBe(shown.draftRevision);
    expect(auditCount()).toBe(auditBefore);
    expect((await pendingOf(planted.session.cookie)).count).toBeGreaterThan(0);
  });
});

describe("the audit detail never holds a typed word (A4-4, as a property)", () => {
  it("holds none of a random typed text, accepted or refused, in either language", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ unit: "binary", minLength: 1, maxLength: 60 }),
        fc.constantFrom("ro", "ru"),
        async (typed, locale) => {
          freshAccountWorld();
          freshTranslationWorld();
          const { session } = await signedInAdministrator();
          const marker = `ZQXJ${typed}`;

          await saveOf(session.cookie, {
            kind: "set",
            locale,
            key: KEY,
            text: marker,
          });

          for (const event of currentTranslationWorld().fake.heldAuditEvents()) {
            const detail = JSON.stringify(event.detail);
            expect(detail).not.toContain("ZQXJ");
            expect(detail).not.toContain(marker);
            expect(Object.keys(event.detail).sort()).toEqual([
              "key",
              "kind",
              "locale",
            ]);
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("an entry that says what the file says (an inert entry) is not a change when it is taken away (section 4 rule 2)", () => {
  // CONTESTED READING, left red for the coordinator (C1). An administrator who typed the file's own text and published it
  // has stored an entry that renders the file text. Restoring version 1 then lists a `reset` of that entry whose "before" and
  // "after" are the same word, and the publish button counts it. Section 4 rule 2 says the count "never counts a no-op"
  // (stated about a `set`); rule 11 says a restore of version 1 puts a `reset` for every published entry, and this entry is
  // published. If the owner reads rule 11 as winning, delete this test; if rule 2, the fix is in
  // `countPublishableChanges` (text-status.ts) and the restore's draft.
  it("lists no text change whose text before is its text after, after version 1 is restored over such an entry", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "A different room",
    });
    await publishShown(session.cookie);
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: roMessages.room.title,
    });
    await publishShown(session.cookie);
    const versionOne = (await versionsOf(session.cookie)).versions.find(
      (version) => version.sequenceNumber === 1,
    );

    const restored = await restoreShown(
      session.cookie,
      versionOne?.versionId ?? "",
    );

    expect(restored.status).toBe(200);
    const pending = await pendingOf(session.cookie);
    const noOps = pending.changes.filter(
      (change) => change.kind === "text" && change.before === change.after,
    );
    expect(noOps).toEqual([]);
  });
});
