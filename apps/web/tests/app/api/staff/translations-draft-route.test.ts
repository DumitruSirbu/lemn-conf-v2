import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TranslationStoreError } from "@lemnaria/persistence";

import {
  STAFF_TRANSLATION_DRAFT_BY_ACCOUNT_POLICY,
  STAFF_TRANSLATION_DRAFT_PER_ACCOUNT_HOUR_FIGURE,
} from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  accountRequest,
  captureConsole,
  currentAccountWorld,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
} from "../../../support/account-world";
import { signedInAs } from "../../../support/staff-world";
import {
  currentTranslationWorld,
  freshTranslationWorld,
} from "../../../support/translation-world";
import { PUT } from "@/app/api/staff/translations/draft/route";

import {
  expectedOf,
  panelOf,
  publishShown,
  saveDraft,
  saveOf,
  signedInAdministrator,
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

// `PUT /api/staff/translations/draft` through the real route, limiter, services and rules over the fake translation store
// (M14 W4 items 1 and 5; A4-1 to A4-4, A4-8, A4-12). The store's own SQL is the persistence package's contract; this file
// holds what the route and the draft service make of its answers.

const KEY = "room.title";
const OTHER_KEY = "reviewScreen.callToAction";
const POLICY_NAME = STAFF_TRANSLATION_DRAFT_BY_ACCOUNT_POLICY.name;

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

async function draftState() {
  const { fake } = currentTranslationWorld();
  return { draft: await fake.readDraft(), audit: fake.heldAuditEvents() };
}

async function expectNothingWritten(
  before: Awaited<ReturnType<typeof draftState>>,
) {
  const after = await draftState();
  expect(after.draft.draftRevision).toBe(before.draft.draftRevision);
  expect(after.audit).toEqual(before.audit);
}

describe("A4-1 who may save", () => {
  it.each([
    ["an operator", { role: "operator" }, 403],
    ["a client", { role: "client" }, 403],
    [
      "an administrator whose address is not confirmed",
      { role: "administrator", isVerified: false },
      403,
    ],
  ] as const)("refuses %s and writes nothing", async (_who, caller, status) => {
    const { session } = await signedInAs(caller);
    const before = await draftState();

    const answer = await saveDraft(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
      expected: { ro: null, ru: null, reference: null },
    });

    expect(answer.status).toBe(status);
    await expectNothingWritten(before);
  });

  it("refuses a request with no session", async () => {
    const answer = await saveDraft("", {});
    expect(answer.status).toBe(401);
  });

  it("refuses a cross-site request before it reads anything", async () => {
    const { session } = await signedInAdministrator();
    const before = await draftState();

    const crossSite = await PUT(
      accountRequest("/api/staff/translations/draft", {
        method: "PUT",
        cookie: session.cookie,
        secFetchSite: "cross-site",
        json: {
          kind: "set",
          locale: "ro",
          key: KEY,
          text: "Edited room",
          expected: { ro: null, ru: null, reference: null },
        },
      }),
    );

    expect(crossSite.status).toBe(403);
    expect(await jsonOf(crossSite)).toEqual({ status: "cross-site" });
    expect(currentTranslationWorld().calls).not.toContain("writeDraft");
    await expectNothingWritten(before);
  });
});

