"use client";

import { useCallback } from "react";

import type { Availability } from "./use-availability";
import { withoutRefusalOf, type SubmitFeedback } from "./signup-feedback";
import type { FieldName } from "./signup-refusals";
import { showSubdomainAsTyped } from "./signup-form-model";
import {
  withLanguageToggled,
  type FormValues,
  type TextFieldName,
} from "./signup-values";

export interface EditingParts {
  readonly setValues: (update: (current: FormValues) => FormValues) => void;
  readonly setFeedback: (
    update: (current: SubmitFeedback) => SubmitFeedback,
  ) => void;
  readonly availability: Availability;
}

/** Editing a field takes back that field's refusal and leaves the others standing. */
export function useEdits({
  setValues,
  setFeedback,
  availability,
}: EditingParts) {
  const takeBackRefusalOf = useCallback(
    (field: FieldName) => {
      setFeedback((current) => withoutRefusalOf(current, field));
    },
    [setFeedback],
  );
  const editText = useCallback(
    (field: TextFieldName, value: string) => {
      setValues((current) => ({ ...current, [field]: value }));
      takeBackRefusalOf(field);
    },
    [setValues, takeBackRefusalOf],
  );
  const editSubdomain = useCallback(
    (typed: string) => {
      const subdomain = showSubdomainAsTyped(typed);
      setValues((current) => ({ ...current, subdomain }));
      takeBackRefusalOf("subdomain");
      availability.noteTyped(subdomain);
    },
    [availability, setValues, takeBackRefusalOf],
  );
  const toggleLanguage = useCallback(
    (language: string) => {
      setValues((current) => withLanguageToggled(current, language));
      takeBackRefusalOf("languages");
      takeBackRefusalOf("defaultLanguage");
    },
    [setValues, takeBackRefusalOf],
  );
  const chooseDefaultLanguage = useCallback(
    (defaultLanguage: string) => {
      setValues((current) => ({ ...current, defaultLanguage }));
      takeBackRefusalOf("defaultLanguage");
    },
    [setValues, takeBackRefusalOf],
  );
  return {
    editText,
    editSubdomain,
    toggleLanguage,
    chooseDefaultLanguage,
  };
}
