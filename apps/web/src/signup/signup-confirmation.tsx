"use client";

import { useLocale } from "next-intl";
import { createRef, useRef, useState } from "react";

import accountStyles from "@/account/account.module.css";
import { useMoveFocusOnAnswer } from "@/account/account-focus";
import {
  AccountForm,
  OutcomeHero,
  SubmitButton,
  waitOfFeedback,
} from "@/account/account-form-parts";
import { useFocusOnMount } from "@/account/account-outcome-screens";
import {
  AccountActions,
  AccountHeading,
  AccountPane,
  PrimaryLink,
} from "@/account/account-shell";
import { useAccountKitCopy, useSignUpCopy } from "@/i18n/use-content";

import { isRetryOffered, type Ending } from "./signup-confirmation-feedback";
import {
  ChosenPasswordField,
  ConfirmationNotice,
  ConsentField,
  LinkSummaryList,
} from "./signup-confirmation-parts";
import { SignUpFrame } from "./signup-frame";
import {
  useSignUpConfirmation,
  type SignUpConfirmation as Confirmation,
} from "./use-sign-up-confirmation";

// The confirmation page (M23 W5 plan, section 5 row verify, D8 and D9). The mail's link brings a token in the address
// fragment; the page takes it out of the address at once, asks the server what the link says, shows the company, the
// address and the host to be made, and asks for the password and the terms. A confirmation that went through sends the
// person to the login page at once, with no screen of its own, and nothing says the password was saved. It says one
// thing when the link is no longer good, and another when nobody can say whether the organization was made. It draws no
// challenge and loads nothing from any other origin. Its words are the sign-up copy's and the account forms'.

export interface SignUpConfirmationProps {
  /** The version of the terms in force when the page was rendered (it shows none): sent back and compared by the server. */
  readonly termsVersion: string;
  /** The apex a login address must be under for the page to follow it. */
  readonly tenantApex: string;
}

export function SignUpConfirmation(props: SignUpConfirmationProps) {
  const confirmation = useSignUpConfirmation(props);
  const [targets] = useState(createFocusTargets);
  useMoveFocusOnAnswer(confirmation.focusRequest, targets);
  return (
    <SignUpFrame>
      <Screen confirmation={confirmation} targets={targets} />
    </SignUpFrame>
  );
}

function createFocusTargets() {
  return {
    password: createRef<HTMLInputElement>(),
    consent: createRef<HTMLInputElement>(),
    notice: createRef<HTMLDivElement>(),
  };
}

type FocusTargets = ReturnType<typeof createFocusTargets>;

interface ScreenProps {
  readonly confirmation: Confirmation;
  readonly targets: FocusTargets;
}

/** The server renders and the client hydrates the reading screen, since the server cannot see the fragment; the screen
 *  for a link that is gone can only come after the client has looked at the address, so a good link never flashes it. */
function Screen({ confirmation, targets }: ScreenProps) {
  if (confirmation.tokenStatus === "absent") {
    return (
      <EndedScreen
        ending={confirmation.isLinkBroken ? "link-expired" : "link-missing"}
        retryRead={confirmation.retryRead}
      />
    );
  }
  switch (confirmation.phase.kind) {
    case "reading":
      return <ReadingScreen />;
    case "unread":
      return <UnreadScreen confirmation={confirmation} targets={targets} />;
    case "ended":
      return (
        <EndedScreen
          ending={confirmation.phase.ending}
          retryRead={confirmation.retryRead}
        />
      );
    case "ready":
      return (
        <ReadyScreen
          confirmation={confirmation}
          targets={targets}
          summary={confirmation.phase.summary}
        />
      );
  }
}

/** Every state says something: while the link is being read, the page says so, in a live region. */
function ReadingScreen() {
  const copy = useSignUpCopy();
  return (
    <AccountPane>
      <AccountHeading title={copy.confirmation.title} />
      <p className={accountStyles.lead} role="status">
        {copy.confirmation.reading}
      </p>
    </AccountPane>
  );
}

/** The read did not come back (a limit, a service that was not there, no connection): the notice and the way to ask again.
 *  The token is still held, so asking again needs nothing from the person. */
