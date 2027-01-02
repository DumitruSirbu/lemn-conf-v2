// M14 W1 (A1-1 to A1-5, A1-12, A1-13, A1-14): what admission lets through and what it refuses, swept over every leaf of
// both catalogues rather than sampled. Texts are read from the catalogue files by key; the only words written here are the
// alphabet a property draws from, and its Romanian and Russian letters are code points because the lint rule keeps
// Romanian literals out of tests.
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { TYPE } from "@formatjs/icu-messageformat-parser";
import fc from "fast-check";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";
import {
  cldrPluralCategories,
  crossLocaleSignature,
  fullShapeOf,
  parseAsRuntime,
} from "@/translations/icu-shape";
import {
  editorModelOf,
  serialiseEditorModel,
  wordSlotsOf,
  withWordSlots,
  type EditorModel,
  type EditorNode,
} from "@/translations/editor-fields";
import {
  admitRawText,
  admitText,
  admitTextAgainstBase,
  MAX_TEXT_CODE_POINTS,
  type AdmissionResult,
} from "@/translations/text-admission";

import {
  catalogueLeaves,
  shopCatalogueOf,
  type CatalogueLocale,
} from "../support/catalogues";

const SWEEP_TIMEOUT_MS = 120_000;

// The deployed keys: the sign-up namespace is no deployed key (no key of it can be stored), so it is not swept here.
const FILES: readonly (readonly [CatalogueLocale, typeof ro])[] = [
  ["ro", shopCatalogueOf(ro)],
  ["ru", shopCatalogueOf(ru as typeof ro)],
];

interface Leaf {
  readonly locale: CatalogueLocale;
  readonly key: string;
  readonly text: string;
}

const LEAVES: readonly Leaf[] = FILES.flatMap(([locale, messages]) =>
  catalogueLeaves(messages).map(([key, text]) => ({ locale, key, text })),
);

function admitLeaf(leaf: Leaf, text: string): AdmissionResult {
  return admitText({
    locale: leaf.locale,
    key: leaf.key,
    text,
    baseText: leaf.text,
  });
}

function refusalCodeOf(result: AdmissionResult): string {
  return result.ok ? "admitted" : result.code;
}

function editorModelOfLeaf(leaf: Leaf): EditorModel {
  return editorModelOf(leaf.text, leaf.locale);
}

/** The first words slot whose deployed run is not blank. */
function firstWordSlotOf(leaf: Leaf): number {
  return wordSlotsOf(editorModelOfLeaf(leaf)).findIndex(
    (words) => words.trim() !== "",
  );
}

function withSlot(leaf: Leaf, slot: number, edit: (words: string) => string) {
  const model = editorModelOfLeaf(leaf);
  const words = [...wordSlotsOf(model)];
  words[slot] = edit(words[slot] ?? "");
  return serialiseEditorModel(withWordSlots(model, words));
}

const IS_STRUCTURED = (leaf: Leaf): boolean =>
  fullShapeOf(parseAsRuntime(leaf.text, leaf.locale)).length > 0;

const STRUCTURED_LEAVES = LEAVES.filter(IS_STRUCTURED);

describe("A1-1 identity", () => {
  it(
    "admits every leaf of both catalogues unchanged, and hands back the very string it was given",
    () => {
      // 4148 until the getting-started panel added 13 keys in each language (M20 W3) and the payment pages 17
      // (M22 W3b).
      expect(LEAVES).toHaveLength(4208);
      for (const leaf of LEAVES) {
        const result = admitLeaf(leaf, leaf.text);
        expect(result, `${leaf.locale} ${leaf.key}`).toEqual({
          ok: true,
          text: leaf.text,
        });
      }
    },
    SWEEP_TIMEOUT_MS,
  );
});

