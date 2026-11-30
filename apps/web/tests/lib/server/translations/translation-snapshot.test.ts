import { TranslationStoreError } from "@lemnaria/persistence";
import { describe, expect, it } from "vitest";

import {
  readSnapshot,
  type SnapshotStore,
} from "@/lib/server/translations/translation-snapshot";

// The newest version is read before the draft, so a publish between the two leaves a draft that starts from a version newer
// than the one just read: a torn pair, read again once and refused when it is still torn.

function storeAnswering(parts: {
  readonly newestSequenceNumbers: readonly number[];
  readonly draftBase: number | undefined;
}): SnapshotStore & { readonly reads: () => number } {
  let reads = 0;
  return {
    reads: () => reads,
    readNewestVersionId: () => {
      const sequenceNumber =
        parts.newestSequenceNumbers[
          Math.min(reads, parts.newestSequenceNumbers.length - 1)
        ] ?? 1;
      reads += 1;
      return Promise.resolve({
        versionId: `Version${String(sequenceNumber)}`,
        sequenceNumber,
      });
    },
    readTexts: () => Promise.resolve({ kind: "found", texts: {} }),
    readReviews: () => Promise.resolve({ kind: "found", reviews: {} }),
    readDraft: () =>
      Promise.resolve({
        draftRevision: "R",
        changes: {},
        ...(parts.draftBase === undefined
          ? {}
          : { baseSequenceNumber: parts.draftBase }),
      }),
  };
}

describe("a snapshot whose draft starts from a newer version than the newest read", () => {
  it("is read again once, and the second pair is the snapshot", async () => {
    const store = storeAnswering({
      newestSequenceNumbers: [2, 3],
      draftBase: 3,
    });

    const snapshot = await readSnapshot(store);

    expect(snapshot.newest.sequenceNumber).toBe(3);
    expect(store.reads()).toBe(2);
  });

  it("is the store's defect when the second pair is torn as well", async () => {
    const store = storeAnswering({ newestSequenceNumbers: [2], draftBase: 5 });

    await expect(readSnapshot(store)).rejects.toBeInstanceOf(
      TranslationStoreError,
    );
  });

  it.each([[undefined], [1], [2]])(
    "is read once when the draft starts from %s, at or before the newest",
    async (draftBase) => {
      const store = storeAnswering({ newestSequenceNumbers: [2], draftBase });

      await readSnapshot(store);

      expect(store.reads()).toBe(1);
    },
  );
});
