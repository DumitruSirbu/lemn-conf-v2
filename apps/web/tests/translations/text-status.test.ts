// M14 W1 (A1-7): the status rules of §4, as tables, and the properties the plan names: 5(a)–(g), 9 and 10, and that a
// change to one key changes no other key's badges. The inputs are small synthetic texts where a rule is a row of a table,
// and the real catalogues where a property needs a deploy to pull into.
import { readFileSync } from "node:fs";

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";
import {
  editorModelOf,
  serialiseEditorModel,
  wordSlotsOf,
  withWordSlots,
} from "@/translations/editor-fields";
import {
  mergeTexts,
  storedEntriesOf,
  type StoredText,
} from "@/translations/text-overlay";
import {
  applyReviewRule,
  badgeCountsOf,
  changesRestoringTheFiles,
  countPublishableChanges,
  deriveRowStatus,
  effectiveTextsOf,
  isFlaggedByOtherLanguage,
  isNoOpSet,
  unionOfBadges,
  type DraftChanges,
  type ReviewChange,
  type ReviewReference,
  type RowStatusInput,
  type TextsByLocale,
} from "@/translations/text-status";

import { catalogueLeaves } from "../support/catalogues";

type Locale = "ro" | "ru";

const BOTH = (ro: string | null, ru: string | null): TextsByLocale => ({
  ro,
  ru,
});

function inputOf(parts: Partial<RowStatusInput>): RowStatusInput {
  return {
    deployed: BOTH("F-ro", "F-ru"),
    entries: { ro: null, ru: null },
    reading: "icu",
    reference: null,
    hasDraftTextChange: { ro: false, ru: false },
    confirmedLocale: null,
    ...parts,
  };
}

const entryOver = (base: string, text: string): StoredText => ({ text, base });

describe("rule 4: De revizuit from the other language", () => {
  const REFERENCE: ReviewReference = BOTH("a", "b");
  const flaggedLanguages = (
    effective: TextsByLocale,
    reference: ReviewReference | null,
  ) =>
    (["ro", "ru"] as const).filter((locale) =>
      isFlaggedByOtherLanguage({ locale, effective, reference }),
    );

  it.each([
    ["no reference: nothing was edited", BOTH("x", "y"), null, []],
    ["both agree with the reference", BOTH("a", "b"), REFERENCE, []],
    [
      "Romanian equals it and Russian does not: Romanian is flagged",
      BOTH("a", "changed"),
      REFERENCE,
      ["ro"],
    ],
    [
      "Russian equals it and Romanian does not: Russian is flagged",
      BOTH("changed", "b"),
      REFERENCE,
      ["ru"],
    ],
    [
      "neither equals it: both are flagged",
      BOTH("c", "d"),
      REFERENCE,
      ["ro", "ru"],
    ],
  ] as const)("%s", (_name, effective, reference, expected) => {
    expect(flaggedLanguages(effective, reference)).toEqual(expected);
  });

  it("flags nothing on a language with no text (Lipsa excludes De revizuit)", () => {
    expect(flaggedLanguages(BOTH(null, "changed"), REFERENCE)).toEqual(["ru"]);
    expect(
      deriveRowStatus(
        inputOf({
          deployed: BOTH("F-ro", null),
          reference: BOTH("F-ro", "was"),
        }),
        "ru",
      ),
    ).toEqual({ isUnpublished: false, reviewReasons: [], isMissing: true });
  });
});

