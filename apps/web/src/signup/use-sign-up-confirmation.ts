"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  useReopenableFragmentToken,
  type FragmentRead,
  type FragmentTokenStatus,
} from "@/account/fragment-token";

import {
  VERIFY_CONFIRM_PATH,
  VERIFY_READ_PATH,
} from "./signup-confirmation-answer";
import {
  CONFIRM_TIMEOUT_MS,
  READING,
  focusTargetOf,
  NO_FEEDBACK,
  READ_TIMEOUT_MS,
  resolutionOfConfirmation,
  resolutionOfRead,
  type Ending,
  type Feedback,
  type FocusRequest,
  type Phase,
  type Resolution,
} from "./signup-confirmation-feedback";
import {
  contextOf,
  ignoreFragment,
  isHoldingToken,
  isPasswordSpentBy,
  localRefusalOf,
} from "./signup-confirmation-support";
import { postJson } from "./signup-wire";

// What the confirmation page remembers, and what it does with it: asks what the link says when the token is in hand, and
// sends the password and the terms when the person decides. The token lives in the fragment hook's ref and goes into
// those two bodies and nowhere else. An answer is applied only if no newer request has started, and the fields hold still
// while a confirmation is out. The mail's link opened again in this tab starts the page over, after the answer if one is out.

export interface SignUpConfirmation {
  /** Whether the address held a token: `reading` until the page has looked, which is what the server renders. */
  readonly tokenStatus: FragmentTokenStatus;
  /** The address held something that is no token: the link itself is damaged, so opening it again mends nothing. */
  readonly isLinkBroken: boolean;
  readonly phase: Phase;
  readonly feedback: Feedback;
  readonly password: string;
  readonly hasConsented: boolean;
  readonly focusRequest: FocusRequest | undefined;
  /** A confirmation is out, or the page is on its way to the login address: the form stays busy until it is gone. */
  readonly isBusy: boolean;
  readonly editPassword: (value: string) => void;
  readonly toggleConsent: () => void;
  readonly submit: () => void;
  readonly retryRead: () => void;
}

export interface SignUpConfirmationOptions {
  readonly tenantApex: string;
  /** The version of the terms the page was rendered with: what the server compares with its own. */
  readonly termsVersion: string;
}

