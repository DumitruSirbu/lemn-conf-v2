import "server-only";

import {
  readDigester,
  type ServerEnvironment,
} from "@/lib/server/digest/digest-secret";
import { selectMailSender } from "@/lib/server/mail/select-mail-sender";
import { asciiMailboxOf } from "@/lib/server/mail/plain-mailbox";
import { readOrganizationSettings } from "@/lib/server/organization/organization-settings-reader";
import type {
  OrganizationId,
  OrganizationSettings,
} from "@lemnaria/persistence";

/**
 * Whether this server can take a contact request at all: the two things `submitContact` answers as unavailable when
 * it lacks them, a mail sender it can select and a digest secret it can use. Answers a boolean and nothing of how it
 * was decided, so that no variable's name or value, and not which one is missing, can reach a page. The selection is
 * asked of the pure selector and not of the factory, which logs when it builds the fake and builds a sender no page
 * will use; the two agree because a selection of anything but "unavailable" is exactly what the factory builds from.
 */
export function isContactSendable(environment: ServerEnvironment): boolean {
  return (
    selectMailSender(environment).kind !== "unavailable" &&
    readDigester(environment).status === "usable"
  );
}

/**
 * Whether the page of an organization offers the form (D10, W2b-10). The server must be able to take a request, as
 * `isContactSendable` says; and the page closes for one more state only, the permanent one: the organization's settings
 * are read, they do not use the deployment's address, and the address they hold is not one plain mailbox. Anything else
 * leaves the page open, a settings outage included: the page waits for the reader's own 1,000 ms and no longer, and a
 * shop's form is never taken down by it, because the POST is the real check (it refuses before it stores when the
 * identity cannot be read). The environment is asked first, so a server that cannot send reads no settings.
 */
export async function isContactSendableFor(
  environment: ServerEnvironment,
  organization: OrganizationId,
): Promise<boolean> {
  if (!isContactSendable(environment)) return false;
  const reading = await readOrganizationSettings(organization);
  return reading.status !== "read" || !hasNoOwnRecipient(reading.settings);
}

/** The settings say no notice of this organization can ever be addressed: its own flag is not exactly `true`, and its
 *  address is no one plain mailbox. The identity's rule (`mailIdentityOf`), which a test holds this equal to. */
function hasNoOwnRecipient(settings: OrganizationSettings): boolean {
  return (
    !isSet(settings.usesDeploymentNotificationAddress) &&
    asciiMailboxOf(settings.notificationAddress) === undefined
  );
}

/** A flag is set only when it is exactly `true`, as the identity reads it. */
function isSet(flag: unknown): boolean {
  return flag === true;
}