describe("rule 5: the reference rule, row by row", () => {
  const rule = (
    effective: TextsByLocale,
    reference: ReviewReference | null,
    change: ReviewChange,
  ) => applyReviewRule({ effective, reference }, change);
  const edit = (locale: Locale, textAfter: string | null): ReviewChange => ({
    kind: "edit",
    locale,
    textAfter,
  });

  it("with no reference, a change of a language that had text, the other having text, stores both texts before", () => {
    expect(rule(BOTH("a", "b"), null, edit("ro", "a2"))).toEqual(
      BOTH("a", "b"),
    );
    expect(rule(BOTH("a", "b"), null, edit("ru", "b2"))).toEqual(
      BOTH("a", "b"),
    );
  });

  it("with a reference the other language still shows, it is unchanged", () => {
    const reference = BOTH("a0", "b");
    expect(rule(BOTH("a", "b"), reference, edit("ro", "a2"))).toEqual(
      reference,
    );
  });

  it("with a reference the other language no longer shows, acting on the key stores both texts after", () => {
    expect(rule(BOTH("a", "b2"), BOTH("a0", "b"), edit("ro", "a2"))).toEqual(
      BOTH("a2", "b2"),
    );
  });

  it("filling a Lipsa text stores both texts after, with or without a reference", () => {
    expect(rule(BOTH(null, "b"), null, edit("ro", "a"))).toEqual(
      BOTH("a", "b"),
    );
    expect(rule(BOTH(null, "b"), BOTH("x", "y"), edit("ro", "a"))).toEqual(
      BOTH("a", "b"),
    );
  });

  it("leaves the reference alone when the other language has no text (Lipsa is the signal)", () => {
    expect(rule(BOTH("a", null), null, edit("ro", "a2"))).toBeNull();
    const reference = BOTH("x", "y");
    expect(rule(BOTH("a", null), reference, edit("ro", "a2"))).toEqual(
      reference,
    );
  });

  it("leaves the reference alone when the change leaves the effective text equal", () => {
    expect(rule(BOTH("a", "b"), null, edit("ro", "a"))).toBeNull();
    const reference = BOTH("x", "y");
    expect(rule(BOTH("a", "b"), reference, edit("ru", "b"))).toEqual(reference);
  });

  it("a confirm stores both texts now where a reference exists, and does nothing where none does", () => {
    expect(rule(BOTH("a", "b"), null, { kind: "confirm" })).toBeNull();
    expect(rule(BOTH("a", "b2"), BOTH("a", "b"), { kind: "confirm" })).toEqual(
      BOTH("a", "b2"),
    );
  });
});

describe("rule 5 properties (a) to (g)", () => {
  interface Pair {
    readonly texts: TextsByLocale;
    readonly reference: ReviewReference | null;
  }
  const editPair = (
    pair: Pair,
    locale: Locale,
    textAfter: string | null,
  ): Pair => ({
    texts: { ...pair.texts, [locale]: textAfter },
    reference: applyReviewRule(
      { effective: pair.texts, reference: pair.reference },
      { kind: "edit", locale, textAfter },
    ),
  });
  const confirmPair = (pair: Pair): Pair => ({
    texts: pair.texts,
    reference: applyReviewRule(
      { effective: pair.texts, reference: pair.reference },
      { kind: "confirm" },
    ),
  });
  const flagged = (pair: Pair, locale: Locale) =>
    isFlaggedByOtherLanguage({
      locale,
      effective: pair.texts,
      reference: pair.reference,
    });
  const otherOf = (locale: Locale): Locale => (locale === "ro" ? "ru" : "ro");

  const scenario = fc.record({
    changed: fc.constantFrom<Locale>("ro", "ru"),
    texts: fc.uniqueArray(fc.string({ minLength: 1, maxLength: 8 }), {
      minLength: 6,
      maxLength: 6,
    }),
  });

  it("(a) editing X only flags Y, (b) then editing Y clears both, (c) then editing X again flags Y again", () => {
    fc.assert(
      fc.property(scenario, ({ changed, texts: [t0, t1, t2, t3, t4] }) => {
        const other = otherOf(changed);
        const start: Pair = {
          texts: { [changed]: t0, [other]: t1 } as unknown as TextsByLocale,
          reference: null,
        };
        const afterA = editPair(start, changed, t2 ?? "");
        expect([flagged(afterA, changed), flagged(afterA, other)]).toEqual([
          false,
          true,
        ]);
        const afterB = editPair(afterA, other, t3 ?? "");
        expect([flagged(afterB, changed), flagged(afterB, other)]).toEqual([
          false,
          false,
        ]);
        const afterC = editPair(afterB, changed, t4 ?? "");
        expect([flagged(afterC, changed), flagged(afterC, other)]).toEqual([
          false,
          true,
        ]);
      }),
    );
  });

  it("(d) a confirm clears the flag, and (e) editing X back to the reference's text clears Y's flag", () => {
    fc.assert(
      fc.property(scenario, ({ changed, texts: [t0, t1, t2] }) => {
        const other = otherOf(changed);
        const start: Pair = {
          texts: { [changed]: t0, [other]: t1 } as unknown as TextsByLocale,
          reference: null,
        };
        const afterEdit = editPair(start, changed, t2 ?? "");
        const confirmed = confirmPair(afterEdit);
        expect([
          flagged(confirmed, changed),
          flagged(confirmed, other),
        ]).toEqual([false, false]);
        const restored = editPair(afterEdit, changed, t0 ?? "");
        expect([flagged(restored, changed), flagged(restored, other)]).toEqual([
          false,
          false,
        ]);
      }),
    );
  });

  it("(f) filling a Lipsa text flags nothing", () => {
    fc.assert(
      fc.property(scenario, ({ changed, texts: [t0, t1] }) => {
        const other = otherOf(changed);
        const start: Pair = {
          texts: { [changed]: null, [other]: t1 } as unknown as TextsByLocale,
          reference: null,
        };
        const filled = editPair(start, changed, t0 ?? "");
        expect([flagged(filled, changed), flagged(filled, other)]).toEqual([
          false,
          false,
        ]);
      }),
    );
  });

  it("(g) a reset and a keep behave as the edit they amount to: the file text back flags the other language", () => {
    const deployed = BOTH("F-ro", "F-ru");
    const published = inputOf({
      deployed,
      entries: { ro: entryOver("F-ro", "edited"), ru: null },
    });
    const beforeReset = effectiveTextsOf(published);
    expect(beforeReset.ro).toBe("edited");
    const afterReset = effectiveTextsOf({
      ...published,
      entries: { ro: null, ru: null },
    });
    expect(afterReset.ro).toBe("F-ro");
    const reference = applyReviewRule(
      { effective: beforeReset, reference: null },
      { kind: "edit", locale: "ro", textAfter: afterReset.ro },
    );
    expect(reference).toEqual(BOTH("edited", "F-ru"));
    expect(
      isFlaggedByOtherLanguage({
        locale: "ru",
        effective: afterReset,
        reference,
      }),
    ).toBe(true);
  });
});

