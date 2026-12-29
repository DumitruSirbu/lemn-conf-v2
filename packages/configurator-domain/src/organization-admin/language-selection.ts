export interface LanguageSelection {
  /** The languages the platform serves; a parameter because the platform adds them. */
  readonly platformLocales: readonly string[];
  readonly locales: readonly string[];
  readonly defaultLocale: string;
}

export type LanguageSelectionJudgement =
  | "allowed"
  | "none-chosen"
  | "unknown-language"
  | "repeated-language"
  | "default-not-chosen";

/** Whether an organization may offer these languages with this default. */
export function judgeLanguageSelection(
  selection: LanguageSelection,
): LanguageSelectionJudgement {
  const { platformLocales, locales, defaultLocale } = selection;
  if (locales.length === 0) return "none-chosen";
  if (!locales.every((locale) => platformLocales.includes(locale)))
    return "unknown-language";
  if (new Set(locales).size !== locales.length) return "repeated-language";
  return locales.includes(defaultLocale) ? "allowed" : "default-not-chosen";
}
