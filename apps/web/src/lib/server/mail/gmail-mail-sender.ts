import "server-only";

import { createTransport } from "nodemailer";

import {
  asciiMailboxOf,
  CUSTOMER_AUDIENCE,
  sendableCustomerCopyOf,
  type CustomerMailMessage,
  type CustomerMailSender,
} from "@/lib/server/mail/customer-mail";
import type { MailConfiguration } from "@/lib/server/mail/mail-configuration";
import {
  DEPLOYMENT_MAIL_IDENTITY,
  DEPLOYMENT_MAIL_RECIPIENT,
  isUsableMailDisplayName,
  type MailRecipient,
  type MailSenderIdentity,
} from "@/lib/server/mail/mail-identity";
import {
  sendableCopyOf,
  type MailMessage,
  type MailSender,
} from "@/lib/server/mail/mail-sender";
import { asciiDomainOfPlainMailbox } from "@/lib/server/mail/plain-mailbox";
import {
  HARDENED_TRANSPORT_OPTIONS,
  messageOptionsOf,
  sendOnce,
  UnusableRecipientError,
  type MailTransport,
  type SmtpMessageOptions,
  type SmtpSender,
} from "@/lib/server/mail/smtp-transport";

export { MAIL_REQUEST_TIMEOUT_MS } from "@/lib/server/mail/smtp-transport";
export { UnusableRecipientError };
export type { MailTransport };

export const GMAIL_SMTP_HOST = "smtp.gmail.com";
export const GMAIL_SMTP_IMPLICIT_TLS_PORT = 465;

export interface GmailTransportOptions {
  readonly host: string;
  readonly port: number;
  readonly secure: true;
  readonly auth: { readonly user: string; readonly pass: string };
  readonly pool: false;
  readonly logger: false;
  readonly debug: false;
  readonly disableFileAccess: true;
  readonly disableUrlAccess: true;
  readonly dnsTimeout: number;
  readonly connectionTimeout: number;
  readonly greetingTimeout: number;
  readonly socketTimeout: number;
}

export type GmailMessageOptions = SmtpMessageOptions;

export type MakeMailTransport = (
  options: GmailTransportOptions,
) => MailTransport;

export const DEFAULT_MAKE_TRANSPORT: MakeMailTransport = createTransport;

/** The shop adapter's recipient and identity. A recipient with no mailbox (`none`) has no adapter, so it is not here. */
export interface ShopMailAddressing {
  readonly recipient: Exclude<MailRecipient, { readonly kind: "none" }>;
  readonly identity: MailSenderIdentity;
}

export const DEPLOYMENT_SHOP_ADDRESSING: ShopMailAddressing = Object.freeze({
  recipient: DEPLOYMENT_MAIL_RECIPIENT,
  identity: DEPLOYMENT_MAIL_IDENTITY,
});

/** A configured address that cannot be written as one plain mailbox. Names the setting, never its value. */
export class UnusableMailAddressError extends Error {
  readonly setting: keyof MailConfiguration;

  constructor(setting: keyof MailConfiguration) {
    super(`The mail setting "${setting}" is not one plain mailbox address`);
    this.name = "UnusableMailAddressError";
    this.setting = setting;
  }
}

/** An organization's display name or Reply-To that cannot ride in a header. Names the part, never its value. */
export class UnusableMailIdentityError extends Error {
  readonly part: "displayName" | "replyTo";

  constructor(part: "displayName" | "replyTo") {
    super(`The mail identity's ${part} cannot be written as a header`);
    this.name = "UnusableMailIdentityError";
    this.part = part;
  }
}

/** Pure. Implicit TLS, no pool, no logging, no file or URL reads, and every wait shorter than the bound. */
export function buildGmailTransportOptions(
  configuration: MailConfiguration,
): GmailTransportOptions {
  return {
    host: GMAIL_SMTP_HOST,
    port: GMAIL_SMTP_IMPLICIT_TLS_PORT,
    secure: true,
    auth: {
      user: configuration.senderAddress,
      pass: configuration.appPassword,
    },
    ...HARDENED_TRANSPORT_OPTIONS,
  };
}

/**
 * Pure, and built from named members, never by spreading the message, so nothing it carries beyond its four fields
 * can become a recipient or a header; `html` is added only when the copy has one. The one recipient is the
 * addressing's: the configured inbox for the deployment's, the organization's own address otherwise. The `Message-ID`
 * is a digest of the key, so the client's request id reaches no header and a retry carries the same id.
 * @throws UnusableMailAddressError when a configured address is not one plain mailbox;
 *   UnusableRecipientError when an organization's address is not;
 *   UnusableMailIdentityError when the identity's name or Reply-To cannot be written.
 */
export function buildGmailMessage(
  copy: MailMessage,
  configuration: MailConfiguration,
  addressing: ShopMailAddressing = DEPLOYMENT_SHOP_ADDRESSING,
): GmailMessageOptions {
  const { senderAddress } = configuration;
  const senderDomain = plainDomainOf(senderAddress, "senderAddress");
  const to = shopRecipientOf(addressing.recipient, configuration);
  return messageOptionsOf({
    copy,
    ...senderOptionsOf(addressing.identity, senderAddress),
    senderDomain,
    to,
  });
}