describe("rule 2: Nepublicat, and what „Publica (N)” counts", () => {
  it("marks a language whose text the draft changed, and the flagged language's row for a confirm", () => {
    const changed = deriveRowStatus(
      inputOf({ hasDraftTextChange: { ro: true, ru: false } }),
      "ro",
    );
    expect(changed.isUnpublished).toBe(true);
    expect(
      deriveRowStatus(
        inputOf({ hasDraftTextChange: { ro: true, ru: false } }),
        "ru",
      ).isUnpublished,
    ).toBe(false);
    const confirmed = inputOf({ confirmedLocale: "ru" });
    expect(deriveRowStatus(confirmed, "ru").isUnpublished).toBe(true);
    expect(deriveRowStatus(confirmed, "ro").isUnpublished).toBe(false);
  });

  it("removes a no-op set: the same text over the same base as the published entry", () => {
    const published = entryOver("F", "edited");
    expect(isNoOpSet(published, entryOver("F", "edited"))).toBe(true);
    expect(isNoOpSet(published, entryOver("F", "other"))).toBe(false);
    expect(isNoOpSet(published, entryOver("F2", "edited"))).toBe(false);
    expect(isNoOpSet(null, entryOver("F", "edited"))).toBe(false);
  });

  it("counts one per (language, key) text change plus one per confirm, and not a side-effect reference or a clear", () => {
    const stamp = { by: "a", at: "t" };
    const changes: DraftChanges = {
      texts: {
        ro: {
          "k.one": { kind: "set", text: "x", base: "y", ...stamp },
          "k.two": { kind: "reset", ...stamp },
        },
        ru: { "k.one": { kind: "set", text: "x", base: "y", ...stamp } },
      },
      reviews: {
        "k.one": { ro: "a", ru: "b", ...stamp },
        "k.three": { ro: "a", ru: "b", ...stamp },
        "k.four": { kind: "clear", ...stamp },
      },
    };
    expect(countPublishableChanges(changes)).toBe(3 + 1);
    expect(countPublishableChanges({ texts: {}, reviews: {} })).toBe(0);
  });
});

