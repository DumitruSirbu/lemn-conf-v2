import "server-only";

import type { OrganizationId } from "@lemnaria/persistence";

import type { SessionCookieReader } from "@/lib/server/account/session-cookie";
import { reportDesignFailure } from "@/lib/server/design-failure-log";
import {
  liveBindingOf,
  presetManagerSessionOf,
} from "@/lib/server/preset/preset-update-target";

/**
 * Whether the design page may draw update-mode chrome from the first frame: the session holds `preset.manage`
 * on a confirmed address and a binding in the caller's organization names a live preset. Any failure is `false`, so the
 * page renders as it does for everyone else.
 *
 * Advisory and narrower than `presetToUpdateOf`, which this page cannot call: the write-token cookie is scoped
 * `Path=/api/designs/{id}` and never reaches `/[locale]/d/{id}`, and the room is left to `GET /api/designs/{id}`, whose
 * `presetToUpdate` stays the only decision. No binding is read unless the session holds `preset.manage`.
 */
export async function presetUpdateCandidateOf({
  designId,
  organization,
  cookies,
}: {
  readonly designId: string;
  readonly organization: OrganizationId;
  readonly cookies: SessionCookieReader;
}): Promise<boolean> {
  const manager = await presetManagerSessionOf({ cookies }, organization);
  if (manager === undefined) return false;
  return isBound(organization, designId);
}

async function isBound(
  organization: OrganizationId,
  designId: string,
): Promise<boolean> {
  try {
    return (await liveBindingOf(organization, designId)) !== undefined;
  } catch (error) {
    reportDesignFailure({
      organizationId: organization,
      operation: "load",
      error,
    });
    return false;
  }
}
