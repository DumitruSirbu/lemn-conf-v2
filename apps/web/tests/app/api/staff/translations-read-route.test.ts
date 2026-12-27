import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  GET as getPanel,
  HEAD as headPanel,
} from "@/app/api/staff/translations/route";
import { HEAD as headPreview } from "@/app/api/staff/translations/preview/route";
import {
  GET as getVersions,
  HEAD as headVersions,
} from "@/app/api/staff/translations/versions/route";
import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import {
  STAFF_TRANSLATION_PREVIEW_BY_ACCOUNT_POLICY,
  STAFF_TRANSLATION_PREVIEW_PER_ACCOUNT_HOUR_FIGURE,
  STAFF_TRANSLATIONS_READ_BY_ACCOUNT_POLICY,
  STAFF_TRANSLATIONS_READ_PER_ACCOUNT_HOUR_FIGURE,
} from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import { publishedAudit } from "@/lib/server/translations/translation-audit";
import { PREVIEW_TOKEN } from "@/lib/server/translations/translation-mail-preview";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";
import { GROUP_IDS, groupOfKey } from "@/translations/catalogue-groups";
import { PANEL_PAGE_SIZE } from "@/translations/panel-wire";

import {
  accountRequest,
  captureConsole,
  currentAccountWorld,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
} from "../../../support/account-world";
import { LEMNARIA } from "../../../lib/server/organization/directory-for-tests";
import { useOrganizationDirectory } from "../../../support/request-world";
import { signedInAs } from "../../../support/staff-world";
import {
  currentTranslationWorld,
  freshTranslationWorld,
} from "../../../support/translation-world";
import {
  panelOf,
  pendingOf,
  preview,
  publishShown,
  readPanel,
  saveOf,
  signedInAdministrator,
  versionsOf,
} from "../../../support/translation-routes";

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

// `GET /api/staff/translations`, `GET …/versions` and `POST …/preview` through the real routes, limiter, read model and
// the real mail builder, over the fake translation store (M14 W4 items 3 to 5; A4-9, A4-13). Viewing writes no audit row.

const KEY = "room.title";
const MAIL = "accountMail.confirmEmail";
const READ_POLICY = STAFF_TRANSLATIONS_READ_BY_ACCOUNT_POLICY.name;
const PREVIEW_POLICY = STAFF_TRANSLATION_PREVIEW_BY_ACCOUNT_POLICY.name;
const OLD_FILE_TEXT = "An older file text";
const WRITE_METHODS = ["writeDraft", "publish", "restoreToDraft"];