describe("rule 3: De revizuit from a changed file", () => {
  it("shows a stale entry as De revizuit and renders the file text", () => {
    const input = inputOf({
      deployed: BOTH("F-new", "F-ru"),
      entries: { ro: entryOver("F-old", "edited"), ru: null },
    });
    expect(deriveRowStatus(input, "ro").reviewReasons).toEqual(["file"]);
    expect(effectiveTextsOf(input).ro).toBe("F-new");
  });

  it("keeping the edit is a set with the new base: it applies again, unless the file's shape changed", () => {
    const kept = inputOf({
      deployed: BOTH("F-new", "F-ru"),
      entries: { ro: entryOver("F-new", "edited"), ru: null },
    });
    expect(deriveRowStatus(kept, "ro").reviewReasons).toEqual([]);
    expect(effectiveTextsOf(kept).ro).toBe("edited");
    const shapeChanged = inputOf({
      deployed: BOTH("F {price}", "F-ru"),
      entries: { ro: entryOver("F {price}", "edited"), ru: null },
    });
    expect(deriveRowStatus(shapeChanged, "ro").reviewReasons).toEqual(["file"]);
  });

  it("does not flag an inert entry, and an inert entry never touches the reference", () => {
    const input = inputOf({
      deployed: BOTH("edited", "F-ru"),
      entries: { ro: entryOver("F-old", "edited"), ru: null },
      reference: BOTH("F-old", "F-ru"),
    });
    expect(deriveRowStatus(input, "ro").reviewReasons).toEqual([]);
    expect(deriveRowStatus(input, "ru").reviewReasons).toEqual([
      "other-language",
    ]);
  });
});

describe("rules 6 and 7: Lipsa, and the union and the counts", () => {
  it("is Lipsa for a Catalog row's Russian with no text, read raw, and shows no De revizuit", () => {
    const input = inputOf({
      deployed: BOTH("authored", null),
      reading: "raw",
      reference: BOTH("authored", "was"),
    });
    expect(deriveRowStatus(input, "ru")).toEqual({
      isUnpublished: false,
      reviewReasons: [],
      isMissing: true,
    });
    expect(deriveRowStatus(input, "ro").isMissing).toBe(false);
  });

  it("shows every badge that holds, unions an e-mail row's keys, and counts rows carrying each badge", () => {
    const both = deriveRowStatus(
      inputOf({
        deployed: BOTH("F-new", "F-ru"),
        entries: { ro: entryOver("F-old", "edited"), ru: null },
        hasDraftTextChange: { ro: true, ru: false },
      }),
      "ro",
    );
    expect(both).toEqual({
      isUnpublished: true,
      reviewReasons: ["file"],
      isMissing: false,
    });
    const quiet = deriveRowStatus(inputOf({}), "ro");
    expect(unionOfBadges([quiet, both])).toEqual(both);
    expect(badgeCountsOf([quiet, both, quiet])).toEqual({
      all: 3,
      unpublished: 1,
      review: 1,
      missing: 0,
    });
  });

  it("never stores a status: no module or document of the translation rules has a `status` field", () => {
    for (const file of ["text-overlay.ts", "text-status.ts"]) {
      const source = readFileSync(
        new URL(`../../src/translations/${file}`, import.meta.url),
        "utf8",
      );
      expect(source, file).not.toMatch(/\bstatus\s*[:?]/);
    }
  });
});

describe("rule 11: restoring version 1", () => {
  it("puts a reset for every published entry and a clear for every reference into the draft", () => {
    const published = {
      texts: JSON.parse(
        '{"ro":{"a.b":{"text":"x","base":"y"},"__proto__":{"text":"x","base":"y"}},"ru":{"a.c":{"text":"x","base":null}}}',
      ) as unknown,
      reviews: JSON.parse(
        '{"a.b":{"ro":"x","ru":"y"},"a.c":{"ro":"x","ru":null}}',
      ) as unknown,
    };
    const stamp = { by: "account", at: "now" };
    const restored = changesRestoringTheFiles(published, stamp);
    expect(Object.keys(restored.texts.ro ?? {}).sort()).toEqual([
      "__proto__",
      "a.b",
    ]);
    expect(Object.keys(restored.texts.ru ?? {})).toEqual(["a.c"]);
    expect(restored.texts.ro?.["a.b"]).toEqual({ kind: "reset", ...stamp });
    expect(restored.reviews["a.c"]).toEqual({ kind: "clear", ...stamp });
    expect(Object.keys(restored.reviews).sort()).toEqual(["a.b", "a.c"]);
    expect(changesRestoringTheFiles({ texts: {}, reviews: {} }, stamp)).toEqual(
      {
        texts: { ro: {}, ru: {} },
        reviews: {},
      },
    );
  });
});

const LEAVES = {
  ro: catalogueLeaves(ro),
  ru: catalogueLeaves(ru as typeof ro),
};

