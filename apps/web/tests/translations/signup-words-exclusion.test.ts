import { FakeTranslationStore } from "@lemnaria/persistence";
import { beforeEach, describe, expect, it } from "vitest";

import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import {
  DEPLOYED_KEY_LIST,
  DEPLOYED_ONLY_CATALOGUE,
  keyCatalogueOf,
} from "@/lib/server/translations/translation-deployed";
import { saveDraftChange } from "@/lib/server/translations/translation-draft-service";
import {
  rowStatusInputOf,
  snapshotOf,
} from "@/lib/server/translations/translation-key-state";
import {
  foldedForSearch,
  panelLabelsOf,
  readTranslationPage,
  type PanelQuery,
} from "@/lib/server/translations/translation-panel-read";
import { readSnapshot } from "@/lib/server/translations/translation-snapshot";
import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";
import {
  GROUP_IDS,
  GROUPED_NAMESPACES,
  groupOfKey,
  groupOfNamespace,
} from "@/translations/catalogue-groups";
import {
  admitText,
  DEPLOYED_KEYS,
  isDeployedKey,
  SIGN_UP_NAMESPACE,
  withoutSignUpNamespace,
} from "@/translations/text-admission";

import {
  catalogueLeaves,
  shopCatalogueOf,
  SIGN_UP_NAMESPACE_NAME,
  type Catalogue,
  type CatalogueLocale,
} from "../support/catalogues";
import {
  currentAccountWorld,
  freshAccountWorld,
} from "../support/account-world";
import { LEMNARIA_ORGANIZATION_ID } from "../support/lemnaria-organization";
import { signedInAs } from "../support/staff-world";

// M23 W5-S4a, SU-11, the translations half: the sign-up words are in the files, and the panel does not know they are
// there. No `signUp` key is a deployed key, a row of the staff screen or a text that may be stored under, and an attempt
// to store one is refused as `unknown-key` by every layer that is asked.

const LOCALES: readonly (readonly [CatalogueLocale, Catalogue])[] = [
  ["ro", ro],
  ["ru", ru as Catalogue],
];

const SIGN_UP_KEYS = catalogueLeaves(ro)
  .map(([key]) => key)
  .filter((key) => key.startsWith(`${SIGN_UP_NAMESPACE_NAME}.`));

const NOT_FOUND_BODY_KEY = `${SIGN_UP_NAMESPACE_NAME}.notFound.body`;

describe("the keys a text may be stored under", () => {
  it("are every leaf of the Romanian file but those of the sign-up namespace", () => {
    const shopKeys = catalogueLeaves(shopCatalogueOf(ro)).map(([key]) => key);

    expect(SIGN_UP_KEYS).toHaveLength(53);
    expect([...DEPLOYED_KEYS]).toEqual(shopKeys);
    expect(DEPLOYED_KEY_LIST).toEqual(shopKeys);
    expect(
      shopKeys.length + SIGN_UP_KEYS.length,
      "the sign-up leaves are the only ones left out",
    ).toBe(catalogueLeaves(ro).length);
  });

  it.each(SIGN_UP_KEYS)("do not include %s", (key) => {
    expect(isDeployedKey(key)).toBe(false);
    expect(DEPLOYED_KEYS.has(key)).toBe(false);
    expect(DEPLOYED_ONLY_CATALOGUE.isEditableKey(key)).toBe(false);
  });

  it("are filtered by the namespace's whole name: a namespace that merely starts like it stays, and the argument is left alone", () => {
    const lookAlike = `${SIGN_UP_NAMESPACE}Other`;
    const messages = {
      brand: "x",
      [SIGN_UP_NAMESPACE]: { title: "y" },
      [lookAlike]: { title: "z" },
    };

    expect(withoutSignUpNamespace(messages)).toEqual({
      brand: "x",
      [lookAlike]: { title: "z" },
    });
    expect(Object.keys(messages)).toEqual([
      "brand",
      SIGN_UP_NAMESPACE,
      lookAlike,
    ]);
  });
});

describe.each(LOCALES)(
  "an override for a sign-up key, in %s",
  (locale, files) => {
    it.each(SIGN_UP_KEYS)(
      "is refused as unknown-key by admission, whatever the typed text is: %s",
      (key) => {
        const baseText = leafOf(files, key);

        expect(admitText({ locale, key, text: baseText, baseText })).toEqual({
          ok: false,
          code: "unknown-key",
        });
        expect(
          admitText({ locale, key, text: `${baseText} more`, baseText }),
        ).toEqual({ ok: false, code: "unknown-key" });
      },
    );

    it("is admitted for a deployed key beside it, so the refusals above are about the key", () => {
      const key = "accountCheckInbox.validity";
      const baseText = leafOf(files, key);

      expect(admitText({ locale, key, text: baseText, baseText })).toEqual({
        ok: true,
        text: baseText,
      });
    });
  },
);

