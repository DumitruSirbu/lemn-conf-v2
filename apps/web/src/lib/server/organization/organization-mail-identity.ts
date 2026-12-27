import "server-only";

import { isHostDirectoryEntry } from "@lemnaria/persistence";
import type {
  HostDirectoryEntry,
  OrganizationId,
  OrganizationSettings,
} from "@lemnaria/persistence";

import { localeOfferOf, type LocaleOffer } from "@/i18n/locale-offer";
import type { VisitorHost } from "@/lib/server/account/account-log";
import {
  DEPLOYMENT_MAIL_IDENTITY,
  DEPLOYMENT_SHOP_ADDRESSING,
  type MailRecipient,
  type MailSenderIdentity,
  type ShopMailAddressing,
} from "@/lib/server/mail/mail-identity";
import {
  isUsableMailDisplayName,
  type UsableMailDisplayName,
} from "@/mail/usable-mail-display-name";
import { asciiMailboxOf } from "@/lib/server/mail/plain-mailbox";
import { writeFirstOrganizationLine } from "@/lib/server/organization/organization-first-line";
import type { LineOrganization } from "@/lib/server/organization/log-organization";
import { getOrganizationEntries } from "@/lib/server/organization/organization-directory-instance";
import {
  readOrganizationSettings,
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
 * not at all. Lemnaria is found by those flags, never by its id or its slug. The name is judged first, for every
 * organization, because it is the sender's name and the `{brand}` of every subject.
 */

/**
 * Why a mail cannot be written yet. Transient: asking again may answer, so a path refuses the request and a retry is
 * worth making.
 */
export type MailIdentityUnreadable =
  | "settings-unreadable"
  | "directory-unavailable";

/**
 * Why an origin is missing. `deployment-origin-unset` is a deployment fault. `no-origin` is the organization's state:
 * it holds no canonical host. `origin-unusable` is its state too, and a different one: it holds a canonical host that
 * the origin maker refuses, so nothing can be written under it until the host is corrected.
 */
export type MissingOriginReason =
  | "no-origin"
  | "origin-unusable"
  | "deployment-origin-unset";

export type MailOrigin =
  | { readonly status: "origin"; readonly origin: PublicOrigin }
  | { readonly status: "none"; readonly reason: MissingOriginReason };

/**
 * What a mail path may use. The path takes what it needs: account mail needs an origin, a notice a recipient, a digest
 * both (§4.1). A recipient of `none` is permanent for the organization: it has no address of its own to mail. The
 * recipient and the Reply-To are the ASCII form of the address (`asciiMailboxOf`), which the adapters accept unchanged.
 * `displayName` is the name the sender is written with, read once from the organization's entry and judged: the same
 * value is the `{brand}` of the mail's words, so the two cannot come from two reads.
 */
export interface ResolvedMailIdentity {
  readonly origin: MailOrigin;
  readonly addressing: ShopMailAddressing;
  readonly locales: LocaleOffer;
  readonly displayName: UsableMailDisplayName;
}

/** The addressing of a mail that goes nowhere: a recipient of `none` gets the refusing sender, which reads no identity. */
type NoMailAddressing = ShopMailAddressing<
  Extract<MailRecipient, { kind: "none" }>
>;

export type MailIdentityOutcome =
  | { readonly kind: "unreadable"; readonly reason: MailIdentityUnreadable }
  /**
   * Permanent: the organization's name cannot stand as a sender's, so none of its mail is sent. It carries the
   * addressing of a recipient that does not exist, so a path that stores before it sends (the contact request) builds
   * the refusing sender from it with no deployment value; an account mail with this outcome is not sent.
   */
  | {
      readonly kind: "refused";
      readonly reason: "display-name-unusable";
      readonly addressing: NoMailAddressing;
    }
  | { readonly kind: "resolved"; readonly identity: ResolvedMailIdentity };

export interface MailIdentityInput {
  readonly entry: HostDirectoryEntry | NotInDirectory;
  readonly settings: SettingsReading;
  readonly environment: PublicOriginEnvironment;
}

const REFUSED_DISPLAY_NAME: MailIdentityOutcome = Object.freeze({
  kind: "refused",
  reason: "display-name-unusable",
  addressing: Object.freeze({
    recipient: Object.freeze({ kind: "none" }),
    identity: DEPLOYMENT_MAIL_IDENTITY,
  }),
});

/**
 * The rule of §4.1, pure and total. The name is judged first. Then `uses_deployment_origin` governs the origin and
 * `uses_deployment_notification_address` the recipient and the identity, each on its own and only when it is `true`;
 * with a flag not `true`, the value is the organization's own or there is none. Settings that were not read, and an
 * organization the snapshot does not hold, give no mail and no fallback to a deployment value.
 */
export function mailIdentityOf(input: MailIdentityInput): MailIdentityOutcome {
  const { entry, settings, environment } = input;
  if (!isHostDirectoryEntry(entry) || entry.organization === "unreadable") {
    return { kind: "unreadable", reason: "directory-unavailable" };
  }
  const { displayName } = entry.organization;
  if (!isUsableMailDisplayName(displayName)) return REFUSED_DISPLAY_NAME;
  if (settings.status !== "read") {
    return { kind: "unreadable", reason: "settings-unreadable" };
  }
  // The reader hands over settings it has already put through this check; a reading made elsewhere is judged here too.
  const offer = localeOfferOf(settings.settings);
  if ("refusal" in offer) {
    return { kind: "unreadable", reason: "settings-unreadable" };
  }
  return {
    kind: "resolved",
    identity: {
      origin: originOf(entry, settings.settings, environment),
      addressing: addressingOf(displayName, settings.settings),
      locales: offer.offer,
      displayName,
    },
  };
}

/** A flag is set only when it is exactly `true`: a value that is not a boolean never opts into a deployment value. */
function isSet(flag: unknown): boolean {
  return flag === true;
}

function originOf(
  entry: HostDirectoryEntry,
  settings: OrganizationSettings,
  environment: PublicOriginEnvironment,
): MailOrigin {
  if (isSet(settings.usesDeploymentOrigin)) {
    const deployment = readPublicOrigin(environment);
    return deployment.status === "configured"
      ? { status: "origin", origin: deployment.origin }
      : { status: "none", reason: "deployment-origin-unset" };
  }
  return ownOriginOf(entry);
}

/** The origin of the organization's own canonical host, for an organization that does not use the deployment's. */
function ownOriginOf(entry: HostDirectoryEntry): MailOrigin {
  if (entry.canonical.kind !== "host") {
    return { status: "none", reason: "no-origin" };
  }
  const own = publicOriginOfCanonicalHost(entry.canonical.host);
  return own === undefined
    ? { status: "none", reason: "origin-unusable" }
    : { status: "origin", origin: own };
}

function addressingOf(
  displayName: UsableMailDisplayName,
  settings: OrganizationSettings,
): ShopMailAddressing {
  if (isSet(settings.usesDeploymentNotificationAddress)) {
    return DEPLOYMENT_SHOP_ADDRESSING;
  }
  const mailbox = asciiMailboxOf(settings.notificationAddress);
  return {
    recipient:
      mailbox === undefined
        ? { kind: "none" }
        : { kind: "address", address: mailbox },
    identity: organizationIdentityOf(displayName, mailbox),
  };
}

function organizationIdentityOf(
  displayName: UsableMailDisplayName,
  replyTo: string | undefined,
): MailSenderIdentity {
  return replyTo === undefined
    ? { kind: "organization", displayName }
    : { kind: "organization", displayName, replyTo };
}

/**
 * The identity of one organization on a request path: its entry from the host snapshot, and its settings from the
 * settings reader with the mail's own wait. Both are asked together, each bounded by its own deadline, and neither is
 * ever answered by a stand-in. It writes a line for what it decides itself, the two states in which no mail can be
 * written (`unreadable` and `refused`), once per organization and reason. It writes none for "no recipient" or
 * "no origin": whether either matters depends on the path (the notice needs a recipient and not an origin, account mail
 * the reverse, the digest both), so each path writes its own line for what it lacks.
 */
export async function readMailIdentity(
  organization: OrganizationId,
): Promise<MailIdentityOutcome> {
  const [entry, settings] = await Promise.all([
    entryOfOrganization(organization),
    readOrganizationSettingsForMail(organization),
  ]);
  const outcome = mailIdentityOf({ entry, settings, environment: process.env });
  if (outcome.kind !== "resolved")
    announceUnusable(organization, outcome.reason);
  return outcome;
}

/**
 * The organization's entry in the host snapshot. An organization the snapshot cannot be asked about is one it does not
 * hold: the same transient answer. The request paths and the digest read it through this one function.
 */
export async function entryOfOrganization(
  organization: OrganizationId,
): Promise<HostDirectoryEntry | NotInDirectory> {
  try {
    return await getOrganizationEntries().entryOfOrganization(organization);
  } catch {
    return NOT_IN_DIRECTORY;
  }
}

const DEPLOYMENT_HOST: VisitorHost = Object.freeze({ kind: "public-origin" });
const NO_VISITOR_HOST: VisitorHost = Object.freeze({ kind: "none" });

/**
 * The host of the organization's own pages, by the rule its mail links use (§4.1) and from its rows alone: never the
 * request's `Host` or any other header. The organization's settings are read first with the ordinary reader (a page's
 * wait, not the mail's), and its directory entry whenever they do not say it uses the deployment's origin, so an
 * organization that does depends on no entry. An entry that cannot be read answers `none`, never the deployment's host. Settings that cannot be read answer `public-origin`, as today
 * (known limit: another organization can then accept a challenge passed on the deployment's host for as long as its
 * settings are unreadable, as it can today). Never rejects.
 */
export async function readVisitorHost(
  organization: OrganizationId,
): Promise<VisitorHost> {
  const settings = await readOrganizationSettings(organization);
  if (
    settings.status !== "read" ||
    isSet(settings.settings.usesDeploymentOrigin)
  ) {
    return DEPLOYMENT_HOST;
  }
  return ownVisitorHostOf(await entryOfOrganization(organization));
}

function ownVisitorHostOf(
  entry: HostDirectoryEntry | NotInDirectory,
): VisitorHost {
  if (!isHostDirectoryEntry(entry) || entry.organization === "unreadable") {
    return NO_VISITOR_HOST;
  }
  const own = ownOriginOf(entry);
  return own.status === "origin"
    ? { kind: "host", hostname: new URL(own.origin).hostname }
    : NO_VISITOR_HOST;
}

const UNUSABLE_EVENT = "organization-mail-identity-unusable";

/** The organization's id and the reason, and nothing of its host, its address or its name. */
interface MailIdentityUnusableLine extends LineOrganization {
  readonly event: typeof UNUSABLE_EVENT;
  readonly reason: MailIdentityUnreadable | "display-name-unusable";
}

/** A reason is announced once per organization for the life of the process. */
const announcedReasons = new Set<string>();

function announceUnusable(
  organization: OrganizationId,
  reason: MailIdentityUnusableLine["reason"],
): void {
  const line: MailIdentityUnusableLine = {
    event: UNUSABLE_EVENT,
    organizationId: organization,
    reason,
  };
  writeFirstOrganizationLine(announcedReasons, reason, line);
}
