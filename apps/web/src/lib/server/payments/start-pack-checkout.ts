import "server-only";

import {
  routePayment,
  type CreditPack,
  type PaymentGateway,
} from "@lemnaria/configurator-domain";
import { generateOrderRef, type OrganizationId } from "@lemnaria/persistence";
import { hasLocale } from "next-intl";
import { NextResponse } from "next/server";

import { routing as localeRouting, type AppLocale } from "@/i18n/routing";
import { reportAccountEvent } from "@/lib/server/account/account-log";
import {
  parseJsonObject,
  textMemberOf,
} from "@/lib/server/account/account-request";
import {
  ACCOUNT_RESPONSE_HEADERS,
  answerOfJudgement,
  invalidRequestResponse,
} from "@/lib/server/account/account-responses";
import {
  isLocaleRefused,
  presentationOfOrganization,
} from "@/lib/server/organization/organization-presentation-of-request";
import type { PaymentsOn } from "@/lib/server/payments/payment-gateway-instance";
import { getPaymentIntentStore } from "@/lib/server/payments/payment-intent-store-instance";
import {
  reportCheckoutNotOpened,
  type CheckoutNotOpenedReason,
} from "@/lib/server/payments/payment-log";
import { judgeAccountSubject } from "@/lib/server/rate-limit/judge-account-request";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";

// A checkout for a credit pack, from its body on (M22 plan D21). The route has passed the payment gate, the body guard
// and the session. The body chooses a pack and a language and nothing else: the account is the session's, the credits
// and money are the configured pack's and the provider is the routing table's.

const CHECKOUT_REVENUE_LINE = "consumer-credits";
/** ISO 3166 leaves `ZZ` to its users, so it names no country and takes the table's `*` row (D22). Never a request's. */
const CHECKOUT_COUNTRY = "ZZ";
const CREATED_STATUS = 201;

export interface PackCheckout {
  /** A consumer organization the payment gate admitted. */
  readonly organization: OrganizationId;
  readonly payments: PaymentsOn;
  readonly accountId: string;
  readonly bodyText: string;
  readonly headers: HeaderReader;
}

interface ChosenPack {
  readonly pack: CreditPack;
  readonly locale: AppLocale;
}

interface OrderedPack extends ChosenPack {
  readonly gateway: PaymentGateway;
  readonly orderRef: string;
}

/** Holds no reference, payment id or amount. */
class CheckoutNotOpenedError extends Error {
  readonly reason: CheckoutNotOpenedReason;

  constructor(reason: CheckoutNotOpenedReason) {
    super(`A checkout was not opened: ${reason}`);
    this.name = "CheckoutNotOpenedError";
    this.reason = reason;
  }
}

/** Throws when a checkout that may start cannot be opened, which the route answers as unavailable. */
export async function startPackCheckout(
  checkout: PackCheckout,
): Promise<NextResponse> {
  const chosen = await chosenPackOf(checkout);
  if (chosen === undefined) return invalidRequestResponse();
  const limited = answerOfJudgement(
    await judgeAccountSubject({
      organization: checkout.organization,
      purpose: "payment-checkout",
      headers: checkout.headers,
      accountId: checkout.accountId,
    }),
  );
  if (limited !== undefined) return limited;
  const redirectUrl = await openRoutedCheckout(checkout, chosen);
  return checkoutStarted(checkout.organization, redirectUrl);
}

/**
 * The language is one the platform serves and one the organization offers, both judged before the limiter (D21). This
 * is not registration's rule: it judges the offer after its limiter and answers `503` while the settings cannot be
 * read, and here unreadable settings enforce nothing.
 */
async function chosenPackOf({
  organization,
  payments,
  bodyText,
}: PackCheckout): Promise<ChosenPack | undefined> {
  const body = parseJsonObject(bodyText);
  if (body === undefined) return undefined;
  const packId = textMemberOf(body, "packId");
  const pack = payments.packs.find(({ id }) => id === packId);
  const locale = textMemberOf(body, "locale");
  if (pack === undefined || !hasLocale(localeRouting.locales, locale)) {
    return undefined;
  }
  const reading = await presentationOfOrganization(organization);
  return isLocaleRefused(reading, locale) ? undefined : { pack, locale };
}

/** A refusal's code is written down here, since the route drops what was thrown. */
async function openRoutedCheckout(
  checkout: PackCheckout,
  chosen: ChosenPack,
): Promise<string> {
  try {
    return await openCheckout(checkout, {
      ...chosen,
      gateway: routedGateway(checkout.payments),
      orderRef: generateOrderRef(),
    });
  } catch (failure) {
    if (failure instanceof CheckoutNotOpenedError) {
      const { organization: organizationId } = checkout;
      reportCheckoutNotOpened({ organizationId, reason: failure.reason });
    }
    throw failure;
  }
}

function routedGateway({ routing }: PaymentsOn): PaymentGateway {
  const route = routePayment(
    { line: CHECKOUT_REVENUE_LINE, country: CHECKOUT_COUNTRY },
    routing,
  );
  if (!route.ok) throw new CheckoutNotOpenedError(route.code);
  return route.adapter;
}

// The intent is stored before the provider is called, and the provider's address leaves only once its payment id is
// on the intent: a buyer who was never handed the address cannot have paid.
async function openCheckout(
  { organization, accountId }: PackCheckout,
  { pack, locale, gateway, orderRef }: OrderedPack,
): Promise<string> {
  const store = getPaymentIntentStore(organization);
  const { id: packId, credits, money } = pack;
  const { provider } = gateway;
  const intent = { accountId, orderRef, provider, packId, credits, money };
  const created = await store.createPendingIntent(intent);
  // `existing` is this same intent: the store re-sends a write whose reply was lost, and the reference is new.
  if (created.kind === "order-ref-conflict") {
    throw new CheckoutNotOpenedError(created.kind);
  }
  const returnUrl = `/${locale}/account/credits?order=${orderRef}`;
  const { providerPaymentId, redirectUrl } = await gateway.startCheckout({
    orderRef,
    money,
    returnUrl,
  });
  const attached = await store.attachProviderPaymentId({
    orderRef,
    providerPaymentId,
  });
  if (attached.kind !== "attached") {
    throw new CheckoutNotOpenedError(attached.kind);
  }
  return redirectUrl;
}

function checkoutStarted(
  organization: OrganizationId,
  redirectUrl: string,
): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event: "payment-checkout",
    outcome: "succeeded",
  });
  return NextResponse.json(
    { redirectUrl },
    { status: CREATED_STATUS, headers: ACCOUNT_RESPONSE_HEADERS },
  );
}
