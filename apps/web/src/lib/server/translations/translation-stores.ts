import "server-only";

import {
  NeonTranslationStore,
  TranslationStoreError,
  type TranslationStore,
  type TranslationStoreOperation,
} from "@lemnaria/persistence";

// The application's one translation store: the database's, made on first use and never at import or build, as
// `price-stores.ts` makes its own. With no `DATABASE_URL` there is no connection to make, which is not a defect of a
// request: the store that answers every call "database" is held then, so the loader falls back to the files and writes
// one line of the cause (`unreachable`).

function unreachable(operation: TranslationStoreOperation): Promise<never> {
  return Promise.reject(new TranslationStoreError(operation, "database"));
}

/** The store held where no database connection can be made. */
export const UNREACHABLE_TRANSLATION_STORE: TranslationStore = Object.freeze({
  readNewestVersionId: () => unreachable("read the newest translation version"),
  readTexts: () => unreachable("read the texts of a translation version"),
  readReviews: () => unreachable("read the reviews of a translation version"),
  listVersions: () => unreachable("list the translation versions"),
  readVersion: () => unreachable("read a translation version"),
  readDraft: () => unreachable("read the translation draft"),
  writeDraft: () => unreachable("write the translation draft"),
  publish: () => unreachable("publish the translations"),
  restoreToDraft: () =>
    unreachable("restore a translation version to the draft"),
});

/**
 * The key the process-wide store is held under, on `globalThis` and not in module scope: a development server can load
 * this module more than once, and one connection object per process is enough. Exported for the tests that need a fresh
 * world.
 */
export const TRANSLATION_STORE_GLOBAL_KEY: unique symbol = Symbol.for(
  "lemnaria.translationStore",
);

interface HoldsTranslationStore {
  [TRANSLATION_STORE_GLOBAL_KEY]: TranslationStore | undefined;
}

/**
 * The translation store of this process. A value the driver refuses throws to the request that met it and is tried
 * again by the next; only a store that was made is kept.
 */
export function getTranslationStore(): TranslationStore {
  if (!process.env.DATABASE_URL) return UNREACHABLE_TRANSLATION_STORE;
  const held = globalThis as unknown as HoldsTranslationStore;
  const existing = held[TRANSLATION_STORE_GLOBAL_KEY];
  if (existing !== undefined) return existing;
  const made = new NeonTranslationStore();
  held[TRANSLATION_STORE_GLOBAL_KEY] = made;
  return made;
}
