import "server-only";

import type {
  HostDirectoryEntry,
  OrganizationId,
  OrganizationSettings,
} from "@lemnaria/persistence";

import { localeOfferOf, type LocaleOffer } from "@/i18n/locale-offer";
import {
  DEPLOYMENT_SHOP_ADDRESSING,
  isUsableMailDisplayName,
  type MailSenderIdentity,
  type ShopMailAddressing,
} from "@/lib/server/mail/mail-identity";
import { asciiDomainOfPlainMailbox } from "@/lib/server/mail/plain-mailbox";
import type { LineOrganization } from "@/lib/server/organization/log-organization";
import { getOrganizationEntries } from "@/lib/server/organization/organization-directory-instance";
import {
  readOrganizationSettingsForMail,
  type SettingsReading,
} from "@/lib/server/organization/organization-settings-reader";
import {
  NOT_IN_DIRECTORY,
  type NotInDirectory,
} from "@/lib/server/organization/snapshot-organization-directory";
import {
  publicOriginOfCanonicalHost,
  readPublicOrigin,
  type PublicOrigin,
  type PublicOriginEnvironment,
} from "@/lib/server/public-origin";

/**
 * Who an organization's mail is from, to whom it goes and which origin its links use, from the organization's own rows
 * and nothing else (W2b D4, §4.1). A value that is the deployment's (its origin, its inbox, its bare sender) is
 * used only for an organization whose own row says it uses it; any other organization is addressed from its own row, or
 * not at all. Lemnaria is found by those flags, never by its id or its slug.
 */

/**
 * Why a mail cannot be written yet. Transient: asking again may answer, so a path refuses the request and a retry is
 * worth making.
 */
export type MailIdentityUnreadable =
  | "settings-unreadable"
  | "directory-unavailable";

/** Why an origin is missing. `deployment-origin-unset` is a deployment fault; `no-origin` is the organization's state. */
export type MissingOriginReason = "no-origin" | "deployment-origin-unset";

export type MailOrigin =
  | { readonly status: "origin"; readonly origin: PublicOrigin }
  | { readonly status: "none"; readonly reason: MissingOriginReason };

/**
 * What a mail path may use. The path takes what it needs: account mail needs an origin, a notice a recipient, a digest
 * both (§4.1). A recipient of `none` is permanent for the organization: it has no address of its own to mail.
 */
export interface ResolvedMailIdentity {
  readonly origin: MailOrigin;
  readonly addressing: ShopMailAddressing;
  readonly locales: LocaleOffer;
}

export type MailIdentityOutcome =
  | { readonly kind: "unreadable"; readonly reason: MailIdentityUnreadable }
  /** Permanent: the organization's name cannot stand as a sender's, so none of its mail is sent. */
  | { readonly kind: "refused"; readonly reason: "display-name-unusable" }
  | { readonly kind: "resolved"; readonly identity: ResolvedMailIdentity };

export interface MailIdentityInput {
  readonly entry: HostDirectoryEntry | NotInDirectory;
  readonly settings: SettingsReading;
  readonly environment: PublicOriginEnvironment;
}

/**
 * The rule of §4.1, pure and total. `uses_deployment_origin` governs the origin and `uses_deployment_notification_address`
 * governs the recipient and the identity, each on its own; with a flag false, the value is the organization's own or
 * there is none. Settings that were not read, and an organization the snapshot does not hold, give no mail and no
 * fallback to a deployment value.
 */
export function mailIdentityOf(input: MailIdentityInput): MailIdentityOutcome {
  const { entry, settings, environment } = input;
  if ("kind" in entry || entry.organization === "unreadable") {
    return { kind: "unreadable", reason: "directory-unavailable" };
  }
  if (settings.status !== "read") {
    return { kind: "unreadable", reason: "settings-unreadable" };
  }
  const offer = localeOfferOf(settings.settings);
  if ("refusal" in offer) {
    return { kind: "unreadable", reason: "settings-unreadable" };
  }
  const addressing = addressingOf(
    entry.organization.displayName,
    settings.settings,
  );
  if (addressing === undefined) {
    return { kind: "refused", reason: "display-name-unusable" };
  }
  return {
    kind: "resolved",
    identity: {
      origin: originOf(entry, settings.settings, environment),
      addressing,
      locales: offer.offer,
    },
  };
}

function originOf(
  entry: HostDirectoryEntry,
  settings: OrganizationSettings,
  environment: PublicOriginEnvironment,
): MailOrigin {
  if (settings.usesDeploymentOrigin) {
    const deployment = readPublicOrigin(environment);
    return deployment.status === "configured"
      ? { status: "origin", origin: deployment.origin }
      : { status: "none", reason: "deployment-origin-unset" };
  }
  const own =
    entry.canonical.kind === "host"
      ? publicOriginOfCanonicalHost(entry.canonical.host)
      : undefined;
  return own === undefined
    ? { status: "none", reason: "no-origin" }
    : { status: "origin", origin: own };
}

/** `undefined` when the name may not stand as the sender's: only an organization that has its own identity is asked. */
function addressingOf(
  displayName: string,
  settings: OrganizationSettings,
): ShopMailAddressing | undefined {
  if (settings.usesDeploymentNotificationAddress) {
    return DEPLOYMENT_SHOP_ADDRESSING;
  }
  if (!isUsableMailDisplayName(displayName)) return undefined;
  const mailbox = plainMailboxOf(settings.notificationAddress);
  return {
    recipient:
      mailbox === undefined
        ? { kind: "none" }
        : { kind: "address", address: mailbox },
    identity: organizationIdentityOf(displayName, mailbox),
  };
}

function organizationIdentityOf(
  displayName: string,
  replyTo: string | undefined,
): MailSenderIdentity {
  return replyTo === undefined
    ? { kind: "organization", displayName }
    : { kind: "organization", displayName, replyTo };
}

function plainMailboxOf(address: string | null): string | undefined {
  return address !== null && asciiDomainOfPlainMailbox(address) !== undefined
    ? address
    : undefined;
}

/**
 * The identity of one organization on a request path: its entry from the host snapshot, and its settings from the
 * settings reader with the mail's own wait. Both are asked together, each bounded by its own deadline, and neither is
 * ever answered by a stand-in. A line names the organization and the reason when no mail can be written.
 */
export async function readMailIdentity(
  organization: OrganizationId,
): Promise<MailIdentityOutcome> {
  const [entry, settings] = await Promise.all([
    entryOfOrganization(organization),
    readOrganizationSettingsForMail(organization),
  ]);
  const outcome = mailIdentityOf({ entry, settings, environment: process.env });
  if (outcome.kind !== "resolved") {
    writeUnusableLine({
      event: UNUSABLE_EVENT,
      organizationId: organization,
      reason: outcome.reason,
    });
  }
  return outcome;
}

/** An organization the snapshot cannot be asked about is one it does not hold: the same transient answer. */
async function entryOfOrganization(
  organization: OrganizationId,
): Promise<HostDirectoryEntry | NotInDirectory> {
  try {
    return await getOrganizationEntries().entryOfOrganization(organization);
  } catch {
    return NOT_IN_DIRECTORY;
  }
}

const UNUSABLE_EVENT = "organization-mail-identity-unusable";

/** The organization's id and the reason, and nothing of its host, its address or its name. */
interface MailIdentityUnusableLine extends LineOrganization {
  readonly event: typeof UNUSABLE_EVENT;
  readonly reason: MailIdentityUnreadable | "display-name-unusable";
}

function writeUnusableLine(line: MailIdentityUnusableLine): void {
  console.warn("[organization]", line);
}
