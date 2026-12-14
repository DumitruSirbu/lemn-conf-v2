import { FakeTranslationStore } from "@lemnaria/persistence";
import { beforeEach, describe, expect, it } from "vitest";

import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import {
  keyCatalogueOf,
  type KeyCatalogue,
} from "@/lib/server/translations/translation-deployed";
import type { DraftCommand } from "@/lib/server/translations/translation-draft-plan";
import {
  saveDraftChange,
  type DraftSaveResult,
} from "@/lib/server/translations/translation-draft-service";
import {
  rowStatusInputOf,
  snapshotOf,
} from "@/lib/server/translations/translation-key-state";
import {
  panelLabelsOf,
  readPendingChanges,
  readTranslationPage,
  type PanelQuery,
} from "@/lib/server/translations/translation-panel-read";
import { publishDraft } from "@/lib/server/translations/translation-publish-service";
import { judgedDraftSave } from "@/lib/server/translations/translation-requests";
import { readSnapshot } from "@/lib/server/translations/translation-snapshot";
import ro from "@/messages/ro.json";
import {
  createdRowKeyOf,
  type CreatedRow,
} from "@/translations/created-row-keys";

import {
  currentAccountWorld,
  freshAccountWorld,
} from "../../../support/account-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { signedInAs } from "../../../support/staff-world";

// M14 W6 items 3 and 6: the panel lists the created rows of the **active** book, in both languages, and writes only to
// them; a key built from anything but a minted id, a field other than name or description, and a row the active book no
// longer holds are refused as `unknown-key` and write nothing (A6-6, security read N3).

const TIER_ID = "ClassTier000000000001";
const ACCESSORY_ID = "Accessory000000000001";
const DELETED_ID = "Deleted00000000000001";

const CLASS_ROW: CreatedRow = {
  id: TIER_ID,
  kind: "hardware",
  name: "Clasa GTV",
  description: "Mecanisme simple",
};
const ACCESSORY_ROW: CreatedRow = {
  id: ACCESSORY_ID,
  kind: "accessory",
  name: "Soclu luminos",
  description: "",
};
const ACTIVE_ROWS: readonly CreatedRow[] = [CLASS_ROW, ACCESSORY_ROW];

const CLASS_NAME = createdRowKeyOf(TIER_ID, "name");
const CLASS_DESCRIPTION = createdRowKeyOf(TIER_ID, "description");
const ACCESSORY_NAME = createdRowKeyOf(ACCESSORY_ID, "name");

let actor: {
  readonly accountId: string;
  readonly session: {
    readonly sessionTokenHash: string;
    readonly idleLifetimeSeconds: typeof IDLE_LIFETIME_SECONDS_BY_ROLE;
  };
};

beforeEach(async () => {
  freshAccountWorld();
  const { account, session } = await signedInAs({ role: "administrator" });
  actor = {
    accountId: account.id,
    session: {
      sessionTokenHash: session.tokenHash,
      idleLifetimeSeconds: IDLE_LIFETIME_SECONDS_BY_ROLE,
    },
  };
});

function newStore() {
  const { sessions, now } = currentAccountWorld();
  const store = new FakeTranslationStore(LEMNARIA_ORGANIZATION_ID, {
    sessions,
    now,
  });
  store.seedLemnariaLikeOrganization();
  return store;
}

async function save(
  store: FakeTranslationStore,
  command: DraftCommand,
  rows: readonly CreatedRow[] = ACTIVE_ROWS,
): Promise<DraftSaveResult> {
  const snapshot = await readSnapshot(store);
  const catalogue = keyCatalogueOf(rows);
  return saveDraftChange(
    {
      store,
      now: () => new Date(),
      createdRows: () => Promise.resolve(rows),
    },
    {
      command,
      expected: snapshotOf(
        rowStatusInputOf(
          command.key,
          snapshot.published,
          snapshot.draft,
          catalogue,
        ),
      ),
      ...actor,
    },
  );
}

const PAGE: PanelQuery = {
  group: "all",
  status: "all",
  source: "all",
  search: "",
  page: 1,
};

async function pageOf(
  store: FakeTranslationStore,
  catalogue: KeyCatalogue,
  query: Partial<PanelQuery> = {},
) {
  return readTranslationPage(
    store,
    panelLabelsOf(ro),
    { ...PAGE, ...query },
    catalogue,
  );
}

