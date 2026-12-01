import fs from "node:fs";
import fsPromises from "node:fs/promises";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STAFF_TRANSLATION_PUBLISH_BY_ACCOUNT_POLICY,
  STAFF_TRANSLATION_PUBLISH_PER_ACCOUNT_HOUR_FIGURE,
  STAFF_TRANSLATION_RESTORE_BY_ACCOUNT_POLICY,
  STAFF_TRANSLATION_RESTORE_PER_ACCOUNT_HOUR_FIGURE,
} from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

import {
  captureConsole,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
} from "../../../support/account-world";
import { signedInAs } from "../../../support/staff-world";
import {
  currentTranslationWorld,
  freshTranslationWorld,
} from "../../../support/translation-world";
import {
  panelOf,
  pendingOf,
  publish,
  publishShown,
  restore,
  restoreShown,
  saveOf,
  signedInAdministrator,
  versionsOf,
} from "../../../support/translation-routes";

const getRootLocale = vi.hoisted(() => vi.fn());
const connection = vi.hoisted(() => vi.fn(() => Promise.resolve()));
const cacheCalls = vi.hoisted(() => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: vi.fn(),
}));

vi.mock("next/root-params", () => ({ locale: getRootLocale }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection,
}));
vi.mock("next/cache", () => cacheCalls);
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

// `POST /api/staff/translations/publish` and `…/versions/{id}/restore` through the real routes, limiter, services and the
// real request config, over the fake translation store (M14 W4 items 2 and 5; A4-5, A4-6, A4-7, A4-10, A4-11).

const KEY = "room.title";
const OTHER_KEY = "reviewScreen.callToAction";

beforeEach(() => {
  freshAccountWorld();
  freshTranslationWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  // The loader reads the store here: the unit suite's files-only flag is off for this file.
  vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", undefined);
  getRootLocale.mockReset();
  connection.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function newestOf() {
  return currentTranslationWorld().port.readNewestVersionId();
}

async function newestDocuments() {
  const world = currentTranslationWorld();
  const newest = await world.fake.readNewestVersionId();
  const found = await world.fake.readVersion(newest.versionId);
  if (found.kind !== "found") throw new Error("no newest version");
  return found.version;
}

async function renderedBy(locale: "ro" | "ru") {
  const config = await createI18nRequestConfig(locale);
  return config.messages as typeof roMessages;
}

async function draftEmpty() {
  const draft = await currentTranslationWorld().fake.readDraft();
  return JSON.stringify(draft.changes);
}

describe("A4-1 who may publish", () => {
  it.each([
    ["an operator", { role: "operator" }],
    ["a client", { role: "client" }],
  ] as const)("refuses %s and inserts nothing", async (_who, caller) => {
    const { session } = await signedInAs(caller);

    const answer = await publish(session.cookie, {
      expectedDraftRevision: "0",
      expectedNewestSequenceNumber: 1,
    });

    expect(answer.status).toBe(403);
    expect((await newestOf()).sequenceNumber).toBe(1);
    expect(currentTranslationWorld().fake.heldAuditEvents()).toEqual([]);
  });
});

describe("a publish", () => {
  it("stores the complete documents as the next version, empties the draft and writes one audit row", async () => {
    const { account, session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ru",
      key: KEY,
      text: "Живая комната",
    });
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: OTHER_KEY,
      text: "Live call",
    });

    const answer = await publishShown(session.cookie);

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({
      status: "published",
      sequenceNumber: 2,
      changeCount: 3,
    });
    const version = await newestDocuments();
    expect(version.sequenceNumber).toBe(2);
    expect(version.changeCount).toBe(3);
    expect(version.publishedByAccountId).toBe(account.id);
    expect(Object.keys((version.texts as { ro: object }).ro).sort()).toEqual(
      [KEY, OTHER_KEY].sort(),
    );
    expect((version.texts as { ro: Record<string, unknown> }).ro[KEY]).toEqual({
      text: "Live room",
      base: roMessages.room.title,
    });
    expect(Object.keys(version.reviews as object).sort()).toEqual(
      [KEY, OTHER_KEY].sort(),
    );
    expect(JSON.stringify(version.texts)).not.toContain(account.id);
    expect(await draftEmpty()).toBe("{}");
    const published = currentTranslationWorld()
      .fake.heldAuditEvents()
      .filter((event) => event.action === "translation-published");
    expect(published).toHaveLength(1);
    expect(published[0]?.detail).toEqual({ sequenceNumber: 2, changeCount: 3 });
  });

  it("carries the older entries into the next version: a version is the whole overlay, never the delta", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });
    await publishShown(session.cookie);
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ru",
      key: OTHER_KEY,
      text: "Живой вызов",
    });

    await publishShown(session.cookie);

    const version = await newestDocuments();
    const texts = version.texts as {
      ro: Record<string, unknown>;
      ru: Record<string, unknown>;
    };
    expect(Object.keys(texts.ro)).toEqual([KEY]);
    expect(Object.keys(texts.ru)).toEqual([OTHER_KEY]);
  });
});

