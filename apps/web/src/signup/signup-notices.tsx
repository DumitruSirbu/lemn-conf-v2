"use client";

import type { RefObject } from "react";

import { isRetryable } from "@/account/account-answer";
import {
  ChallengedSubmit,
  FormNotice,
  RateLimitNotice,
  waitOfFeedback,
} from "@/account/account-form-parts";
import { useAccountKitCopy, useSignUpCopy } from "@/i18n/use-content";

import type { SubmitFeedback } from "./signup-feedback";
import type { SignUp } from "./use-sign-up";

/** The form-level message: a limit, an unavailable service, a request that got no answer, one
 *  whose outcome nobody knows or one that failed. A refused
 *  field is said beside the field. It stands inside the form, so what was typed is still there. */
export function FeedbackNotice({
  feedback,
  noticeRef,
}: {
  readonly feedback: SubmitFeedback;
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
          {kit.offline.body}
        </FormNotice>
      );
    case "outcome-unknown":
      return (
        <FormNotice
          tone="error"
          title={copy.outcomeUnknown.title}
          ref={noticeRef}
        >
          {copy.outcomeUnknown.body}
        </FormNotice>
      );
    case "request-failed":
      return (
        <FormNotice
          tone="error"
          title={kit.requestFailed.title}
          ref={noticeRef}
        >
          {kit.requestFailed.body}
        </FormNotice>
      );
    default:
      return null;
  }
}

export function SubmitArea({ signUp }: { readonly signUp: SignUp }) {
  const copy = useSignUpCopy();
  const kit = useAccountKitCopy();
  return (
    <ChallengedSubmit
      label={isRetryable(signUp.feedback) ? kit.retry : copy.submit}
      busyLabel={copy.submitting}
      isBusy={signUp.isBusy}
      hasToken={signUp.hasToken}
      isChallengeUnavailable={signUp.isChallengeUnavailable}
      wait={waitOfFeedback(signUp.feedback)}
    />
  );
}
