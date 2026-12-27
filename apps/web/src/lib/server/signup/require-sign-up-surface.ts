import "server-only";

import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { readSignUpSurface } from "@/lib/server/signup/signup-services";
import {
  isSignUpHost,
  SIGN_UP_SERVED_LOCALE,
} from "@/lib/server/signup/signup-surface";

/**
 * The surface's four conditions, the language and the request's own host, asked by every sign-up page before any word is
 * read: a request that fails one never reaches next-intl, whose request configuration would resolve an organization.
 * Dynamic, so a prerender never holds the page or its nonce. Anything else is the framework's `404`, which the group's
 * own not-found draws.
 */
export async function requireSignUpSurface(locale: string): Promise<{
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
