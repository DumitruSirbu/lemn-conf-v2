import "server-only";

import type { OrganizationId } from "@lemnaria/persistence";
import { cookies } from "next/headers";
import { hasLocale } from "next-intl";
import { redirect } from "next/navigation";

import { routing } from "@/i18n/routing";
import { presetUpdateCandidateOf } from "@/lib/server/preset/preset-update-candidate";

/** A preset manager's working copy has no quote to review or send: it goes to the editor, which decides the room. */
export async function redirectUpdateCandidateToEditor({
  locale,
  designId,
  organization,
}: {
  readonly locale: string;
  readonly designId: string;
  readonly organization: OrganizationId;
}): Promise<void> {
  const isCandidate = await presetUpdateCandidateOf({
    designId,
    organization,
    cookies: await cookies(),
  });
  if (isCandidate) {
    redirect(editorPathOf(locale, designId));
  }
}

/** `/{locale}/d/{id}`; a locale outside the routing's falls to the default. */
function editorPathOf(locale: string, designId: string): string {
  const safeLocale = hasLocale(routing.locales, locale)
    ? locale
    : routing.defaultLocale;
  return `/${safeLocale}/d/${designId}`;
}
