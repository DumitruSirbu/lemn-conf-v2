import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { FakeTranslationStore } from "../src/fake-translation-store.js";
import {
  MAX_TRANSLATION_DOCUMENT_BYTES,
  TRANSLATION_VERSION_ONE_ID,
  storableDocumentJsonOf,
} from "../src/translation-store.js";
import { newFakeDashboardWorld } from "./support/fake-dashboard-world.js";
import {
  describeTranslationStoreContract,
  translationAuditOf,
} from "./support/translation-store-contract.js";
import type { TranslationWorld } from "./support/translation-store-contract.js";

/** The fake with its own audit log behind the world's staff, as the contract's world. */
function newTranslationWorld(): TranslationWorld & {
  readonly fake: FakeTranslationStore;
} {
  const world = newFakeDashboardWorld();
  const fake = new FakeTranslationStore(world.organizationId, {
    sessions: world.sessions,
  });
  fake.seedLemnariaLikeOrganization();
  return {
    ...world,
    store: fake,
    fake,
    auditEventsOf: (accountId) =>
      Promise.resolve(
        fake
          .heldAuditEvents()
          .filter((event) => event.actorAccountId === accountId)
          .map(({ action, detail }) => ({
            action,
            designId: undefined,
            detail,
          })),
      ),
  };
}

describeTranslationStoreContract("FakeTranslationStore", () =>
  Promise.resolve(newTranslationWorld()),
);

describe("FakeTranslationStore, as the migrations leave the tables", () => {
  it("holds version 1 alone, empty and live, with a draft at revision 0 that holds nothing and no base", async () => {
    const world = newTranslationWorld();

    expect(await world.store.readNewestVersionId()).toEqual({
      versionId: TRANSLATION_VERSION_ONE_ID,
      sequenceNumber: 1,
    });
    expect(await world.store.listVersions({ page: 1 })).toMatchObject({
      total: 1,
    });
    expect(await world.store.readDraft()).toEqual({
      draftRevision: "0",
      changes: {},
    });
  });
});

describe("FakeTranslationStore reads only the columns each read is for (A2-5)", () => {
  it("selects id and sequence_number for the newest version, texts alone for the texts, and never reviews on the customer path", async () => {
    const { store, fake } = newTranslationWorld();

    const newest = await store.readNewestVersionId();
    await store.readTexts(newest.versionId);
    await store.readReviews(newest.versionId);

    expect(fake.recordedReads()).toEqual([
      {
        operation: "read the newest translation version",
        columns: ["id", "sequence_number"],
      },
      {
        operation: "read the texts of a translation version",
        columns: ["texts"],
      },
      {
        operation: "read the reviews of a translation version",
        columns: ["reviews"],
      },
    ]);
  });
});

/** The catalogue held 1957 leaves per language before the translations panel added its own words. */
const LEAVES_BEFORE_THE_PANEL_WORDS = 1957;

describe("a fixture with every leaf overridden, with bases and references (A2-6)", () => {
  const MESSAGES = new URL("../../../apps/web/src/messages/", import.meta.url);

  function leavesOf(file: string): Record<string, string> {
    const leaves: Record<string, string> = {};
    const walk = (node: unknown, path: readonly string[]): void => {
      if (typeof node === "string") {
        leaves[path.join(".")] = node;
        return;
      }
      for (const [key, child] of Object.entries(node as object)) {
        walk(child, [...path, key]);
      }
    };
    walk(JSON.parse(readFileSync(new URL(file, MESSAGES), "utf8")), []);
    return leaves;
  }

  it("fits the application's own 2 MiB limit with room, and a store accepts it", async () => {
    const ro = leavesOf("ro.json");
    const ru = leavesOf("ru.json");
    const entries = (leaves: Record<string, string>) =>
      Object.fromEntries(
        Object.entries(leaves).map(([key, text]) => [
          key,
          { text, base: text },
        ]),
      );
    const texts = { ro: entries(ro), ru: entries(ru) };
    const reviews = Object.fromEntries(
      Object.keys(ro).map((key) => [key, { ro: ro[key], ru: ru[key] }]),
    );
    const world = newTranslationWorld();
    const staff = await world.aStaffMember();
    const newest = await world.store.readNewestVersionId();

    const textsBytes = new TextEncoder().encode(
      storableDocumentJsonOf(texts, "publish the translations"),
    ).length;
    const reviewsBytes = new TextEncoder().encode(
      storableDocumentJsonOf(reviews, "publish the translations"),
    ).length;
    const result = await world.store.publish({
      expectedDraftRevision: (await world.store.readDraft()).draftRevision,
      expectedSequenceNumber: newest.sequenceNumber,
      texts,
      reviews,
      changeCount: 3476,
      audit: translationAuditOf(staff, "translation-published", {
        sequenceNumber: newest.sequenceNumber + 1,
        changeCount: 3476,
      }),
    });

    // Every leaf of both files, however many the catalogue holds now: the fixture is the whole of it, not a pinned count.
    expect(Object.keys(ro).length).toBeGreaterThan(
      LEAVES_BEFORE_THE_PANEL_WORDS,
    );
    expect(Object.keys(ru)).toHaveLength(Object.keys(ro).length);
    expect(textsBytes).toBeLessThan(MAX_TRANSLATION_DOCUMENT_BYTES);
    expect(reviewsBytes).toBeLessThan(MAX_TRANSLATION_DOCUMENT_BYTES);
    expect(result.kind).toBe("ok");
  });
});