describe("a created row's texts are written in both languages, raw", () => {
  it("stores Romanian over the authored word and Russian over no text, whatever syntax the words hold", async () => {
    const store = newStore();

    const romanian = await save(store, {
      kind: "set",
      locale: "ro",
      key: CLASS_NAME,
      text: "Clasa {GTV} d'Or <b>",
    });
    const russian = await save(store, {
      kind: "set",
      locale: "ru",
      key: CLASS_NAME,
      text: "Класс {GTV} <b>",
    });

    expect(romanian.kind).toBe("saved");
    expect(russian.kind).toBe("saved");
    const { draft } = await readSnapshot(store);
    expect(draft.texts.ro.get(CLASS_NAME)).toMatchObject({
      kind: "set",
      text: "Clasa {GTV} d'Or <b>",
      base: CLASS_ROW.name,
    });
    expect(draft.texts.ru.get(CLASS_NAME)).toMatchObject({
      kind: "set",
      text: "Класс {GTV} <b>",
      base: null,
    });
  });

  it("publishes them: the entries are in the new version, written over the same bases", async () => {
    const store = newStore();
    await save(store, {
      kind: "set",
      locale: "ru",
      key: ACCESSORY_NAME,
      text: "Цоколь",
    });
    const { draftRevision, newest } = await readSnapshot(store);

    const published = await publishDraft(store, {
      expectedDraftRevision: draftRevision,
      expectedNewestSequenceNumber: newest.sequenceNumber,
      ...actor,
    });

    expect(published.kind).toBe("published");
    const { published: state } = await readSnapshot(store);
    expect(state.texts.ru.get(ACCESSORY_NAME)).toEqual({
      text: "Цоколь",
      base: null,
    });
  });

  it.each([
    ["a blank text", "   ", "empty"],
    ["a text with a control character", "a\u0007b", "control-character"],
    [
      "a text with an address the row did not have",
      "see https://x.example",
      "new-link-or-address",
    ],
    ["a text that is too long", "x".repeat(2001), "too-long"],
  ])(
    "refuses %s with its own closed code and writes nothing",
    async (_what, text, code) => {
      const store = newStore();

      const result = await save(store, {
        kind: "set",
        locale: "ru",
        key: CLASS_NAME,
        text,
      });

      expect(result).toEqual({ kind: "refused", code });
      expect((await readSnapshot(store)).draft.texts.ru.size).toBe(0);
    },
  );
});

describe("A6-6 which created-row keys may be written", () => {
  const REFUSED: readonly [string, string][] = [
    ["a key built from a rule id", "createdRow.accessory.plinth-light.name"],
    ["a key built from a short id", `createdRow.${TIER_ID.slice(1)}.name`],
    [
      "a field that is neither name nor description",
      `createdRow.${TIER_ID}.price`,
    ],
    ["a trailing segment", `createdRow.${TIER_ID}.name.extra`],
    ["a prototype name", "createdRow.__proto__.name"],
    ["a row the active book never held", createdRowKeyOf(DELETED_ID, "name")],
    [
      "a description the row was made without",
      createdRowKeyOf(ACCESSORY_ID, "description"),
    ],
  ];

  it.each(REFUSED)(
    "refuses %s as unknown-key, in either language, and writes nothing",
    async (_what, key) => {
      for (const locale of ["ro", "ru"] as const) {
        const store = newStore();
        const before = await readSnapshot(store);

        const result = await save(store, {
          kind: "set",
          locale,
          key,
          text: "Un text",
        });

        expect(result).toEqual({ kind: "refused", code: "unknown-key" });
        expect((await readSnapshot(store)).draftRevision).toBe(
          before.draftRevision,
        );
      }
    },
  );

  it("refuses every command, not only a set, for such a key", async () => {
    const store = newStore();
    const key = createdRowKeyOf(DELETED_ID, "name");

    for (const kind of ["reset", "keep", "confirm"] as const) {
      expect(await save(store, { kind, locale: "ru", key })).toEqual({
        kind: "refused",
        code: "unknown-key",
      });
    }
  });

  it("cannot write a row once a price publish has deleted it from the active book, though its text was published before", async () => {
    const store = newStore();
    await save(store, {
      kind: "set",
      locale: "ru",
      key: CLASS_NAME,
      text: "Класс",
    });
    const { draftRevision, newest } = await readSnapshot(store);
    await publishDraft(store, {
      expectedDraftRevision: draftRevision,
      expectedNewestSequenceNumber: newest.sequenceNumber,
      ...actor,
    });

    const afterDeletion = await save(
      store,
      { kind: "set", locale: "ru", key: CLASS_NAME, text: "Другой класс" },
      [ACCESSORY_ROW],
    );

    expect(afterDeletion).toEqual({ kind: "refused", code: "unknown-key" });
    const page = await pageOf(store, keyCatalogueOf([ACCESSORY_ROW]), {
      source: "catalog",
    });
    expect(page.rows.map((row) => row.id)).toEqual([ACCESSORY_NAME]);
  });

  it("is judged by the route first only as far as the namespace: a malformed key of it reaches the plan, anything else is a 400", () => {
    const body = (key: string) =>
      JSON.stringify({
        kind: "set",
        locale: "ru",
        key,
        text: "Текст",
        expected: { ro: null, ru: null, reference: null },
      });

    expect(judgedDraftSave(body(CLASS_NAME)).kind).toBe("judged");
    expect(judgedDraftSave(body("createdRow.accessory.x.name")).kind).toBe(
      "judged",
    );
    expect(judgedDraftSave(body("createdRow.")).kind).toBe("judged");
    expect(judgedDraftSave(body(`createdRow.${"x".repeat(80)}`)).kind).toBe(
      "refused",
    );
    expect(judgedDraftSave(body("createdRow.has space.name")).kind).toBe(
      "refused",
    );
    expect(judgedDraftSave(body("no.such.key")).kind).toBe("refused");
    expect(judgedDraftSave(body("__proto__")).kind).toBe("refused");
  });
});

