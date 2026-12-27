import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { currentPrivacyNoticeVersion } from "@/account/privacy-notice-version";
import { resolveSignUpCopy } from "@/i18n/content";
import { requireSignUpSurface } from "@/lib/server/signup/require-sign-up-surface";
import { SignUpConfirmation } from "@/signup/signup-confirmation";

interface VerifyPageProps {
  readonly params: Promise<{ locale: string }>;
}

export async function generateMetadata({
  params,
}: VerifyPageProps): Promise<Metadata> {
  const { locale } = await params;
  const { servedLocale } = await requireSignUpSurface(locale);
  const translate = await getTranslations({ locale: servedLocale });
  return { title: resolveSignUpCopy(translate).confirmation.metaTitle };
}

/**
 * The confirmation page: a shell and one client screen, as the reset-password page is. It always renders the screen,
 * because the token is in the address fragment, which no server sees; the client reads it, takes it out of the address
 * and asks the read route what the link says. It is a token page and shows no challenge, so it takes no site key and no
 * widget nonce, and `proxy.ts` gives it `no-referrer`. It carries the version of the terms in force when it was
 * rendered (the page itself shows no terms), which the confirmation sends back and the server compares. Like the form, it is the framework's `404` with the surface off, on
 * another host or in a language the platform does not serve yet (plan D4).
 */
export default async function SignUpVerifyPage({ params }: VerifyPageProps) {
  const { locale } = await params;
  const { tenantApex } = await requireSignUpSurface(locale);
  return (
    <SignUpConfirmation
      termsVersion={currentPrivacyNoticeVersion()}
      tenantApex={tenantApex}
    />
  );
}