describe("A4-5 live on publish", () => {
  it("renders the new text of the language on the very next request, through the real request config, touching nothing else", async () => {
    const { session } = await signedInAdministrator();
    const fetched = vi.spyOn(globalThis, "fetch");
    const writes = [
      vi.spyOn(fs, "writeFileSync"),
      vi.spyOn(fs, "appendFileSync"),
      vi.spyOn(fsPromises, "writeFile"),
      vi.spyOn(fsPromises, "appendFile"),
    ];
    expect((await renderedBy("ro")).room.title).toBe(roMessages.room.title);
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ru",
      key: KEY,
      text: "Живая комната",
    });
    // A draft is not live.
    expect((await renderedBy("ro")).room.title).toBe(roMessages.room.title);

    const answer = await publishShown(session.cookie);

    expect(answer.status).toBe(200);
    expect((await renderedBy("ro")).room.title).toBe("Live room");
    expect((await renderedBy("ru")).room.title).toBe("Живая комната");
    expect((await renderedBy("ru")).configure.step).toBe(
      ruMessages.configure.step,
    );
    expect(Object.values(cacheCalls).flatMap((spy) => spy.mock.calls)).toEqual(
      [],
    );
    expect(writes.flatMap((spy) => spy.mock.calls as unknown[])).toEqual([]);
    expect(fetched).not.toHaveBeenCalled();
  });
});

describe("A4-6 restore, and version 1", () => {
  it("restores version 1 into the draft as a reset of every published text, and publishing it renders the files everywhere", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ru",
      key: OTHER_KEY,
      text: "Живой вызов",
    });
    await publishShown(session.cookie);
    const first = (await versionsOf(session.cookie)).versions.find(
      (version) => version.sequenceNumber === 1,
    );

    const restored = await restoreShown(session.cookie, first?.versionId ?? "");

    expect(restored.status).toBe(200);
    expect(await jsonOf(restored)).toMatchObject({
      status: "restored",
      fromSequenceNumber: 1,
    });
    expect((await renderedBy("ro")).room.title).toBe("Live room");
    const { changes } = await pendingOf(session.cookie);
    expect(
      changes.map((change) => `${change.locale}:${change.key}`).sort(),
    ).toEqual([`ro:${KEY}`, `ru:${OTHER_KEY}`].sort());

    await publishShown(session.cookie);

    const version = await newestDocuments();
    expect(version.sequenceNumber).toBe(3);
    expect(version.texts).toEqual({ ro: {}, ru: {} });
    expect(version.reviews).toEqual({});
    expect((await renderedBy("ro")).room.title).toBe(roMessages.room.title);
    expect((await renderedBy("ru")).reviewScreen.callToAction).toBe(
      ruMessages.reviewScreen.callToAction,
    );
  });

  it("writes `translation-restored-to-draft` with the version it came from, and never publishes", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });
    await publishShown(session.cookie);
    const first = (await versionsOf(session.cookie)).versions.find(
      (version) => version.sequenceNumber === 1,
    );

    await restoreShown(session.cookie, first?.versionId ?? "");

    const restoredRows = currentTranslationWorld()
      .fake.heldAuditEvents()
      .filter((event) => event.action === "translation-restored-to-draft");
    expect(restoredRows.map((event) => event.detail)).toEqual([
      { fromSequenceNumber: 1 },
    ]);
    expect((await newestOf()).sequenceNumber).toBe(2);
  });

  it("replaces pending changes only when the request names how many it will drop", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });
    await publishShown(session.cookie);
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: OTHER_KEY,
      text: "Live call",
    });
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ru",
      key: OTHER_KEY,
      text: "Живой вызов",
    });
    const first = (await versionsOf(session.cookie)).versions.find(
      (version) => version.sequenceNumber === 1,
    );
    const id = first?.versionId ?? "";

    const none = await restoreShown(session.cookie, id);
    const wrong = await restoreShown(session.cookie, id, 1);
    const right = await restoreShown(session.cookie, id, 2);

    expect(none.status).toBe(409);
    expect(await jsonOf(none)).toEqual({
      status: "confirm-required",
      pendingCount: 2,
    });
    expect(wrong.status).toBe(409);
    expect(right.status).toBe(200);
    const { changes } = await pendingOf(session.cookie);
    expect(changes.map((change) => change.key)).toEqual([KEY]);
  });
});

