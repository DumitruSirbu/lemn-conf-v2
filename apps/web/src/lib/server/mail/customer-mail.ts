import "server-only";

import {
  isSendableMailMessage,
  sendableBodyCopyOf,
  type MailOutcome,
} from "@/lib/server/mail/mail-sender";
import { asciiMailboxOf } from "@/lib/server/mail/plain-mailbox";

/**
 * One fixed message addressed to one customer. It is a type of its own, beside the shop's `MailMessage`, which has no
 * recipient: nothing that is built as a shop message can reach a customer, and nothing built here can reach the shop's
 * sender. `recipient` is exactly one plain mailbox; the rest is the shop message's: `key` is the idempotency key, and
 * `html`, when present, is the same message as markup beside `text`.
 */
export interface CustomerMailMessage {
  readonly key: string;
  readonly recipient: string;
  readonly subject: string;
  readonly text: string;
  readonly html?: string;
}

export const CUSTOMER_AUDIENCE = "customer";

/**
 * As the shop's `MailSender`: a send answers with a value and never rejects. `audience` is a brand, so a shop sender
 * cannot be assigned here; `send` is a property in both interfaces, so this sender, whose `send` does not accept a shop
 * message, cannot be assigned to a `MailSender` either.
 */
export interface CustomerMailSender {
  readonly audience: typeof CUSTOMER_AUDIENCE;
  readonly send: (message: CustomerMailMessage) => Promise<MailOutcome>;
}

/** One plain mailbox as recipient, and otherwise the shop message's rules for key, subject, text and html. */
export function isSendableCustomerMail(message: CustomerMailMessage): boolean {
  return (
    asciiMailboxOf(message.recipient) !== undefined &&
    isSendableMailMessage(message)
  );
}

/**
 * The only way a customer sender reads a message: its five members once, into a copy that cannot change, which the
 * predicate then judges, so what was judged is what is sent. A message that cannot be read, or may not be sent,
 * answers nothing.
 */
export function sendableCustomerCopyOf(
  message: CustomerMailMessage,
): CustomerMailMessage | undefined {
  const recipient = readRecipient(message);
  const shared = sendableBodyCopyOf(message);
  if (recipient === undefined || shared === undefined) return undefined;
  const copy: CustomerMailMessage = Object.freeze({ recipient, ...shared });
  return isSendableCustomerMail(copy) ? copy : undefined;
}

function readRecipient(message: CustomerMailMessage): string | undefined {
  try {
    const { recipient } = message;
    return typeof recipient === "string" ? recipient : undefined;
  } catch {
    return undefined;
  }
}
