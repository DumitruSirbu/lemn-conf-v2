import "server-only";

import type {
  OrganizationId,
  StoredPaymentIntent,
} from "@lemnaria/persistence";

import { getPaymentIntentStore } from "@/lib/server/payments/payment-intent-store-instance";

// The one ownership rule of an order, for the pages and the completion route (M22 plan D27). Every reason an order is
// not the caller's gives the same nothing, so that no answer can tell another account's order from an unknown one.

export interface OrderAsked {
  /** A consumer organization the payment gate admitted. */
  readonly organization: OrganizationId;
  /** The session's. */
  readonly accountId: string;
  /** The request's own value, unjudged: a repeated query parameter arrives as a list and a missing one as nothing. */
  readonly order: unknown;
}

export type ProviderPaymentIntent = StoredPaymentIntent & {
  readonly providerPaymentId: string;
};

export async function readOwnPaymentIntent({
  organization,
  accountId,
  order,
}: OrderAsked): Promise<StoredPaymentIntent | undefined> {
  if (typeof order !== "string") return undefined;
  const intent = await getPaymentIntentStore(organization).findIntent(order);
  return intent?.accountId === accountId ? intent : undefined;
}

/** The caller's own intent that `provider` holds a payment for, which is all its stand-in page may act on. */
export async function readOwnProviderPaymentIntent(
  asked: OrderAsked,
  provider: string,
): Promise<ProviderPaymentIntent | undefined> {
  const intent = await readOwnPaymentIntent(asked);
  if (intent?.provider !== provider) return undefined;
  const { providerPaymentId } = intent;
  return providerPaymentId === undefined
    ? undefined
    : { ...intent, providerPaymentId };
}