describe("A4-7 back to the files", () => {
  it("removes the key's entry from the next version when the reset to the file text is saved and published", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: OTHER_KEY,
      text: "Live call",
    });
    await publishShown(session.cookie);

    await saveOf(session.cookie, { kind: "reset", locale: "ro", key: KEY });
    await publishShown(session.cookie);

    const texts = (await newestDocuments()).texts as {
      ro: Record<string, unknown>;
    };
    expect(Object.keys(texts.ro)).toEqual([OTHER_KEY]);
    expect((await renderedBy("ro")).room.title).toBe(roMessages.room.title);
  });
});

describe("A4-10 one number", () => {
  it("is the same in the publish button, the publish dialog's list, the stored count and the audit row, a confirm included", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });
    await publishShown(session.cookie);
    // Romanian changed and Russian was not looked at: Russian is flagged, and accepting it is one change.
    await saveOf(session.cookie, { kind: "confirm", locale: "ru", key: KEY });
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ru",
      key: OTHER_KEY,
      text: "Живой вызов",
    });

    const page = await panelOf(session.cookie);
    const pending = await pendingOf(session.cookie);

    expect(page.pendingCount).toBe(2);
    expect(pending.count).toBe(2);
    expect(pending.changes).toHaveLength(2);
    expect(
      pending.changes.find((change) => change.kind === "confirm"),
    ).toMatchObject({ key: KEY, locale: "ru" });
    const answer = await publishShown(session.cookie);
    expect(await jsonOf(answer)).toMatchObject({ changeCount: 2 });
    expect((await newestDocuments()).changeCount).toBe(2);
    const audit = currentTranslationWorld().fake.heldAuditEvents().at(-1);
    expect(audit?.detail).toEqual({ sequenceNumber: 3, changeCount: 2 });
  });

  it("counts a confirm beside a text change of its own key in the button, the list, the stored count and the audit row", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });
    await publishShown(session.cookie);
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room again",
    });
    await saveOf(session.cookie, { kind: "confirm", locale: "ru", key: KEY });

    const page = await panelOf(session.cookie);
    const pending = await pendingOf(session.cookie);

    expect(page.pendingCount).toBe(2);
    expect(pending.count).toBe(2);
    expect(pending.changes.map((change) => change.kind).sort()).toEqual([
      "confirm",
      "text",
    ]);
    expect(
      pending.changes.find((change) => change.kind === "confirm"),
    ).toMatchObject({ key: KEY, locale: "ru" });
    const answer = await publishShown(session.cookie);
    expect(await jsonOf(answer)).toMatchObject({ changeCount: 2 });
    const audit = currentTranslationWorld().fake.heldAuditEvents().at(-1);
    expect(audit?.detail).toEqual({ sequenceNumber: 3, changeCount: 2 });
  });

  it("does not count the reference a text change wrote as a change of its own", async () => {
    const { session } = await signedInAdministrator();

    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });

    const page = await panelOf(session.cookie);
    expect(page.pendingCount).toBe(1);
    expect((await pendingOf(session.cookie)).changes).toHaveLength(1);
  });

  it("lists who made each change by the account's e-mail, and what it was before and after", async () => {
    const { account, session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });

    const { changes } = await pendingOf(session.cookie);

    expect(changes).toEqual([
      {
        kind: "text",
        key: KEY,
        locale: "ro",
        before: roMessages.room.title,
        after: "Live room",
        who: account.email,
      },
    ]);
  });
});

