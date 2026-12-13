import "server-only";

import type { SessionCookieReader } from "@/lib/server/account/session-cookie";
import { reportDesignFailure } from "@/lib/server/design-failure-log";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import {
  liveBindingOf,
  presetManagerSessionOf,
} from "@/lib/server/preset/preset-update-target";

/**
 * Whether the design page may draw update-mode chrome from the first frame: the session holds `preset.manage`
 * on a confirmed address and a binding names a live preset. A failure of the stores is `false`, so the page renders as
 * it does for everyone else; a request whose organization cannot be told is not one, and reaches the caller as the
 * resolver threw it.
 *
 * Advisory and narrower than `presetToUpdateOf`, which this page cannot call: the write-token cookie is scoped
 * `Path=/api/designs/{id}` and never reaches `/[locale]/d/{id}`, and the room is left to `GET /api/designs/{id}`, whose
 * `presetToUpdate` stays the only decision. No binding is read unless the session holds `preset.manage`. The
 * organization is the request's own, resolved here.
 */
export async function presetUpdateCandidateOf(
  designId: string,
  cookies: SessionCookieReader,
): Promise<boolean> {
  const manager = await presetManagerSessionOf({ cookies });
  if (manager === undefined) return false;
  return isBound(designId);
}

async function isBound(designId: string): Promise<boolean> {
  const { id: organization } = await resolveRequestOrganization();
  try {
    return (await liveBindingOf(organization, designId)) !== undefined;
  } catch (error) {
    reportDesignFailure("load", error);
    return false;
  }
}
