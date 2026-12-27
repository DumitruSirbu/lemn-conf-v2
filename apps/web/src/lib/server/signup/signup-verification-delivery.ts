import "server-only";

import { randomBytes } from "node:crypto";

import { after } from "next/server";

import { SIGN_UP_LIFETIME_HOURS } from "@lemnaria/persistence";

import { createMailSender } from "@/lib/server/mail/create-mail-sender";
import type { MailMessage, MailSender } from "@/lib/server/mail/mail-sender";
import {
  buildSignUpVerificationMail,
  type SignUpVerificationMail,
} from "@/lib/server/mail/signup-verification-mail";
import {
  writeSignUpLine,
  type VerificationMailFailure,
} from "@/lib/server/signup/signup-log";
import { deployedCatalogueOf } from "@/lib/server/translations/translation-deployed";

// The sign-up's verification mail, from its preparation to its send: made before anything is held, queued for after
// the response, and sent without a way to change that response.

/**
 * The language of the sign-up mail's words and of its link, whatever the sign-up's default language. Russian words
 * exist as a draft only and Romanian words under `ru` would say the wrong hours, so until the owner approves Russian
 * (plan D15) every sign-up gets the Romanian mail. The row still keeps the visitor's own default language.
 */
const SIGN_UP_MAIL_LANGUAGE = "ro";

const MAIL_KEY_PREFIX = "signup-verification/";
const MAIL_KEY_RANDOM_BYTES = 16;

/** What the mail is made from: the address it goes to, the token its link carries and the host the link is on. */
export interface VerificationMailOrder {
  readonly recipient: string;
  readonly token: string;
  /** The configured sign-up host, never one a request carried. */
  readonly signUpHost: string;
}

export interface PreparedMail {
  readonly kind: "ready";
  readonly sender: MailSender;
  readonly message: MailMessage;
}

export type MailPreparation = PreparedMail | { readonly kind: "unavailable" };

/**
 * Builds the mail and makes its sender before anything is held, so a deployment that cannot send holds no name: a link
 * nobody receives would cost the visitor their name for a day. A fault here is ours and is the same for every address,
 * so it is `unavailable`, with one line saying which.
 */
export function prepareVerificationMail(
  order: VerificationMailOrder,
): MailPreparation {
  const mail = builtVerificationMail(order);
  if (mail === undefined) return unavailableMail("not-built");
  const creation = createMailSender(process.env, mail.addressing);
  if (creation.kind === "unavailable") return unavailableMail("no-sender");
  return {
    kind: "ready",
    sender: creation.sender,
    message: { key: newMailKey(), ...mail.message },
  };
}

function builtVerificationMail(
  order: VerificationMailOrder,
): SignUpVerificationMail | undefined {
  try {
    return buildSignUpVerificationMail({
      recipient: order.recipient,
      token: order.token,
      signUpHost: order.signUpHost,
      locale: SIGN_UP_MAIL_LANGUAGE,
      lifetimeHours: SIGN_UP_LIFETIME_HOURS,
      messages: deployedCatalogueOf(SIGN_UP_MAIL_LANGUAGE),
    });
  } catch {
    return undefined;
  }
}

function unavailableMail(reason: VerificationMailFailure): {
  readonly kind: "unavailable";
} {
  writeSignUpLine({ event: "verification-mail-not-sent", reason });
  return { kind: "unavailable" };
}

/** Random, and derived from nothing: the idempotency key becomes a header, and no part of a token or its hash may. */
function newMailKey(): string {
  return `${MAIL_KEY_PREFIX}${randomBytes(MAIL_KEY_RANDOM_BYTES).toString("hex")}`;
}

/**
 * Queues the send for after the response, so how long it takes or whether it works is not seen in the answer. Neither
 * the queueing nor the job throws: the row is held already, and the visitor is told to look in the inbox.
 */
export function queueVerificationMail({ sender, message }: PreparedMail): void {
  try {
    after(() => sendVerificationMail(sender, message));
  } catch {
    writeSignUpLine({
      event: "verification-mail-not-sent",
      reason: "not-queued",
    });
  }
}

async function sendVerificationMail(
  sender: MailSender,
  message: MailMessage,
): Promise<void> {
  try {
    const outcome = await sender.send(message);
    if (!outcome.ok) reportSendFailed();
  } catch {
    reportSendFailed();
  }
}

function reportSendFailed(): void {
  writeSignUpLine({
    event: "verification-mail-not-sent",
    reason: "send-failed",
  });
}