describe("a saved text", () => {
  it("lands in the draft with its base, its author and its time, and writes one audit row of codes", async () => {
    const { account, session } = await signedInAdministrator();

    const answer = await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
    });

    expect(answer.status).toBe(200);
    const { draft, audit } = await draftState();
    expect(draft.changes).toMatchObject({
      texts: {
        ro: { [KEY]: { kind: "set", text: "Edited room", by: account.id } },
      },
    });
    const change = (
      draft.changes as {
        texts: { ro: Record<string, { base: string; at: string }> };
      }
    ).texts.ro[KEY];
    expect(change?.base).toBeTypeOf("string");
    expect(Number.isNaN(Date.parse(change?.at ?? ""))).toBe(false);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actorAccountId: account.id,
      action: "translation-draft-changed",
      detail: { locale: "ro", kind: "set", key: KEY },
    });
  });

  it("flags the other language of the key as needing review, and never changes what it shows", async () => {
    const { session } = await signedInAdministrator();
    const before = await expectedOf(session.cookie, KEY);

    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
    });

    const page = await panelOf(session.cookie, "?row=room.title");
    const view = page.rows[0]?.keys[0];
    expect(view?.texts.ru).toBe(before.ru);
    expect(view?.texts.ro).toBe("Edited room");
    expect(view?.badges.ru.reviewReasons).toEqual(["other-language"]);
    expect(view?.badges.ro.isUnpublished).toBe(true);
  });

  it("removes the change again when the text is typed back to what is published, with the reference it wrote", async () => {
    const { session } = await signedInAdministrator();
    const original = (await expectedOf(session.cookie, KEY)).ro;
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
    });

    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: original ?? "",
    });

    const { draft } = await draftState();
    expect(draft.changes).toEqual({ texts: { ro: {}, ru: {} }, reviews: {} });
  });

  it("answers an identical save as saved, and writes neither a revision nor an audit row", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
    });
    const before = await draftState();

    const answer = await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
    });

    expect(answer.status).toBe(200);
    await expectNothingWritten(before);
  });

  it("stores a `reset` as a pending change, with its author, where a text is published", async () => {
    const { account, session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
    });
    expect((await publishShown(session.cookie)).status).toBe(200);
    const before = await draftState();

    const answer = await saveOf(session.cookie, {
      kind: "reset",
      locale: "ro",
      key: KEY,
    });

    expect(answer.status).toBe(200);
    const { draft, audit } = await draftState();
    expect(BigInt(draft.draftRevision)).toBe(
      BigInt(before.draft.draftRevision) + 1n,
    );
    expect(draft.changes).toMatchObject({
      texts: { ro: { [KEY]: { kind: "reset", by: account.id } } },
    });
    expect(audit).toHaveLength(before.audit.length + 1);
  });

  it("stores nothing for a `reset` where no text is published", async () => {
    const { session } = await signedInAdministrator();
    const before = await draftState();

    const answer = await saveOf(session.cookie, {
      kind: "reset",
      locale: "ro",
      key: KEY,
    });

    expect(answer.status).toBe(200);
    await expectNothingWritten(before);
  });
});

describe("A4-2 a refused text", () => {
  it.each([
    [
      "a text that drops a value the application fills in",
      "configure.step",
      "ro",
      "Step",
      "shape-differs",
    ],
    ["a text that types a brace", "room.title", "ro", "Room {", "syntax-typed"],
    [
      "a text that adds a value the application would have to fill in",
      "room.title",
      "ro",
      "Room {x}",
      "shape-differs",
    ],
    [
      "a text with a control character",
      "room.title",
      "ro",
      "Room\u0007",
      "control-character",
    ],
    [
      "a text with a bidi control",
      "room.title",
      "ro",
      "Room‮evil",
      "control-character",
    ],
    ["a text over the bound", "room.title", "ro", "x".repeat(2001), "too-long"],
    [
      "a text with an address the original had not",
      "room.title",
      "ro",
      "Room https://evil.example",
      "new-link-or-address",
    ],
  ] as const)(
    "refuses %s, leaving the draft and the audit log as they were",
    async (_what, key, locale, text, code) => {
      const { session } = await signedInAdministrator();
      const before = await draftState();

      const answer = await saveOf(session.cookie, {
        kind: "set",
        locale,
        key,
        text,
      });

      expect(answer.status).toBe(422);
      expect(await jsonOf(answer)).toEqual({ status: "refused", code });
      await expectNothingWritten(before);
    },
  );

  it("refuses a keep where the key has no entry at all", async () => {
    const { session } = await signedInAdministrator();
    const before = await draftState();

    const keep = await saveOf(session.cookie, {
      kind: "keep",
      locale: "ro",
      key: KEY,
    });

    expect(keep.status).toBe(422);
    expect(await jsonOf(keep)).toEqual({
      status: "refused",
      code: "nothing-to-keep",
    });
    await expectNothingWritten(before);
  });

  it("refuses a keep where the entry exists and still applies, so nothing is stale", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
    });
    expect((await publishShown(session.cookie)).status).toBe(200);
    const before = await draftState();

    const keep = await saveOf(session.cookie, {
      kind: "keep",
      locale: "ro",
      key: KEY,
    });

    expect(keep.status).toBe(422);
    expect(await jsonOf(keep)).toEqual({
      status: "refused",
      code: "nothing-to-keep",
    });
    await expectNothingWritten(before);
  });

  it("refuses a confirm where the key has no reference at all", async () => {
    const { session } = await signedInAdministrator();
    const before = await draftState();

    const confirm = await saveOf(session.cookie, {
      kind: "confirm",
      locale: "ru",
      key: KEY,
    });

    expect(confirm.status).toBe(422);
    expect(await jsonOf(confirm)).toEqual({
      status: "refused",
      code: "nothing-to-confirm",
    });
    await expectNothingWritten(before);
  });

  it("refuses a confirm of the language that made the change, where the key has a reference but only the other language is flagged", async () => {
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
    });
    const page = await panelOf(session.cookie, "?row=room.title");
    const view = page.rows[0]?.keys[0];
    expect(view?.badges.ru.reviewReasons).toEqual(["other-language"]);
    expect(view?.badges.ro.reviewReasons).toEqual([]);
    const before = await draftState();

    const confirm = await saveOf(session.cookie, {
      kind: "confirm",
      locale: "ro",
      key: KEY,
    });

    expect(confirm.status).toBe(422);
    expect(await jsonOf(confirm)).toEqual({
      status: "refused",
      code: "nothing-to-confirm",
    });
    await expectNothingWritten(before);
  });
});