function rewordedKeepingShape(text: string, locale: Locale): string {
  const model = editorModelOf(text, locale);
  const words = wordSlotsOf(model).map((run) =>
    run.trim() === "" ? run : `${run.trim()} x`,
  );
  return serialiseEditorModel(withWordSlots(model, words));
}

/** A random overlay over the real catalogues: per key and language, an applying entry, a stale one or none, and per key
 *  a reference or none. */
type EntryKind = "applies" | "stale" | "none";

interface OverlayRow {
  readonly index: number;
  readonly roState: EntryKind;
  readonly ruState: EntryKind;
  readonly reference: "none" | "files" | "edited" | "mixed";
}

const overlays: fc.Arbitrary<OverlayRow[]> = fc.array(
  fc.record({
    index: fc.nat(LEAVES.ro.length - 1),
    roState: fc.constantFrom<EntryKind>("applies", "stale", "none"),
    ruState: fc.constantFrom<EntryKind>("applies", "stale", "none"),
    reference: fc.constantFrom<OverlayRow["reference"]>(
      "none",
      "files",
      "edited",
      "mixed",
    ),
  }),
  { minLength: 1, maxLength: 25 },
);

interface World {
  readonly texts: unknown;
  readonly references: ReadonlyMap<string, ReviewReference>;
  readonly keys: readonly string[];
}

function worldOf(overlay: readonly OverlayRow[]): World {
  const texts: Record<Locale, Record<string, StoredText>> = { ro: {}, ru: {} };
  const references = new Map<string, ReviewReference>();
  const keys: string[] = [];
  for (const { index, roState, ruState, reference } of overlay) {
    const [key, roText] = LEAVES.ro[index] ?? ["", ""];
    const ruText = LEAVES.ru[index]?.[1] ?? "";
    if (keys.includes(key)) continue;
    keys.push(key);
    const entries = { ro: roState, ru: ruState } as const;
    const fileTexts = { ro: roText, ru: ruText } as const;
    const edited: Record<Locale, string> = { ro: roText, ru: ruText };
    for (const locale of ["ro", "ru"] as const) {
      const state = entries[locale];
      if (state === "none") continue;
      edited[locale] = rewordedKeepingShape(fileTexts[locale], locale);
      texts[locale][key] = {
        text: edited[locale],
        base:
          state === "applies"
            ? fileTexts[locale]
            : `${fileTexts[locale]} older`,
      };
    }
    if (reference === "files") references.set(key, BOTH(roText, ruText));
    if (reference === "edited") references.set(key, BOTH(edited.ro, edited.ru));
    if (reference === "mixed") references.set(key, BOTH(roText, edited.ru));
  }
  return {
    texts: JSON.parse(JSON.stringify(texts)) as unknown,
    references,
    keys,
  };
}

function rowInputsOf(
  world: World,
  files: { readonly ro: typeof ro; readonly ru: typeof ro },
): ReadonlyMap<string, RowStatusInput> {
  const deployedLeaves = {
    ro: new Map(catalogueLeaves(files.ro)),
    ru: new Map(catalogueLeaves(files.ru)),
  };
  const entries = {
    ro: storedEntriesOf(world.texts, "ro"),
    ru: storedEntriesOf(world.texts, "ru"),
  };
  return new Map(
    world.keys.map((key) => [
      key,
      inputOf({
        deployed: BOTH(
          deployedLeaves.ro.get(key) ?? null,
          deployedLeaves.ru.get(key) ?? null,
        ),
        entries: {
          ro: entries.ro.get(key) ?? null,
          ru: entries.ru.get(key) ?? null,
        },
        reference: world.references.get(key) ?? null,
      }),
    ]),
  );
}

function badgesOf(inputs: ReadonlyMap<string, RowStatusInput>) {
  return [...inputs].map(([key, input]) => [
    key,
    deriveRowStatus(input, "ro"),
    deriveRowStatus(input, "ru"),
  ]);
}

