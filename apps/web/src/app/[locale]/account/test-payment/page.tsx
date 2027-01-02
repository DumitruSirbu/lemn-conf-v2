import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { ForbiddenScreen } from "@/account/forbidden-screen";
import { PaymentsUnavailableScreen } from "@/account/payments/order-standing-screen";
import { TestPaymentScreen } from "@/account/payments/test-payment-screen";
import { resolveAccountTestPaymentCopy } from "@/i18n/content";
import { routing } from "@/i18n/routing";
import { admitPaymentPage } from "@/lib/server/payments/payment-surface";
import { readTestPaymentOfPage } from "@/lib/server/payments/read-order-of-page";

interface TestPaymentPageProps {
  readonly params: Promise<{ locale: string }>;
  readonly searchParams: Promise<{ order?: string | string[] }>;
}

export async function generateMetadata({
  params,
}: Pick<TestPaymentPageProps, "params">): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  // An address that is off gives no title either.
  await admitPaymentPage();
  const translate = await getTranslations({ locale });
  return { title: resolveAccountTestPaymentCopy(translate).metaTitle };
}

/**
 * The mock provider's own page for one order (M22 plan D27), gated as the return page is. Loading it changes nothing:
 * only its two buttons send anything.
 */
export default async function TestPaymentPage({
  params,
  searchParams,
}: TestPaymentPageProps) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const admission = await admitPaymentPage();
  if (admission.kind === "unavailable") {
    return <PaymentsUnavailableScreen locale={locale} />;
  }
  const { order } = await searchParams;
  const read = await readTestPaymentOfPage({ admission, locale, order });
  switch (read.kind) {
    case "own":
      return <TestPaymentScreen locale={locale} orderRef={read.drawn} />;
    case "forbidden":
      return <ForbiddenScreen locale={locale} />;
    case "unavailable":
      return <PaymentsUnavailableScreen locale={locale} />;
  }
}
