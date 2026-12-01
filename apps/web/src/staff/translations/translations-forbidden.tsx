"use client";

import { OutcomeHero } from "@/account/account-form-parts";
import { startPathOf } from "@/account/account-shell";
import type { AppLocale } from "@/i18n/routing";
import {
  useAccountShellCopy,
  useStaffShellCopy,
  useStaffTranslationsCopy,
} from "@/i18n/use-content";

import styles from "../staff.module.css";
import { staffPathOf, type StaffAreaPage } from "../staff-paths";
import { useStaffPageLabels } from "../staff-navigation-groups";

// **Frame „1 · 403”**: a staff account that does not hold `translation.edit` (an operator) opens the address. It is told
// in this page's own words that the page is for administrators, inside the staff frame with the navigation its role has,
// and given the way back: the first page it can open, or the configurator when it has none. The page still answers `200`.

export function TranslationsForbiddenBody({
  locale,
  navigation = [],
}: {
  readonly locale: AppLocale;
  /** The pages the account's navigation holds; the way back is the first of them. */
  readonly navigation?: readonly StaffAreaPage[];
}) {
  const words = useStaffTranslationsCopy().page;
  const shell = useStaffShellCopy();
  const labels = useStaffPageLabels();
  const accountShell = useAccountShellCopy();
  const first = navigation[0];
  const way =
    first === undefined
      ? { href: startPathOf(locale), label: accountShell.backToConfigurator }
      : {
          href: staffPathOf(locale, first),
          label: shell.backTo(labels[first]),
        };
  return (
    <div
      className={styles.forbidden}
      data-testid="staff-translations-forbidden"
    >
      <OutcomeHero tone="error" title={words.forbiddenTitle}>
        {words.forbiddenBody}
      </OutcomeHero>
      <a className={styles.primaryLink} href={way.href}>
        {way.label}
      </a>
    </div>
  );
}