function UnreadScreen({
  confirmation,
  targets,
}: Pick<ScreenProps, "confirmation" | "targets">) {
  const copy = useSignUpCopy();
  const kit = useAccountKitCopy();
  const wait = waitOfFeedback(confirmation.feedback);
  return (
    <AccountForm onSubmit={confirmation.retryRead} isBusy={false}>
      <AccountPane>
        <AccountHeading title={copy.confirmation.title} />
        <ConfirmationNotice
          feedback={confirmation.feedback}
          noticeRef={targets.notice}
        />
      </AccountPane>
      <AccountActions>
        <SubmitButton
          label={kit.retry}
          busyLabel={copy.confirmation.reading}
          isBusy={false}
          isOff={false}
          {...(wait === undefined ? {} : { wait })}
        />
      </AccountActions>
    </AccountForm>
  );
}

function ReadyScreen({
  confirmation,
  targets,
  summary,
}: ScreenProps & {
  readonly summary: Extract<
    Confirmation["phase"],
    { kind: "ready" }
  >["summary"];
}) {
  const copy = useSignUpCopy();
  const kit = useAccountKitCopy();
  const { feedback } = confirmation;
  const wait = waitOfFeedback(feedback);
  useFocusOnMount(targets.password);
  return (
    <AccountForm onSubmit={confirmation.submit} isBusy={confirmation.isBusy}>
      <AccountPane>
        <AccountHeading
          title={copy.confirmation.title}
          lead={copy.confirmation.lead}
        />
        <ConfirmationNotice feedback={feedback} noticeRef={targets.notice} />
        <LinkSummaryList summary={summary} />
        <ChosenPasswordField
          value={confirmation.password}
          feedback={feedback}
          onChange={confirmation.editPassword}
          inputRef={targets.password}
        />
        <ConsentField
          isChecked={confirmation.hasConsented}
          feedback={feedback}
          onToggle={confirmation.toggleConsent}
          inputRef={targets.consent}
        />
      </AccountPane>
      <AccountActions>
        <SubmitButton
          label={
            isRetryOffered(feedback) ? kit.retry : copy.confirmation.submit
          }
          busyLabel={copy.confirmation.submitting}
          isBusy={confirmation.isBusy}
          isOff={false}
          {...(wait === undefined ? {} : { wait })}
        />
      </AccountActions>
    </AccountForm>
  );
}

/** The screens that end the page. A link that is gone, an address that went to someone else and a page that holds no link
 *  offer the way to begin again; the last asks first for the mail's link to be opened again. The one nobody can settle
 *  offers to read the link again, which still holds the token: its answer is the login if the organization was made, and
 *  the form if the link is still live. */
function EndedScreen({
  ending,
  retryRead,
}: {
  readonly ending: Ending;
  readonly retryRead: () => void;
}) {
  const copy = useSignUpCopy();
  const locale = useLocale();
  const kit = useAccountKitCopy();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useFocusOnMount(headingRef);
  const words = wordsOfEnding(copy.confirmation, ending);
  const isUnsettled = ending === "unsettled";
  const isNoFailure = isUnsettled || ending === "link-missing";
  const hero = (
    <AccountPane>
      <OutcomeHero
        tone={isNoFailure ? "neutral" : "error"}
        {...(isNoFailure ? { glyph: "question" as const } : {})}
        title={words.title}
        headingRef={headingRef}
      >
        {words.body}
      </OutcomeHero>
    </AccountPane>
  );
  if (isUnsettled) {
    return (
      <AccountForm onSubmit={retryRead} isBusy={false}>
        {hero}
        <AccountActions>
          <SubmitButton
            label={kit.retry}
            busyLabel={copy.confirmation.reading}
            isBusy={false}
            isOff={false}
          />
        </AccountActions>
      </AccountForm>
    );
  }
  return (
    <>
      {hero}
      <AccountActions>
        <PrimaryLink href={`/${locale}/signup`}>{copy.startAgain}</PrimaryLink>
      </AccountActions>
    </>
  );
}

function wordsOfEnding(
  words: ReturnType<typeof useSignUpCopy>["confirmation"],
  ending: Ending,
): { readonly title: string; readonly body: string } {
  switch (ending) {
    case "link-expired":
      return { title: words.expiredTitle, body: words.expiredBody };
    case "link-missing":
      return { title: words.title, body: words.reopenBody };
    case "address-taken":
      return { title: words.takenTitle, body: words.takenBody };
    case "unsettled":
      return { title: words.unsettledTitle, body: words.unsettledBody };
  }
}