describe("A1-2 chips are locked", () => {
  it("has the structured leaves the sweep below stands on", () => {
    expect(STRUCTURED_LEAVES.length).toBeGreaterThanOrEqual(2 * 342);
  });

  /** The model's source with the n-th chip, or the n-th branching element, rewritten by `rewrite`. */
  function renderWith(
    nodes: readonly EditorNode[],
    rewrite: (node: EditorNode, ordinal: number) => string | undefined,
    counter = { next: 0 },
  ): string {
    return nodes
      .map((node) => {
        const ordinal = counter.next;
        if (node.kind !== "words") counter.next += 1;
        const replaced = rewrite(node, ordinal);
        if (replaced !== undefined) return replaced;
        if (node.kind === "words") return node.text;
        if (node.kind === "chip") return node.source;
        return (
          node.arms
            .map((arm) => arm.opening + renderWith(arm.nodes, rewrite, counter))
            .join("") + node.closing
        );
      })
      .join("");
  }

  /** Every ordinal of a node (chip or branching) that is `kind`. */
  function ordinalsOf(leaf: Leaf, kind: "chip" | "branches"): number[] {
    const ordinals: number[] = [];
    renderWith(editorModelOfLeaf(leaf).nodes, (node, ordinal) => {
      if (node.kind === kind) ordinals.push(ordinal);
      return undefined;
    });
    return ordinals;
  }

  function mutated(
    leaf: Leaf,
    ordinal: number,
    mutate: (node: EditorNode) => string | undefined,
  ): string {
    return renderWith(editorModelOfLeaf(leaf).nodes, (node, at) =>
      at === ordinal ? mutate(node) : undefined,
    );
  }

  it(
    "refuses removing, duplicating or renaming an argument, number, date, time or `#` chip",
    () => {
      let mutations = 0;
      for (const leaf of STRUCTURED_LEAVES) {
        for (const ordinal of ordinalsOf(leaf, "chip")) {
          const families = {
            remove: mutated(leaf, ordinal, (node) =>
              node.kind === "chip" && !node.chip.startsWith("tag")
                ? ""
                : undefined,
            ),
            duplicate: mutated(leaf, ordinal, (node) =>
              node.kind === "chip" && !node.chip.startsWith("tag")
                ? node.source + node.source
                : undefined,
            ),
            rename: mutated(leaf, ordinal, (node) =>
              node.kind === "chip" &&
              !node.chip.startsWith("tag") &&
              node.chip !== "pound"
                ? node.source.replace(node.label, `${node.label}X`)
                : undefined,
            ),
          };
          for (const [family, text] of Object.entries(families)) {
            if (text === leaf.text) continue;
            mutations += 1;
            expect(
              refusalCodeOf(admitLeaf(leaf, text)),
              `${leaf.locale} ${leaf.key} ${family} chip ${String(ordinal)}`,
            ).toBe("shape-differs");
          }
        }
      }
      expect(mutations).toBeGreaterThan(1000);
    },
    SWEEP_TIMEOUT_MS,
  );

  it("refuses removing, duplicating or renaming a tag", () => {
    const tagged = STRUCTURED_LEAVES.filter((leaf) =>
      /<[a-z]+>/.test(leaf.text),
    );
    expect(tagged.length).toBeGreaterThanOrEqual(2 * 12);
    for (const leaf of tagged) {
      const names = [...leaf.text.matchAll(/<([a-z]+)>/g)].map(
        (match) => match[1] ?? "",
      );
      for (const name of names) {
        const removed = leaf.text
          .replace(`<${name}>`, "")
          .replace(`</${name}>`, "");
        const renamed = leaf.text
          .replace(`<${name}>`, `<${name}x>`)
          .replace(`</${name}>`, `</${name}x>`);
        const duplicated = leaf.text.replace(
          `</${name}>`,
          `</${name}><${name}></${name}>`,
        );
        for (const [family, text] of Object.entries({
          removed,
          renamed,
          duplicated,
        })) {
          expect(
            refusalCodeOf(admitLeaf(leaf, text)),
            `${leaf.locale} ${leaf.key} ${family} <${name}>`,
          ).toBe("shape-differs");
        }
      }
    }
  });

  it("refuses swapping two tags' nesting", () => {
    const base = "<a><b>x</b></a>";
    const swapped = "<b><a>x</a></b>";
    expect(
      admitTextAgainstBase({ locale: "ro", text: swapped, baseText: base }),
    ).toEqual({ ok: false, code: "shape-differs" });
    expect(
      admitTextAgainstBase({ locale: "ro", text: base, baseText: base }).ok,
    ).toBe(true);
  });

  const BRANCHING_LEAVES = STRUCTURED_LEAVES.filter(
    (leaf) => ordinalsOf(leaf, "branches").length > 0,
  );

  function armsOf(node: EditorNode) {
    return node.kind === "branches" ? node.arms : [];
  }

  function rebuiltBranching(
    node: EditorNode,
    edit: (
      arms: ReturnType<typeof armsOf>,
    ) => readonly { opening: string; text: string }[],
  ): string | undefined {
    if (node.kind !== "branches") return undefined;
    return (
      edit(node.arms)
        .map((arm) => arm.opening + arm.text)
        .join("") + node.closing
    );
  }

  function armTexts(arms: ReturnType<typeof armsOf>) {
    return arms.map((arm) => ({
      opening: arm.opening,
      text: renderWith(arm.nodes, () => undefined),
      branch: arm.branch,
    }));
  }

  it(
    "refuses adding or removing a plural category, and adding, removing or renumbering an `=n` branch",
    () => {
      let mutations = 0;
      for (const leaf of BRANCHING_LEAVES) {
        for (const ordinal of ordinalsOf(leaf, "branches")) {
          const families: Record<string, string> = {};
          families["add a branch"] = mutated(leaf, ordinal, (node) =>
            rebuiltBranching(node, (arms) => [
              ...armTexts(arms),
              {
                opening:
                  node.kind === "branches" && node.branching === "select"
                    ? "} extra {"
                    : "} =77 {",
                text: "x",
              },
            ]),
          );
          families["add many"] = mutated(leaf, ordinal, (node) =>
            rebuiltBranching(node, (arms) =>
              armTexts(arms).some((arm) => arm.branch === "many")
                ? armTexts(arms)
                : [...armTexts(arms), { opening: "} many {", text: "x" }],
            ),
          );
          families["remove an arm"] = mutated(leaf, ordinal, (node) =>
            rebuiltBranching(node, (arms) => {
              const texts = armTexts(arms);
              const removableIndex = texts.findIndex(
                (arm) => arm.branch !== "other",
              );
              if (removableIndex === -1) return texts;
              const [removed] = texts.splice(removableIndex, 1);
              const next = texts[removableIndex];
              if (removableIndex === 0 && next !== undefined && removed) {
                // The first arm's opening is the element's header plus the arm's own name: the next arm inherits the header.
                const header = removed.opening.slice(
                  0,
                  removed.opening.lastIndexOf(removed.branch),
                );
                texts[0] = {
                  ...next,
                  opening:
                    header +
                    next.opening.slice(next.opening.indexOf(next.branch)),
                };
              }
              return texts;
            }),
          );
          families["renumber =n"] = mutated(leaf, ordinal, (node) =>
            rebuiltBranching(node, (arms) =>
              armTexts(arms).map((arm) =>
                /=\d+/.test(arm.opening)
                  ? { ...arm, opening: arm.opening.replace(/=(\d+)/, "=9$1") }
                  : arm,
              ),
            ),
          );
          for (const [family, text] of Object.entries(families)) {
            if (text === leaf.text) continue;
            mutations += 1;
            expect(
              refusalCodeOf(admitLeaf(leaf, text)),
              `${leaf.locale} ${leaf.key} ${family}`,
            ).toBe("shape-differs");
          }
        }
      }
      expect(mutations).toBeGreaterThan(100);
    },
    SWEEP_TIMEOUT_MS,
  );

  it("refuses any of those mutations inside a Russian `many` arm", () => {
    const russianPlurals = BRANCHING_LEAVES.filter(
      (leaf) => leaf.locale === "ru" && /\bmany \{/.test(leaf.text),
    );
    expect(russianPlurals.length).toBeGreaterThanOrEqual(10);
    for (const leaf of russianPlurals) {
      const model = editorModelOfLeaf(leaf);
      const manyArm = model.nodes
        .flatMap((node) => (node.kind === "branches" ? node.arms : []))
        .find((arm) => arm.branch === "many");
      const chip = manyArm?.nodes.find(
        (node) => node.kind === "chip" && node.chip === "pound",
      );
      if (manyArm === undefined || chip?.kind !== "chip") continue;
      const manyText = renderWith(manyArm.nodes, () => undefined);
      const removed = leaf.text.replace(
        manyArm.opening + manyText,
        manyArm.opening + manyText.replace(chip.source, ""),
      );
      const duplicated = leaf.text.replace(
        manyArm.opening + manyText,
        manyArm.opening +
          manyText.replace(chip.source, chip.source + chip.source),
      );
      const withoutManyArm = leaf.text.replace(manyArm.opening + manyText, "");
      expect(removed).not.toBe(leaf.text);
      for (const text of [removed, duplicated, withoutManyArm]) {
        expect(refusalCodeOf(admitLeaf(leaf, text)), leaf.key).toBe(
          "shape-differs",
        );
      }
    }
  });

  it("refuses changing pluralType or offset, and moving a `#` from one arm to another", () => {
    const base = "{n, plural, one {# thing} other {# things}}";
    const admitted = (text: string) =>
      refusalCodeOf(
        admitTextAgainstBase({ locale: "ro", text, baseText: base }),
      );
    expect(admitted(base)).toBe("admitted");
    expect(admitted(base.replace("plural", "selectordinal"))).toBe(
      "shape-differs",
    );
    expect(admitted(base.replace("plural, ", "plural, offset:1 "))).toBe(
      "shape-differs",
    );
    const movedBase = "{n, plural, one {a thing} other {# things}}";
    expect(
      refusalCodeOf(
        admitTextAgainstBase({
          locale: "ro",
          text: "{n, plural, one {# thing} other {things}}",
          baseText: movedBase,
        }),
      ),
    ).toBe("shape-differs");
  });

  it("refuses changing a number, date or time style or skeleton by one character", () => {
    const cases = [
      ["{n, number, ::group-off}", "{n, number, ::group-on}"],
      ["{n, number, ::group-off}", "{n, number}"],
      ["{d, date, short}", "{d, date, shorts}"],
      ["{t, time, short}", "{t, time, shorT}"],
    ] as const;
    for (const [base, text] of cases) {
      expect(
        admitTextAgainstBase({ locale: "ro", text, baseText: base }),
        text,
      ).toEqual({ ok: false, code: "shape-differs" });
    }
  });

  it("does not ask the parity gate's cross-locale function, in either direction", () => {
    const admissionSource = readFileSync(
      new URL("../../src/translations/text-admission.ts", import.meta.url),
      "utf8",
    );
    const shapeSource = readFileSync(
      new URL("../../src/translations/icu-shape.ts", import.meta.url),
      "utf8",
    );
    expect(admissionSource).not.toMatch(/crossLocaleSignature/);
    expect(shapeSource).not.toMatch(/admitText|text-admission/);
    // And the behaviour the function would have hidden: it leaves a plural's categories out, so a Russian leaf missing
    // `many` has the same cross-locale signature as the Romanian leaf, and is refused here all the same.
    const plural = LEAVES.find(
      (leaf) => leaf.locale === "ru" && /\bmany \{/.test(leaf.text),
    );
    if (plural === undefined) throw new Error("no Russian plural leaf");
    const withoutMany = plural.text.replace(/ many \{[^{}]*\}/, "");
    expect(withoutMany).not.toBe(plural.text);
    expect(refusalCodeOf(admitLeaf(plural, withoutMany))).toBe("shape-differs");
    expect(crossLocaleSignature(parseAsRuntime(plural.text, "ru"))).toEqual(
      crossLocaleSignature(parseAsRuntime(withoutMany, "ru")),
    );
  });
});

const ROMANIAN_LETTERS = [0x103, 0xe2, 0xee, 0x219, 0x21b, 0x102, 0x218].map(
  (code) => String.fromCodePoint(code),
);
const RUSSIAN_LETTERS = Array.from({ length: 32 }, (_, index) =>
  String.fromCodePoint(0x430 + index),
);
const QUOTE_MARKS = [0x201e, 0x201d, 0xab, 0xbb].map((code) =>
  String.fromCodePoint(code),
);
const LETTERS = [
  ...Array.from("abcdefXYZ"),
  ...ROMANIAN_LETTERS,
  ...RUSSIAN_LETTERS,
];
const WORD_CHARACTERS = [
  ...LETTERS,
  ...Array.from("0123456789 "),
  ...QUOTE_MARKS,
];

const safeWords = fc
  .tuple(
    fc.constantFrom(...LETTERS),
    fc.array(fc.constantFrom(...WORD_CHARACTERS), { maxLength: 12 }),
  )
  .map(([first, rest]) => first + rest.join(""));

/** A leaf's text with every non-blank literal run replaced by drawn words; blank runs are the file's own. */
function rewordedLeaf(leaf: Leaf, pool: readonly string[]): string {
  const model = editorModelOfLeaf(leaf);
  const words = wordSlotsOf(model).map((slot, index) =>
    slot.trim() === "" ? slot : (pool[index % pool.length] ?? "x"),
  );
  return serialiseEditorModel(withWordSlots(model, words));
}

/** The values a message asks for, by argument name and kind, so it can be formatted. */
function valuesFor(text: string, locale: CatalogueLocale) {
  const values: Record<string, unknown> = {};
  const visit = (elements: ReturnType<typeof parseAsRuntime>): void => {
    for (const element of elements) {
      if (element.type === TYPE.literal || element.type === TYPE.pound) {
        continue;
      }
      const name = element.value;
      if (element.type === TYPE.tag) {
        values[name] = (chunks: unknown) => chunks;
        visit(element.children);
      } else if (element.type === TYPE.select) {
        values[name] = Object.keys(element.options)[0];
        for (const option of Object.values(element.options)) {
          visit(option.value);
        }
      } else if (element.type === TYPE.plural) {
        values[name] = 5;
        for (const option of Object.values(element.options)) {
          visit(option.value);
        }
      } else if (element.type === TYPE.date || element.type === TYPE.time) {
        values[name] = new Date(0);
      } else {
        values[name] = 3;
      }
    }
  };
  visit(parseAsRuntime(text, locale));
  return values;
}

/** The text through the runtime's own translator, which throws on anything it cannot read or format. */
function formatsThrowing(leaf: Leaf, text: string): unknown {
  const translator = createTranslator({
    locale: leaf.locale,
    messages: { t: text },
    onError: (error) => {
      throw error;
    },
  });
  return translator("t", valuesFor(text, leaf.locale) as never);
}

describe("A1-3 words are free", () => {
  it("admits any other words in every literal run of any leaf, and returns the typed string unchanged", () => {
    fc.assert(
      fc.property(
        fc.nat(LEAVES.length - 1),
        fc.array(safeWords, { minLength: 40, maxLength: 40 }),
        (leafIndex, pool) => {
          const leaf = LEAVES[leafIndex];
          if (leaf === undefined) throw new Error("no leaf");
          const text = rewordedLeaf(leaf, pool);
          const result = admitLeaf(leaf, text);
          expect(result, `${leaf.locale} ${leaf.key}`).toEqual({
            ok: true,
            text,
          });
          expect(
            () => formatsThrowing(leaf, text),
            `${leaf.locale} ${leaf.key}`,
          ).not.toThrow();
        },
      ),
      { numRuns: 600 },
    );
  });

  it("admits the Romanian and Russian letters, the quotation marks, and a lone apostrophe between letters", () => {
    const words = [
      ROMANIAN_LETTERS.join(""),
      RUSSIAN_LETTERS.join(""),
      `${QUOTE_MARKS[0] ?? ""}x${QUOTE_MARKS[1] ?? ""} ${QUOTE_MARKS[2] ?? ""}y${QUOTE_MARKS[3] ?? ""}`,
      "l'a",
    ];
    const leaf = LEAVES.find((candidate) => !IS_STRUCTURED(candidate));
    if (leaf === undefined) throw new Error("no plain leaf");
    for (const typed of words) {
      expect(admitLeaf(leaf, typed)).toEqual({ ok: true, text: typed });
      // Nothing was escaped: the runtime renders exactly the typed characters.
      expect(formatsThrowing(leaf, typed)).toBe(typed);
    }
  });
});

describe("A1-4 typed syntax is refused, never escaped", () => {
  const TYPED = ["{", "}", "<", ">", "''", "'{", "'}", "'<", "'>"];

  it("refuses each typed syntax character in a literal run of a plain leaf and of a structured one", () => {
    const plain = LEAVES.find(
      (leaf) => leaf.locale === "ro" && !IS_STRUCTURED(leaf),
    );
    const structured = STRUCTURED_LEAVES.find(
      (leaf) => leaf.locale === "ru" && /\{\w+\}/.test(leaf.text),
    );
    if (plain === undefined || structured === undefined)
      throw new Error("no leaf to type into");
    for (const leaf of [plain, structured]) {
      const slot = firstWordSlotOf(leaf);
      for (const typed of TYPED) {
        const text = withSlot(leaf, slot, (words) => `${words} ${typed} x`);
        expect(
          refusalCodeOf(admitLeaf(leaf, text)),
          `${leaf.key} typed ${typed}`,
        ).toBe("syntax-typed");
      }
    }
  });

  it("refuses a `#` typed into a plural arm that had none, naming it syntax-typed", () => {
    const base = ro.globalSettings.appliesTo;
    const arm = /one \{([^{}]*)\}/.exec(base);
    expect(arm?.[1]).not.toContain("#");
    const text = base.replace(/one \{/, "one {# ");
    expect(
      admitTextAgainstBase({ locale: "ro", text, baseText: base }),
    ).toEqual({ ok: false, code: "syntax-typed" });
  });

  it("never returns a text other than the one typed", () => {
    const leaf = LEAVES[0];
    if (leaf === undefined) throw new Error("no leaf");
    const typed = `${leaf.text} x`;
    const result = admitLeaf(leaf, typed);
    expect(result.ok && result.text).toBe(typed);
    expect(Object.keys(admitLeaf(leaf, `${leaf.text} {`))).toEqual([
      "ok",
      "code",
    ]);
  });
});

describe("A1-5 each locale's own plural categories", () => {
  const PLURAL_LEAVES = FILES.flatMap(([locale, messages]) =>
    catalogueLeaves(messages)
      .filter(([, text]) => text.includes(", plural,"))
      .map(([key, text]) => ({ locale, key, text })),
  );
  const OTHER_LOCALE: Record<CatalogueLocale, CatalogueLocale> = {
    ro: "ru",
    ru: "ro",
  };

  function counterpartOf(leaf: Leaf): Leaf {
    const files = FILES.find(([locale]) => locale !== leaf.locale)?.[1] ?? ro;
    const text = catalogueLeaves(files).find(([key]) => key === leaf.key)?.[1];
    if (text === undefined) throw new Error(`no counterpart of ${leaf.key}`);
    return { locale: OTHER_LOCALE[leaf.locale], key: leaf.key, text };
  }

  it("admits a Russian plural with one, few, many and other, and refuses it with Romanian's three, and the reverse", () => {
    const russian = PLURAL_LEAVES.filter(
      (leaf) =>
        leaf.locale === "ru" &&
        cldrPluralCategories("ru").every((category) =>
          leaf.text.includes(`${category} {`),
        ),
    );
    expect(russian.length).toBeGreaterThanOrEqual(10);
    for (const leaf of russian) {
      const romanian = counterpartOf(leaf);
      expect(admitLeaf(leaf, leaf.text).ok, leaf.key).toBe(true);
      expect(admitLeaf(romanian, romanian.text).ok, leaf.key).toBe(true);
      // The Romanian text offered where the Russian is deployed, and the Russian where the Romanian is.
      expect(
        admitTextAgainstBase({
          locale: "ru",
          text: romanian.text,
          baseText: leaf.text,
        }),
        `ru ${leaf.key}`,
      ).toEqual({ ok: false, code: "shape-differs" });
      expect(
        admitTextAgainstBase({
          locale: "ro",
          text: leaf.text,
          baseText: romanian.text,
        }),
        `ro ${leaf.key}`,
      ).toEqual({ ok: false, code: "shape-differs" });
    }
  });

  it("admits each of the 18 ro/ru divergences against its own locale's file and refuses it against the other's", () => {
    const divergent = catalogueLeaves(shopCatalogueOf(ro))
      .map(([key, text]) => ({
        key,
        roText: text,
        ruText:
          catalogueLeaves(shopCatalogueOf(ru as typeof ro)).find(
            ([k]) => k === key,
          )?.[1] ?? "",
      }))
      .filter(({ roText, ruText }) => {
        const signatureOf = (text: string, locale: CatalogueLocale) =>
          [...crossLocaleSignature(parseAsRuntime(text, locale))].sort().join();
        return signatureOf(roText, "ro") !== signatureOf(ruText, "ru");
      });
    expect(divergent).toHaveLength(18);
    for (const { key, roText, ruText } of divergent) {
      expect(
        admitText({ locale: "ro", key, text: roText, baseText: roText }).ok,
        key,
      ).toBe(true);
      expect(
        admitText({ locale: "ru", key, text: ruText, baseText: ruText }).ok,
        key,
      ).toBe(true);
      expect(
        admitText({ locale: "ro", key, text: ruText, baseText: roText }).ok,
        key,
      ).toBe(false);
      expect(
        admitText({ locale: "ru", key, text: roText, baseText: ruText }).ok,
        key,
      ).toBe(false);
    }
  });
});

describe("A1-12 characters and emptiness", () => {
  const CONTROL_CHARACTERS = [
    ...Array.from({ length: 0x20 }, (_, code) => code),
    ...Array.from({ length: 0x21 }, (_, offset) => 0x7f + offset),
    0x2028,
    0x2029,
  ];
  const BIDI_CONTROLS = [
    0x061c,
    0x200e,
    0x200f,
    ...Array.from({ length: 5 }, (_, offset) => 0x202a + offset),
    ...Array.from({ length: 4 }, (_, offset) => 0x2066 + offset),
  ];

  it("refuses each control, separator and bidi character inserted anywhere in a literal run, and admits the text without it", () => {
    const samples = [
      LEAVES.find((leaf) => leaf.locale === "ro" && !IS_STRUCTURED(leaf)),
      STRUCTURED_LEAVES.find(
        (leaf) => leaf.locale === "ru" && /\{\w+\}/.test(leaf.text),
      ),
    ];
    for (const leaf of samples) {
      if (leaf === undefined) throw new Error("no sample leaf");
      const slot = firstWordSlotOf(leaf);
      expect(admitLeaf(leaf, leaf.text).ok).toBe(true);
      for (const code of [...CONTROL_CHARACTERS, ...BIDI_CONTROLS]) {
        const character = String.fromCodePoint(code);
        for (const position of ["start", "middle", "end"] as const) {
          const text = withSlot(leaf, slot, (words) => {
            const at = {
              start: 0,
              middle: Math.floor(words.length / 2),
              end: words.length,
            }[position];
            return words.slice(0, at) + character + words.slice(at);
          });
          expect(
            refusalCodeOf(admitLeaf(leaf, text)),
            `${leaf.key} U+${code.toString(16)} at ${position}`,
          ).toBe("control-character");
        }
      }
    }
  });

  it("has one definition of the line-breaking class in the whole source tree, shared with the mail sender", () => {
    const sourceRoots = [
      "apps/web/src",
      ...readdirSync(new URL("../../../../packages", import.meta.url)).map(
        (name) => `packages/${name}/src`,
      ),
    ];
    const sourceFiles = sourceRoots.flatMap((root) =>
      readdirSync(new URL(`../../../../${root}`, import.meta.url), {
        recursive: true,
        withFileTypes: true,
      })
        .filter(
          (entry) =>
            entry.isFile() &&
            /\.tsx?$/.test(entry.name) &&
            !entry.parentPath.includes("node_modules"),
        )
        .map((entry) => join(entry.parentPath, entry.name)),
    );
    expect(sourceFiles.length).toBeGreaterThan(500);
    const definitions = sourceFiles.filter((file) =>
      /LINE_BREAKING_CHARACTER\s*=\s*\//.test(readFileSync(file, "utf8")),
    );
    expect(definitions.map((file) => basename(file))).toEqual([
      "text-characters.ts",
    ]);
    expect(
      readFileSync(
        new URL("../../src/lib/server/mail/mail-sender.ts", import.meta.url),
        "utf8",
      ),
    ).toMatch(
      /import \{ LINE_BREAKING_CHARACTER \} from "@\/translations\/text-characters"/,
    );
  });

  it(
    "refuses blanking a literal run whose deployed run is not blank, in every leaf, one run at a time",
    () => {
      let blankings = 0;
      for (const leaf of LEAVES) {
        const model = editorModelOfLeaf(leaf);
        const words = wordSlotsOf(model);
        words.forEach((run, slot) => {
          if (run.trim() === "") return;
          const blanked = words.map((word, index) =>
            index === slot ? "" : word,
          );
          const text = serialiseEditorModel(withWordSlots(model, blanked));
          blankings += 1;
          expect(
            refusalCodeOf(admitLeaf(leaf, text)),
            `${leaf.locale} ${leaf.key} run ${String(slot)}`,
          ).toBe("empty");
        });
      }
      expect(blankings).toBeGreaterThan(3914);
    },
    SWEEP_TIMEOUT_MS,
  );

  it("lets a run that is blank in the file stay blank", () => {
    const withBlankRun = LEAVES.filter((leaf) =>
      wordSlotsOf(editorModelOfLeaf(leaf)).some(
        (run, index, all) =>
          run.trim() === "" && index > 0 && index < all.length - 1,
      ),
    );
    expect(withBlankRun.length).toBeGreaterThan(0);
    for (const leaf of withBlankRun) {
      const model = editorModelOfLeaf(leaf);
      const words = wordSlotsOf(model).map((run) =>
        run.trim() === "" ? `${run}  ` : run,
      );
      const text = serialiseEditorModel(withWordSlots(model, words));
      expect(admitLeaf(leaf, text).ok, leaf.key).toBe(true);
    }
  });

  it("refuses a text over 2,000 code points, counted as code points, and one not in NFC", () => {
    const leaf = LEAVES[0];
    if (leaf === undefined) throw new Error("no leaf");
    const astral = String.fromCodePoint(0x1f600);
    expect(
      admitRawText({ text: astral.repeat(MAX_TEXT_CODE_POINTS), baseText: "" })
        .ok,
    ).toBe(true);
    expect(
      admitRawText({
        text: astral.repeat(MAX_TEXT_CODE_POINTS + 1),
        baseText: "",
      }),
    ).toEqual({ ok: false, code: "too-long" });
    const decomposed = `a${String.fromCodePoint(0x0306)}`;
    expect(admitLeaf(leaf, decomposed)).toEqual({ ok: false, code: "not-nfc" });
  });
});

describe("A1-13 links and addresses", () => {
  const TOKENS = ["https://x.example", "www.x.example", "a@b.md"];

  it(
    "refuses adding a link or an address to any text",
    () => {
      for (const leaf of LEAVES) {
        const slot = firstWordSlotOf(leaf);
        if (slot === -1) continue;
        for (const token of TOKENS) {
          const text = withSlot(leaf, slot, (words) => `${words} ${token}`);
          expect(
            refusalCodeOf(admitLeaf(leaf, text)),
            `${leaf.locale} ${leaf.key} ${token}`,
          ).toBe("new-link-or-address");
        }
      }
    },
    SWEEP_TIMEOUT_MS,
  );

  it("admits the file texts that already hold an e-mail-like token, unchanged", () => {
    for (const locale of ["ro", "ru"] as const) {
      const holding = LEAVES.filter(
        (leaf) => leaf.locale === locale && /\S+@\S+\.\S+/.test(leaf.text),
      );
      expect(holding.length, locale).toBeGreaterThanOrEqual(4);
      for (const leaf of holding) {
        expect(admitLeaf(leaf, leaf.text).ok, leaf.key).toBe(true);
      }
    }
  });

  it("reads a Catalog row's text raw: braces, quotes and angle brackets pass, a new link does not", () => {
    const text = "{x} <b> '' don't";
    expect(admitRawText({ text, baseText: "" })).toEqual({ ok: true, text });
    expect(
      admitRawText({ text: `${text} https://x.example`, baseText: text }),
    ).toEqual({ ok: false, code: "new-link-or-address" });
    expect(
      admitRawText({ text: `x${String.fromCodePoint(0x202e)}`, baseText: "" }),
    ).toEqual({ ok: false, code: "control-character" });
  });
});

describe("security F2: invisible characters, bare domains and IP addresses", () => {
  const PLAIN = requireLeafOf("ro", "accountLogin.forgot");

  function requireLeafOf(locale: CatalogueLocale, key: string): Leaf {
    const leaf = LEAVES.find((one) => one.locale === locale && one.key === key);
    if (leaf === undefined) throw new Error(`no leaf ${key}`);
    return leaf;
  }

  it.each([
    ["a zero-width space", 0x200b],
    ["a zero-width joiner", 0x200d],
    ["a word joiner", 0x2060],
    ["a soft hyphen", 0x00ad],
    ["a byte-order mark", 0xfeff],
    ["a private-use character", 0xe000],
  ])(
    "refuses %s typed into a text, and the same text without it is admitted",
    (_name, codePoint) => {
      const hidden = `${PLAIN.text}${String.fromCodePoint(codePoint)}`;

      expect(refusalCodeOf(admitLeaf(PLAIN, hidden))).toBe("control-character");
      expect(admitLeaf(PLAIN, PLAIN.text).ok).toBe(true);
      expect(refusalCodeOf(admitRawText({ text: hidden, baseText: "" }))).toBe(
        "control-character",
      );
    },
  );

  it("holds no format or private-use character in either file, so refusing them cannot refuse a deployed text", () => {
    for (const leaf of LEAVES) {
      expect(leaf.text, `${leaf.locale} ${leaf.key}`).not.toMatch(
        /[\p{Cf}\p{Co}]/u,
      );
    }
  });

  it.each([
    "evil.example",
    "evil.example/login",
    "bit.ly/3xYz",
    "EVIL.Example",
    "sub.evil.example:8080/x",
    "xn--p1ai.xn--p1ai",
    "192.168.0.1/admin",
    "10.0.0.1:8080",
  ])("refuses %s added to a plain text", (token) => {
    expect(refusalCodeOf(admitLeaf(PLAIN, `${PLAIN.text} ${token}`))).toBe(
      "new-link-or-address",
    );
  });

  it("admits a token the deployed text already holds, and refuses it moved into another text", () => {
    const token = "ana.popescu";
    const held = LEAVES.find(
      (leaf) => leaf.locale === "ro" && leaf.text.includes(token),
    );
    if (held === undefined) throw new Error("no leaf holds the sample token");

    expect(admitLeaf(held, held.text).ok).toBe(true);
    expect(refusalCodeOf(admitLeaf(PLAIN, `${PLAIN.text} ${token}`))).toBe(
      "new-link-or-address",
    );
  });

  it.each([
    "3.5 cm",
    "1.5",
    "Nr.5",
    "2026.11.30",
    "s.r.l.",
    "ex.",
    "etc.",
    "v2.1",
    "tel. 0.5",
  ])("does not take %s for a domain", (words) => {
    expect(admitLeaf(PLAIN, `${PLAIN.text} ${words}`).ok, words).toBe(true);
  });

  it("looks at a longest text in linear enough time that the live check never stalls", () => {
    const hostile = [
      "a-".repeat(MAX_TEXT_CODE_POINTS / 2),
      "a.".repeat(MAX_TEXT_CODE_POINTS / 2),
      "1.".repeat(MAX_TEXT_CODE_POINTS / 2),
      `${"a".repeat(MAX_TEXT_CODE_POINTS - 1)}.`,
    ];
    const startedAt = performance.now();

    for (const text of hostile) {
      admitRawText({ text, baseText: "" });
    }

    expect(performance.now() - startedAt).toBeLessThan(2000);
  });
});

describe("A1-14 the parser admission uses is the one that formats", () => {
  it(
    "formats every admitted leaf and every admitted rewording without throwing",
    () => {
      const pool = [
        "ab cd",
        "x",
        `${RUSSIAN_LETTERS[0] ?? ""}${RUSSIAN_LETTERS[5] ?? ""}`,
      ];
      for (const leaf of LEAVES) {
        const reworded = rewordedLeaf(leaf, pool);
        expect(admitLeaf(leaf, reworded).ok, leaf.key).toBe(true);
        expect(() => formatsThrowing(leaf, leaf.text), leaf.key).not.toThrow();
        expect(() => formatsThrowing(leaf, reworded), leaf.key).not.toThrow();
      }
    },
    SWEEP_TIMEOUT_MS,
  );
});
