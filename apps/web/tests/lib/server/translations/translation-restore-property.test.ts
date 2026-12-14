import { FakeTranslationStore } from "@lemnaria/persistence";
import fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";

import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import type { DraftCommand } from "@/lib/server/translations/translation-draft-plan";
import {
  DEPLOYED_ONLY_CATALOGUE,
  deployedTextOf,
} from "@/lib/server/translations/translation-deployed";
import { saveDraftChange } from "@/lib/server/translations/translation-draft-service";
import {
  rowStatusInputOf,
  snapshotOf,
} from "@/lib/server/translations/translation-key-state";
import {
  publishDraft,
  restoreVersionToDraft,
} from "@/lib/server/translations/translation-publish-service";
import { readSnapshot } from "@/lib/server/translations/translation-snapshot";
import { draftChangesOf } from "@/lib/server/translations/translation-state";
import { countPublishableChanges } from "@/translations/text-status";

import {
  currentAccountWorld,
  freshAccountWorld,
} from "../../../support/account-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { signedInAs } from "../../../support/staff-world";

// A4-6 (M14 W4): a version holds the complete documents, so restoring version *n* and publishing yields a newest version
// whose `texts` and `reviews` equal *n*'s, whatever edits, confirms, reverts and publishes came before. Swept over random
// sequences of the draft's four commands and publishes, at the service level so the limiter is not in the way.

const KEYS = ["room.title", "reviewScreen.callToAction"] as const;
const ROMANIAN_TEXTS = ["Alpha", "Beta", "Gamma delta"] as const;
const RUSSIAN_TEXTS = ["Альфа", "Бета", "Гамма дельта"] as const;
const LONGEST_SEQUENCE = 24;
const RUNS = 120;

type Operation =
  | {
      readonly kind: "set";
      readonly locale: "ro" | "ru";
      readonly key: (typeof KEYS)[number];
      readonly text: string;
    }
  | {
      readonly kind: "reset" | "confirm";
      readonly locale: "ro" | "ru";
      readonly key: (typeof KEYS)[number];
    }
  | { readonly kind: "publish" };

const keyArbitrary = fc.constantFrom(...KEYS);
const setArbitrary = fc.oneof(
  fc.record({
    kind: fc.constant("set" as const),
    locale: fc.constant("ro" as const),
    key: keyArbitrary,
    text: fc.constantFrom(...ROMANIAN_TEXTS),
  }),
  fc.record({
    kind: fc.constant("set" as const),
    locale: fc.constant("ru" as const),
    key: keyArbitrary,
    text: fc.constantFrom(...RUSSIAN_TEXTS),
  }),
);
const operationArbitrary: fc.Arbitrary<Operation> = fc.oneof(
  { weight: 5, arbitrary: setArbitrary },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constantFrom("reset" as const, "confirm" as const),
      locale: fc.constantFrom("ro" as const, "ru" as const),
      key: keyArbitrary,
    }),
  },
  { weight: 3, arbitrary: fc.constant({ kind: "publish" as const }) },
);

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

async function perform(store: FakeTranslationStore, operation: Operation) {
  if (operation.kind === "publish") {
    const snapshot = await readSnapshot(store);
    const published = await publishDraft(store, {
      expectedDraftRevision: snapshot.draftRevision,
      expectedNewestSequenceNumber: snapshot.newest.sequenceNumber,
      ...actor,
    });
    return published.kind === "published" ? published.versionId : undefined;
  }
  const snapshot = await readSnapshot(store);
  const { locale, key } = operation;
  const command: DraftCommand =
    operation.kind === "set"
      ? { kind: "set", locale, key, text: operation.text }
      : { kind: operation.kind, locale, key };
  await saveDraftChange(
    {
      store,
      now: () => new Date(),
      createdRows: () => Promise.resolve([]),
    },
    {
      command,
      expected: snapshotOf(
        rowStatusInputOf(
          key,
          snapshot.published,
          snapshot.draft,
          DEPLOYED_ONLY_CATALOGUE,
        ),
      ),
      ...actor,
    },
  );
  return undefined;
}

/** Every version the sequence published, version 1 first. */
async function runSequence(
  store: FakeTranslationStore,
  operations: readonly Operation[],
) {
  const versionIds = [(await store.readNewestVersionId()).versionId];
  for (const operation of operations) {
    const published = await perform(store, operation);
    if (published !== undefined) versionIds.push(published);
  }
  return versionIds;
}

