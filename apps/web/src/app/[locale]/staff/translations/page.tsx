import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";

import { ForbiddenScreen } from "@/account/forbidden-screen";
import { routing } from "@/i18n/routing";
import { readStaffPage } from "@/lib/server/staff/staff-page";
import {
  TranslationsForbiddenScreen,
  TranslationsScreen,
  TranslationsUnavailableScreen,
} from "@/staff/translations/translations-screen";

interface StaffTranslationsPageProps {
  readonly params: Promise<{ locale: string }>;
  readonly searchParams: Promise<
    Readonly<Record<string, string | string[] | undefined>>
  >;
}

/** The search a link to a row carries (`?search=<key>`): one string, as long as the box takes. Anything else is none. */
const MAX_LINKED_SEARCH_LENGTH = 200;

function linkedSearchOf(
  searchParams: Readonly<Record<string, string | string[] | undefined>>,
): string | undefined {
  const { search } = searchParams;
  return typeof search === "string" && search.length <= MAX_LINKED_SEARCH_LENGTH
    ? search
    : undefined;
}

/** The brand and nothing else: the title is built before the gate runs, so it must not name the translations page to
 *  someone who is then shown the forbidden screen or the notice. */
export async function generateMetadata({
  params,
}: StaffTranslationsPageProps): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const translate = await getTranslations({ locale });
  return { title: translate("brand") };
}

/**
 * „Traduceri", for an administrator (M14 W5, ADR 0188): a shell and one client screen. The server gate decides who sees it
 * (`readStaffPage`): a person who is not signed in leaves for the login page, a staff account without `translation.edit`
 * (an operator) sees the forbidden screen inside the staff frame, any other account sees the account area's forbidden
 * screen, and a session store that could not be read draws a notice. Each of those answers HTTP 200 with the screen, never
 * `403`. The texts are read by the screen from `GET /api/staff/translations`, so the page carries none. Rendered per
 * request: it depends on the session.
 */
export default async function StaffTranslationsPage({
  params,
  searchParams,
}: StaffTranslationsPageProps) {
  await connection();
  const { locale } = await params;
  const initialSearch = linkedSearchOf(await searchParams);
  if (!hasLocale(routing.locales, locale)) notFound();
  const read = await readStaffPage({ locale, page: "translations" });
  switch (read.kind) {
    case "signed-in":
      return (
        <TranslationsScreen
          locale={locale}
          context={read.shell}
          {...(initialSearch === undefined ? {} : { initialSearch })}
        />
      );
    case "staff-forbidden":
      return (
        <TranslationsForbiddenScreen locale={locale} context={read.shell} />
      );
    case "forbidden":
      return <ForbiddenScreen locale={locale} />;
    case "unavailable":
      return <TranslationsUnavailableScreen locale={locale} />;
  }
}