beforeEach(() => {
  freshAccountWorld();
  freshTranslationWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Planted = Awaited<ReturnType<typeof signedInAdministrator>>;

/** Publishes one version holding the given texts of Romanian, as a hand-built version would; the service is not used. */
async function publishDocuments(planted: Planted, ro: Record<string, unknown>) {
  const { fake } = currentTranslationWorld();
  const draft = await fake.readDraft();
  const newest = await fake.readNewestVersionId();
  const result = await fake.publish({
    expectedDraftRevision: draft.draftRevision,
    expectedSequenceNumber: newest.sequenceNumber,
    texts: { ro, ru: {} },
    reviews: {},
    changeCount: 1,
    audit: publishedAudit(
      {
        sessionTokenHash: planted.session.tokenHash,
        idleLifetimeSeconds: IDLE_LIFETIME_SECONDS_BY_ROLE,
      },
      { sequenceNumber: newest.sequenceNumber + 1, changeCount: 1 },
    ),
  });
  expect(result.kind).toBe("ok");
}

/** A version the running file's text has moved on from: the entry's base is not what the deploy says now. */
function publishEntryWithOldBase(planted: Planted) {
  return publishDocuments(planted, {
    [KEY]: { text: "Old live", base: OLD_FILE_TEXT },
  });
}

function auditCount() {
  return currentTranslationWorld().fake.heldAuditEvents().length;
}

function countedIn(policyName: string) {
  return limiterLedger.counted.filter((counted) => counted === policyName)
    .length;
}

function writesMade() {
  return currentTranslationWorld().calls.filter((call) =>
    WRITE_METHODS.includes(call),
  );
}

function readVersions(cookie: string, search = "") {
  return getVersions(
    accountRequest("/api/staff/translations/versions", { cookie, search }),
  );
}

describe("A4-9 who may read, and what a read costs", () => {
  it.each([
    ["an operator", { role: "operator" }, 403],
    ["a client", { role: "client" }, 403],
    [
      "an administrator whose address is not confirmed",
      { role: "administrator", isVerified: false },
      403,
    ],
  ] as const)("refuses %s", async (_who, caller, status) => {
    const { session } = await signedInAs(caller);

    expect((await readPanel(session.cookie)).status).toBe(status);
    expect((await readPanel(session.cookie, "?view=pending")).status).toBe(
      status,
    );
    expect((await readVersions(session.cookie)).status).toBe(status);
  });

  it("refuses a request with no session", async () => {
    expect((await readPanel("")).status).toBe(401);
    expect((await readVersions("")).status).toBe(401);
  });

  it("refuses a cross-site read before it reads anything", async () => {
    const { session } = await signedInAdministrator();
    const calls = currentTranslationWorld().calls.length;

    const answer = await getPanel(
      accountRequest("/api/staff/translations", {
        cookie: session.cookie,
        secFetchSite: "cross-site",
      }),
    );

    expect(answer.status).toBe(403);
    expect(currentTranslationWorld().calls).toHaveLength(calls);
  });

  it("writes no audit row and no draft for a page, a dialog list or a versions list, and counts each in the read bucket", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
    });
    const auditBefore = auditCount();
    const world = currentTranslationWorld();
    const revisionBefore = (await world.fake.readDraft()).draftRevision;
    limiterLedger.counted.length = 0;
    world.calls.length = 0;

    await panelOf(session.cookie);
    await pendingOf(session.cookie);
    await versionsOf(session.cookie);

    expect(auditCount()).toBe(auditBefore);
    expect((await world.fake.readDraft()).draftRevision).toBe(revisionBefore);
    expect(countedIn(READ_POLICY)).toBe(3);
    expect(writesMade()).toEqual([]);
  });

  it("counts the 300th read and answers 429 to the 301st", async () => {
    const { session } = await signedInAdministrator();
    limiterLedger.preload(
      READ_POLICY,
      STAFF_TRANSLATIONS_READ_PER_ACCOUNT_HOUR_FIGURE - 1,
    );

    const last = await readPanel(session.cookie);
    const over = await readPanel(session.cookie);

    expect(STAFF_TRANSLATIONS_READ_PER_ACCOUNT_HOUR_FIGURE).toBe(300);
    expect(last.status).toBe(200);
    expect(over.status).toBe(429);
    expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("answers 503 and reads nothing when the bucket cannot be counted", async () => {
    const { session } = await signedInAdministrator();
    limiterLedger.unavailable.add(READ_POLICY);
    currentTranslationWorld().calls.length = 0;

    const answer = await readPanel(session.cookie);

    expect(answer.status).toBe(503);
    expect(currentTranslationWorld().calls).toEqual([]);
  });

  it("answers 503 with no detail when the store fails", async () => {
    const { session } = await signedInAdministrator();
    currentTranslationWorld().failWith = new Error(
      "connection string leaked: postgres://secret",
    );

    const answer = await readPanel(session.cookie);

    expect(answer.status).toBe(503);
    expect(JSON.stringify(await jsonOf(answer))).not.toContain("secret");
  });

  it.each([
    ["the panel", headPanel],
    ["the preview", headPreview],
    ["the versions list", headVersions],
  ] as const)(
    "answers a HEAD of %s with 405 and reads nothing",
    (_route, head) => {
      const calls = currentTranslationWorld().calls.length;

      expect(head().status).toBe(405);
      expect(currentTranslationWorld().calls).toHaveLength(calls);
    },
  );
});

describe("the read model", () => {
  it("lists the deployed keys' rows 100 to a page, and the pages add up", async () => {
    const { session } = await signedInAdministrator();

    const first = await panelOf(session.cookie);
    const second = await panelOf(session.cookie, "?page=2");
    const lastPage = Math.ceil(first.total / PANEL_PAGE_SIZE);
    const beyond = await panelOf(
      session.cookie,
      `?page=${String(lastPage + 1)}`,
    );

    expect(first.pageSize).toBe(PANEL_PAGE_SIZE);
    expect(first.rows).toHaveLength(PANEL_PAGE_SIZE);
    expect(first.total).toBeGreaterThan(PANEL_PAGE_SIZE);
    expect(first.counts.all).toBe(first.total);
    expect(second.rows[0]?.id).not.toBe(first.rows[0]?.id);
    expect(beyond.rows).toEqual([]);
    expect(beyond.total).toBe(first.total);
  });

  it("shows a catalogue key with its two texts, the deploy's own, and no badge", async () => {
    const { session } = await signedInAdministrator();

    const page = await panelOf(session.cookie, `?row=${KEY}`);

    expect(page.rows).toHaveLength(1);
    const [row] = page.rows;
    expect(row?.kind).toBe("text");
    expect(row?.keys[0]?.texts).toEqual({
      ro: roMessages.room.title,
      ru: ruMessages.room.title,
    });
    expect(row?.badges).toEqual({
      isUnpublished: false,
      reviewReasons: [],
      isMissing: false,
    });
    expect(
      row?.where.startsWith(
        `${roMessages.staffTranslations.groups[groupOfKey(KEY)]} `,
      ),
    ).toBe(true);
    expect(page.pendingCount).toBe(0);
  });

  it("opens an account e-mail as one row of its four texts, and an unknown row as none", async () => {
    const { session } = await signedInAdministrator();

    const mail = await panelOf(session.cookie, `?row=${MAIL}`);
    const unknown = await panelOf(session.cookie, "?row=room.nothing");

    expect(mail.rows).toHaveLength(1);
    expect(mail.rows[0]?.kind).toBe("mail");
    expect(mail.rows[0]?.keys.map((key) => key.key)).toEqual(
      ["subject", "intro", "action", "note"].map((field) => `${MAIL}.${field}`),
    );
    expect(unknown.rows).toEqual([]);
  });

  it("filters by group, and every row it returns belongs to that group", async () => {
    const { session } = await signedInAdministrator();
    const group = groupOfKey(KEY);

    const first = await panelOf(session.cookie, `?group=${group}`);
    // The group is read to its last page: a group larger than one page (M21 W5 S9's strings took `room` past it) holds
    // its key on whichever page the catalogue's order puts it.
    const lastPage = Math.ceil(first.total / PANEL_PAGE_SIZE);
    const later = await Promise.all(
      Array.from({ length: lastPage - 1 }, (_unused, index) =>
        panelOf(session.cookie, `?group=${group}&page=${String(index + 2)}`),
      ),
    );
    const rows = [first, ...later].flatMap((page) => page.rows);

    expect(GROUP_IDS).toContain(group);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBe(first.total);
    expect(rows.every((row) => row.group === group)).toBe(true);
    expect(rows.some((row) => row.id === KEY)).toBe(true);
  });

  it("answers no row for the Catalog source, which joins later", async () => {
    const { session } = await signedInAdministrator();

    const page = await panelOf(session.cookie, "?source=catalog");

    expect(page.rows).toEqual([]);
    expect(page.counts).toEqual({
      all: 0,
      unpublished: 0,
      review: 0,
      missing: 0,
    });
  });

  it("finds a row by its key, its text in either language, whatever the case or the diacritic", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: `C${String.fromCodePoint(0x103)}min nou`,
    });

    const byKey = await panelOf(session.cookie, "?q=ROOM.TITLE");
    const byDiacritic = await panelOf(session.cookie, "?q=CAMIN%20NOU");
    const byRussian = await panelOf(
      session.cookie,
      `?q=${encodeURIComponent(ruMessages.room.title.toUpperCase())}`,
    );

    expect(byKey.rows.some((row) => row.id === KEY)).toBe(true);
    expect(byDiacritic.rows.map((row) => row.id)).toEqual([KEY]);
    expect(byRussian.rows.some((row) => row.id === KEY)).toBe(true);
  });

  it("counts the status filter after the search and before the status, so the tabs add up whatever is chosen", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
    });

    const all = await panelOf(session.cookie, "?q=room.title");
    const unpublished = await panelOf(
      session.cookie,
      "?q=room.title&status=unpublished",
    );
    const missing = await panelOf(
      session.cookie,
      "?q=room.title&status=missing",
    );

    expect(unpublished.counts).toEqual(all.counts);
    expect(all.counts.unpublished).toBe(1);
    expect(unpublished.rows.map((row) => row.id)).toEqual([KEY]);
    expect(unpublished.total).toBe(1);
    expect(missing.rows).toEqual([]);
    expect(missing.counts.all).toBe(all.counts.all);
  });

  it("shows the other language as needing review after an edit, with the two texts of the block", async () => {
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

    const page = await panelOf(session.cookie, `?row=${KEY}&status=review`);

    const view = page.rows[0]?.keys[0];
    expect(view?.badges.ru.reviewReasons).toEqual(["other-language"]);
    expect(view?.review.ru?.other).toEqual({
      language: "ro",
      before: roMessages.room.title,
      now: "Live room again",
    });
    expect(view?.review.ro).toBeNull();
    expect(page.counts.review).toBe(1);
  });

  it("shows a text whose file moved on as needing review, with the file's text before, now and the edit", async () => {
    const planted = await signedInAdministrator();
    await publishEntryWithOldBase(planted);

    const page = await panelOf(planted.session.cookie, `?row=${KEY}`);

    const view = page.rows[0]?.keys[0];
    expect(view?.texts.ro).toBe(roMessages.room.title);
    expect(view?.badges.ro.reviewReasons).toEqual(["file"]);
    expect(view?.review.ro?.file).toEqual({
      before: OLD_FILE_TEXT,
      now: roMessages.room.title,
      mine: "Old live",
    });
    expect(page.rows[0]?.badges.reviewReasons).toEqual(["file"]);
    const reviewing = await panelOf(planted.session.cookie, "?status=review");
    expect(reviewing.rows.map((row) => row.id)).toEqual([KEY]);
  });

  it("never shows a key only the store holds: the rows are the deploy's keys", async () => {
    const planted = await signedInAdministrator();
    await publishDocuments(planted, {
      "gone.key": { text: "Orphan text", base: "Orphan base" },
    });

    const byText = await panelOf(planted.session.cookie, "?q=orphan");
    const byKey = await panelOf(planted.session.cookie, "?q=gone.key");

    expect(byText.rows).toEqual([]);
    expect(JSON.stringify(byKey)).not.toContain("Orphan");
  });

  it("words the groups in the language the page asks for", async () => {
    const { session } = await signedInAdministrator();
    const group = groupOfKey(KEY);

    const ro = await panelOf(session.cookie, `?row=${KEY}`);
    const ru = await panelOf(session.cookie, `?row=${KEY}&uiLocale=ru`);

    expect(ro.rows[0]?.groupLabel).toBe(
      roMessages.staffTranslations.groups[group],
    );
    expect(ru.rows[0]?.groupLabel).toBe(
      ruMessages.staffTranslations.groups[group],
    );
    expect(ru.rows[0]?.groupLabel).not.toBe(ro.rows[0]?.groupLabel);
  });

  it.each([
    ["an unknown parameter", "?sort=asc"],
    ["a repeated parameter", "?page=1&page=2"],
    ["page 0", "?page=0"],
    ["a page that is not a number", "?page=abc"],
    ["a page past the bound", "?page=100001"],
    ["an unknown group", "?group=everything"],
    ["an unknown status", "?status=done"],
    ["an unknown source", "?source=web"],
    ["an unknown view", "?view=all"],
    ["a language that is not declared", "?uiLocale=xx"],
    ["a search past 200 characters", `?q=${"a".repeat(201)}`],
    ["a row id with a path in it", "?row=..%2F..%2Fetc"],
  ])("refuses %s with a 400 and counts nothing", async (_what, search) => {
    const { session } = await signedInAdministrator();
    limiterLedger.counted.length = 0;

    const answer = await readPanel(session.cookie, search);

    expect(answer.status).toBe(400);
    expect(countedIn(READ_POLICY)).toBe(0);
  });
});

