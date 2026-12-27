"use client";

import {
  countPasswordCharacters,
  PASSWORD_MIN_LENGTH,
} from "@lemnaria/configurator-domain";
import { useId, type RefObject } from "react";

import {
  FormNotice,
  InlineRefusal,
  PasswordField,
  RateLimitNotice,
} from "@/account/account-form-parts";
import { useAccountKitCopy, useSignUpCopy } from "@/i18n/use-content";

import type { LinkSummary } from "./signup-confirmation-answer";
import type { Feedback } from "./signup-confirmation-feedback";
import styles from "./signup-form.module.css";

/** The form-level message: a limit, an unavailable service, a request that got no answer, one that failed, or a
 *  confirmation that has to be sent again. A refused password and the terms are said beside their fields. It takes
 *  focus when it appears, and is scrolled clear of the foot like every notice of the page. */
export function ConfirmationNotice({
  feedback,
  noticeRef,
}: {
  readonly feedback: Feedback;
  readonly noticeRef: RefObject<HTMLDivElement | null>;
}) {
  const copy = useSignUpCopy();
  const kit = useAccountKitCopy();
  switch (feedback.kind) {
    case "rate-limited":
      return <RateLimitNotice notice={feedback.notice} ref={noticeRef} />;
    case "unavailable":
      return (
        <FormNotice tone="error" title={kit.unavailable.title} ref={noticeRef}>
          {kit.unavailable.body}
        </FormNotice>
      );
    case "unanswered":
      return (
        <FormNotice tone="error" title={kit.offline.title} ref={noticeRef}>
          {kit.requestFailed.tokenBody}
        </FormNotice>
      );
    case "request-failed":
      return (
        <FormNotice
          tone="error"
          title={kit.requestFailed.title}
          ref={noticeRef}
        >
          {kit.requestFailed.tokenBody}
        </FormNotice>
      );
    case "try-again":
      return (
        <FormNotice
          tone="error"
          title={copy.confirmation.tryAgainTitle}
          ref={noticeRef}
        >
          {copy.confirmation.tryAgainBody}
        </FormNotice>
      );
    default:
      return null;
  }
}

/** What the link says, as the person who holds it is to check it: the company, the address the mail went to and the
 *  address the configurator will have. */
export function LinkSummaryList({
  summary,
}: {
  readonly summary: LinkSummary;
}) {
  const copy = useSignUpCopy();
  const rows = [
    [copy.companyName.label, summary.displayName],
    [copy.emailLabel, summary.email],
    [copy.subdomain.label, summary.host],
  ] as const;
  return (
    <dl className={styles.summary}>
      {rows.map(([label, value]) => (
        <div key={label} className={styles.summaryRow}>
          <dt className={styles.summaryTerm}>{label}</dt>
          <dd className={styles.summaryValue}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The password is chosen here, so its length is counted live while it is shorter than the rule asks. */
export function ChosenPasswordField({
  value,
  feedback,
  onChange,
  inputRef,
}: {
  readonly value: string;
  readonly feedback: Feedback;
  readonly onChange: (value: string) => void;
  readonly inputRef: RefObject<HTMLInputElement | null>;
}) {
  const copy = useSignUpCopy();
  const kit = useAccountKitCopy();
  const length = countPasswordCharacters(value);
  const isCounting = length > 0 && length < PASSWORD_MIN_LENGTH;
  return (
    <PasswordField
      label={copy.confirmation.passwordLabel}
      name="password"
      autoComplete="new-password"
      value={value}
      onChange={onChange}
      hint={copy.confirmation.passwordHint(PASSWORD_MIN_LENGTH)}
      {...(isCounting
        ? { count: kit.passwordCount(length, PASSWORD_MIN_LENGTH) }
        : {})}
      {...(feedback.kind === "password-refused"
        ? { error: kit.fieldError(feedback.issue) }
        : {})}
      inputRef={inputRef}
    />
  );
}

/** The terms, accepted here and not on the form: a box and the sentence, with a refusal under it. */
export function ConsentField({
  isChecked,
  feedback,
  onToggle,
  inputRef,
}: {
  readonly isChecked: boolean;
  readonly feedback: Feedback;
  readonly onToggle: () => void;
  readonly inputRef: RefObject<HTMLInputElement | null>;
}) {
  const copy = useSignUpCopy();
  const errorId = useId();
  const error = consentErrorOf(feedback, copy.confirmation);
  return (
    <div>
      <label className={styles.consent}>
        <input
          ref={inputRef}
          type="checkbox"
          name="consent"
          className={styles.consentInput}
          checked={isChecked}
          aria-invalid={error === undefined ? undefined : true}
          aria-describedby={error === undefined ? undefined : errorId}
          onChange={onToggle}
        />
        <span>{copy.confirmation.consentLabel}</span>
      </label>
      {error === undefined ? null : (
        <InlineRefusal id={errorId}>{error}</InlineRefusal>
      )}
    </div>
  );
}

function consentErrorOf(
  feedback: Feedback,
  words: { readonly consentNotGiven: string; readonly termsChanged: string },
): string | undefined {
  if (feedback.kind === "consent-not-given") return words.consentNotGiven;
  return feedback.kind === "terms-changed" ? words.termsChanged : undefined;
}
