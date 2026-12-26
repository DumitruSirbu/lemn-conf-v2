"use client";

import { useAccountKitCopy, useSignUpCopy } from "@/i18n/use-content";

import { refusalOf } from "./signup-feedback";
import { textOfRefusal, type FieldName } from "./signup-refusals";
import type { SignUp } from "./use-sign-up";

/** The sentence a field's refusal is told in, or nothing when the field stands unrefused. */
export function useRefusalText(
  signUp: SignUp,
  field: FieldName,
): string | undefined {
  const copy = useSignUpCopy();
  const kit = useAccountKitCopy();
  const refusal = refusalOf(signUp.feedback, field);
  return refusal === undefined ? undefined : textOfRefusal(copy, kit, refusal);
}
