import "server-only";

import { after } from "next/server";

import type { OrganizationId } from "@lemnaria/persistence";

import type { LocaleOffer } from "@/i18n/locale-offer";
import type { AppLocale } from "@/i18n/routing";
import { reportAccountEvent } from "@/lib/server/account/account-log";
import { createCustomerMailSender } from "@/lib/server/mail/create-customer-mail-sender";
import type { CustomerMailSender } from "@/lib/server/mail/customer-mail";
import type { UsableMailDisplayName } from "@/lib/server/mail/mail-identity";
import {
  accountMailKey,
  buildAccountMail,
  type AccountMailRequest,
} from "@/lib/server/mail/account-mail-messages";
import type { LineOrganization } from "@/lib/server/organization/log-organization";
import { writeFirstOrganizationLine } from "@/lib/server/organization/organization-first-line";
import {
  readMailIdentity,
  type MissingOriginReason,
} from "@/lib/server/organization/organization-mail-identity";
import type { PublicOrigin } from "@/lib/server/public-origin";
import { sha256Hex } from "@/lib/server/sha256-hex";
import { loadMailMessages } from "@/lib/server/translations/effective-messages";

// Account mail leaves after the response (ADR 0172 decision 5), so whether a mail was sent is not visible in the
// response time. Whose mail it is, which origin its links use and the name it is written under come from
// `readMailIdentity` alone, from the organization's own rows: nothing a request carried reaches the sender, the origin
// or the name.

/**
 * What is needed to write and send an account mail, made before any row is changed. It holds the organization whose
 * words the mail is written in, taken from the request's own resolution **before** `after()`: the job that runs after
 * the response never resolves an organization by host (ADR 0197 decision 6).
 */
export interface AccountMailReadiness {
  readonly sender: CustomerMailSender;
  readonly origin: PublicOrigin;
  readonly organization: OrganizationId;
  /** The languages the organization serves: an account's mail is written in its own when it is among them. */
  readonly locales: LocaleOffer;
  /** The name the sender is written with, which is also the `{brand}` of every subject. */
  readonly displayName: UsableMailDisplayName;
}

export type AccountMailPreparation =
  | { readonly kind: "ready"; readonly readiness: AccountMailReadiness }
  | { readonly kind: "unavailable" };

/** One message to one person. A token travels as its value, which this module hashes for the idempotency key. */
export type AccountMailOrder =
  | {
      readonly kind:
        | "confirm-email"
        | "reset-password"
        | "email-change"
        | "email-changed";
      readonly recipient: string;
      readonly locale: string;
      readonly token: string;
    }
  | {
      readonly kind: "email-change-requested";
      readonly recipient: string;
      readonly locale: string;
      /** The address that was typed, which the mail names. */
      readonly requestedAddress: string;
    }
  | {
      readonly kind:
        | "already-registered"
        | "password-changed"
        | "email-change-reverted"
        | "email-change-address-in-use";
      readonly recipient: string;
      readonly locale: string;
    };

/**
 * Whether a mail can be written and sent for the organization, from its mail identity (its entry and its settings, read
 * together) and the environment. It is asked before any lookup of an account and is the same answer whatever address
 * the request names. A mail that cannot be written is unavailable, and the flow answers so before any row changes,
 * since a link that cannot be written is not worth a row: the identity is unreadable or refused, the organization has
 * no origin, or no sender can be made. The event is written down by kind and outcome only; a missing origin also says
 * which kind of absence it is: no host, a host that cannot be an origin, or a deployment origin that is unset.
 */
export async function prepareAccountMail(
  organization: OrganizationId,
): Promise<AccountMailPreparation> {
  const outcome = await readMailIdentity(organization);
  if (outcome.kind !== "resolved") return unavailableMail(organization);
  const { identity } = outcome;
  if (identity.origin.status === "none") {
    announceMissingOrigin(organization, identity.origin.reason);
    return unavailableMail(organization);
  }
  const creation = createCustomerMailSender(
    process.env,
    identity.addressing.identity,
  );
  if (creation.kind === "unavailable") return unavailableMail(organization);
  return {
    kind: "ready",
    readiness: {
      sender: creation.sender,
      origin: identity.origin.origin,
      organization,
      locales: identity.locales,
      displayName: identity.displayName,
    },
  };
}

