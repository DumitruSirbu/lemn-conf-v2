import { describe, expect, it } from "vitest";

import { routing } from "@/i18n/routing";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";
import {
  chipDifferenceOf,
  chipsOf,
  fieldedTextOf,
  isSameChipSet,
  textOfFields,
  type FieldSegment,
} from "@/staff/translations/field-model";
import { checkFields } from "@/staff/translations/field-check";

import { catalogueLeaves } from "../../support/catalogues";

// A5-1 and A5-2, as rules: what a person's edit is read back as. The DOM tests prove the field gives these segments; these
// prove what is made of them, over every leaf of both catalogues and over the mutations a hand can make to one.

const CATALOGUES = { ro: roMessages, ru: ruMessages } as const;

const LEAVES = routing.locales.flatMap((locale) =>
  catalogueLeaves(CATALOGUES[locale] as Record<string, unknown>).map(
    ([key, text]) => ({ locale, key, text }),
  ),
);

function wordsOf(text: string): FieldSegment {
  return { kind: "words", text };
}

describe("the fields of a text put back are the text", () => {
  it("rebuilds every leaf of both catalogues exactly, from fields nobody touched", () => {
    expect(LEAVES.length).toBeGreaterThan(3900);
    const changed = LEAVES.filter(({ locale, text }) => {
      const fielded = fieldedTextOf(text, locale);
      return textOfFields(fielded, new Map()) !== text;
    });

    expect(changed).toEqual([]);
  });

  it("rebuilds every leaf from the fields as the editor would hand them back, each field's own segments", () => {
    const changed = LEAVES.filter(({ locale, text }) => {
      const fielded = fieldedTextOf(text, locale);
      const edited = new Map(
        fielded.fields.map((field) => [field.id, [...field.segments]]),
      );
      return textOfFields(fielded, edited) !== text;
    });

    expect(changed).toEqual([]);
  });
});

describe("a plural is one field per form of its own language (A5-2)", () => {
  it("has Romanian's three forms and Russian's four, whatever the text says around them", () => {
    const romanian = fieldedTextOf(roMessages.review.bodyCount, "ro");
    const russian = fieldedTextOf(ruMessages.review.bodyCount, "ru");
    const formsOf = (fields: typeof romanian.fields) =>
      fields.flatMap((field) => (field.branch === null ? [] : [field.branch]));

    expect(formsOf(romanian.fields)).toEqual(["one", "few", "other"]);
    expect(formsOf(russian.fields)).toEqual(["one", "few", "many", "other"]);
  });

  it("keeps the place of the plural as one locked chip in the field around it, so the arms cannot lose their position", () => {
    const { fields } = fieldedTextOf(roMessages.panel.countForBody, "ro");
    const [root] = fields;

    expect(
      root?.segments.filter(
        (segment) =>
          segment.kind === "chip" && segment.chip.kind === "branches",
      ),
    ).toHaveLength(1);
  });

  it("writes an edited form into the text and leaves the other forms and the syntax between them as they were", () => {
    const text = ruMessages.review.bodyCount;
    const fielded = fieldedTextOf(text, "ru");
    const many = fielded.fields.find((field) => field.branch === "many");
    if (many === undefined) throw new Error("no many form");
    const edited = new Map([
      [many.id, [wordsOf("# шкафчиков")] as readonly FieldSegment[]],
    ]);

    const rebuilt = textOfFields(fielded, edited);

    expect(rebuilt).toBe(text.replace("many {# шкафов}", "many {# шкафчиков}"));
  });
});

describe("a chip moved is not a chip lost, and a chip lost or copied is named (A5-1)", () => {
  const { fields } = fieldedTextOf(
    "{wall} prea scurt, {wall} din {other}",
    "ro",
  );
  const [root] = fields;
  const original = root?.segments ?? [];
  const [wall, other] = [chipsOf(original)[0], chipsOf(original)[2]];

  it("sees the same chips when they only changed places among the words", () => {
    const moved = [...original].reverse();

    expect(isSameChipSet(chipDifferenceOf(original, moved))).toBe(true);
  });

  it("names the chip a deletion took, once for each copy lost", () => {
    const withoutOne = original.filter((_segment, index) => index !== 1);
    const withoutBoth = original.filter(
      (segment) => segment.kind === "words" || segment.chip.label === "other",
    );

    expect(
      chipDifferenceOf(original, withoutOne).missing.map((c) => c.label),
    ).toEqual(["wall"]);
    expect(
      chipDifferenceOf(original, withoutBoth).missing.map((c) => c.label),
    ).toEqual(["wall", "wall"]);
  });

  it("names the chip a copy added, because the same value twice is one too many", () => {
    if (wall === undefined || other === undefined) throw new Error("no chips");
    const doubled: readonly FieldSegment[] = [
      ...original,
      { kind: "chip", chip: other },
    ];

    const difference = chipDifferenceOf(original, doubled);

    expect(difference.missing).toEqual([]);
    expect(difference.extra.map((chip) => chip.label)).toEqual(["other"]);
  });

  it("counts chips by what they stand for, so two copies of one value are two chips", () => {
    const text = "{wall} {wall}";
    const [one] = fieldedTextOf(text, "ro").fields;
    const edited = (one?.segments ?? []).filter(
      (segment, index) => segment.kind === "words" || index === 1,
    );

    expect(chipDifferenceOf(one?.segments ?? [], edited).missing).toHaveLength(
      1,
    );
  });
});

describe("what is checked before anything is sent", () => {
  const key = "room.planWallIssue.tooShort";
  const text = roMessages.room.planWallIssue.tooShort;
  const fielded = fieldedTextOf(text, "ro");
  const [root] = fielded.fields;

  function check(segments: readonly FieldSegment[]) {
    return checkFields({
      fielded,
      edited: new Map([["root", segments]]),
      locale: "ro",
      key,
      shownText: text,
      deployedText: text,
    });
  }

  it("is no problem for words changed around the chip", () => {
    const [chip] = chipsOf(root?.segments ?? []);
    if (chip === undefined) throw new Error("no chip");

    const result = check([{ kind: "chip", chip }, wordsOf(" este prea scurt")]);

    expect(result.problem).toBeUndefined();
    expect(result.isChanged).toBe(true);
    expect(result.text).toBe("{wall} este prea scurt");
  });

  it("names the chip a deletion took, before the server's own refusal would", () => {
    const result = check([wordsOf("prea scurt")]);

    expect(result.problem).toMatchObject({
      kind: "missing-chip",
      fieldId: "root",
    });
  });

  it("asks admission of what has all its chips, and passes on its closed code", () => {
    const [chip] = chipsOf(root?.segments ?? []);
    if (chip === undefined) throw new Error("no chip");

    const result = check([
      { kind: "chip", chip },
      wordsOf(" prea {scurt}"), // a value the text never had
    ]);

    expect(result.problem).toEqual({ kind: "refused", code: "shape-differs" });
  });

  it("is no change, and no problem, for the text the field started from", () => {
    const result = check(root?.segments ?? []);

    expect(result).toEqual({ text, isChanged: false, problem: undefined });
  });
});
