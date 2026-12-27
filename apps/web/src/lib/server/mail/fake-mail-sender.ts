import "server-only";

import {
  CUSTOMER_AUDIENCE,
  sendableCustomerCopyOf,
  type CustomerMailMessage,
  type CustomerMailSender,
} from "@/lib/server/mail/customer-mail";
import {
  DEPLOYMENT_MAIL_IDENTITY,
  DEPLOYMENT_SHOP_ADDRESSING,
  type DeliverableMailRecipient,
  type MailSenderIdentity,
  type ShopMailAddressing,
} from "@/lib/server/mail/mail-identity";
import {
  MAIL_ACCEPTED,
  MAIL_REFUSED_UNSENT,
  sendableCopyOf,
  type MailMessage,
  type MailOutcome,
  type MailSender,
} from "@/lib/server/mail/mail-sender";

export interface FakeMailSender extends MailSender {
  /** Every message handed to `send`, in order, including those whose scripted outcome was a failure. */
  readonly sent: readonly MailMessage[];
  /** The recipient and identity this fake was built with, which it never uses: it reaches no mailbox. */
  readonly addressing: ShopMailAddressing<DeliverableMailRecipient>;
}

/**
 * Records what it is given and answers from `scriptedOutcomes`, one per send in order, then with an
 * acceptance. A message that may not be sent is refused as the adapter would: it is not recorded and
 * spends no scripted outcome. It reaches no network. `addressing` is what the factory built it for; a test that builds
 * one itself has the deployment's.
 */
export function createFakeMailSender(
  scriptedOutcomes: readonly MailOutcome[] = [],
  addressing: ShopMailAddressing<DeliverableMailRecipient> = DEPLOYMENT_SHOP_ADDRESSING,
): FakeMailSender {
  const sent: MailMessage[] = [];
  return {
    sent,
    addressing,
    send(message) {
      const copy = sendableCopyOf(message);
      if (copy === undefined) return Promise.resolve(MAIL_REFUSED_UNSENT);
      const outcome = scriptedOutcomes[sent.length] ?? MAIL_ACCEPTED;
      sent.push(copy);
      return Promise.resolve(outcome);
    },
  };
}

export interface FakeCustomerMailSender extends CustomerMailSender {
  /** Every message handed to `send` that may be sent, in order, including those whose scripted outcome was a failure. */
  readonly sent: readonly CustomerMailMessage[];
  /** The identity this fake was built with, which it never uses. */
  readonly identity: MailSenderIdentity;
}

/** As `createFakeMailSender`, for a message addressed to a customer: a message that may not be sent is refused
 *  unrecorded, and nothing reaches a network. */
export function createFakeCustomerMailSender(
  scriptedOutcomes: readonly MailOutcome[] = [],
  identity: MailSenderIdentity = DEPLOYMENT_MAIL_IDENTITY,
): FakeCustomerMailSender {
  const sent: CustomerMailMessage[] = [];
  return {
    audience: CUSTOMER_AUDIENCE,
    sent,
    identity,
    send(message) {
      const copy = sendableCustomerCopyOf(message);
      if (copy === undefined) return Promise.resolve(MAIL_REFUSED_UNSENT);
      const outcome = scriptedOutcomes[sent.length] ?? MAIL_ACCEPTED;
      sent.push(copy);
      return Promise.resolve(outcome);
    },
  };
}
