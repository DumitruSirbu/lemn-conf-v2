import "server-only";

import {
  isEligibleForGettingStarted,
  mayReadGettingStarted,
  type GettingStartedFacts,
  type GettingStartedViewer,
} from "@lemnaria/configurator-domain";
import type { OrganizationId } from "@lemnaria/persistence";

import { readVisitorHost } from "@/lib/server/organization/organization-mail-identity";
import { readOrganizationSettings } from "@/lib/server/organization/organization-settings-reader";
import { requestOrganizationId } from "@/lib/server/price-stores-of-request";
import { readActivePriceSequence } from "@/price-dashboard/publish-source";

// What the getting-started panel of the kitchens page stands on. It reads and never writes: no session, no limiter
// bucket, no audit row. The viewer is one the staff gate has already admitted.

const LOG_LABEL = "[getting-started]";

/** Nothing for a viewer who is not eligible, and nothing when a fact cannot be read: the page is never refused. */
export function readGettingStartedFacts(
  viewer: GettingStartedViewer,
): Promise<GettingStartedFacts | undefined> {
  return readFactsIfEligible(viewer).catch(() => {
    reportUnexpectedThrow();
    return undefined;
  });
}

async function readFactsIfEligible(
  viewer: GettingStartedViewer,
): Promise<GettingStartedFacts | undefined> {
  if (!mayReadGettingStarted(viewer)) return undefined;
  const organization = await requestOrganizationId();
  const reading = await readOrganizationSettings(organization);
  if (reading.status !== "read") return undefined;
  const { settings } = reading;
  if (!isEligibleForGettingStarted(viewer, settings)) return undefined;
  const [activePriceSequence, shareLink] = await Promise.all([
    readActivePriceSequence(),
    readShareLink(organization, settings.defaultLocale),
  ]);
  if (activePriceSequence === undefined || shareLink === undefined) {
    return undefined;
  }
  return { activePriceSequence, shareLink };
}

/** On the organization's canonical host, by the rule its mail links use, never on the host the request names. */
async function readShareLink(
  organization: OrganizationId,
  defaultLocale: string,
): Promise<string | undefined> {
  const visitorHost = await readVisitorHost(organization);
  return visitorHost.kind === "host"
    ? `https://${visitorHost.hostname}/${defaultLocale}`
    : undefined;
}

/** The event alone, since an error's text could hold an organization's data. The write may not throw. */
function reportUnexpectedThrow(): void {
  try {
    console.error(LOG_LABEL, { event: "facts-read-failed" });
  } catch {
    // Nothing to fall back to, and nothing may escape.
  }
}
