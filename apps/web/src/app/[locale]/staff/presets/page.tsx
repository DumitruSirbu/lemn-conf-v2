import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";

import { ForbiddenScreen } from "@/account/forbidden-screen";
import { routing } from "@/i18n/routing";
import { readStaffPage } from "@/lib/server/staff/staff-page";
import { StaffForbiddenScreen } from "@/staff/staff-shell";
import {
  StaffPresetsScreen,
  StaffPresetsUnavailableScreen,
} from "@/staff/staff-presets-screen";

interface StaffPresetsPageProps {
  readonly params: Promise<{ locale: string }>;
}

/** The brand and nothing else: the title is built before the gate runs, so it must not name the presets page to someone
 *  who is then shown the forbidden screen or the notice. */
export async function generateMetadata({
  params,
}: StaffPresetsPageProps): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const translate = await getTranslations({ locale });
  return { title: translate("brand") };
}

/**
 * The presets, for an administrator: a shell and one client screen. The server gate decides who sees it
 * (`readStaffPage`): a person who is not signed in leaves for the login page, a staff account without `preset.manage` (an
 * operator) sees the forbidden screen inside the staff frame, any other account sees the account area's forbidden screen,
 * and a session store that could not be read draws a notice. Each of those answers HTTP 200 with the screen, never `403`.
 * The presets are read by the screen from `GET /api/staff/presets`, so the page carries none. Rendered per request: it
 * depends on the session.
 */
export default async function StaffPresetsPage({
  params,
}: StaffPresetsPageProps) {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const read = await readStaffPage({ locale, page: "presets" });
  switch (read.kind) {
    case "signed-in":
      return <StaffPresetsScreen locale={locale} context={read.shell} />;
    case "staff-forbidden":
      return (
        <StaffForbiddenScreen
          locale={locale}
          page="presets"
          context={read.shell}
        />
      );
    case "forbidden":
      return <ForbiddenScreen locale={locale} />;
    case "unavailable":
      return <StaffPresetsUnavailableScreen locale={locale} />;
  }
}