function unavailableMail(organization: OrganizationId): AccountMailPreparation {
  reportAccountEvent({
    organizationId: organization,
    event: "mail",
    outcome: "unavailable",
  });
  return { kind: "unavailable" };
}

const MISSING_ORIGIN_EVENT = "account-mail-origin-missing";

/** The organization's id and why it has no origin, and nothing of its host, its name or an address. */
interface MissingOriginLine extends LineOrganization {
  readonly event: typeof MISSING_ORIGIN_EVENT;
  readonly reason: MissingOriginReason;
}

/** A reason is written once per organization for the life of the process, as the identity's own lines are. */
const announcedMissingOrigins = new Set<string>();

/**
 * Whether an organization has no origin matters to account mail and to the digest, each of which writes its own line
 * for it; a shop's contact notice can go without a link, so that path writes none.
 */
function announceMissingOrigin(
  organization: OrganizationId,
  reason: MissingOriginReason,
): void {
  const line: MissingOriginLine = {
    event: MISSING_ORIGIN_EVENT,
    organizationId: organization,
    reason,
  };
  writeFirstOrganizationLine(announcedMissingOrigins, reason, line);
}

/**
 * Queues the mail to run after the response. Neither the job nor the queueing throws, so nothing here can change that
 * response: `after` itself throws when it cannot schedule, and by then the row it follows is already written.
 */
export function queueAccountMail(
  readiness: AccountMailReadiness,
  order: AccountMailOrder,
): void {
  try {
    after(() => sendAccountMail(readiness, order));
  } catch {
    reportAccountEvent({
      organizationId: readiness.organization,
      event: "mail",
      outcome: "unavailable",
    });
  }
}

async function sendAccountMail(
  { sender, origin, organization, locales, displayName }: AccountMailReadiness,
  order: AccountMailOrder,
): Promise<void> {
  try {
    // One language for the words and for the mail: the loader and `buildAccountMail` are handed the same one.
    const locale = languageOfAccountMail(locales, order.locale);
    const request = requestOf(order, locale, origin);
    // The words are loaded here, where I/O belongs: a store that cannot answer gives the files' words (never a failed
    // mail), and `buildAccountMail` stays pure. `brand` names the organization, as the sender's name does.
    const messages = await loadMailMessages(organization, locale, displayName);
    const content = buildAccountMail(request, messages);
    const key = accountMailKey(order.kind, tokenHashOf(order));
    const outcome = await sender.send({
      key,
      recipient: order.recipient,
      ...content,
    });
    reportAccountEvent({
      organizationId: organization,
      event: "mail",
      outcome: outcome.ok ? "succeeded" : "unavailable",
    });
  } catch {
    // Every failure of the builders (a malformed origin or token, a missing copy key, a malformed hash) lands here with
    // its message dropped: those messages are ours, but a job that throws would reach the framework's log.
    reportAccountEvent({
      organizationId: organization,
      event: "mail",
      outcome: "unavailable",
    });
  }
}

/** The account's language when the organization serves it, the organization's default otherwise. */
function languageOfAccountMail(
  offer: LocaleOffer,
  accountLocale: string,
): AppLocale {
  return (
    offer.locales.find((served) => served === accountLocale) ??
    offer.defaultLocale
  );
}

function requestOf(
  order: AccountMailOrder,
  locale: AppLocale,
  origin: PublicOrigin,
): AccountMailRequest {
  const { kind } = order;
  switch (kind) {
    case "confirm-email":
    case "reset-password":
    case "email-change":
    case "email-changed":
      return { kind, locale, link: { origin, token: order.token } };
    case "already-registered":
    case "email-change-address-in-use":
      return { kind, locale, link: { origin } };
    case "email-change-requested":
      return {
        kind,
        locale,
        link: { origin },
        requestedAddress: order.requestedAddress,
      };
    case "password-changed":
    case "email-change-reverted":
      return { kind, locale };
  }
}

function tokenHashOf(order: AccountMailOrder): string | undefined {
  return "token" in order ? sha256Hex(order.token) : undefined;
}
