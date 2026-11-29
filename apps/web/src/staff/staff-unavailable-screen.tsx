"use client";

import {
  AccountActions,
  AccountHeading,
  AccountPane,
  AccountShell,
  PrimaryAction,
} from "@/account/account-shell";
import type { AppLocale } from "@/i18n/routing";
import { useAccountKitCopy } from "@/i18n/use-content";

import { ListFailureNotice } from "./staff-kitchens-states";

/** The page when the server gate could not read the session store: nothing is known of the person, so no staff frame is
 *  drawn and no request is made, and the way on is the page itself asked for again. Each staff area lends its own title;
 *  the rest is the same screen. */
export function StaffUnavailableScreen({
  locale,
  title,
}: {
  readonly locale: AppLocale;
  readonly title: string;
}) {
  const kit = useAccountKitCopy();
  return (
    <AccountShell locale={locale} isWide>
      <AccountPane>
        <AccountHeading title={title} />
        <ListFailureNotice failure={{ kind: "unavailable" }} />
      </AccountPane>
      <AccountActions>
        <PrimaryAction
          onClick={() => {
            window.location.reload();
          }}
        >
          {kit.retry}
        </PrimaryAction>
      </AccountActions>
    </AccountShell>
  );
}