describe("the panel's groups", () => {
  it("name no group for the namespace, and the table throws naming it if it is asked", () => {
    expect(GROUPED_NAMESPACES).not.toContain(SIGN_UP_NAMESPACE_NAME);
    expect(() => groupOfNamespace(SIGN_UP_NAMESPACE_NAME)).toThrow(
      new RegExp(SIGN_UP_NAMESPACE_NAME),
    );
    expect(() => groupOfKey(NOT_FOUND_BODY_KEY)).toThrow(
      new RegExp(SIGN_UP_NAMESPACE_NAME),
    );
    expect(GROUP_IDS).toHaveLength(8);
  });

  it("cover every other namespace of the file", () => {
    for (const namespace of Object.keys(shopCatalogueOf(ro))) {
      expect(() => groupOfNamespace(namespace), namespace).not.toThrow();
    }
  });
});

describe("the staff screen and its save, over a real store", () => {
  const PAGE: PanelQuery = {
    group: "all",
    status: "all",
    source: "all",
    search: "",
    page: 1,
  };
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

  async function pageOf(
    store: FakeTranslationStore,
    query: Partial<PanelQuery>,
  ) {
    return readTranslationPage(
      store,
      panelLabelsOf(ro),
      { ...PAGE, ...query },
      DEPLOYED_ONLY_CATALOGUE,
    );
  }

  async function everyRowOf(store: FakeTranslationStore) {
    const first = await pageOf(store, {});
    const pages = Math.ceil(first.total / first.pageSize);
    const rest = await Promise.all(
      Array.from({ length: pages - 1 }, (_, index) =>
        pageOf(store, { page: index + 2 }),
      ),
    );
    return [first, ...rest].flatMap((page) => page.rows);
  }

  it.each(LOCALES)(
    "refuses to save a text for a sign-up key in %s as unknown-key and writes nothing",
    async (locale) => {
      const store = newStore();
      const catalogue = keyCatalogueOf([]);
      const snapshot = await readSnapshot(store);

      const result = await saveDraftChange(
        {
          store,
          now: () => new Date(),
          createdRows: () => Promise.resolve([]),
        },
        {
          command: {
            kind: "set",
            locale,
            key: NOT_FOUND_BODY_KEY,
            text: `${leafOf(ro, NOT_FOUND_BODY_KEY)} more`,
          },
          expected: snapshotOf(
            rowStatusInputOf(
              NOT_FOUND_BODY_KEY,
              snapshot.published,
              snapshot.draft,
              catalogue,
            ),
          ),
          ...actor,
        },
      );

      expect(result).toEqual({ kind: "refused", code: "unknown-key" });
      const after = await readSnapshot(store);
      expect(after.draft.texts[locale].size).toBe(0);
      expect(after.draftRevision).toBe(snapshot.draftRevision);
    },
  );

  it("lists no row for a sign-up key: not by its id, not by a search for its words, not on any page of the list", async () => {
    const store = newStore();
    const searchFor = (key: string) =>
      pageOf(store, { search: foldedForSearch(leafOf(ro, key)) });
    const [nothingByRow, nothingBySearch, deployedBySearch] = await Promise.all(
      [
        pageOf(store, { row: NOT_FOUND_BODY_KEY }),
        searchFor(NOT_FOUND_BODY_KEY),
        searchFor("accountCheckInbox.validity"),
      ],
    );

    expect(nothingByRow.rows).toEqual([]);
    expect(nothingBySearch.rows).toEqual([]);
    expect(
      deployedBySearch.total,
      "the search finds a deployed sentence",
    ).toBeGreaterThan(0);
    const everyRowId = (await everyRowOf(store)).map((row) => row.id);
    expect(everyRowId.length).toBeGreaterThan(1000);
    expect(
      everyRowId.filter((id) => id.startsWith(SIGN_UP_NAMESPACE_NAME)),
    ).toEqual([]);
  });
});

function leafOf(messages: Catalogue, key: string): string {
  const found = catalogueLeaves(messages).find(([name]) => name === key);
  if (found === undefined) throw new Error(`no leaf at ${key}`);
  return found[1];
}