describe("the versions list", () => {
  it("names version 1 as the files' own, in the language the page asks for, and no account", async () => {
    const { session } = await signedInAdministrator();

    const ro = await versionsOf(session.cookie);
    const ru = await versionsOf(session.cookie, "?uiLocale=ru");

    expect(ro.versions).toHaveLength(1);
    expect(ro.versions[0]).toMatchObject({
      sequenceNumber: 1,
      changeCount: 0,
      isNewest: true,
    });
    expect(ro.versions[0]?.who).toBe(
      roMessages.staffTranslations.versions.initialWho,
    );
    expect(ru.versions[0]?.who).toBe(
      ruMessages.staffTranslations.versions.initialWho,
    );
  });

  it("names a publisher by the account's e-mail, newest first, with the number the dialog needs", async () => {
    const { account, session } = await signedInAdministrator();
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
      key: KEY,
      text: "Новая комната",
    });

    const list = await versionsOf(session.cookie);

    expect(list.versions.map((version) => version.sequenceNumber)).toEqual([
      2, 1,
    ]);
    expect(list.versions[0]).toMatchObject({
      who: account.email,
      changeCount: 1,
      isNewest: true,
    });
    expect(list.versions[1]?.isNewest).toBe(false);
    expect(list.newestSequenceNumber).toBe(2);
    expect(list.pendingCount).toBe(1);
    expect(list.total).toBe(2);
    expect(Number.isNaN(Date.parse(list.versions[0]?.publishedAt ?? ""))).toBe(
      false,
    );
  });

  it.each([
    ["an unknown parameter", "?group=all"],
    ["page 0", "?page=0"],
    ["a language that is not declared", "?uiLocale=xx"],
  ])("refuses %s with a 400", async (_what, search) => {
    const { session } = await signedInAdministrator();

    const answer = await readVersions(session.cookie, search);

    expect(answer.status).toBe(400);
  });
});