describe("A4-11 [sec S1, S2] what a publish and a restore expect", () => {
  it("refuses a publish whose draft revision is older than the draft, and inserts nothing", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });
    const shown = (await pendingOf(session.cookie)).draftRevision;
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: OTHER_KEY,
      text: "Live call",
    });
    const auditBefore = currentTranslationWorld().fake.heldAuditEvents().length;

    const answer = await publish(session.cookie, {
      expectedDraftRevision: shown,
      expectedNewestSequenceNumber: 1,
    });

    expect(answer.status).toBe(409);
    expect(await jsonOf(answer)).toEqual({ status: "changed-meanwhile" });
    expect((await newestOf()).sequenceNumber).toBe(1);
    expect(currentTranslationWorld().fake.heldAuditEvents()).toHaveLength(
      auditBefore,
    );
  });

  it("refuses a publish that names an older newest version than the one live, inserting nothing", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });
    const shown = await pendingOf(session.cookie);
    const auditBefore = currentTranslationWorld().fake.heldAuditEvents().length;

    const answer = await publish(session.cookie, {
      expectedDraftRevision: shown.draftRevision,
      expectedNewestSequenceNumber: shown.newestSequenceNumber + 1,
    });

    expect(answer.status).toBe(409);
    expect(await jsonOf(answer)).toEqual({ status: "changed-meanwhile" });
    expect((await newestOf()).sequenceNumber).toBe(shown.newestSequenceNumber);
    expect(currentTranslationWorld().fake.heldAuditEvents()).toHaveLength(
      auditBefore,
    );
  });

  it.each([[0], [-1], [1.5], ["1"], [undefined]])(
    "refuses a publish naming %j as the newest number with a 400-class answer",
    async (newest) => {
      const { session } = await signedInAdministrator();
      const shown = await pendingOf(session.cookie);

      const answer = await publish(session.cookie, {
        expectedDraftRevision: shown.draftRevision,
        expectedNewestSequenceNumber: newest,
      });

      expect(answer.status).toBe(400);
    },
  );

  it("refuses a publish of an empty draft, inserting nothing and writing no audit row", async () => {
    const { session } = await signedInAdministrator();

    const answer = await publishShown(session.cookie);

    expect(answer.status).toBe(409);
    expect(await jsonOf(answer)).toEqual({ status: "nothing-to-publish" });
    expect((await newestOf()).sequenceNumber).toBe(1);
    expect(currentTranslationWorld().fake.heldAuditEvents()).toEqual([]);
  });

  it("refuses a publish after the draft was emptied by another publish, so the same dialog cannot publish twice", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });
    const shown = (await pendingOf(session.cookie)).draftRevision;

    const first = await publish(session.cookie, {
      expectedDraftRevision: shown,
      expectedNewestSequenceNumber: 1,
    });
    const second = await publish(session.cookie, {
      expectedDraftRevision: shown,
      expectedNewestSequenceNumber: 1,
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect((await newestOf()).sequenceNumber).toBe(2);
  });

  it("changes nothing for a restore whose draft revision or newest number is no longer the one shown", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });
    await publishShown(session.cookie);
    const shown = await versionsOf(session.cookie);
    const first =
      shown.versions.find((version) => version.sequenceNumber === 1)
        ?.versionId ?? "";
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: OTHER_KEY,
      text: "Live call",
    });
    const before = await currentTranslationWorld().fake.readDraft();
    const auditBefore = currentTranslationWorld().fake.heldAuditEvents().length;

    const staleDraft = await restore(session.cookie, first, {
      expectedDraftRevision: shown.draftRevision,
      expectedNewestSequenceNumber: shown.newestSequenceNumber,
      confirmDropped: 1,
    });
    const staleNewest = await restore(session.cookie, first, {
      expectedDraftRevision: before.draftRevision,
      expectedNewestSequenceNumber: shown.newestSequenceNumber - 1,
      confirmDropped: 1,
    });

    expect([staleDraft.status, staleNewest.status]).toEqual([409, 409]);
    expect(await jsonOf(staleDraft)).toEqual({ status: "changed-meanwhile" });
    expect(await currentTranslationWorld().fake.readDraft()).toEqual(before);
    expect(currentTranslationWorld().fake.heldAuditEvents()).toHaveLength(
      auditBefore,
    );
  });

  it("answers 404 to a version that is not there, whatever the shape of its id", async () => {
    const { session } = await signedInAdministrator();
    const shown = await versionsOf(session.cookie);
    const body = {
      expectedDraftRevision: shown.draftRevision,
      expectedNewestSequenceNumber: shown.newestSequenceNumber,
    };

    const unknown = await restore(session.cookie, "A".repeat(21), body);
    const malformed = await restore(session.cookie, "..%2F..", body);

    expect([unknown.status, malformed.status]).toEqual([404, 404]);
  });
});

