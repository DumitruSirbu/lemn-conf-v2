"use client";

import type { AppLocale } from "@/i18n/routing";
import {
  useAccountCreditsCopy,
  useAccountKitCopy,
  useAccountShellCopy,
} from "@/i18n/use-content";

import { OutcomeHero, type OutcomeHeroProps } from "../account-form-parts";
import {
  AccountActions,
  AccountPane,
  AccountShell,
  PrimaryLink,
  startPathOf,
} from "../account-shell";

// The return page of a checkout and what either payment page draws when it cannot be served (M22 plan D27). The shell
// is given no `page`: its language links would drop the order from the address.

/** Where an order stands, as its buyer is told. It holds a count of credits and no money. */
export type OrderStanding =
  | { readonly kind: "confirming" }
  | { readonly kind: "added"; readonly credits: number }
  | { readonly kind: "not-completed" }
  | { readonly kind: "refunded" };

interface StandingWords {
  readonly tone: OutcomeHeroProps["tone"];
  readonly title: string;
  readonly body: string;
}

export function OrderStandingScreen({
  locale,
  standing,
}: {
  readonly locale: AppLocale;
  readonly standing: OrderStanding;
}) {
  const copy = useAccountCreditsCopy();
  return <PaymentOutcome locale={locale} {...wordsOf(standing, copy)} />;
}

// Nothing was sent and the buyer may already have paid, so it says that a read failed and offers no second attempt.
export function PaymentsUnavailableScreen({
  locale,
}: {
  readonly locale: AppLocale;
}) {
  const copy = useAccountCreditsCopy();
  const kit = useAccountKitCopy();
  return (
    <PaymentOutcome
      locale={locale}
      tone="neutral"
      title={kit.unavailable.title}
      body={copy.unavailableBody}
    />
  );
}

function PaymentOutcome({
  locale,
  tone,
  title,
  body,
}: StandingWords & { readonly locale: AppLocale }) {
  const shell = useAccountShellCopy();
  return (
    <AccountShell locale={locale}>
      <AccountPane>
        <OutcomeHero tone={tone} title={title}>
          {body}
        </OutcomeHero>
      </AccountPane>
      <AccountActions>
        <PrimaryLink href={startPathOf(locale)}>
          {shell.backToConfigurator}
        </PrimaryLink>
      </AccountActions>
    </AccountShell>
  );
}

function wordsOf(
  standing: OrderStanding,
  copy: ReturnType<typeof useAccountCreditsCopy>,
): StandingWords {
  switch (standing.kind) {
    case "confirming":
      return {
        tone: "neutral",
        title: copy.confirmingTitle,
        body: copy.confirmingBody,
      };
    case "added":
      return {
        tone: "success",
        title: copy.addedTitle,
        body: copy.addedBody(standing.credits),
      };
    case "not-completed":
      return {
        tone: "error",
        title: copy.notCompletedTitle,
        body: copy.notCompletedBody,
      };
    case "refunded":
      return {
        tone: "neutral",
        title: copy.refundedTitle,
        body: copy.refundedBody,
      };
  }
}
