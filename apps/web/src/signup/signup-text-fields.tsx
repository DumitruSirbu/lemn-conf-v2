"use client";

import type { RefObject } from "react";

import { TextField } from "@/account/account-form-parts";
import { useSignUpCopy } from "@/i18n/use-content";

import type { SignUp } from "./use-sign-up";
import { useRefusalText } from "./use-refusal-text";

export function CompanyNameField({
  signUp,
  inputRef,
}: {
  readonly signUp: SignUp;
  readonly inputRef: RefObject<HTMLInputElement | null>;
}) {
  const copy = useSignUpCopy();
  const error = useRefusalText(signUp, "companyName");
  return (
    <TextField
      label={copy.companyName.label}
      name="companyName"
      type="text"
      autoComplete="off"
      autoCapitalize="words"
      spellCheck
      value={signUp.values.companyName}
      onChange={(value) => {
        signUp.editText("companyName", value);
      }}
      hint={copy.companyName.hint}
      {...(error === undefined ? {} : { error })}
      inputRef={inputRef}
    />
  );
}

export function EmailField({
  signUp,
  inputRef,
}: {
  readonly signUp: SignUp;
  readonly inputRef: RefObject<HTMLInputElement | null>;
}) {
  const copy = useSignUpCopy();
  const error = useRefusalText(signUp, "email");
  return (
    <TextField
      label={copy.emailLabel}
      name="email"
      type="email"
      autoComplete="email"
      value={signUp.values.email}
      onChange={(value) => {
        signUp.editText("email", value);
      }}
      {...(error === undefined ? {} : { error })}
      inputRef={inputRef}
    />
  );
}
