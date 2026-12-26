"use client";

import { useId, type RefObject } from "react";

import accountStyles from "@/account/account.module.css";
import { InlineRefusal } from "@/account/account-form-parts";
import { endonymOf } from "@/i18n/locale-endonyms";
import { routing } from "@/i18n/routing";
import { useSignUpCopy } from "@/i18n/use-content";

import styles from "./signup-form.module.css";
import type { SignUp } from "./use-sign-up";
import { useRefusalText } from "./use-refusal-text";

export function LanguagesField({
  signUp,
  firstRef,
}: {
  readonly signUp: SignUp;
  readonly firstRef: RefObject<HTMLInputElement | null>;
}) {
  const copy = useSignUpCopy();
  const error = useRefusalText(signUp, "languages");
  const errorId = useId();
  return (
    <fieldset
      className={styles.languages}
      aria-describedby={error === undefined ? undefined : errorId}
    >
      <legend className={styles.languagesLegend}>{copy.languagesLegend}</legend>
      <div className={styles.languageOptions}>
        {routing.locales.map((language, index) => (
          <label key={language} className={styles.languageOption}>
            <input
              ref={index === 0 ? firstRef : undefined}
              type="checkbox"
              name="languages"
              value={language}
              className={styles.languageInput}
              checked={signUp.values.languages.includes(language)}
              onChange={() => {
                signUp.toggleLanguage(language);
              }}
            />
            <span lang={language}>{endonymOf(language)}</span>
          </label>
        ))}
      </div>
      {error === undefined ? null : (
        <InlineRefusal id={errorId}>{error}</InlineRefusal>
      )}
    </fieldset>
  );
}

/** One of the languages chosen, never another: the choices are the checked ones, in the platform's order. */
export function DefaultLanguageField({
  signUp,
  selectRef,
}: {
  readonly signUp: SignUp;
  readonly selectRef: RefObject<HTMLSelectElement | null>;
}) {
  const copy = useSignUpCopy();
  const error = useRefusalText(signUp, "defaultLanguage");
  const selectId = useId();
  const errorId = useId();
  const { languages, defaultLanguage } = signUp.values;
  const offered =
    languages.length === 0
      ? routing.locales
      : routing.locales.filter((language) => languages.includes(language));
  return (
    <div className={accountStyles.field} data-invalid={error !== undefined}>
      <div className={accountStyles.labelRow}>
        <label className={accountStyles.label} htmlFor={selectId}>
          {copy.defaultLanguageLabel}
        </label>
      </div>
      <div className={accountStyles.control}>
        <select
          ref={selectRef}
          id={selectId}
          className={accountStyles.input}
          name="defaultLanguage"
          value={defaultLanguage}
          aria-invalid={error === undefined ? undefined : true}
          aria-describedby={error === undefined ? undefined : errorId}
          onChange={(event) => {
            signUp.chooseDefaultLanguage(event.target.value);
          }}
        >
          {offered.map((language) => (
            <option key={language} value={language} lang={language}>
              {endonymOf(language)}
            </option>
          ))}
        </select>
      </div>
      {error === undefined ? null : (
        <InlineRefusal id={errorId}>{error}</InlineRefusal>
      )}
    </div>
  );
}
