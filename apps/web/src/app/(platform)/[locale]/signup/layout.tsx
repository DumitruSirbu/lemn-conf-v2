import type { Viewport } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { routing } from "@/i18n/routing";
import { deployedCatalogueOf } from "@/lib/server/translations/translation-deployed";

import "../../../globals.css";

// The sign-up host's own root layout, beside the shops' (M23 W5 plan, section 3a). It resolves no organization, reads no
// overlay and asks no provider: every value the provider needs is handed to it here, so next-intl never calls the
// request configuration, which would resolve one.

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#faf8f4",
};

/** What the sign-up pages read in the browser: the deploy's sign-up words and the account sentences they reuse, and no
 *  more. The shop's name and every other page's words stay on the server. */
function messagesForBrowserOf(
  catalogue: ReturnType<typeof deployedCatalogueOf>,
) {
  return {
    signUp: catalogue.signUp,
    accountForm: catalogue.accountForm,
    accountFieldErrors: catalogue.accountFieldErrors,
    accountCheckInbox: {
      title: catalogue.accountCheckInbox.title,
      validity: catalogue.accountCheckInbox.validity,
    },
    accountReset: { linkInvalidTitle: catalogue.accountReset.linkInvalidTitle },
    accountNotFound: { title: catalogue.accountNotFound.title },
  };
}

export default async function SignUpLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  return (
    <html lang={locale}>
      <body>
        <NextIntlClientProvider
          locale={locale}
          messages={messagesForBrowserOf(deployedCatalogueOf(locale))}
          timeZone={SIGN_UP_TIME_ZONE}
          formats={null}
          now={new Date()}
        >
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

/** The platform's own clock: no sign-up page shows a time, and a value is given so that none is asked of the request. */
const SIGN_UP_TIME_ZONE = "Europe/Chisinau";
