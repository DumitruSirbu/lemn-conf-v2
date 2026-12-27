import { requireAllowanceFigure } from "@lemnaria/persistence";
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_FREE_NEW_KITCHENS_PER_DAY,
  FREE_NEW_KITCHENS_VARIABLE,
  LARGEST_FREE_NEW_KITCHENS_PER_DAY,
  freeNewKitchensPerDayOf,
} from "@/lib/server/entitlement/free-allowance-figure";

import {
  PROCESS_ENV_OR_BUILD_MODE,
  declarationsInEnvExample,
  isOnlyCommentedInEnvExample,
  readSource,
} from "../server-source-support";

const MISCONFIGURED = {
  kind: "misconfigured",
  variable: FREE_NEW_KITCHENS_VARIABLE,
} as const;

function figureAnswerOf(value: string | undefined) {
  return freeNewKitchensPerDayOf({ [FREE_NEW_KITCHENS_VARIABLE]: value });
}

describe("freeNewKitchensPerDayOf", () => {
  it("answers the default of 5 when the variable is not an own member of the environment", () => {
    expect(freeNewKitchensPerDayOf({})).toEqual({
      kind: "figure",
      newKitchensPerDay: 5,
    });
    expect(DEFAULT_FREE_NEW_KITCHENS_PER_DAY).toBe(5);
  });

  it("does not read an inherited member as the variable being set", () => {
    const inherited = Object.create({
      [FREE_NEW_KITCHENS_VARIABLE]: "7",
    }) as Record<string, string | undefined>;

    expect(freeNewKitchensPerDayOf(inherited)).toEqual({
      kind: "figure",
      newKitchensPerDay: 5,
    });
  });

  it.each(["0", "1", "2", "3", "10", "1000", "2147483647"])(
    "answers the whole number %s as the figure",
    (text) => {
      expect(figureAnswerOf(text)).toEqual({
        kind: "figure",
        newKitchensPerDay: Number(text),
      });
    },
  );

  it.each([
    ["the empty string", ""],
    ["a leading space", " 1"],
    ["a trailing space", "1 "],
    ["a trailing newline", "1\n"],
    ["an exponent", "1e3"],
    ["a leading zero", "01"],
    ["two zeros", "00"],
    ["a minus sign", "-1"],
    ["a plus sign", "+1"],
    ["a negative zero", "-0"],
    ["a fraction", "1.5"],
    ["a hexadecimal number", "0x10"],
    ["a word", "one"],
    ["an Arabic-Indic digit", "\u0661"],
    ["the largest figure plus one", "2147483648"],
    ["a number past the safe integers", "9".repeat(400)],
    ["a member that is present and undefined", undefined],
  ])("answers misconfigured for %s", (_label, text) => {
    expect(figureAnswerOf(text)).toEqual(MISCONFIGURED);
  });

  it("names the variable and never the value it was given", () => {
    const answer = figureAnswerOf("not-a-secret-but-never-echoed");

    expect(JSON.stringify(answer)).not.toContain("not-a-secret");
  });

  it("answers exactly the figures the allowance store accepts, for any whole number up to its largest", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: LARGEST_FREE_NEW_KITCHENS_PER_DAY }),
        (figure) => {
          expect(figureAnswerOf(String(figure))).toEqual({
            kind: "figure",
            newKitchensPerDay: figure,
          });
          expect(() => {
            requireAllowanceFigure(figure, "spend an allowance");
          }).not.toThrow();
        },
      ),
    );
  });

  it("holds the store's own bound: its largest figure is accepted and the next is refused", () => {
    expect(() => {
      requireAllowanceFigure(
        LARGEST_FREE_NEW_KITCHENS_PER_DAY,
        "spend an allowance",
      );
    }).not.toThrow();
    expect(() => {
      requireAllowanceFigure(
        LARGEST_FREE_NEW_KITCHENS_PER_DAY + 1,
        "spend an allowance",
      );
    }).toThrow(/Refusing/);
  });
});

describe("free-allowance-figure.ts", () => {
  const source = readSource("lib/server/entitlement/free-allowance-figure.ts");

  it("reads source: is pure, taking the environment as an argument and holding no module state", () => {
    expect(source).not.toMatch(PROCESS_ENV_OR_BUILD_MODE);
    expect(source).not.toMatch(/server-only/);
    expect(source).not.toMatch(/^(?:let|var) /m);
  });
});

describe(".env.example", () => {
  it("names CONSUMER_FREE_NEW_KITCHENS_PER_DAY once, with no value, as a comment", () => {
    expect(declarationsInEnvExample(FREE_NEW_KITCHENS_VARIABLE)).toEqual([
      "CONSUMER_FREE_NEW_KITCHENS_PER_DAY=",
    ]);
    expect(isOnlyCommentedInEnvExample(FREE_NEW_KITCHENS_VARIABLE)).toBe(true);
  });
});