/**
 * As `buildGmailMessage`, except that the one recipient is the message's own, written as the transport takes it. The
 * configured inbox is not consulted, so a customer's mail can never be addressed to the shop by this path.
 * @throws UnusableMailAddressError when the sender address is not one plain mailbox;
 *   UnusableRecipientError when the recipient is not;
 *   UnusableMailIdentityError when the identity's name or Reply-To cannot be written.
 */
export function buildGmailCustomerMessage(
  copy: CustomerMailMessage,
  configuration: MailConfiguration,
  identity: MailSenderIdentity = DEPLOYMENT_MAIL_IDENTITY,
): GmailMessageOptions {
  const { senderAddress } = configuration;
  const senderDomain = plainDomainOf(senderAddress, "senderAddress");
  const to = asciiMailboxOf(copy.recipient);
  if (to === undefined) throw new UnusableRecipientError();
  return messageOptionsOf({
    copy,
    ...senderOptionsOf(identity, senderAddress),
    senderDomain,
    to,
  });
}

/**
 * One attempt, never a rejection. The transport is made inside `send` and closed whatever came of it. For a
 * non-pooled SMTP transport `close()` ends no send in flight: after the bound, the library's own timeouts end the
 * session, so a message may still be accepted after `timed-out` was answered.
 */
export function createGmailMailSender(
  configuration: MailConfiguration,
  makeTransport: MakeMailTransport = DEFAULT_MAKE_TRANSPORT,
  addressing: ShopMailAddressing = DEPLOYMENT_SHOP_ADDRESSING,
): MailSender {
  return {
    send: (message) =>
      sendOnce(tryBuildMessage(message, configuration, addressing), () =>
        makeTransport(buildGmailTransportOptions(configuration)),
      ),
  };
}

/**
 * The shop's transport rules for a message addressed to a customer: one attempt, the seven kinds, no copy, blind copy,
 * header of its own or attachment, and a Reply-To only when the identity has one. The recipient is the message's own
 * and nothing else.
 */
export function createGmailCustomerMailSender(
  configuration: MailConfiguration,
  makeTransport: MakeMailTransport = DEFAULT_MAKE_TRANSPORT,
  identity: MailSenderIdentity = DEPLOYMENT_MAIL_IDENTITY,
): CustomerMailSender {
  return {
    audience: CUSTOMER_AUDIENCE,
    send: (message) =>
      sendOnce(tryBuildCustomerMessage(message, configuration, identity), () =>
        makeTransport(buildGmailTransportOptions(configuration)),
      ),
  };
}

function tryBuildMessage(
  message: MailMessage,
  configuration: MailConfiguration,
  addressing: ShopMailAddressing,
): GmailMessageOptions | undefined {
  try {
    const copy = sendableCopyOf(message);
    return copy === undefined
      ? undefined
      : buildGmailMessage(copy, configuration, addressing);
  } catch {
    return undefined;
  }
}

function tryBuildCustomerMessage(
  message: CustomerMailMessage,
  configuration: MailConfiguration,
  identity: MailSenderIdentity,
): GmailMessageOptions | undefined {
  try {
    const copy = sendableCustomerCopyOf(message);
    return copy === undefined
      ? undefined
      : buildGmailCustomerMessage(copy, configuration, identity);
  } catch {
    return undefined;
  }
}

/** The deployment's inbox is written as configured; an organization's address as a customer's is, in ASCII form. */
function shopRecipientOf(
  recipient: ShopMailAddressing["recipient"],
  configuration: MailConfiguration,
): string {
  if (recipient.kind === "deployment") {
    requirePlainMailbox(
      configuration.notificationAddress,
      "notificationAddress",
    );
    return configuration.notificationAddress;
  }
  const to = asciiMailboxOf(recipient.address);
  if (to === undefined) throw new UnusableRecipientError();
  return to;
}

/**
 * The sender as the library takes it, and the Reply-To when there is one. The name goes in as an object, never
 * composed into an address string, so the library quotes or encodes it as one header value.
 */
function senderOptionsOf(
  identity: MailSenderIdentity,
  senderAddress: string,
): { readonly from: SmtpSender; readonly replyTo?: string } {
  if (identity.kind === "deployment") return { from: senderAddress };
  if (!isUsableMailDisplayName(identity.displayName)) {
    throw new UnusableMailIdentityError("displayName");
  }
  const from = { name: identity.displayName, address: senderAddress };
  if (identity.replyTo === undefined) return { from };
  const replyTo = asciiMailboxOf(identity.replyTo);
  if (replyTo === undefined) throw new UnusableMailIdentityError("replyTo");
  return { from, replyTo };
}

function requirePlainMailbox(
  address: string,
  setting: keyof MailConfiguration,
): void {
  if (asciiDomainOfPlainMailbox(address) === undefined) {
    throw new UnusableMailAddressError(setting);
  }
}

/** The ASCII domain of one plain mailbox, lower-case, which is also what a `msg-id` may hold. */
function plainDomainOf(
  address: string,
  setting: keyof MailConfiguration,
): string {
  const domain = asciiDomainOfPlainMailbox(address);
  if (domain === undefined) throw new UnusableMailAddressError(setting);
  return domain;
}
