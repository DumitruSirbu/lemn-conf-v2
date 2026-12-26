"use client";

import { useCallback, useRef, useState } from "react";

import { judgeSignUp } from "./signup-form-model";
import {
  feedbackOfSubmit,
  focusTargetOf,
  isNameTaken,
  NO_FEEDBACK,
  withoutStaleRefusals,
  type FocusRequest,
  type SubmitFeedback,
} from "./signup-feedback";
import { refusalOfIssue } from "./signup-refusals";
import {
  INITIAL_VALUES,
  type FormValues,
  type TextFieldName,
} from "./signup-values";
import { SUBMIT_PATH, SUBMIT_TIMEOUT_MS, postJson } from "./signup-wire";
import { useAvailability, type Availability } from "./use-availability";
import { useEdits } from "./use-sign-up-edits";

export interface SignUp {
  readonly values: FormValues;
  readonly feedback: SubmitFeedback;
  readonly availability: Availability;
  readonly focusRequest: FocusRequest | undefined;
  readonly isBusy: boolean;
  readonly hasToken: boolean;
  readonly isChallengeUnavailable: boolean;
  readonly resetCount: number;
  readonly editText: (field: TextFieldName, value: string) => void;
  readonly editSubdomain: (typed: string) => void;
  readonly toggleLanguage: (language: string) => void;
  readonly chooseDefaultLanguage: (language: string) => void;
  readonly receiveToken: (token: string | null) => void;
  readonly markChallengeUnavailable: () => void;
  readonly submit: () => void;
}

export function useSignUp(): SignUp {
  const [values, setValues] = useState(INITIAL_VALUES);
  const [feedback, setFeedback] = useState(NO_FEEDBACK);
  const [focusRequest, setFocusRequest] = useState<FocusRequest>();
  const [token, setToken] = useState<string | null>(null);
  const [resetCount, setResetCount] = useState(0);
  const [isBusy, setIsBusy] = useState(false);
  const [isChallengeUnavailable, setIsChallengeUnavailable] = useState(false);
  const isSendingRef = useRef(false);
  const availability = useAvailability();
  const latestValues = useRef(values);
  latestValues.current = values;

  const edited = useEdits({ setValues, setFeedback, availability });

  const showAnswer = useCallback((answer: SubmitFeedback) => {
    setFeedback(answer);
    setFocusRequest({ target: focusTargetOf(answer) });
  }, []);

  const submit = useCallback(() => {
    if (isSendingRef.current || token === null) return;
    const judgement = judgeSignUp(values);
    if (judgement.kind === "refused") {
      showAnswer({
        kind: "fields-refused",
        refusals: judgement.issues.map(refusalOfIssue),
      });
      return;
    }
    isSendingRef.current = true;
    availability.noteSubmitStarted();
    setIsBusy(true);
    setFeedback(NO_FEEDBACK);
    setToken(null);
    void postJson(
      SUBMIT_PATH,
      { ...judgement.signUp, turnstileToken: token },
      SUBMIT_TIMEOUT_MS,
    ).then((answer) => {
      isSendingRef.current = false;
      setIsBusy(false);
      setResetCount((count) => count + 1);
      const feedbackOfAnswer = feedbackOfSubmit(
        answer,
        judgement.signUp.email,
        Date.now(),
      );
      if (isNameTaken(feedbackOfAnswer)) {
        availability.noteTaken(judgement.signUp.subdomain);
      }
      showAnswer(
        withoutStaleRefusals(feedbackOfAnswer, values, latestValues.current),
      );
    });
  }, [availability, showAnswer, token, values]);

  const markChallengeUnavailable = useCallback(() => {
    setIsChallengeUnavailable(true);
  }, []);

  return {
    values,
    feedback,
    availability,
    focusRequest,
    isBusy,
    hasToken: token !== null,
    isChallengeUnavailable,
    resetCount,
    ...edited,
    receiveToken: setToken,
    markChallengeUnavailable,
    submit,
  };
}