describe("rule 9: a pull followed by its deploy changes no badge and no rendered text", () => {
  it("holds for random overlays: write each applying text into the files, merge again, compare", () => {
    fc.assert(
      fc.property(overlays, (overlay) => {
        const world = worldOf(overlay);
        const files = { ro, ru: ru as typeof ro };
        const mergedBefore = {
          ro: mergeTexts(files.ro, world.texts, "ro"),
          ru: mergeTexts(files.ru, world.texts, "ru"),
        };
        const badgesBefore = badgesOf(rowInputsOf(world, files));

        // The pull: the applying texts become the files' own.
        const pulled = {
          ro: mergedBefore.ro.messages,
          ru: mergedBefore.ru.messages,
        } as unknown as {
          ro: typeof ro;
          ru: typeof ro;
        };
        const mergedAfter = {
          ro: mergeTexts(pulled.ro, world.texts, "ro"),
          ru: mergeTexts(pulled.ru, world.texts, "ru"),
        };

        expect(JSON.stringify(mergedAfter.ro.messages)).toBe(
          JSON.stringify(mergedBefore.ro.messages),
        );
        expect(JSON.stringify(mergedAfter.ru.messages)).toBe(
          JSON.stringify(mergedBefore.ru.messages),
        );
        expect(badgesOf(rowInputsOf(world, pulled))).toEqual(badgesBefore);
      }),
      { numRuns: 120 },
    );
  }, 120_000);
});

describe("rule 10 and the isolation of keys", () => {
  it("editing Romanian changes only what the status says about Russian, never what Russian renders", () => {
    fc.assert(
      fc.property(overlays, fc.nat(LEAVES.ro.length - 1), (overlay, index) => {
        const world = worldOf(overlay);
        const [key, roText] = LEAVES.ro[index] ?? ["", ""];
        const edited = JSON.parse(JSON.stringify(world.texts)) as {
          ro: Record<string, StoredText>;
        };
        edited.ro[key] = {
          text: rewordedKeepingShape(roText, "ro"),
          base: roText,
        };
        expect(JSON.stringify(mergeTexts(ru, edited, "ru").messages)).toBe(
          JSON.stringify(mergeTexts(ru, world.texts, "ru").messages),
        );
      }),
      { numRuns: 100 },
    );
  });

  it("flags Russian after a Romanian edit and renders the same Russian", () => {
    const deployed = BOTH("F-ro", "F-ru");
    const before = inputOf({ deployed });
    const afterEntries = { ro: entryOver("F-ro", "edited"), ru: null };
    const reference = applyReviewRule(
      { effective: effectiveTextsOf(before), reference: null },
      { kind: "edit", locale: "ro", textAfter: "edited" },
    );
    const after = inputOf({ deployed, entries: afterEntries, reference });
    expect(effectiveTextsOf(after).ru).toBe(effectiveTextsOf(before).ru);
    expect(deriveRowStatus(after, "ru").reviewReasons).toEqual([
      "other-language",
    ]);
    expect(deriveRowStatus(after, "ro").reviewReasons).toEqual([]);
  });

  it("a change to key K, made in the stored documents, changes no other key's badges", () => {
    fc.assert(
      fc.property(
        overlays,
        fc.nat(LEAVES.ro.length - 1),
        fc.constantFrom<Locale>("ro", "ru"),
        (overlay, index, locale) => {
          const files = { ro, ru: ru as typeof ro };
          const [key] = LEAVES.ro[index] ?? [""];
          const drawn = worldOf(overlay);
          const world: World = {
            ...drawn,
            keys: drawn.keys.includes(key) ? drawn.keys : [...drawn.keys, key],
          };
          const before = rowInputsOf(world, files);
          const target = before.get(key);
          if (target === undefined) throw new Error(`no row for ${key}`);

          // The change, written where the application writes it: the stored entry and the reference of K.
          const deployedText = target.deployed[locale] ?? "";
          const textAfter = rewordedKeepingShape(deployedText, locale);
          const effective = effectiveTextsOf(target);
          const texts = structuredClone(world.texts) as Record<
            Locale,
            Record<string, StoredText>
          >;
          texts[locale][key] = { text: textAfter, base: deployedText };
          const reference = applyReviewRule(
            { effective, reference: target.reference },
            { kind: "edit", locale, textAfter },
          );
          const references = new Map(world.references);
          if (reference === null) references.delete(key);
          else references.set(key, reference);
          const after = rowInputsOf({ ...world, texts, references }, files);

          const withoutK = (inputs: ReadonlyMap<string, RowStatusInput>) =>
            badgesOf(new Map([...inputs].filter(([name]) => name !== key)));
          expect(withoutK(after)).toEqual(withoutK(before));
          expect(after.size).toBe(before.size);
        },
      ),
      { numRuns: 100 },
    );
  });
});
