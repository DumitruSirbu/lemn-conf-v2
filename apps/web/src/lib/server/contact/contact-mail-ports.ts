import "server-only";

import type { OrganizationId } from "@lemnaria/persistence";

import { routing } from "@/i18n/routing";
import { reportContactNoticeRecipientMissing } from "@/lib/server/contact/contact-log";
import type { SubmitContactPorts } from "@/lib/server/contact/submit-contact";
import {
  createMailSender,
  type MailSenderCreation,
} from "@/lib/server/mail/create-mail-sender";
import type { MailEnvironment } from "@/lib/server/mail/mail-configuration";
import type { ShopMailAddressing } from "@/lib/server/mail/mail-identity";
import type { UsableMailDisplayName } from "@/mail/usable-mail-display-name";
import type { MailIdentityOutcome } from "@/lib/server/organization/organization-mail-identity";
import {
  PUBLIC_ORIGIN_VARIABLE,
  type PublicOriginOutcome,
} from "@/lib/server/public-origin";

/** What the identity of the request's organization decides in the contact's ports: the sender, the link's origin, and
 *  the name the notice's words call the shop by. */
export interface ContactMailPorts {
  readonly ports: Pick<
    SubmitContactPorts,
    "createSender" | "readPublicOrigin" | "mintsKitchenLink" | "noticeLocale"
  >;
  /** The notice's `{brand}`; absent when no notice of the organization can be sent, so its words are never branded. */
  readonly displayName: UsableMailDisplayName | undefined;
}

/**
 * Nothing the identity could not answer: no origin of this organization, so a notice built on it carries no link.
 * `variable` names the deployment's variable only because the type has no other shape for "unavailable"; nothing reads
 * it.
 */
const NO_ORIGIN: PublicOriginOutcome = Object.freeze({
  status: "unavailable",
  variable: PUBLIC_ORIGIN_VARIABLE,
});

/**
 * The language the proof before the store is made in when the identity gives none: the platform's own default. No
 * notice is ever sent in it. An identity that could not be read refuses the request before anything is stored (the
 * sender is unavailable), and a refused name is given the refusing sender, which drops the message: the proof only has
 * to show that the notice can be built, and the platform's default language is one every organization's words exist in.
 */
const PROOF_LOCALE = routing.defaultLocale;

/** The sender's creation for an identity that could not be read: today's `sender-unusable`, no variable to name. */
const SENDER_UNAVAILABLE: MailSenderCreation = Object.freeze({
  kind: "unavailable",
  variables: Object.freeze([]),
});

/**
 * The contact's mail ports of one request, from the identity read for it. Each of the three outcomes is one of the
 * answers the orchestration already knows:
 * - unreadable is transient: the sender is unavailable, so the request is refused before it is stored and may be
 *   retried;
 * - a refused name is permanent: the outcome's own addressing has no recipient, so the factory builds the guarded
 *   refusing sender, the request is stored, and the notice is the one that was not sent (the identity wrote its line);
 * - resolved builds the sender for the organization's own recipient and identity, and the origin is the organization's.
 *   An address that is missing is permanent too, and this path writes its own line for it, once, when it builds the
 *   sender.
 * The deployment's recipient is never named here: it reaches a sender only inside the addressing of an organization
 * whose own row says it uses the deployment's.
 */
export function contactMailPortsOf(
  organization: OrganizationId,
  outcome: MailIdentityOutcome,
  environment: MailEnvironment,
): ContactMailPorts {
  switch (outcome.kind) {
    case "unreadable":
      return unreadableMailPorts();
    case "refused":
      return refusedMailPorts(outcome.addressing, environment);
    case "resolved":
      return resolvedMailPorts(organization, outcome.identity, environment);
  }
}

function unreadableMailPorts(): ContactMailPorts {
  return {
    ports: {
      createSender: () => SENDER_UNAVAILABLE,
      readPublicOrigin: () => NO_ORIGIN,
      mintsKitchenLink: false,
      noticeLocale: PROOF_LOCALE,
    },
    displayName: undefined,
  };
}

function refusedMailPorts(
  addressing: Extract<MailIdentityOutcome, { kind: "refused" }>["addressing"],
  environment: MailEnvironment,
): ContactMailPorts {
  return {
    ports: {
      createSender: () => senderFor(addressing, environment),
      readPublicOrigin: () => NO_ORIGIN,
      mintsKitchenLink: false,
      noticeLocale: PROOF_LOCALE,
    },
    displayName: undefined,
  };
}

function resolvedMailPorts(
  organization: OrganizationId,
  identity: Extract<MailIdentityOutcome, { kind: "resolved" }>["identity"],
  environment: MailEnvironment,
): ContactMailPorts {
  const { origin, addressing, displayName, locales } = identity;
  const publicOrigin: PublicOriginOutcome =
    origin.status === "origin"
      ? { status: "configured", origin: origin.origin }
      : NO_ORIGIN;
  return {
    ports: {
      createSender: () => {
        if (addressing.recipient.kind === "none") {
          reportContactNoticeRecipientMissing({ organizationId: organization });
        }
        return senderFor(addressing, environment);
      },
      readPublicOrigin: () => publicOrigin,
      mintsKitchenLink: addressing.recipient.kind !== "none",
      noticeLocale: locales.defaultLocale,
    },
    displayName,
  };
}

/** The one call of the factory in this module: the sender of the addressing the identity resolved, and no other. */
function senderFor(
  addressing: ShopMailAddressing,
  environment: MailEnvironment,
): MailSenderCreation {
  return createMailSender(environment, addressing);
}
