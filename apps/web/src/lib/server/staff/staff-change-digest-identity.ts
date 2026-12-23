import "server-only";

import type {
  HostDirectoryEntry,
  OrganizationId,
  OrganizationSettingsStore,
} from "@lemnaria/persistence";

import { getOrganizationEntries } from "@/lib/server/organization/organization-directory-instance";
import {
  mailIdentityOf,
  type MailIdentityOutcome,
} from "@/lib/server/organization/organization-mail-identity";
import type { SettingsReading } from "@/lib/server/organization/organization-settings-reader";
import {
  NOT_IN_DIRECTORY,
  type NotInDirectory,
} from "@/lib/server/organization/snapshot-organization-directory";
import type { PublicOriginEnvironment } from "@/lib/server/public-origin";

/**
 * What the digest waits for the organization's settings before they count as unreadable: the request path's wait for a
 * mail, and for the same reason, a cold database. It is the job's own figure: the run's budget is counted from this read.
 */
export const DIGEST_SETTINGS_DEADLINE_MS = 5_000;

export interface DigestIdentityRequest {
  readonly organization: OrganizationId;
  /** Opened inside the read, over the job's own executor of the organization, so a store that cannot be made is
   *  unreadable settings. It is never the request path's cached reader, which would not carry the job's latch. */
  readonly openSettingsStore: () => OrganizationSettingsStore;
  readonly environment: PublicOriginEnvironment;
}

/**
 * The organization's mail identity for a job: its entry from the host snapshot and its settings from its own store,
 * asked together and each bounded, then judged by the one rule (`mailIdentityOf`). It answers and never throws, and it
 * writes no line: the run that reads it writes its own, once, for what it finds.
 */
export async function readDigestMailIdentity(
  request: DigestIdentityRequest,
): Promise<MailIdentityOutcome> {
  const [entry, settings] = await Promise.all([
    entryOfOrganization(request.organization),
    settingsWithinDeadline(request.openSettingsStore),
  ]);
  try {
    return mailIdentityOf({
      entry,
      settings,
      environment: request.environment,
    });
  } catch {
    // The rule reads the settings' own fields, so a store that answers something that is no settings row ends here.
    return { kind: "unreadable", reason: "settings-unreadable" };
  }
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

const UNREADABLE: SettingsReading = Object.freeze({ status: "unreadable" });

async function settingsWithinDeadline(
  openStore: () => OrganizationSettingsStore,
): Promise<SettingsReading> {
  // Asked before the timer is set, so an answer that arrives at the deadline itself counts, as on the request path.
  const answer = settingsOf(openStore);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadlineIsOver = new Promise<SettingsReading>((resolve) => {
    timer = setTimeout(() => {
      resolve(UNREADABLE);
    }, DIGEST_SETTINGS_DEADLINE_MS);
  });
  try {
    return await Promise.race([answer, deadlineIsOver]);
  } finally {
    clearTimeout(timer);
  }
}

/** A row the store cannot read, a store that cannot be made and a refused context are all settings that are not read. */
async function settingsOf(
  openStore: () => OrganizationSettingsStore,
): Promise<SettingsReading> {
  try {
    return { status: "read", settings: await openStore().read() };
  } catch {
    return UNREADABLE;
  }
}