describe("A4-3 [sec S9] the unit of conflict is a key", () => {
  it("lands two saves of different keys made at one revision, the second after one retry", async () => {
    const { session } = await signedInAdministrator();
    const other = await signedInAdministrator("second@example.test");
    const world = currentTranslationWorld();
    const expected = await expectedOf(session.cookie, KEY);
    world.calls.length = 0;
    // The other session's save of another key lands between this save's read of the draft and its write.
    world.beforeNext("writeDraft", async () => {
      const rival = await saveOf(other.session.cookie, {
        kind: "set",
        locale: "ro",
        key: OTHER_KEY,
        text: "Edited call",
      });
      expect(rival.status).toBe(200);
    });

    const answer = await saveDraft(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
      expected,
    });

    expect(answer.status).toBe(200);
    const { draft } = await draftState();
    const texts = (draft.changes as { texts: { ro: Record<string, unknown> } })
      .texts.ro;
    expect(Object.keys(texts).sort()).toEqual([KEY, OTHER_KEY].sort());
    // The rival's write, this save's refused one, and its retry.
    expect(world.calls.filter((call) => call === "writeDraft")).toHaveLength(3);
    expect(world.fake.heldAuditEvents()).toHaveLength(2);
  });

  it("answers `changed-meanwhile` to the second of two saves of one key at one revision, one in each language", async () => {
    const { session } = await signedInAdministrator();
    const expected = await expectedOf(session.cookie, KEY);

    const first = await saveDraft(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
      expected,
    });
    const second = await saveDraft(session.cookie, {
      kind: "set",
      locale: "ru",
      key: KEY,
      text: "Новая комната",
      expected,
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect(await jsonOf(second)).toEqual({ status: "changed-meanwhile" });
    const { draft } = await draftState();
    expect((draft.changes as { texts: { ru: object } }).texts.ru).toEqual({});
  });

  it("answers `changed-meanwhile` when a second session changes the same key between the read and the write", async () => {
    const { session } = await signedInAdministrator();
    const other = await signedInAdministrator("second@example.test");
    const expected = await expectedOf(session.cookie, KEY);
    currentTranslationWorld().beforeNext("writeDraft", async () => {
      await saveOf(other.session.cookie, {
        kind: "set",
        locale: "ru",
        key: KEY,
        text: "Новая комната",
      });
    });

    const answer = await saveDraft(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
      expected,
    });

    expect(answer.status).toBe(409);
    const { draft } = await draftState();
    expect(JSON.stringify(draft.changes)).not.toContain("Edited room");
  });

  it.each([
    [
      "Romanian",
      "ro",
      "Edited room",
      "Edited room again",
      "ru",
      "Новая комната",
    ],
    [
      "Russian",
      "ru",
      "Новая комната",
      "Новая комната снова",
      "ro",
      "Edited room",
    ],
  ] as const)(
    "answers `changed-meanwhile` when a second session edits the %s text of the key a second time, which leaves the reference as it was",
    async (_name, rivalLocale, firstText, secondText, ownLocale, ownText) => {
      const { session } = await signedInAdministrator();
      const other = await signedInAdministrator("second@example.test");
      await saveOf(other.session.cookie, {
        kind: "set",
        locale: rivalLocale,
        key: KEY,
        text: firstText,
      });
      const expected = await expectedOf(session.cookie, KEY);
      currentTranslationWorld().beforeNext("writeDraft", async () => {
        await saveOf(other.session.cookie, {
          kind: "set",
          locale: rivalLocale,
          key: KEY,
          text: secondText,
        });
      });

      const answer = await saveDraft(session.cookie, {
        kind: "set",
        locale: ownLocale,
        key: KEY,
        text: ownText,
        expected,
      });

      expect(answer.status).toBe(409);
      expect(await jsonOf(answer)).toEqual({ status: "changed-meanwhile" });
      const { draft } = await draftState();
      expect(JSON.stringify(draft.changes)).not.toContain(ownText);
      const after = await expectedOf(session.cookie, KEY);
      expect(after.reference).toEqual(expected.reference);
      expect(after[rivalLocale]).toBe(secondText);
    },
  );

  it("recomputes the reference from the fresh draft when a retry lands after another key moved the draft", async () => {
    const { session } = await signedInAdministrator();
    const other = await signedInAdministrator("second@example.test");
    // Another session edits the Russian text first: the reference is written, and Romanian is flagged.
    await saveOf(other.session.cookie, {
      kind: "set",
      locale: "ru",
      key: KEY,
      text: "Новая комната",
    });
    const expected = await expectedOf(session.cookie, KEY);
    // Between this save's read and its write, an unrelated key changes the draft, so the compare-and-set is refused once.
    currentTranslationWorld().beforeNext("writeDraft", async () => {
      await saveOf(other.session.cookie, {
        kind: "set",
        locale: "ro",
        key: OTHER_KEY,
        text: "Edited call",
      });
    });

    const answer = await saveDraft(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
      expected,
    });

    expect(answer.status).toBe(200);
    const page = await panelOf(session.cookie, "?row=room.title");
    const view = page.rows[0]?.keys[0];
    // Editing the flagged language while the other differs from the reference resolves the key: both texts after.
    expect(view?.reference).toEqual({ ro: "Edited room", ru: "Новая комната" });
    expect(view?.badges.ro.reviewReasons).toEqual([]);
    expect(view?.badges.ru.reviewReasons).toEqual([]);
  });
});

