import { describe, expect, it } from "vitest";

import {
  INITIAL_VALUES,
  withLanguageToggled,
  type FormValues,
} from "@/signup/signup-values";

// What the form remembers and how a language choice changes it.

const BOTH: FormValues = {
  ...INITIAL_VALUES,
  languages: ["ro", "ru"],
  defaultLanguage: "ru",
};

describe("the form's starting values", () => {
  it("are empty text, the platform's default language chosen and that language the default", () => {
    expect(INITIAL_VALUES).toEqual({
      companyName: "",
      subdomain: "",
      email: "",
      languages: ["ro"],
      defaultLanguage: "ro",
    });
  });
});

describe("withLanguageToggled", () => {
  it("adds a language in the platform's own order, not the order of the clicks", () => {
    const onlyRussian = { ...BOTH, languages: ["ru"], defaultLanguage: "ru" };

    expect(withLanguageToggled(onlyRussian, "ro").languages).toEqual([
      "ro",
      "ru",
    ]);
  });

  it("moves the default to a language still chosen when the default is unchosen", () => {
    expect(withLanguageToggled(BOTH, "ru")).toMatchObject({
      languages: ["ro"],
      defaultLanguage: "ro",
    });
  });

  it("keeps the default when another language is unchosen", () => {
    expect(withLanguageToggled(BOTH, "ro")).toMatchObject({
      languages: ["ru"],
      defaultLanguage: "ru",
    });
  });

  it("leaves the default alone when no language is left, so the refusal can say so", () => {
    const result = withLanguageToggled(INITIAL_VALUES, "ro");

    expect(result.languages).toEqual([]);
    expect(result.defaultLanguage).toBe("ro");
  });

  it("changes nothing else and does not mutate its input", () => {
    const before = structuredClone(BOTH);

    const result = withLanguageToggled({ ...BOTH, email: "a@b.md" }, "ru");

    expect(result.email).toBe("a@b.md");
    expect(BOTH).toEqual(before);
  });
});
