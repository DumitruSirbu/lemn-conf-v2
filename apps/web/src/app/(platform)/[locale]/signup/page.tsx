import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { resolveSignUpCopy } from "@/i18n/content";
import { readChallengePageProps } from "@/lib/server/account/challenge-page-props";
import { readSignUpSurface } from "@/lib/server/signup/signup-services";
import {
  isSignUpHost,
  SIGN_UP_SERVED_LOCALE,
} from "@/lib/server/signup/signup-surface";
import { SignUpForm } from "@/signup/signup-form";

interface SignUpPageProps {
  readonly params: Promise<{ locale: string }>;
}

export async function generateMetadata({
  params,
}: SignUpPageProps): Promise<Metadata> {
  const { locale } = await params;
  const { servedLocale } = await requireSignUpSurface(locale);
  const translate = await getTranslations({ locale: servedLocale });
  return { title: resolveSignUpCopy(translate).title };
}

/**
 * The sign-up form: a shell and one client screen, dynamic and a plain document load. It asks no organization, no
 * directory and no overlay. The proxy is not its only check (plan D4): with the surface off, on another host, or in a
 * language the platform does not serve yet, it is the framework's `404`, which the group's own not-found draws.
 */
export default async function SignUpPage({ params }: SignUpPageProps) {
  const { locale } = await params;
  const { tenantApex } = await requireSignUpSurface(locale);
  const { siteKey, nonce } = await readChallengePageProps();
  return <SignUpForm siteKey={siteKey} nonce={nonce} tenantApex={tenantApex} />;
}

/**
 * The surface's four conditions, the language and the request's own host, asked before any word is read: a request that
 * fails one never reaches next-intl, whose request configuration would resolve an organization. Dynamic, so a prerender
 * never holds the page or its nonce.
 */
async function requireSignUpSurface(locale: string): Promise<{
  readonly servedLocale: typeof SIGN_UP_SERVED_LOCALE;
  readonly tenantApex: string;
}> {
  await connection();
  const surface = readSignUpSurface();
  if (
    surface.kind !== "on" ||
    locale !== SIGN_UP_SERVED_LOCALE ||
    !isSignUpHost({ environment: process.env, headers: await headers() })
  ) {
    notFound();
  }
  return {
    servedLocale: SIGN_UP_SERVED_LOCALE,
    tenantApex: surface.hosts.tenantApex,
  };
}
