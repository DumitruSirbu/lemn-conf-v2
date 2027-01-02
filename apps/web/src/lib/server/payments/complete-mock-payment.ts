import "server-only";

import type { CheckoutResult } from "@lemnaria/configurator-domain";
import type { OrganizationId } from "@lemnaria/persistence";
import type { NextResponse } from "next/server";

import {
  reportAccountEvent,
  type AccountOutcome,
} from "@/lib/server/account/account-log";
import {
  parseJsonObject,
  textMemberOf,
} from "@/lib/server/account/account-request";
import {
  configuredProviderOf,
  handleProviderEvent,
  type CallbackStatus,
} from "@/lib/server/payments/handle-provider-event";
import type { PaymentsOn } from "@/lib/server/payments/payment-gateway-instance";
import { emptyPaymentAnswer } from "@/lib/server/payments/payment-surface";
import {
  readOwnProviderPaymentIntent,
  type ProviderPaymentIntent,
} from "@/lib/server/payments/read-own-payment-intent";

// What the mock's page does when its buyer completes or declines (M22 plan D24, D27). The request names an order and a
// result and nothing else: the payment, reference and money that are signed are the stored intent's. The signed event
// is handled in this process, as the callback route would handle it, and no request is made to this host.

export const COMPLETION_EVENT = "payment-completion";

const OK_STATUS = 200;
const NOT_FOUND_STATUS = 404;
const UNAVAILABLE_STATUS = 503;

export interface CompletionAsked {
  /** The request's own value, which only the ownership rule judges. */
  readonly order: unknown;
  readonly result: CheckoutResult;
}

export interface MockCompletion {
  /** A consumer organization the payment gate admitted. */
  readonly organization: OrganizationId;
  readonly payments: PaymentsOn;
  readonly accountId: string;
  readonly asked: CompletionAsked;
}

type CompletionStatus = CallbackStatus | typeof NOT_FOUND_STATUS;

/** Nothing for a body whose result is not one a hosted page can end in: the signer signs whatever it is told. */
export function completionAskedBy(
  bodyText: string,
): CompletionAsked | undefined {
  const body = parseJsonObject(bodyText);
  if (body === undefined) return undefined;
  const result = textMemberOf(body, "result");
  if (!isCheckoutResult(result)) return undefined;
  return { order: body.order, result };
}

/** An intent that is no longer pending is answered as done, and nothing is signed or sent for it. */
export async function completeMockPayment({
  organization,
  payments,
  accountId,
  asked: { order, result },
}: MockCompletion): Promise<NextResponse> {
  const provider = configuredProviderOf(payments);
  const intent = await readOwnProviderPaymentIntent(
    { organization, accountId, order },
    provider.name,
  );
  if (intent === undefined) return answered(organization, NOT_FOUND_STATUS);
  if (intent.status !== "pending") return answered(organization, OK_STATUS);
  const raw = signedCompletionOf(payments, { intent, result });
  const status = await handleProviderEvent({ organization, provider, raw });
  return answered(organization, status);
}

function isCheckoutResult(value: unknown): value is CheckoutResult {
  return value === "succeeded" || value === "declined";
}

function signedCompletionOf(
  { mock }: PaymentsOn,
  {
    intent: { providerPaymentId, orderRef, money },
    result,
  }: { intent: ProviderPaymentIntent; result: CheckoutResult },
) {
  return mock.signCompletion({ providerPaymentId, orderRef, money }, result);
}

// The line is the account log's: the event and how it ended, with no order, payment or account to carry.
function answered(
  organization: OrganizationId,
  status: CompletionStatus,
): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event: COMPLETION_EVENT,
    outcome: outcomeOf(status),
  });
  return emptyPaymentAnswer(status);
}

// `succeeded` says the request was answered 200, not that credits were granted: the ledger is the evidence of a grant.
function outcomeOf(status: CompletionStatus): AccountOutcome {
  if (status === OK_STATUS) return "succeeded";
  return status === UNAVAILABLE_STATUS ? "unavailable" : "refused";
}