describe("the publish and restore buckets", () => {
  it("answers 429 to the 11th publish of an hour, and counts it nowhere else", async () => {
    const { session } = await signedInAdministrator();
    const name = STAFF_TRANSLATION_PUBLISH_BY_ACCOUNT_POLICY.name;
    limiterLedger.preload(
      name,
      STAFF_TRANSLATION_PUBLISH_PER_ACCOUNT_HOUR_FIGURE - 1,
    );
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });

    const tenth = await publishShown(session.cookie);
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: OTHER_KEY,
      text: "Live call",
    });
    const eleventh = await publishShown(session.cookie);

    expect(STAFF_TRANSLATION_PUBLISH_PER_ACCOUNT_HOUR_FIGURE).toBe(10);
    expect(tenth.status).toBe(200);
    expect(eleventh.status).toBe(429);
    expect((await newestOf()).sequenceNumber).toBe(2);
  });

  it("answers 429 to the 11th restore of an hour", async () => {
    const { session } = await signedInAdministrator();
    const name = STAFF_TRANSLATION_RESTORE_BY_ACCOUNT_POLICY.name;
    limiterLedger.preload(
      name,
      STAFF_TRANSLATION_RESTORE_PER_ACCOUNT_HOUR_FIGURE - 1,
    );
    const first =
      (await versionsOf(session.cookie)).versions[0]?.versionId ?? "";

    const tenth = await restoreShown(session.cookie, first);
    const eleventh = await restoreShown(session.cookie, first);

    expect(STAFF_TRANSLATION_RESTORE_PER_ACCOUNT_HOUR_FIGURE).toBe(10);
    expect(tenth.status).toBe(200);
    expect(eleventh.status).toBe(429);
  });

  it("refuses a publish with 503 when its bucket cannot be counted, inserting nothing", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Live room",
    });
    const shown = (await pendingOf(session.cookie)).draftRevision;
    limiterLedger.unavailable.add(
      STAFF_TRANSLATION_PUBLISH_BY_ACCOUNT_POLICY.name,
    );

    const answer = await publish(session.cookie, {
      expectedDraftRevision: shown,
      expectedNewestSequenceNumber: 1,
    });

    expect(answer.status).toBe(503);
    expect((await newestOf()).sequenceNumber).toBe(1);
  });
});