describe("the read model lists the active book's created rows", () => {
  it("lists a row per editable field as a Catalog row: Romanian is the authored word, Russian has none (missing)", async () => {
    const store = newStore();

    const page = await pageOf(store, keyCatalogueOf(ACTIVE_ROWS), {
      source: "catalog",
    });

    expect(page.rows.map((row) => row.id)).toEqual([
      CLASS_NAME,
      CLASS_DESCRIPTION,
      ACCESSORY_NAME,
    ]);
    const [name] = page.rows;
    expect(name).toMatchObject({
      kind: "text",
      group: "catalog",
      groupLabel: ro.staffTranslations.groups.catalog,
      where: `${ro.staffTranslations.groups.catalog} › ${CLASS_ROW.name}`,
    });
    expect(name?.keys[0]).toMatchObject({
      key: CLASS_NAME,
      reading: "raw",
      texts: { ro: CLASS_ROW.name, ru: null },
      deployed: { ro: CLASS_ROW.name, ru: null },
    });
    expect(name?.badges).toMatchObject({
      isMissing: true,
      isUnpublished: false,
    });
    expect(page.counts.missing).toBe(3);
  });

  it("keeps the interface rows and the catalog rows apart by the source filter", async () => {
    const store = newStore();
    const catalogue = keyCatalogueOf(ACTIVE_ROWS);

    const everything = await pageOf(store, catalogue, {
      search: "createdrow.",
    });
    const interfaceOnly = await pageOf(store, catalogue, {
      source: "interface",
      search: "createdrow.",
    });
    const catalogOnly = await pageOf(store, catalogue, { source: "catalog" });

    expect(everything.total).toBe(3);
    expect(interfaceOnly.total).toBe(0);
    expect(catalogOnly.total).toBe(3);
    expect(
      catalogOnly.rows.every((row) => row.id.startsWith("createdRow.")),
    ).toBe(true);
  });

  it("is the deploy's rows alone where the active book has no created row", async () => {
    const catalogOnly = await pageOf(newStore(), keyCatalogueOf([]), {
      source: "catalog",
    });

    expect(catalogOnly.rows).toEqual([]);
    expect(catalogOnly.total).toBe(0);
  });

  it("shows a draft Russian text as unpublished and no longer missing, and counts it once in the publish list", async () => {
    const store = newStore();
    const catalogue = keyCatalogueOf(ACTIVE_ROWS);
    await save(store, {
      kind: "set",
      locale: "ru",
      key: CLASS_NAME,
      text: "Класс",
    });

    const page = await pageOf(store, catalogue, { row: CLASS_NAME });
    const pending = await readPendingChanges(
      store,
      { emailsOf: () => Promise.resolve(new Map()) },
      catalogue,
    );

    const [name] = page.rows;
    expect(name?.keys[0]?.texts).toEqual({ ro: CLASS_ROW.name, ru: "Класс" });
    expect(name?.badges).toMatchObject({
      isUnpublished: true,
      isMissing: false,
    });
    expect(pending.changes).toMatchObject([
      {
        kind: "text",
        key: CLASS_NAME,
        locale: "ru",
        before: null,
        after: "Класс",
      },
    ]);
  });

  it("leaves the draft's change to a row the active book no longer holds out of the publish list and the count", async () => {
    const store = newStore();
    await save(store, {
      kind: "set",
      locale: "ru",
      key: CLASS_NAME,
      text: "Класс",
    });
    const withoutTheRow = keyCatalogueOf([ACCESSORY_ROW]);

    const pending = await readPendingChanges(
      store,
      { emailsOf: () => Promise.resolve(new Map()) },
      withoutTheRow,
    );
    const page = await pageOf(store, withoutTheRow, {});

    expect(pending.changes).toEqual([]);
    expect(pending.count).toBe(0);
    expect(page.pendingCount).toBe(0);
  });

  it("flags nothing for a filled missing text, and flags the other language for a later edit of one (the reference rule)", async () => {
    const store = newStore();
    const catalogue = keyCatalogueOf(ACTIVE_ROWS);

    await save(store, {
      kind: "set",
      locale: "ru",
      key: CLASS_NAME,
      text: "Класс",
    });
    const filled = await pageOf(store, catalogue, { row: CLASS_NAME });
    await save(store, {
      kind: "set",
      locale: "ro",
      key: CLASS_NAME,
      text: "Clasa GTV Premium",
    });
    const edited = await pageOf(store, catalogue, { row: CLASS_NAME });

    expect(filled.rows[0]?.badges.reviewReasons).toEqual([]);
    expect(edited.rows[0]?.keys[0]?.badges.ru.reviewReasons).toEqual([
      "other-language",
    ]);
  });
});
