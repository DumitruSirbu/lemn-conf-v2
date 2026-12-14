import {
  FakeTranslationStore,
  type TranslationStore,
} from "@lemnaria/persistence";

import type { CreatedRow } from "@/translations/created-row-keys";

import { currentAccountWorld } from "./account-world";
import { LEMNARIA_ORGANIZATION_ID } from "./lemnaria-organization";

// The fake translation store joined to the account world's sessions: mock `translation-stores` with
// `translationStoresModule()` and call `freshTranslationWorld()` after `freshAccountWorld()`. Every port method the code
// under test calls is recorded, and a test can run its own step just before one, to seed a race the fake would otherwise
// not give: another session writing between a service's read and its write.

type PortMethod = keyof TranslationStore;

export interface TranslationWorld {
  readonly fake: FakeTranslationStore;
  readonly port: TranslationStore;
  /** Every port method called, in order. */
  readonly calls: PortMethod[];
  /** Runs `step` once, just before the next call of `method`; the call goes on when it settles. */
  beforeNext(method: PortMethod, step: () => Promise<void>): void;
  /** Makes every port method reject with this error. */
  failWith: Error | undefined;
  /** The created rows of the active price book (M14 W6); none until a test names some. */
  createdRows: readonly CreatedRow[];
}

let current: TranslationWorld | undefined;

export function currentTranslationWorld(): TranslationWorld {
  if (current === undefined) {
    throw new Error(
      "No translation world: call freshTranslationWorld() in beforeEach",
    );
  }
  return current;
}

export function freshTranslationWorld(): TranslationWorld {
  const { sessions, now } = currentAccountWorld();
  const fake = new FakeTranslationStore(LEMNARIA_ORGANIZATION_ID, {
    sessions,
    now,
  });
  fake.seedLemnariaLikeOrganization();
  const calls: PortMethod[] = [];
  const steps = new Map<PortMethod, () => Promise<void>>();

  const through = <Method extends PortMethod>(
    method: Method,
  ): TranslationStore[Method] =>
    ((...args: unknown[]) => {
      calls.push(method);
      const run = async () => {
        const step = steps.get(method);
        if (step !== undefined) {
          steps.delete(method);
          await step();
        }
        if (world.failWith !== undefined) throw world.failWith;
        const call = fake[method] as (...parameters: unknown[]) => unknown;
        return call.apply(fake, args);
      };
      return run();
    }) as TranslationStore[Method];

  const world: TranslationWorld = {
    fake,
    calls,
    failWith: undefined,
    createdRows: [],
    beforeNext: (method, step) => {
      steps.set(method, step);
    },
    port: {
      readNewestVersionId: through("readNewestVersionId"),
      readTexts: through("readTexts"),
      readReviews: through("readReviews"),
      listVersions: through("listVersions"),
      readVersion: through("readVersion"),
      readDraft: through("readDraft"),
      writeDraft: through("writeDraft"),
      publish: through("publish"),
      restoreToDraft: through("restoreToDraft"),
    },
  };
  current = world;
  return world;
}

export function translationStoresModule() {
  return { getTranslationStore: () => currentTranslationWorld().port };
}

/** The reader of the active book's created rows, over the world's own list: mock `translation-created-rows` with it. */
export function createdRowsModule() {
  return {
    readActiveCreatedRows: () =>
      Promise.resolve({
        bookVersionId: "test-book",
        rows: currentTranslationWorld().createdRows,
      }),
  };
}
