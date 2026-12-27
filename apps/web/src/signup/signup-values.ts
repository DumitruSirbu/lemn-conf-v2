import { routing } from "@/i18n/routing";

// What the form remembers, and how choosing a language changes it. No React here.

export interface FormValues {
  readonly companyName: string;
  readonly subdomain: string;
  readonly email: string;
  readonly languages: readonly string[];
  readonly defaultLanguage: string;
}

export const INITIAL_VALUES: FormValues = {
  companyName: "",
  subdomain: "",
  email: "",
  languages: [routing.defaultLocale],
  defaultLanguage: routing.defaultLocale,
};

export type TextFieldName = "companyName" | "email";

/** The languages stay in the platform's own order, and the default is always one of those chosen. */
export function withLanguageToggled(
  values: FormValues,
  language: string,
): FormValues {
  const isChosen = values.languages.includes(language);
  const languages: readonly string[] = routing.locales.filter((offered) =>
    offered === language ? !isChosen : values.languages.includes(offered),
  );
  const defaultLanguage = languages.includes(values.defaultLanguage)
    ? values.defaultLanguage
    : (languages[0] ?? values.defaultLanguage);
  return { ...values, languages, defaultLanguage };
}
