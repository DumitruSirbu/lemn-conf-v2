"use client";

import { createRef, useState } from "react";

import { useMoveFocusOnAnswer } from "@/account/account-focus";
import { ChallengeField } from "@/account/account-form-parts";
import { AccountForm } from "@/account/account-form-parts";
import {
  AccountActions,
  AccountHeading,
  AccountPane,
} from "@/account/account-shell";
import { useSignUpCopy } from "@/i18n/use-content";

import styles from "./signup-form.module.css";
import { SignUpFrame } from "./signup-frame";
import { InboxState } from "./signup-inbox-state";
import { LanguagesField, DefaultLanguageField } from "./signup-language-fields";
import { FeedbackNotice, SubmitArea } from "./signup-notices";
import { SubdomainField } from "./signup-subdomain-field";
import { CompanyNameField, EmailField } from "./signup-text-fields";
import { SIGN_UP_TURNSTILE_ACTION } from "./signup-turnstile-action";
import { useSignUp, type SignUp } from "./use-sign-up";

// The sign-up page's form (M23 W5 plan, section 5 and section 10). It asks for the company's name, the address the
// configurator will have, the e-mail address and the languages; the password and the terms come later, on the page the
// mail opens. It runs on the sign-up host, so it names the platform and nothing of a shop, and it links nowhere. What the
// person typed stays through every failure. The server decides everything again. This file only composes: the state and
// the submission are `use-sign-up.ts`, the address's question `use-availability.ts`, and each group of fields its own file.

export interface SignUpFormProps {
  /** `TURNSTILE_SITE_KEY` and the request's nonce, read on the server. */
  readonly siteKey: string | undefined;
  readonly nonce: string | undefined;
  /** The apex every configurator's address is under, shown after what the person types. */
  readonly tenantApex: string;
}

export function SignUpForm(props: SignUpFormProps) {
  const signUp = useSignUp();
  return (
    <SignUpFrame>
      {signUp.feedback.kind === "check-inbox" ? (
        <InboxState address={signUp.feedback.address} />
      ) : (
        <AskingScreen signUp={signUp} {...props} />
      )}
    </SignUpFrame>
  );
}

function createFocusTargets() {
  return {
    companyName: createRef<HTMLInputElement>(),
    subdomain: createRef<HTMLInputElement>(),
    email: createRef<HTMLInputElement>(),
    languages: createRef<HTMLInputElement>(),
    defaultLanguage: createRef<HTMLSelectElement>(),
    notice: createRef<HTMLDivElement>(),
    challenge: createRef<HTMLDivElement>(),
  };
}

type FocusTargets = ReturnType<typeof createFocusTargets>;

function AskingScreen({
  signUp,
  siteKey,
  nonce,
  tenantApex,
}: SignUpFormProps & { readonly signUp: SignUp }) {
  const copy = useSignUpCopy();
  const [targets] = useState(createFocusTargets);
  useMoveFocusOnAnswer(signUp.focusRequest, targets);
  return (
    <AccountForm onSubmit={signUp.submit} isBusy={signUp.isBusy}>
      <AccountPane>
        <AccountHeading title={copy.title} />
        <FeedbackNotice feedback={signUp.feedback} noticeRef={targets.notice} />
        <Fields signUp={signUp} targets={targets} tenantApex={tenantApex} />
        <div ref={targets.challenge} tabIndex={-1} className={styles.challenge}>
          <ChallengeField
            siteKey={siteKey}
            nonce={nonce}
            action={SIGN_UP_TURNSTILE_ACTION}
            onTokenChange={signUp.receiveToken}
            resetCount={signUp.resetCount}
            isRefused={signUp.feedback.kind === "challenge-failed"}
            onUnavailable={signUp.markChallengeUnavailable}
          />
        </div>
      </AccountPane>
      <AccountActions>
        <SubmitArea signUp={signUp} />
      </AccountActions>
    </AccountForm>
  );
}

function Fields({
  signUp,
  targets,
  tenantApex,
}: {
  readonly signUp: SignUp;
  readonly targets: FocusTargets;
  readonly tenantApex: string;
}) {
  return (
    <>
      <CompanyNameField signUp={signUp} inputRef={targets.companyName} />
      <SubdomainField
        signUp={signUp}
        inputRef={targets.subdomain}
        tenantApex={tenantApex}
      />
      <EmailField signUp={signUp} inputRef={targets.email} />
      <LanguagesField signUp={signUp} firstRef={targets.languages} />
      <DefaultLanguageField
        signUp={signUp}
        selectRef={targets.defaultLanguage}
      />
    </>
  );
}
