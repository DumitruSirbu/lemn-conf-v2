import { describe, expect, it } from "vitest";

import {
  DEPLOYED_ONLY_CATALOGUE,
  deployedTextOf,
  keyCatalogueOf,
} from "@/lib/server/translations/translation-deployed";
import { changesTurning } from "@/lib/server/translations/translation-restore-plan";
import {
  draftChangesOf,
  publishedStateOf,
} from "@/lib/server/translations/translation-state";
import { countPublishableChanges } from "@/translations/text-status";

// §4 rule 11, on the production path: the draft that turns the newest version into version 1 (the empty document) puts every
// text back to the files and every reference away, and leaves out what a person could not see change.

const STAMP = { by: "account", at: "2026-11-30T12:00:00.000Z" };
const EMPTY_VERSION = { texts: {}, reviews: {} };
const KEY = "room.title";
const OTHER_KEY = "reviewScreen.callToAction";

function turningToTheFiles(
  texts: unknown,
  reviews: unknown,
  catalogue = DEPLOYED_ONLY_CATALOGUE,
) {
  return changesTurning({
    newest: publishedStateOf(texts, reviews),
    target: EMPTY_VERSION,
    catalogue,
    authorship: STAMP,
  });
}

describe("rule 11: restoring version 1", () => {
  it("puts a reset for every published entry and a clear for every reference into the draft", () => {
    const restored = turningToTheFiles(
      {
        ro: { [KEY]: { text: "x", base: "y" } },
        ru: { [OTHER_KEY]: { text: "x", base: null } },
      },
      {
        [KEY]: { ro: "x", ru: "y" },
        [OTHER_KEY]: { ro: "x", ru: null },
      },
    );

    expect([...restored.texts.ro.keys()]).toEqual([KEY]);
    expect([...restored.texts.ru.keys()]).toEqual([OTHER_KEY]);
    expect(restored.texts.ro.get(KEY)).toEqual({ kind: "reset", ...STAMP });
    expect(restored.reviews.get(OTHER_KEY)).toEqual({
      kind: "clear",
      ...STAMP,
    });
    expect([...restored.reviews.keys()].sort()).toEqual(
      [OTHER_KEY, KEY].sort(),
    );
  });

  it("is an empty draft over an empty version", () => {
    const restored = turningToTheFiles({}, {});

    expect(countPublishableChanges(draftChangesOf(restored))).toBe(0);
  });

  it("writes nothing for a key the catalogue no longer holds, whatever the stored document names", () => {
    const hostile = JSON.parse(
      '{"ro":{"__proto__":{"text":"x","base":"y"},"gone.key":{"text":"x","base":"y"}}}',
    ) as unknown;

    const restored = turningToTheFiles(hostile, {
      "gone.key": { ro: "x", ru: "y" },
    });

    expect(restored.texts.ro.size).toBe(0);
    expect(restored.reviews.size).toBe(0);
  });

  it("leaves out an entry that says what the file says: taking it away changes nothing a person can see", () => {
    const fileText = deployedTextOf("ro", KEY) ?? "";

    const restored = turningToTheFiles(
      { ro: { [KEY]: { text: fileText, base: fileText } } },
      {},
    );

    expect(restored.texts.ro.size).toBe(0);
  });

  it("keeps the reset of a stale entry: it takes „De revizuit” away even though the file text renders either way", () => {
    const restored = turningToTheFiles(
      { ro: { [KEY]: { text: "edited", base: "an older file text" } } },
      {},
    );

    expect([...restored.texts.ro.keys()]).toEqual([KEY]);
  });

  it("counts a reference left alone on a key as one change, so the draft it leaves can be published and dropped", () => {
    const fileText = deployedTextOf("ro", KEY) ?? "";

    const restored = turningToTheFiles(
      { ro: { [KEY]: { text: fileText, base: fileText } } },
      { [KEY]: { ro: fileText, ru: "Камера" } },
    );

    expect(restored.texts.ro.size).toBe(0);
    expect(restored.reviews.get(KEY)).toEqual({ kind: "clear", ...STAMP });
    expect(countPublishableChanges(draftChangesOf(restored))).toBe(1);
  });

  it("writes a set where the target holds an entry the newest lacks", () => {
    const target = { ro: { [KEY]: { text: "older", base: "base" } } };

    const restored = changesTurning({
      newest: publishedStateOf({}, {}),
      target: { texts: target, reviews: {} },
      catalogue: keyCatalogueOf([]),
      authorship: STAMP,
    });

    expect(restored.texts.ro.get(KEY)).toEqual({
      kind: "set",
      text: "older",
      base: "base",
      ...STAMP,
    });
  });
});
