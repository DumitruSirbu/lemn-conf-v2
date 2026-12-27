"use client";

import { OutcomeHero } from "@/account/account-form-parts";
import { AccountPane } from "@/account/account-shell";
import { useSignUpCopy } from "@/i18n/use-content";
import { SignUpFrame } from "@/signup/signup-frame";

/**
 * Every address under `/{locale}/signup` that no sign-up page answers, and the form's own `404`. Drawn from the words the
 * layout hands the browser: no request configuration, so no organization is asked, and nothing of a shop. The browser's
 * title is the heading, which a not-found file can only set from where it is drawn. It links nowhere, since no sentence
 * of the platform's names a place to go.
 */
export default function SignUpNotFound() {
  const copy = useSignUpCopy();
  return (
    <SignUpFrame>
      <title>{copy.notFound.title}</title>
      <AccountPane>
        <OutcomeHero
          tone="neutral"
          glyph="question"
          title={copy.notFound.title}
        >
          {copy.notFound.body}
        </OutcomeHero>
      </AccountPane>
    </SignUpFrame>
  );
}
