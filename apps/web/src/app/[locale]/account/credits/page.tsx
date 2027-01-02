import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { ForbiddenScreen } from "@/account/forbidden-screen";
import {
  OrderStandingScreen,
  PaymentsUnavailableScreen,
} from "@/account/payments/order-standing-screen";
import { resolveAccountCreditsCopy } from "@/i18n/content";
import { routing } from "@/i18n/routing";
import { admitPaymentPage } from "@/lib/server/payments/payment-surface";
import { readOrderStandingOfPage } from "@/lib/server/payments/read-order-of-page";

interface CreditsPageProps {
  readonly params: Promise<{ locale: string }>;
  readonly searchParams: Promise<{ order?: string | string[] }>;
}

export async function generateMetadata({
  params,
}: Pick<CreditsPageProps, "params">): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  // An address that is off gives no title either.
  await admitPaymentPage();
  const translate = await getTranslations({ locale });
  return { title: resolveAccountCreditsCopy(translate).metaTitle };
}

/**
 * Where a checkout returns to (M22 plan D27). The payment gate comes first, so an address that is off is a `404` and
 * never a redirect to the login page. The page shows how the stored order stands: it settles, fetches and retries
 * nothing.
 */
export default async function CreditsPage({
  params,
  searchParams,
}: CreditsPageProps) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const admission = await admitPaymentPage();
  if (admission.kind === "unavailable") {
    return <PaymentsUnavailableScreen locale={locale} />;
  }
  const { order } = await searchParams;
  const read = await readOrderStandingOfPage({ admission, locale, order });
  switch (read.kind) {
    case "own":
      return <OrderStandingScreen locale={locale} standing={read.drawn} />;
    case "forbidden":
      return <ForbiddenScreen locale={locale} />;
    case "unavailable":
      return <PaymentsUnavailableScreen locale={locale} />;
  }
}
