"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  AVAILABILITY_PAUSE_MS,
  isSettled,
  refusedLocally,
  rememberAnswer,
  type NameAnswer,
  type SettledStatus,
} from "./signup-availability-state";
import {
  availabilityOfAnswer,
  AVAILABILITY_PATH,
  postJson,
} from "./signup-wire";

export interface Availability {
  /** What is known of the name now in the field; nothing for a name not asked about. */
  readonly shown: NameAnswer | undefined;
  readonly noteTyped: (name: string) => void;
  readonly noteLeft: () => void;
  readonly noteTaken: (name: string) => void;
  /** The form is being sent: the pause stops, and a question still on its way is no longer listened to. */
  readonly noteSubmitStarted: () => void;
}

/**
 * Asks whether the address is free after a pause in typing, or at once on leaving the field, and only for a name the
 * form's own rules accept: a name they refuse is answered here and costs no request. A name is asked about once for the
 * life of the page (a failure to ask is not kept, and the list is bounded). An answer is shown only while the field
 * still holds its name, and the first answer a name has stands: what the server taught the form with a `409` is never
 * replaced by a question asked before. Once a submit starts, the pause is cancelled and questions on their way are
 * ignored, so nothing is asked or told while the form is being sent.
 */
export function useAvailability(): Availability {
  const [shown, setShown] = useState<NameAnswer | undefined>();
  const currentName = useRef("");
  const answers = useRef(new Map<string, SettledStatus>());
  const inFlight = useRef(new Map<string, number>());
  const submitCount = useRef(0);
  const pause = useRef<number | undefined>(undefined);
  const isMounted = useRef(true);

  const ask = useCallback(async (name: string) => {
    const refused = refusedLocally(name);
    if (refused !== undefined) {
      setShown({ name, status: refused });
      return;
    }
    const known = answers.current.get(name);
    if (known !== undefined) {
      setShown({ name, status: known });
      return;
    }
    setShown({ name, status: "checking" });
    const askedBefore = submitCount.current;
    if (inFlight.current.get(name) === askedBefore) return;
    inFlight.current.set(name, askedBefore);
    const status = availabilityOfAnswer(
      await postJson(AVAILABILITY_PATH, { subdomain: name }),
    );
    if (inFlight.current.get(name) === askedBefore)
      inFlight.current.delete(name);
    if (!isMounted.current || submitCount.current !== askedBefore) return;
    const settled = answers.current.get(name) ?? status;
    if (isSettled(settled)) rememberAnswer(answers.current, name, settled);
    if (currentName.current === name) setShown({ name, status: settled });
  }, []);

  const stopWaiting = useCallback(() => {
    window.clearTimeout(pause.current);
    pause.current = undefined;
  }, []);

  const noteTyped = useCallback(
    (name: string) => {
      stopWaiting();
      currentName.current = name;
      setShown(undefined);
      if (name === "") return;
      pause.current = window.setTimeout(() => {
        void ask(name);
      }, AVAILABILITY_PAUSE_MS);
    },
    [ask, stopWaiting],
  );

  const noteLeft = useCallback(() => {
    stopWaiting();
    if (currentName.current !== "") void ask(currentName.current);
  }, [ask, stopWaiting]);

  const noteTaken = useCallback((name: string) => {
    rememberAnswer(answers.current, name, "taken");
    if (currentName.current === name) setShown({ name, status: "taken" });
  }, []);

  const noteSubmitStarted = useCallback(() => {
    stopWaiting();
    submitCount.current += 1;
    setShown((current) =>
      current?.status === "checking" ? undefined : current,
    );
  }, [stopWaiting]);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      window.clearTimeout(pause.current);
    };
  }, []);

  return { shown, noteTyped, noteLeft, noteTaken, noteSubmitStarted };
}
