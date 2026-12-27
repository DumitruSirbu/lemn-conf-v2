// Adversarial QA of M20 W0: which languages an organization may offer. The platform's list is an argument, so the
// same selection must change verdict when only that list changes (M21 adds `en`).
import { fc, test as propertyTest } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  judgeLanguageSelection,
  type LanguageSelection,
  type LanguageSelectionJudgement,
} from "../../src/organization-admin/index.js";

const PLATFORM_TODAY = ["ro", "ru"] as const;
const PLATFORM_WITH_ENGLISH = ["ro", "ru", "en"] as const;

function judge(selection: LanguageSelection): LanguageSelectionJudgement {
  return judgeLanguageSelection(selection);
}

describe("a selection of the platform's languages", () => {
  it("is allowed with one language that is also the default", () => {
    expect(
      judge({
        platformLocales: PLATFORM_TODAY,
        locales: ["ro"],
        defaultLocale: "ro",
      }),
    ).toBe("allowed");
  });

  it("is allowed with every language the platform serves, whichever is the default", () => {
    for (const defaultLocale of PLATFORM_TODAY) {
      expect(
        judge({
          platformLocales: PLATFORM_TODAY,
          locales: ["ro", "ru"],
          defaultLocale,
        }),
      ).toBe("allowed");
    }
  });

  it("is allowed in any order of the chosen languages", () => {
    expect(
      judge({
        platformLocales: PLATFORM_TODAY,
        locales: ["ru", "ro"],
        defaultLocale: "ro",
      }),
    ).toBe("allowed");
  });
});

describe("the refusals", () => {
  it("refuses no language at all, and says so before it looks at the default or the platform", () => {
    expect(
      judge({
        platformLocales: PLATFORM_TODAY,
        locales: [],
        defaultLocale: "ro",
      }),
    ).toBe("none-chosen");
    expect(judge({ platformLocales: [], locales: [], defaultLocale: "" })).toBe(
      "none-chosen",
    );
  });

  it("refuses a language the platform does not serve", () => {
    expect(
      judge({
        platformLocales: PLATFORM_TODAY,
        locales: ["ro", "en"],
        defaultLocale: "ro",
      }),
    ).toBe("unknown-language");
  });

  it("refuses every language when the platform serves none", () => {
    expect(
      judge({ platformLocales: [], locales: ["ro"], defaultLocale: "ro" }),
    ).toBe("unknown-language");
  });

  it.each([
    "RO",
    "Ro",
    " ro",
    "ro ",
    "ro-RO",
    "",
    "r",
    "constructor",
    "__proto__",
  ])("does not take %j for one of the platform's languages", (text) => {
    expect(
      judge({
        platformLocales: PLATFORM_TODAY,
        locales: [text],
        defaultLocale: text,
      }),
    ).toBe("unknown-language");
  });

  it("refuses a language chosen twice", () => {
    expect(
      judge({
        platformLocales: PLATFORM_TODAY,
        locales: ["ro", "ro"],
        defaultLocale: "ro",
      }),
    ).toBe("repeated-language");
  });

  it("refuses a repeat among several, not only a repeat at the start", () => {
    expect(
      judge({
        platformLocales: PLATFORM_WITH_ENGLISH,
        locales: ["ro", "ru", "en", "ru"],
        defaultLocale: "ro",
      }),
    ).toBe("repeated-language");
  });

  it("names an unknown language before a repeat", () => {
    expect(
      judge({
        platformLocales: PLATFORM_TODAY,
        locales: ["xx", "xx"],
        defaultLocale: "ro",
      }),
    ).toBe("unknown-language");
  });

  it("refuses a default that is a platform language but is not among the chosen ones", () => {
    expect(
      judge({
        platformLocales: PLATFORM_TODAY,
        locales: ["ro"],
        defaultLocale: "ru",
      }),
    ).toBe("default-not-chosen");
  });

  it("refuses a default that the platform does not serve either", () => {
    expect(
      judge({
        platformLocales: PLATFORM_TODAY,
        locales: ["ro"],
        defaultLocale: "xx",
      }),
    ).toBe("default-not-chosen");
    expect(
      judge({
        platformLocales: PLATFORM_TODAY,
        locales: ["ro"],
        defaultLocale: "",
      }),
    ).toBe("default-not-chosen");
  });

  it("names a repeat before a missing default", () => {
    expect(
      judge({
        platformLocales: PLATFORM_TODAY,
        locales: ["ro", "ro"],
        defaultLocale: "ru",
      }),
    ).toBe("repeated-language");
  });
});

describe("the platform's list is an argument", () => {
  const englishFirst: LanguageSelection = {
    platformLocales: PLATFORM_TODAY,
    locales: ["ro", "en"],
    defaultLocale: "en",
  };

  it("refuses English while the platform serves two languages and allows it once the platform adds it", () => {
    expect(judge(englishFirst)).toBe("unknown-language");
    expect(
      judge({ ...englishFirst, platformLocales: PLATFORM_WITH_ENGLISH }),
    ).toBe("allowed");
  });

  it("refuses a language the platform later drops, without looking at what an organization held before", () => {
    expect(
      judge({
        platformLocales: ["ro"],
        locales: ["ro", "ru"],
        defaultLocale: "ro",
      }),
    ).toBe("unknown-language");
  });

  it("does not care how often or in what order the platform lists a language", () => {
    expect(
      judge({
        platformLocales: ["ru", "ro", "ru", "ro"],
        locales: ["ro", "ru"],
        defaultLocale: "ru",
      }),
    ).toBe("allowed");
  });

  it("reads the list it is given and keeps no copy of an earlier one", () => {
    const platformLocales: string[] = ["ro"];
    const selection = {
      platformLocales,
      locales: ["ro", "en"],
      defaultLocale: "ro",
    };

    expect(judge(selection)).toBe("unknown-language");
    platformLocales.push("en");
    expect(judge(selection)).toBe("allowed");
  });

  it("changes none of the arrays it is handed", () => {
    const platformLocales = Object.freeze(["ro", "ru"]);
    const locales = Object.freeze(["ru", "ro", "ro"]);

    expect(() =>
      judge({ platformLocales, locales, defaultLocale: "ro" }),
    ).not.toThrow();
    expect(locales).toEqual(["ru", "ro", "ro"]);
  });
});

describe("over generated platforms and selections", () => {
  const language = fc.constantFrom("ro", "ru", "en", "de", "xx", "");
  const languages = fc.array(language, { maxLength: 6 });

  propertyTest.prop([languages, languages, language], { numRuns: 1_000 })(
    "is allowed exactly when the choice is non-empty, all served, all different, and holds the default",
    (platformLocales, locales, defaultLocale) => {
      const isAllowed =
        locales.length > 0 &&
        locales.every((each) => platformLocales.includes(each)) &&
        new Set(locales).size === locales.length &&
        locales.includes(defaultLocale);

      expect(
        judge({ platformLocales, locales, defaultLocale }) === "allowed",
      ).toBe(isAllowed);
    },
  );

  propertyTest.prop([languages, languages, language, language], {
    numRuns: 500,
  })(
    "an allowed selection stays allowed when the platform adds a language, and a refusal for an unknown language may only get better",
    (platformLocales, locales, defaultLocale, added) => {
      const before = judge({ platformLocales, locales, defaultLocale });
      const after = judge({
        platformLocales: [...platformLocales, added],
        locales,
        defaultLocale,
      });

      if (before === "allowed") expect(after).toBe("allowed");
      if (before !== "unknown-language") {
        expect(after).toBe(before);
      }
    },
  );
});