export function useSignUpConfirmation({
  tenantApex,
  termsVersion,
}: SignUpConfirmationOptions): SignUpConfirmation {
  const reopenedRef = useRef<(fragment: FragmentRead) => void>(ignoreFragment);
  const {
    status: tokenStatus,
    isFragmentBroken,
    tokenRef,
    discard,
    adopt,
  } = useReopenableFragmentToken(
    useCallback((fragment: FragmentRead) => {
      reopenedRef.current(fragment);
    }, []),
  );
  const [phase, setPhase] = useState<Phase>(READING);
  const [feedback, setFeedback] = useState<Feedback>(NO_FEEDBACK);
  const [password, setPassword] = useState("");
  const [hasConsented, setHasConsented] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [focusRequest, setFocusRequest] = useState<FocusRequest>();
  const latestRequestRef = useRef(0);
  const isSendingRef = useRef(false);
  const attemptedTokenRef = useRef<string | undefined>(undefined);
  const termsVersionRef = useRef(termsVersion);
  const hasStartedReadingRef = useRef(false);
  const heldTokenRef = useRef<string | undefined>(undefined);
  const hasLeftRef = useRef(false);

  /** An attempt belongs to the link it was sent for: a different link opened in the tab starts clean. */
  const rememberAttempt = useCallback(() => {
    attemptedTokenRef.current = tokenRef.current;
  }, [tokenRef]);

  const showFeedback = useCallback(
    (shown: Feedback) => {
      if (shown.kind === "try-again") rememberAttempt();
      if (shown.kind === "terms-changed") {
        termsVersionRef.current = shown.consentVersion;
        setHasConsented(false);
      }
      setFeedback(shown);
      setFocusRequest({ target: focusTargetOf(shown) });
    },
    [rememberAttempt],
  );

  /** An unsettled end keeps the token, so the person can ask again, and remembers that an attempt may have committed. */
  const endedBy = useCallback(
    (ending: Ending) => {
      if (ending === "unsettled") rememberAttempt();
      else discard();
    },
    [discard, rememberAttempt],
  );

  const apply = useCallback(
    (resolution: Resolution) => {
      switch (resolution.kind) {
        case "ready":
          setPhase({ kind: "ready", summary: resolution.summary });
          setFeedback(NO_FEEDBACK);
          break;
        case "go-to-login":
          hasLeftRef.current = true;
          discard();
          window.location.replace(resolution.loginUrl);
          break;
        case "ended":
          endedBy(resolution.ending);
          setHasConsented(false);
          setPhase({ kind: "ended", ending: resolution.ending });
          setFeedback(NO_FEEDBACK);
          break;
        case "feedback":
          showFeedback(resolution.feedback);
          break;
      }
    },
    [discard, endedBy, showFeedback],
  );

  const read = useCallback(() => {
    const token = tokenRef.current;
    if (token === undefined) return;
    latestRequestRef.current += 1;
    const thisRequest = latestRequestRef.current;
    setPhase(READING);
    void postJson(VERIFY_READ_PATH, { token }, READ_TIMEOUT_MS).then(
      (answer) => {
        if (thisRequest !== latestRequestRef.current) return;
        const resolution = resolutionOfRead(
          answer,
          contextOf(tenantApex, attemptedTokenRef, tokenRef),
        );
        if (resolution.kind === "feedback") setPhase({ kind: "unread" });
        apply(resolution);
      },
    );
  }, [apply, tenantApex, tokenRef]);

  useEffect(() => {
    if (tokenStatus !== "present" || hasStartedReadingRef.current) return;
    hasStartedReadingRef.current = true;
    read();
  }, [read, tokenStatus]);

  const startOver = useCallback(
    (token: string) => {
      adopt(token);
      hasStartedReadingRef.current = true;
      setPassword("");
      setHasConsented(false);
      setFeedback(NO_FEEDBACK);
      setFocusRequest(undefined);
      setIsBusy(false);
      read();
    },
    [adopt, read],
  );

  useEffect(() => {
    reopenedRef.current = (fragment) => {
      if (hasLeftRef.current) return;
      if (fragment.kind === "token") {
        if (isSendingRef.current) heldTokenRef.current = fragment.token;
        else startOver(fragment.token);
      } else if (!isHoldingToken(tokenRef, heldTokenRef)) {
        apply({ kind: "ended", ending: "link-expired" });
      }
    };
  }, [apply, startOver, tokenRef]);

  const editPassword = useCallback((value: string) => {
    if (isSendingRef.current) return;
    setPassword(value);
    setFeedback((current) =>
      current.kind === "password-refused" ? NO_FEEDBACK : current,
    );
  }, []);

  const toggleConsent = useCallback(() => {
    if (isSendingRef.current) return;
    setHasConsented((was) => !was);
    setFeedback((current) =>
      current.kind === "consent-not-given" || current.kind === "terms-changed"
        ? NO_FEEDBACK
        : current,
    );
  }, []);

  /** The link was opened again while a confirmation was out: once it is answered, unless it left, read the new one. */
  const startOverWithHeldToken = useCallback(
    (answered: Resolution) => {
      const held = heldTokenRef.current;
      heldTokenRef.current = undefined;
      if (held !== undefined && answered.kind !== "go-to-login") {
        startOver(held);
      }
    },
    [startOver],
  );

  const submit = useCallback(() => {
    const token = tokenRef.current;
    if (token === undefined || isSendingRef.current || phase.kind !== "ready") {
      return;
    }
    const refusal = localRefusalOf(password, hasConsented);
    if (refusal !== undefined) {
      apply({ kind: "feedback", feedback: refusal });
      return;
    }
    isSendingRef.current = true;
    latestRequestRef.current += 1;
    const thisRequest = latestRequestRef.current;
    setIsBusy(true);
    setFeedback(NO_FEEDBACK);
    void postJson(
      VERIFY_CONFIRM_PATH,
      {
        token,
        password,
        hasConsented,
        consentVersion: termsVersionRef.current,
      },
      CONFIRM_TIMEOUT_MS,
    ).then((answer) => {
      isSendingRef.current = false;
      if (thisRequest !== latestRequestRef.current) return;
      const resolution = resolutionOfConfirmation(
        answer,
        contextOf(tenantApex, attemptedTokenRef, tokenRef),
      );
      if (resolution.kind !== "go-to-login") setIsBusy(false);
      if (isPasswordSpentBy(resolution)) setPassword("");
      apply(resolution);
      startOverWithHeldToken(resolution);
    });
  }, [
    apply,
    hasConsented,
    password,
    phase.kind,
    startOverWithHeldToken,
    tenantApex,
    tokenRef,
  ]);

  return {
    tokenStatus,
    isLinkBroken: isFragmentBroken,
    phase,
    feedback,
    password,
    hasConsented,
    focusRequest,
    isBusy,
    editPassword,
    toggleConsent,
    submit,
    retryRead: read,
  };
}
