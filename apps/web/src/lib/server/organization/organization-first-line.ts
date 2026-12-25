import { claimFirstLine } from "@/lib/server/organization/first-line-claim";
import type { LineOrganization } from "@/lib/server/organization/log-organization";

/** A line of the organization log: it names its organization, and says which event it is. */
export interface OrganizationLine extends LineOrganization {
  readonly event: string;
}

/**
 * The one writer of the lines that say an organization's settings or mail identity cannot be used, or that the lookup of
 * a new host failed, which names no organization. Each module holds its
 * own set of what it has written, so a line is written once per organization and reason for the life of the process: a
 * second outage in one process is silent, and a cause that never recurs is not hidden behind another's.
 */
export function writeFirstOrganizationLine(
  written: Set<string>,
  reason: string,
  line: OrganizationLine,
): void {
  if (!claimFirstLine(written, line.organizationId, reason)) return;
  console.warn("[organization]", line);
}
