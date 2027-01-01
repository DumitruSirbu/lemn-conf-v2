import "server-only";

import type { IntentStatus } from "@lemnaria/configurator-domain";
import { notFound, unstable_rethrow } from "next/navigation";

import type { OrderStanding } from "@/account/payments/order-standing-screen";
import type { AppLocale } from "@/i18n/routing";
import { reportAccountEvent } from "@/lib/server/account/account-log";
import { readSignedInPage } from "@/lib/server/account/signed-in-page";
import type { AdmittedPayments } from "@/lib/server/payments/payment-surface";
import { configuredProviderOf } from "@/lib/server/payments/handle-provider-event";
import {
  readOwnPaymentIntent,
  readOwnProviderPaymentIntent,
} from "@/lib/server/payments/read-own-payment-intent";

// What a payment page is given of the order its address names (M22 plan D27). It reads and never writes. Only what the
// screen draws leaves here: no intent, so no amount or currency can reach a page's data (D28).

export interface OrderOfPageAsked {
  /** What the payment gate admitted, so that no page can read an order before the gate. */
  readonly admission: AdmittedPayments;
  readonly locale: AppLocale;
  /** The address's own value, which only the ownership rule judges. */
  readonly order: unknown;
}

export type OrderOfPageRead<Drawn> =
  | { readonly kind: "own"; readonly drawn: Drawn }
  | { readonly kind: "forbidden" }
  | { readonly kind: "unavailable" };

export function readOrderStandingOfPage(
  asked: OrderOfPageAsked,
): Promise<OrderOfPageRead<OrderStanding>> {
  const { admission, order } = asked;
  return readAsSignedIn(asked.locale, async (accountId) => {
    const intent = await readOwnPaymentIntent({
      organization: admission.organization,
      accountId,
      order,
    });
    return intent && standingOf(intent.status, intent.credits);
  });
}

/** The order reference the mock's page acts on: the stored intent's, never the address's own text. */
export function readTestPaymentOfPage(
  asked: OrderOfPageAsked,
): Promise<OrderOfPageRead<string>> {
  const { admission, order } = asked;
  return readAsSignedIn(asked.locale, async (accountId) => {
    const intent = await readOwnProviderPaymentIntent(
      { organization: admission.organization, accountId, order },
      configuredProviderOf(admission.payments).name,
    );
    return intent?.orderRef;
  });
}

/**
 * The session, then the order. A person who is not signed in is redirected; an order that is not the caller's is the
 * framework's `404`, whatever the reason; a store that cannot be read is `unavailable`.
 */
async function readAsSignedIn<Drawn>(
  locale: AppLocale,
  readOwn: (accountId: string) => Promise<Drawn | undefined>,
): Promise<OrderOfPageRead<Drawn>> {
  // Who may start a checkout may see how it ended.
  const gate = await readSignedInPage({
    locale,
    capability: "design.edit.own",
  });
  if (gate.kind !== "signed-in") return gate;
  let drawn: Drawn | undefined;
  try {
    drawn = await readOwn(gate.session.accountId);
  } catch (failure) {
    unstable_rethrow(failure);
    reportAccountEvent({
      organizationId: gate.organization,
      event: "payment-order-read",
      outcome: "unavailable",
    });
    return { kind: "unavailable" };
  }
  if (drawn === undefined) notFound();
  return { kind: "own", drawn };
}

function standingOf(status: IntentStatus, credits: number): OrderStanding {
  switch (status) {
    case "pending":
    case "unknown":
      return { kind: "confirming" };
    case "succeeded":
      return { kind: "added", credits };
    case "declined":
      return { kind: "not-completed" };
    case "refunded":
      return { kind: "refunded" };
  }
}