describe("A4-13 the e-mail preview", () => {
  // The preview names the organization by its directory name (D13); Lemnaria's is the files' own `brand`.
  beforeEach(() => {
    useOrganizationDirectory(
      new FakeOrganizationDirectory({
        organizations: [{ ...LEMNARIA, displayName: "Lemnaria" }],
        domains: [],
      }),
    );
  });

  function previewOf(cookie: string, body: Record<string, unknown>) {
    return preview(cookie, {
      mail: "confirmEmail",
      locale: "ro",
      fields: {},
      ...body,
    });
  }

  it("shows the e-mail as the files say it, with a dummy token in its link and nothing sent or saved", async () => {
    const { session } = await signedInAdministrator();
    const world = currentTranslationWorld();
    const auditBefore = auditCount();
    const revisionBefore = (await world.fake.readDraft()).draftRevision;
    world.calls.length = 0;

    const answer = await previewOf(session.cookie, {});
    const body = (await jsonOf(answer)) as {
      status: string;
      subject: string;
      text: string;
      html: string;
    };

    expect(answer.status).toBe(200);
    expect(body.status).toBe("previewed");
    expect(body.subject).toBe(
      roMessages.accountMail.confirmEmail.subject.replace(
        "{brand}",
        roMessages.brand,
      ),
    );
    expect(body.text).toContain(PREVIEW_TOKEN);
    expect(body.html).toContain(PREVIEW_TOKEN);
    expect(currentAccountWorld().mail.sent).toEqual([]);
    expect(auditCount()).toBe(auditBefore);
    expect((await world.fake.readDraft()).draftRevision).toBe(revisionBefore);
    expect(writesMade()).toEqual([]);
  });

  it("shows the draft's text where a field is not typed, and the typed value over it where it is", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: `${MAIL}.intro`,
      text: "Intro from the draft of {brand}.",
    });

    const drafted = (await jsonOf(await previewOf(session.cookie, {}))) as {
      text: string;
    };
    const typed = (await jsonOf(
      await previewOf(session.cookie, {
        fields: { intro: "Intro being typed for {brand}." },
      }),
    )) as { text: string };

    expect(drafted.text).toContain("Intro from the draft of Lemnaria.");
    expect(typed.text).toContain("Intro being typed for Lemnaria.");
    expect(typed.text).not.toContain("Intro from the draft");
  });

  it("previews the same e-mail in Russian", async () => {
    const { session } = await signedInAdministrator();

    const body = (await jsonOf(
      await previewOf(session.cookie, { locale: "ru" }),
    )) as { subject: string };

    expect(body.subject).toBe(
      ruMessages.accountMail.confirmEmail.subject.replace(
        "{brand}",
        ruMessages.brand,
      ),
    );
  });

  it("leaves nothing it laid over the texts behind: the next preview is the files' again", async () => {
    const { session } = await signedInAdministrator();

    await previewOf(session.cookie, {
      fields: { subject: "Typed subject of {brand}" },
    });
    const next = (await jsonOf(await previewOf(session.cookie, {}))) as {
      subject: string;
    };

    expect(next.subject).toBe(
      roMessages.accountMail.confirmEmail.subject.replace(
        "{brand}",
        roMessages.brand,
      ),
    );
  });

  it("refuses an unsaved value that would not be admitted as a save, before rendering anything", async () => {
    const { session } = await signedInAdministrator();

    const answer = await previewOf(session.cookie, {
      fields: { intro: "Broken {" },
    });

    expect(answer.status).toBe(422);
    expect(await jsonOf(answer)).toEqual({
      status: "refused",
      code: expect.any(String) as string,
    });
    expect(currentAccountWorld().mail.sent).toEqual([]);
  });

  it("refuses a value past the typing bound with the closed code, not a nameless 400", async () => {
    const { session } = await signedInAdministrator();

    const answer = await previewOf(session.cookie, {
      fields: { intro: "a".repeat(2_001) },
    });

    expect(answer.status).toBe(422);
    expect(await jsonOf(answer)).toEqual({
      status: "refused",
      code: "too-long",
    });
  });

  it.each([
    ["a mail that is not a family", { mail: "__proto__" }],
    ["a mail that is a text, not a family", { mail: "room" }],
    ["a language that is not declared", { locale: "xx" }],
    ["a field outside the four", { fields: { footer: "x" } }],
    ["a field that is not text", { fields: { intro: 5 } }],
    ["fields that are a list", { fields: ["intro"] }],
    ["a member the route does not know", { extra: true }],
  ])("refuses %s with a 400 and spends nothing", async (_what, body) => {
    const { session } = await signedInAdministrator();
    limiterLedger.counted.length = 0;

    const answer = await previewOf(session.cookie, body);

    expect(answer.status).toBe(400);
    expect(countedIn(PREVIEW_POLICY)).toBe(0);
  });

  it("counts the 120th preview and answers 429 to the 121st", async () => {
    const { session } = await signedInAdministrator();
    limiterLedger.preload(
      PREVIEW_POLICY,
      STAFF_TRANSLATION_PREVIEW_PER_ACCOUNT_HOUR_FIGURE - 1,
    );

    const last = await previewOf(session.cookie, {});
    const over = await previewOf(session.cookie, {});

    expect(STAFF_TRANSLATION_PREVIEW_PER_ACCOUNT_HOUR_FIGURE).toBe(120);
    expect(last.status).toBe(200);
    expect(over.status).toBe(429);
  });

  it("refuses an operator and a request with no session", async () => {
    const { session } = await signedInAs({ role: "operator" });

    expect((await previewOf(session.cookie, {})).status).toBe(403);
    expect((await previewOf("", {})).status).toBe(401);
  });
});
