"use client";

import { useId, useRef } from "react";

import {
  FormHint,
  HelpItem,
  HelpList,
  OutcomeHero,
  renderStrong,
} from "@/account/account-form-parts";
import { useFocusOnMount } from "@/account/account-outcome-screens";
import { AccountPane } from "@/account/account-shell";
import { useSignUpCopy } from "@/i18n/use-content";

/** What the person is told once the form was received: the same words for every address, the validity and where to look.
 *  It offers no link, since no approved sentence names a place to go. */
export function InboxState({ address }: { readonly address: string }) {
  const copy = useSignUpCopy();
  const validityId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useFocusOnMount(headingRef);
  return (
    <AccountPane>
      <OutcomeHero
        tone="neutral"
        glyph="mail"
        title={copy.inbox.title}
        headingRef={headingRef}
      >
        {copy.inbox.body(address, renderStrong)}
      </OutcomeHero>
      <FormHint id={validityId}>{copy.inbox.validity}</FormHint>
      <HelpList title={copy.inbox.helpTitle}>
        <HelpItem>{copy.inbox.spam}</HelpItem>
      </HelpList>
    </AccountPane>
  );
}
