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

let madeStore: TranslationStore | undefined;

/**
 * The translation store of this module graph, made on first use. It is held in module scope and deliberately NOT on
 * `globalThis`: Next builds the page and the route handlers as separate module graphs, each with its own copy of
 * `@lemnaria/persistence`, and a store made by one copy answers `instanceof TranslationStoreError` and the audit
 * record's brand only for that copy's callers. A store shared across graphs refused every panel write as `unavailable`
 * (the store holds no state and its driver is a stateless HTTP client, so there is nothing to share).
 * A value the driver refuses throws to the request that met it and is tried again by the next.
 */
export function getTranslationStore(): TranslationStore {
  if (!process.env.DATABASE_URL) return UNREACHABLE_TRANSLATION_STORE;
  madeStore ??= new NeonTranslationStore();
  return madeStore;
}
