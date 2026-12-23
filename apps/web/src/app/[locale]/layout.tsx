import type { Metadata, Viewport } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { routing, type AppLocale } from "@/i18n/routing";
import {
  isLocaleRefused,
  presentationOfRequest,
} from "@/lib/server/organization/organization-presentation-of-request";
import { OrganizationPresentationProvider } from "@/organization/organization-presentation";

import "../globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#faf8f4",
};

export function generateStaticParams(): { locale: AppLocale }[] {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  assertSupportedLocale(locale);

  const translate = await getTranslations({ locale });
  const brand = translate("brand");
  return {
    title: translate("meta.title", { brand }),
    description: translate("meta.description"),
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  assertSupportedLocale(locale);
  const reading = await presentationOfRequest();
  // The backstop, never a second redirect (D6): the proxy answers `307` for a language the organization dropped, so a
  // visitor reaches this only when the proxy failed open, and two processes holding different readings must never send
  // one back and forth. It guards this layout's own answer and not the page's own reads, which Next renders in parallel.
  if (isLocaleRefused(reading, locale)) notFound();

  return (
    <html lang={locale}>
      <body>
        <NextIntlClientProvider>
          <OrganizationPresentationProvider value={reading.presentation}>
            {children}
          </OrganizationPresentationProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

function assertSupportedLocale(locale: string): asserts locale is AppLocale {
  if (!hasLocale(routing.locales, locale)) notFound();
}
