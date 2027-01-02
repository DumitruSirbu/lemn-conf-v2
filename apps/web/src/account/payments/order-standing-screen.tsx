"use client";

import type { ReactNode } from "react";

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
  PrimaryAction,
  PrimaryLink,
  SecondaryAction,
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

type HeroMark = Pick<OutcomeHeroProps, "tone" | "glyph">;

const NEUTRAL_MARK: HeroMark = { tone: "neutral", glyph: "question" };

interface StandingWords {
  readonly mark: HeroMark;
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
  return (
    <PaymentOutcome locale={locale} {...wordsOf(standing, copy)}>
      {standing.kind === "confirming" ? (
        <ReloadOrLeave locale={locale} />
      ) : (
        <Leave locale={locale} />
      )}
    </PaymentOutcome>
  );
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
      mark={NEUTRAL_MARK}
      title={kit.unavailable.title}
      body={copy.unavailableBody}
    >
      <Leave locale={locale} />
    </PaymentOutcome>
  );
}

function PaymentOutcome({
  locale,
  mark,
  title,
  body,
  children,
}: StandingWords & {
  readonly locale: AppLocale;
  readonly children: ReactNode;
}) {
  return (
    <AccountShell locale={locale}>
      <AccountPane>
        <OutcomeHero {...mark} title={title}>
          {body}
        </OutcomeHero>
      </AccountPane>
      <AccountActions>{children}</AccountActions>
    </AccountShell>
  );
}

function Leave({ locale }: { readonly locale: AppLocale }) {
  const shell = useAccountShellCopy();
  return (
    <PrimaryLink href={startPathOf(locale)}>
      {shell.backToConfigurator}
    </PrimaryLink>
  );
}

// The buyer asks again by hand: the page never asks on its own.
function ReloadOrLeave({ locale }: { readonly locale: AppLocale }) {
  const kit = useAccountKitCopy();
  const shell = useAccountShellCopy();
  return (
    <>
      <PrimaryAction
        onClick={() => {
          window.location.reload();
        }}
      >
        {kit.reloadPage}
      </PrimaryAction>
      <SecondaryAction href={startPathOf(locale)}>
        {shell.backToConfigurator}
      </SecondaryAction>
    </>
  );
}

function wordsOf(
  standing: OrderStanding,
  copy: ReturnType<typeof useAccountCreditsCopy>,
): StandingWords {
  switch (standing.kind) {
    case "confirming":
      return {
        mark: NEUTRAL_MARK,
        title: copy.confirmingTitle,
        body: copy.confirmingBody,
      };
    case "added":
      return {
        mark: { tone: "success" },
        title: copy.addedTitle,
        body: copy.addedBody(standing.credits),
      };
    case "not-completed":
      return {
        mark: { tone: "error" },
        title: copy.notCompletedTitle,
        body: copy.notCompletedBody,
      };
    case "refunded":
      return {
        mark: NEUTRAL_MARK,
        title: copy.refundedTitle,
        body: copy.refundedBody,
      };
  }
}