describe("A4-4 the audit row", () => {
  it("is exactly one per accepted write, with the language, the kind and the key, and no word that was typed", async () => {
    const { session } = await signedInAdministrator();
    const sentinel = "SENTINEL-WORDS-NOBODY-SHOULD-LOG";

    await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: sentinel,
    });
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ru",
      key: KEY,
      text: sentinel,
    });
    await saveOf(session.cookie, { kind: "reset", locale: "ro", key: KEY });

    const audit = currentTranslationWorld().fake.heldAuditEvents();
    expect(audit.map((event) => event.action)).toEqual([
      "translation-draft-changed",
      "translation-draft-changed",
      "translation-draft-changed",
    ]);
    expect(audit.map((event) => event.detail)).toEqual([
      { locale: "ro", kind: "set", key: KEY },
      { locale: "ru", kind: "set", key: KEY },
      { locale: "ro", kind: "reset", key: KEY },
    ]);
    for (const event of audit) {
      expect(JSON.stringify(event.detail)).not.toContain(sentinel);
      expect(event.detail.key).toMatch(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/);
    }
  });

  it("fails the write, with no answer that says why, when the store fails", async () => {
    const { session } = await signedInAdministrator();
    const expected = await expectedOf(session.cookie, KEY);
    const before = await draftState();
    currentTranslationWorld().beforeNext("writeDraft", () => {
      currentTranslationWorld().failWith = new TranslationStoreError(
        "write the translation draft",
        "database",
      );
      return Promise.resolve();
    });

    const answer = await saveDraft(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
      expected,
    });

    expect(answer.status).toBe(503);
    expect(await answer.text()).not.toContain("database");
    currentTranslationWorld().failWith = undefined;
    await expectNothingWritten(before);
  });

  it("answers 401 when no live administrator session stands behind the write", async () => {
    const { account, session } = await signedInAdministrator();
    const expected = await expectedOf(session.cookie, KEY);
    currentTranslationWorld().beforeNext("writeDraft", async () => {
      await currentAccountWorld().sessions.revokeAllForAccount(account.id);
    });

    const answer = await saveDraft(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
      expected,
    });

    expect(answer.status).toBe(401);
    expect(currentTranslationWorld().fake.heldAuditEvents()).toEqual([]);
  });
});

