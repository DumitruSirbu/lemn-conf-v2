"use client";

import { useReloadOnPageRestore } from "@/account/use-claim";
import type { AppLocale } from "@/i18n/routing";
import { useStaffTranslationsCopy } from "@/i18n/use-content";

import { StaffShell, type StaffShellContext } from "../staff-shell";
import { StaffUnavailableScreen } from "../staff-unavailable-screen";
import { TranslationsForbiddenBody } from "./translations-forbidden";
import { TranslationsPage } from "./translations-page";

// „Traduceri” inside the staff frame, and the two screens the server gate can draw instead of it: the account without
// `translation.edit` (frame 1·403) and a session store that could not be read. A refusal the browser meets later, on the
// list's own request, is the same 403 body drawn by the page.

export function TranslationsScreen({
  locale,
  context,
  initialSearch,
}: {
  readonly locale: AppLocale;
  readonly context: StaffShellContext;
  readonly initialSearch?: string;
}) {
  useReloadOnPageRestore();
  return (
    <StaffShell locale={locale} page="translations" context={context}>
      <TranslationsPage
        locale={locale}
        navigation={context.navigation}
        {...(initialSearch === undefined ? {} : { initialSearch })}
      />
    </StaffShell>
  );
}

/** A staff account the server judged without the right to edit translations, drawn inside the frame it does have. */
export function TranslationsForbiddenScreen({
  locale,
  context,
}: {
  readonly locale: AppLocale;
  readonly context: StaffShellContext;
}) {
  return (
    <StaffShell locale={locale} page="translations" context={context}>
      <TranslationsForbiddenBody
        locale={locale}
        navigation={context.navigation}
      />
    </StaffShell>
  );
}

/** The page when the server gate could not read the session store, under this area's own title. */
export function TranslationsUnavailableScreen({
  locale,
}: {
  readonly locale: AppLocale;
}) {
  const copy = useStaffTranslationsCopy();
  return <StaffUnavailableScreen locale={locale} title={copy.page.title} />;
}
