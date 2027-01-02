"use client";

import { useRef, useState } from "react";

import type { AppLocale } from "@/i18n/routing";
import { useAccountTestPaymentCopy } from "@/i18n/use-content";

import { RequestFailedScreen } from "../account-outcome-screens";
import {
  AccountActions,
  AccountHeading,
  AccountPane,
  AccountShell,
} from "../account-shell";
import styles from "../account.module.css";

// The mock provider's stand-in for a hosted payment page (M22 plan D27). It shows no amount, and loading it sends
// nothing.

/** What the buyer chose, as the completion route names it. */
type MockResult = "succeeded" | "declined";

type Stage = "choosing" | "sending" | "failed";

const COMPLETION_ENDPOINT = "/api/payments/mock/completion";
const OK_STATUS = 200;

export function TestPaymentScreen({
  locale,
  orderRef,
}: {
  readonly locale: AppLocale;
  readonly orderRef: string;
}) {
  const copy = useAccountTestPaymentCopy();
  const { stage, choose } = useMockCompletion(locale, orderRef);
  if (stage === "failed") {
    return (
      <AccountShell locale={locale}>
        <RequestFailedScreen locale={locale} />
      </AccountShell>
    );
  }
  const isSending = stage === "sending";
  return (
    <AccountShell locale={locale}>
      <AccountPane>
        <AccountHeading title={copy.title} lead={copy.body} />
      </AccountPane>
      <AccountActions>
        <button
          type="button"
          className={styles.submit}
          disabled={isSending}
          onClick={() => void choose("succeeded")}
        >
          {copy.complete}
        </button>
        <button
          type="button"
          className={styles.secondary}
          disabled={isSending}
          onClick={() => void choose("declined")}
        >
          {copy.decline}
        </button>
      </AccountActions>
    </AccountShell>
  );
}

/** One completion at a time, for both buttons. A success leaves for the return page by a full load. */
function useMockCompletion(locale: AppLocale, orderRef: string) {
  const [stage, setStage] = useState<Stage>("choosing");
  const isSent = useRef(false);
  const choose = async (result: MockResult): Promise<void> => {
    if (isSent.current) return;
    isSent.current = true;
    setStage("sending");
    if (await isCompleted(orderRef, result)) {
      window.location.assign(`/${locale}/account/credits?order=${orderRef}`);
      return;
    }
    setStage("failed");
  };
  return { stage, choose };
}

/** Told by the status alone: the route's refusals carry bodies of two shapes, and none is read (M22 plan §13.10). */
async function isCompleted(
  orderRef: string,
  result: MockResult,
): Promise<boolean> {
  try {
    const response = await fetch(COMPLETION_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ order: orderRef, result }),
      referrerPolicy: "same-origin",
    });
    return response.status === OK_STATUS;
  } catch {
    return false;
  }
}
