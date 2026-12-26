import type { OrganizationSettings } from "@lemnaria/persistence";

import { LEMNARIA_SETTINGS } from "./organization-settings-world";

/** The address a shop with its own mailbox is mailed at, in the tests that need one. */
export const OWN_NOTIFICATION_ADDRESS = "shop@acme.md";

/**
 * An organization that is not Lemnaria, as `0057` leaves one a signed-up shop has: both deployment flags false, its own
 * mailbox, both languages. The shop's mail is addressed to the mailbox and answered to it, and no deployment value is
 * in it.
 */
export function settingsWithOwnAddress(
  notificationAddress: string | null = OWN_NOTIFICATION_ADDRESS,
): OrganizationSettings {
  return {
    ...LEMNARIA_SETTINGS,
    notificationAddress,
    usesDeploymentNotificationAddress: false,
    usesDeploymentShopPhone: false,
    usesDeploymentOrigin: false,
  };
}