async function restoreThenPublish(
  store: FakeTranslationStore,
  versionId: string,
) {
  const snapshot = await readSnapshot(store);
  const restored = await restoreVersionToDraft(store, {
    versionId,
    expectedDraftRevision: snapshot.draftRevision,
    expectedNewestSequenceNumber: snapshot.newest.sequenceNumber,
    confirmDropped: countPublishableChanges(draftChangesOf(snapshot.draft)),
    catalogue: DEPLOYED_ONLY_CATALOGUE,
    at: new Date(),
    ...actor,
  });
  expect(restored.kind).toBe("restored");
  const afterRestore = await readSnapshot(store);
  const published = await publishDraft(store, {
    expectedDraftRevision: afterRestore.draftRevision,
    expectedNewestSequenceNumber: afterRestore.newest.sequenceNumber,
    ...actor,
  });
  expect(["published", "nothing-to-publish"]).toContain(published.kind);
}

/** Version 1 is the empty overlay, `{}`; a later one spells the same nothing as `{ro: {}, ru: {}}`. The reader treats both alike. */
function withBothLanguages(texts: unknown): Record<string, unknown> {
  const held = texts as Record<string, unknown>;
  return { ...held, ro: held.ro ?? {}, ru: held.ru ?? {} };
}

function versionHeld(versionId: string | undefined): string {
  if (versionId === undefined) {
    throw new Error("the sequence held no such version");
  }
  return versionId;
}

async function documentsOf(store: FakeTranslationStore, versionId: string) {
  const found = await store.readVersion(versionId);
  if (found.kind !== "found")
    throw new Error("a version the test named is not held");
  return {
    texts: withBothLanguages(found.version.texts),
    reviews: found.version.reviews,
  };
}

async function newestDocuments(store: FakeTranslationStore) {
  return documentsOf(store, (await store.readNewestVersionId()).versionId);
}

describe("A4-6 the version holds the complete documents", () => {
  it("restoring any version and publishing yields documents equal to that version's, over random edit sequences", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(operationArbitrary, { maxLength: LONGEST_SEQUENCE }),
        fc.nat(),
        async (operations, pick) => {
          const store = newStore();
          const versionIds = await runSequence(store, operations);
          const target = versionHeld(versionIds[pick % versionIds.length]);
          const wanted = await documentsOf(store, target);

          await restoreThenPublish(store, target);

          expect(await newestDocuments(store)).toEqual(wanted);
        },
      ),
      { numRuns: RUNS },
    );
  });

  it("restoring version 1 and publishing leaves no entry anywhere: the files are what renders", async () => {
    const store = newStore();
    const [versionOne] = await runSequence(store, [
      { kind: "set", locale: "ro", key: "room.title", text: "Alpha" },
      { kind: "publish" },
      { kind: "set", locale: "ru", key: "room.title", text: "Альфа" },
      { kind: "confirm", locale: "ro", key: "reviewScreen.callToAction" },
      { kind: "publish" },
    ]);

    await restoreThenPublish(store, versionHeld(versionOne));

    const newest = await newestDocuments(store);
    expect(newest.reviews).toEqual({});
    expect(
      Object.values(newest.texts as Record<string, object>).flatMap((texts) =>
        Object.keys(texts),
      ),
    ).toEqual([]);
    expect((await store.readNewestVersionId()).sequenceNumber).toBe(4);
  });

  it("leaves a draft of one reference to clear that can be published, and whose number the next restore asks for", async () => {
    const store = newStore();
    const fileText = deployedTextOf("ro", "room.title") ?? "";
    const [versionOne] = await runSequence(store, [
      { kind: "set", locale: "ro", key: "room.title", text: "Alpha" },
      { kind: "publish" },
      { kind: "set", locale: "ro", key: "room.title", text: fileText },
      { kind: "publish" },
    ]);
    const shown = await readSnapshot(store);

    const restored = await restoreVersionToDraft(store, {
      versionId: versionHeld(versionOne),
      expectedDraftRevision: shown.draftRevision,
      expectedNewestSequenceNumber: shown.newest.sequenceNumber,
      confirmDropped: undefined,
      catalogue: DEPLOYED_ONLY_CATALOGUE,
      at: new Date(),
      ...actor,
    });

    expect(restored.kind).toBe("restored");
    const afterRestore = await readSnapshot(store);
    expect(afterRestore.draft.texts.ro.size).toBe(0);
    expect([...afterRestore.draft.reviews.values()]).toHaveLength(1);
    expect(countPublishableChanges(draftChangesOf(afterRestore.draft))).toBe(1);
    const again = await restoreVersionToDraft(store, {
      versionId: versionHeld(versionOne),
      expectedDraftRevision: afterRestore.draftRevision,
      expectedNewestSequenceNumber: afterRestore.newest.sequenceNumber,
      confirmDropped: undefined,
      catalogue: DEPLOYED_ONLY_CATALOGUE,
      at: new Date(),
      ...actor,
    });
    expect(again).toEqual({ kind: "confirm-required", pendingCount: 1 });
    const published = await publishDraft(store, {
      expectedDraftRevision: afterRestore.draftRevision,
      expectedNewestSequenceNumber: afterRestore.newest.sequenceNumber,
      ...actor,
    });
    expect(published).toMatchObject({ kind: "published", changeCount: 1 });
  });
});
