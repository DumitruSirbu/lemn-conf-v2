import "server-only";

import type { LineOrganization } from "@/lib/server/organization/log-organization";

/** Why a read of a sent reference was not answered: a closed list, so the line can never carry a thrown value. */
export const SENT_REFERENCE_CAUSES = [
  "store-error",
  "deadline",
  "unexpected",
] as const;

export type SentReferenceCause = (typeof SENT_REFERENCE_CAUSES)[number];

/** Grepped for in a platform log view, so it is one literal. */
const SENT_REFERENCE_LABEL = "[sent-reference]";
const UNREAD_EVENT = "sent-reference-unread";
const UNEXPECTED_CAUSE: SentReferenceCause = "unexpected";

const causesWritten = new Set<string>();

/** A failed read of a sent reference, and the organization it was a read in. */
export interface SentReferenceUnreadReport extends LineOrganization {
  readonly cause: SentReferenceCause;
}

/** A read of a sent reference failed: written once per process, organization and cause, so a flood buys one write for
 *  each organization. A cause outside the list is written as `unexpected`, so no thrown value, message, id, revision or
 *  reference can reach the line. */
export function reportSentReferenceUnread({
  organizationId,
  cause,
}: SentReferenceUnreadReport): void {
  const known =
    SENT_REFERENCE_CAUSES.find((candidate) => candidate === cause) ??
    UNEXPECTED_CAUSE;
  const key = `${String(organizationId)}/${known}`;
  if (causesWritten.has(key)) return;
  causesWritten.add(key);
  writeError({ event: UNREAD_EVENT, organizationId, cause: known });
}

/** The write may not throw: nothing is left to report a failed write with. */
function writeError(line: Readonly<Record<string, string | number>>): void {
  try {
    console.error(SENT_REFERENCE_LABEL, JSON.stringify(line));
  } catch {
    // Nothing to fall back to, and nothing may escape.
  }
}
