import "server-only";

import { createTranslator, type IntlError } from "next-intl";

import {
  accountMailLocaleOf,
  htmlOf,
  textOf,
  withTokenFragment,
  type AccountMailContent,
  type MailParts,
} from "@/lib/server/mail/account-mail-messages";
import type {
  DeliverableMailRecipient,
  MailSenderIdentity,
  ShopMailAddressing,
} from "@/lib/server/mail/mail-identity";
import { asciiMailboxOf } from "@/lib/server/mail/plain-mailbox";
import { PLATFORM_NAME } from "@/signup/platform-name";

/**
 * What the verification mail is made from. Nothing the visitor typed is in the mail except the address it is sent to,
 * and `signUpHost` is the caller's reading of `PLATFORM_SIGNUP_HOST`, never the request's.
 */
export interface SignUpVerificationMailInput {
  readonly recipient: string;
  readonly locale: string;
  readonly token: string;
  readonly signUpHost: string;
  /** How long the link lasts, in hours: the sign-up lifetime, which the caller passes and this module does not copy. */
  readonly lifetimeHours: number;
  /** The catalogue of the mail's language: the deployed one, for the four `signUp.mail` sentences and the two footer
   *  sentences. Its own `brand` is never read: the mail speaks as the platform (`PLATFORM_NAME`). */
  readonly messages: Readonly<Record<string, unknown>>;
}

export interface SignUpVerificationMail {
  readonly message: AccountMailContent;
  /** The mail goes out as the platform's own identity (`PLATFORM_NAME` on the deployment's one mailbox), to the one
   *  address: it has no organization yet. */
  readonly addressing: ShopMailAddressing<DeliverableMailRecipient>;
}

export type SignUpVerificationMailField =
  | "recipient"
  | "signUpHost"
  | "lifetimeHours";

/** An input the mail cannot be made from. Names the field and holds no value: it could be a token's neighbour. */
export class SignUpVerificationMailError extends Error {
  constructor(readonly field: SignUpVerificationMailField) {
    super(`The sign-up verification mail cannot be made from this ${field}`);
    this.name = "SignUpVerificationMailError";
  }
}

const KEYS = {
  subject: "signUp.mail.subject",
  intro: "signUp.mail.intro",
  action: "signUp.mail.action",
  note: "signUp.mail.note",
} as const;

/** Every key of the sign-up words the builder reads; the two `accountMail` footers are the account mail's own. */
export const SIGN_UP_VERIFICATION_MAIL_KEYS = [
  KEYS.subject,
  KEYS.intro,
  KEYS.action,
  KEYS.note,
] as const;

/**
 * Who the sign-up mail says it is from: the platform's name on the deployment's one mailbox, with no Reply-To (nobody
 * answers it). It is the identity type's named form, since the type has no other that carries a name; the platform is
 * no organization, and the deployment's bare identity would show the mailbox alone.
 */
const SIGN_UP_MAIL_IDENTITY: MailSenderIdentity = Object.freeze({
  kind: "organization",
  displayName: PLATFORM_NAME,
});

const LONGEST_HOST_LENGTH = 253;
const PUBLIC_HOST =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Pure: no I/O, no environment, no request. The link is `https://<signUpHost>/<locale>/signup/verify#t=<token>`: the
 * token is after `#`, so it reaches no server log and no `Referer`, and it is the only place it appears.
 * @throws SignUpVerificationMailError for a recipient that is not one plain mailbox, a sign-up host that is not a
 *   public name, or a lifetime that is not a whole number of hours of at least one.
 * @throws AccountMailLinkError for a token that is not URL-safe and of the generator's length.
 */
export function buildSignUpVerificationMail(
  input: SignUpVerificationMailInput,
): SignUpVerificationMail {
  const address = asciiMailboxOf(input.recipient);
  if (address === undefined) throw new SignUpVerificationMailError("recipient");
  if (!isPublicHost(input.signUpHost)) {
    throw new SignUpVerificationMailError("signUpHost");
  }
  if (!Number.isInteger(input.lifetimeHours) || input.lifetimeHours < 1) {
    throw new SignUpVerificationMailError("lifetimeHours");
  }
  const locale = accountMailLocaleOf(input.locale);
  const url = withTokenFragment(
    `https://${input.signUpHost}/${locale}/signup/verify`,
    input.token,
  );
  const translate = translatorOf(locale, input.messages);
  const brand = PLATFORM_NAME;
  const parts: MailParts = {
    subject: translate(KEYS.subject, { brand }),
    intro: translate(KEYS.intro, { brand }),
    note: translate(KEYS.note, { hours: input.lifetimeHours }),
    action: { label: translate(KEYS.action), url },
  };
  const footer = {
    noReply: translate("accountMail.noReply", { brand }),
    linkFallback: translate("accountMail.linkFallback"),
  };
  return {
    message: {
      subject: parts.subject,
      text: textOf(parts, footer),
      html: htmlOf(parts, footer, locale),
    },
    addressing: {
      recipient: { kind: "address", address },
      identity: SIGN_UP_MAIL_IDENTITY,
    },
  };
}

/** A plain lower-case public name: two labels at least, no loopback, and a last label that cannot read as an address. */
function isPublicHost(host: unknown): host is string {
  return (
    typeof host === "string" &&
    host.length <= LONGEST_HOST_LENGTH &&
    PUBLIC_HOST.test(host) &&
    host !== "localhost" &&
    !host.endsWith(".localhost")
  );
}

type Translate = (
  key: string,
  values?: Readonly<Record<string, string | number>>,
) => string;

/** The catalogue's keys are typed for the pages that read them; this module asks by key as a string, so a key that is
 *  missing is thrown as the translator's own failure and no mail is made of it. */
function translatorOf(
  locale: string,
  messages: Readonly<Record<string, unknown>>,
): Translate {
  return createTranslator({
    locale,
    messages,
    onError: throwTheFailedLeaf,
  } as unknown as Parameters<
    typeof createTranslator
  >[0]) as unknown as Translate;
}

function throwTheFailedLeaf(failure: IntlError): never {
  throw failure;
}