describe("A4-8 the draft bucket", () => {
  it("counts the 300th save and answers 429 to the 301st, with a wait inside the window", async () => {
    const { session } = await signedInAdministrator();
    limiterLedger.preload(
      POLICY_NAME,
      STAFF_TRANSLATION_DRAFT_PER_ACCOUNT_HOUR_FIGURE - 1,
    );
    const expected = await expectedOf(session.cookie, KEY);

    const last = await saveDraft(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
      expected,
    });
    const over = await saveDraft(session.cookie, {
      kind: "set",
      locale: "ru",
      key: KEY,
      text: "Новая комната",
      expected,
    });

    expect(STAFF_TRANSLATION_DRAFT_PER_ACCOUNT_HOUR_FIGURE).toBe(300);
    expect(last.status).toBe(200);
    expect(over.status).toBe(429);
    expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("refuses with 503 and writes nothing when the bucket cannot be counted", async () => {
    const { session } = await signedInAdministrator();
    const expected = await expectedOf(session.cookie, KEY);
    const before = await draftState();
    limiterLedger.unavailable.add(POLICY_NAME);

    const answer = await saveDraft(session.cookie, {
      kind: "set",
      locale: "ro",
      key: KEY,
      text: "Edited room",
      expected,
    });

    expect(answer.status).toBe(503);
    await expectNothingWritten(before);
  });

  it("counts a refused body nowhere: a request outside the closed sets spends nothing", async () => {
    const { session } = await signedInAdministrator();
    limiterLedger.counted.length = 0;

    await saveDraft(session.cookie, {
      kind: "set",
      locale: "xx",
      key: KEY,
      text: "x",
      expected: { ro: null, ru: null, reference: null },
    });

    expect(limiterLedger.counted).not.toContain(POLICY_NAME);
  });
});

describe("A4-12 [sec B2] the closed sets", () => {
  const EXPECTED = { ro: null, ru: null, reference: null };
  const HOSTILE_KEYS = [
    "__proto__",
    "constructor",
    "prototype",
    "toString",
    "a..b",
    "",
    "room.title.extra",
    "room",
  ];

  it.each(HOSTILE_KEYS)(
    "refuses the key %j with a 400, writes nothing and leaves Object.prototype alone",
    async (key) => {
      const { session } = await signedInAdministrator();
      const before = await draftState();
      const prototypeBefore = Object.getOwnPropertyNames(
        Object.prototype,
      ).sort();

      const answers = await Promise.all(
        ["set", "reset", "keep", "confirm"].map((kind) =>
          saveDraft(session.cookie, {
            kind,
            locale: "ro",
            key,
            ...(kind === "set" ? { text: "x" } : {}),
            expected: EXPECTED,
          }),
        ),
      );

      expect(answers.map((answer) => answer.status)).toEqual([
        400, 400, 400, 400,
      ]);
      await expectNothingWritten(before);
      expect(Object.getOwnPropertyNames(Object.prototype).sort()).toEqual(
        prototypeBefore,
      );
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    },
  );

  it.each(["xx", "RO", "", "__proto__", "ro ", "constructor"])(
    "refuses the language %j with a 400 and writes nothing",
    async (locale) => {
      const { session } = await signedInAdministrator();
      const before = await draftState();

      const answer = await saveDraft(session.cookie, {
        kind: "set",
        locale,
        key: KEY,
        text: "x",
        expected: EXPECTED,
      });

      expect(answer.status).toBe(400);
      await expectNothingWritten(before);
    },
  );

  it("refuses a body that names a member the route does not read, a text where there should be none, and a non-object", async () => {
    const { session } = await signedInAdministrator();
    const before = await draftState();
    const bodies: unknown[] = [
      {
        kind: "set",
        locale: "ro",
        key: KEY,
        text: "x",
        expected: EXPECTED,
        by: "someone",
      },
      { kind: "reset", locale: "ro", key: KEY, text: "x", expected: EXPECTED },
      { kind: "set", locale: "ro", key: KEY, expected: EXPECTED },
      { kind: "set", locale: "ro", key: KEY, text: 5, expected: EXPECTED },
      { kind: "set", locale: "ro", key: KEY, text: "x" },
      {
        kind: "set",
        locale: "ro",
        key: KEY,
        text: "x",
        expected: { ro: 1, ru: null, reference: null },
      },
      "[]",
      "not json",
    ];

    const answers = await Promise.all(
      bodies.map((body) => saveDraft(session.cookie, body)),
    );

    expect(answers.map((answer) => answer.status)).toEqual(
      bodies.map(() => 400),
    );
    await expectNothingWritten(before);
  });
});

describe("a created row's text, through the route (M14 W6, A6-6)", () => {
  const ROW = {
    id: "ClassTier000000000001",
    kind: "hardware" as const,
    name: "Clasa GTV",
    description: "",
  };
  const CREATED_KEY = `createdRow.${ROW.id}.name`;

  function holdTheRow() {
    currentTranslationWorld().createdRows = [ROW];
  }

  it("saves both languages of a row the active book holds, raw, and writes one audit row of codes naming its key", async () => {
    holdTheRow();
    const { session } = await signedInAdministrator();

    const romanian = await saveOf(session.cookie, {
      kind: "set",
      locale: "ro",
      key: CREATED_KEY,
      text: "Clasa {GTV}",
    });
    const russian = await saveOf(session.cookie, {
      kind: "set",
      locale: "ru",
      key: CREATED_KEY,
      text: "Класс <b>",
    });

    expect(romanian.status).toBe(200);
    expect(russian.status).toBe(200);
    const { draft, audit } = await draftState();
    expect(draft.changes).toMatchObject({
      texts: {
        ro: {
          [CREATED_KEY]: { kind: "set", text: "Clasa {GTV}", base: ROW.name },
        },
        ru: { [CREATED_KEY]: { kind: "set", text: "Класс <b>", base: null } },
      },
    });
    expect(JSON.stringify(audit)).toContain(CREATED_KEY);
    expect(JSON.stringify(audit)).not.toContain("Класс");
  });

  it.each([
    [
      "a row the active book does not hold",
      `createdRow.Deleted00000000000001.name`,
    ],
    ["a key built from a rule id", "createdRow.accessory.plinth-light.name"],
    ["a field that is not name or description", `createdRow.${ROW.id}.price`],
    ["a description the row has none of", `createdRow.${ROW.id}.description`],
  ])(
    "refuses %s as unknown-key with 422 and writes nothing",
    async (_what, key) => {
      holdTheRow();
      const { session } = await signedInAdministrator();
      const before = await draftState();

      const answer = await saveOf(session.cookie, {
        kind: "set",
        locale: "ru",
        key,
        text: "Текст",
        expected: { ro: null, ru: null, reference: null },
      });

      expect(answer.status).toBe(422);
      expect(await jsonOf(answer)).toEqual({
        status: "refused",
        code: "unknown-key",
      });
      await expectNothingWritten(before);
    },
  );

  it("refuses a row that a price publish took out of the active book after its text was published", async () => {
    holdTheRow();
    const { session } = await signedInAdministrator();
    await saveOf(session.cookie, {
      kind: "set",
      locale: "ru",
      key: CREATED_KEY,
      text: "Класс",
    });
    await publishShown(session.cookie);
    currentTranslationWorld().createdRows = [];
    const before = await draftState();

    const answer = await saveOf(session.cookie, {
      kind: "set",
      locale: "ru",
      key: CREATED_KEY,
      text: "Другой класс",
      expected: { ro: null, ru: "Класс", reference: null },
    });

    expect(answer.status).toBe(422);
    await expectNothingWritten(before);
  });

  it("still answers the generic 400 for a key that is neither deployed nor in the reserved namespace", async () => {
    holdTheRow();
    const { session } = await signedInAdministrator();

    const answer = await saveDraft(session.cookie, {
      kind: "set",
      locale: "ru",
      key: "no.such.key",
      text: "Текст",
      expected: { ro: null, ru: null, reference: null },
    });

    expect(answer.status).toBe(400);
  });
});
